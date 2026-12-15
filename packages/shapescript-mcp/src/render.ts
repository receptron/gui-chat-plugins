// A picture of a built model for the assistant that wrote it, drawn without a
// browser: a small rasteriser over the model's triangles and a PNG written by
// hand. An assistant that only reads a report cannot see that a body lies at
// an angle to its doors; one that is handed four views of it can.
//
// No DOM and no graphics card, so it runs where the server runs (a Cloudflare
// Worker, node). It is not the view's renderer: flat shading, no transparency,
// no lines. Enough to see what is where and which way it faces.
import * as THREE from "three";
import type { DrawnEffects } from "@gui-chat-plugin/shapescript";

/** One direction a model is looked at from. `toward` is where the camera
 *  looks, `up` what is upward in the picture. */
interface Look {
  name: string;
  toward: [number, number, number];
  up: [number, number, number];
}

/** The four views, in the order they are tiled: left to right, top to bottom. */
export const LOOKS: readonly Look[] = [
  {
    name: "three-quarter view from the front right, above (+X to the right, +Y up, +Z toward the viewer)",
    toward: [-0.55, -0.5, -1],
    up: [0, 1, 0],
  },
  {
    name: "front, looking along -Z (+X to the right, +Y up)",
    toward: [0, 0, -1],
    up: [0, 1, 0],
  },
  {
    name: "right side, looking along -X (+Z to the left, +Y up)",
    toward: [-1, 0, 0],
    up: [0, 1, 0],
  },
  {
    name: "top, looking down along -Y (+X to the right, +Z down the picture)",
    toward: [0, -1, 0],
    up: [0, 0, -1],
  },
];

/** What the picture shows, for the sentence that goes with it. */
export const SHEET_CAPTION = `The picture is the model as built, in four views, left to right and top to bottom: ${LOOKS.map((look, at) => `${at + 1}) ${look.name}`).join("; ")}. Every view is orthographic and scaled alike, flat-shaded, with transparency and bare paths left out.`;

/** What the sheet draws of what a model asks of a renderer: its triangles in
 *  their plain colours, and nothing else. The caption says so of every
 *  model; `describeOmissions` with this says what that left out of one. */
export const SHEET_DRAWS: DrawnEffects = {
  camera: false,
  lights: false,
  background: false,
  grain: false,
  noise: false,
  textures: false,
  blended: false,
  refraction: false,
  reflections: false,
  paths: false,
};

export interface SheetOptions {
  /** Pixels of one view. The sheet is two views wide and two high. */
  tileWidth?: number;
  tileHeight?: number;
  /** Samples per pixel along each axis, averaged, so edges are not stairs. */
  samples?: number;
  /** How many pixels may be tried against a triangle, over the four views,
   *  before the picture is given up. */
  mostPixelTests?: number;
}

/** More triangles than this and no picture is drawn: the report still is.
 *  The triangles are copied into world space to be drawn (48 bytes each, 19 MB
 *  at this many) while the model itself is still held, and a worker has 128 MB
 *  for everything. */
export const MOST_SHEET_TRIANGLES = 400_000;

/** The work of a picture is not its triangles but the pixels each covers: a
 *  few thousand large faces one behind another are few triangles and billions
 *  of pixels. Past this many, no picture: about a second of a worker's time,
 *  which leaves the rest for the build the report came from. */
export const MOST_SHEET_PIXEL_TESTS = 150_000_000;

// A middle grey: a white body and a black tyre both stand out against it.
const BACKGROUND: [number, number, number] = [150, 158, 170];
const GAP: [number, number, number] = [70, 76, 86];

/** A model's triangles in world space, nine numbers each, with a colour each. */
interface Triangles {
  positions: Float32Array;
  colours: Float32Array;
  count: number;
}

const colourOf = (material: THREE.Material | undefined): THREE.Color =>
  (material as { color?: THREE.Color } | undefined)?.color ??
  new THREE.Color(0.8, 0.8, 0.8);

/** Linear colour as the 0–255 of a picture. */
const toByte = (linear: number): number => {
  const clamped = Math.min(1, Math.max(0, linear));
  const encoded =
    clamped <= 0.0031308
      ? clamped * 12.92
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
};

function trianglesOf(root: THREE.Object3D): Triangles | null {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  let total = 0;
  root.traverseVisible((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.getAttribute("position")) return;
    const geometry = mesh.geometry;
    total +=
      (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
    meshes.push(mesh);
  });
  total = Math.floor(total);
  if (total === 0 || total > MOST_SHEET_TRIANGLES) return null;
  const positions = new Float32Array(total * 9);
  const colours = new Float32Array(total * 3);
  const point = new THREE.Vector3();
  let at = 0;
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute("position");
    // A mesh that bends over bones (`skinned`), as they have it now: each
    // vertex once, however many triangles meet at it.
    const bent = (mesh as Partial<THREE.SkinnedMesh>).isSkinnedMesh
      ? new Float32Array(position.count * 3)
      : undefined;
    if (bent)
      for (let vertex = 0; vertex < position.count; vertex++)
        mesh.getVertexPosition(vertex, point).toArray(bent, vertex * 3);
    const index = geometry.index;
    const painted = geometry.getAttribute("color");
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    const corners = index?.count ?? position.count;
    // Which material a triangle has: the geometry's groups say, where there
    // is more than one.
    const groups =
      geometry.groups.length > 0
        ? geometry.groups
        : [{ start: 0, count: corners, materialIndex: 0 }];
    for (const group of groups) {
      const material = materials[group.materialIndex ?? 0] ?? materials[0];
      const flat = colourOf(material);
      const perVertex =
        painted !== undefined &&
        (material as { vertexColors?: boolean } | undefined)?.vertexColors ===
          true;
      const end = Math.min(corners, group.start + group.count);
      for (let corner = group.start; corner + 2 < end; corner += 3) {
        if (at >= total) break;
        let red = 0;
        let green = 0;
        let blue = 0;
        for (let k = 0; k < 3; k++) {
          const vertex = index ? index.getX(corner + k) : corner + k;
          if (bent) point.fromArray(bent, vertex * 3);
          else point.fromBufferAttribute(position, vertex);
          point.applyMatrix4(mesh.matrixWorld);
          positions[at * 9 + k * 3] = point.x;
          positions[at * 9 + k * 3 + 1] = point.y;
          positions[at * 9 + k * 3 + 2] = point.z;
          if (perVertex) {
            red += painted.getX(vertex) * flat.r;
            green += painted.getY(vertex) * flat.g;
            blue += painted.getZ(vertex) * flat.b;
          }
        }
        colours[at * 3] = perVertex ? red / 3 : flat.r;
        colours[at * 3 + 1] = perVertex ? green / 3 : flat.g;
        colours[at * 3 + 2] = perVertex ? blue / 3 : flat.b;
        at++;
      }
    }
  }
  return { positions, colours, count: at };
}

/** Draws one view into `pixels` (RGB, `width` × `height`, already cleared).
 *  False when `budget` ran out before the view was whole. */
function drawLook(
  triangles: Triangles,
  look: Look,
  centre: THREE.Vector3,
  radius: number,
  pixels: Uint8Array,
  width: number,
  height: number,
  budget: { left: number },
): boolean {
  const forward = new THREE.Vector3(...look.toward).normalize();
  const right = new THREE.Vector3()
    .crossVectors(forward, new THREE.Vector3(...look.up))
    .normalize();
  const up = new THREE.Vector3().crossVectors(right, forward);
  // The light comes over the viewer's left shoulder, whichever way they look.
  const light = new THREE.Vector3()
    .addScaledVector(forward, -1)
    .addScaledVector(right, -0.45)
    .addScaledVector(up, 0.7)
    .normalize();
  // The same scale for every view: the ball around the model fits the tile.
  const scale = (Math.min(width, height) * 0.46) / radius;
  const depth = new Float32Array(width * height).fill(Infinity);
  const { positions, colours, count } = triangles;
  const sx = new Float64Array(3);
  const sy = new Float64Array(3);
  const sz = new Float64Array(3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let t = 0; t < count; t++) {
    a.fromArray(positions, t * 9);
    b.fromArray(positions, t * 9 + 3);
    c.fromArray(positions, t * 9 + 6);
    const corners = [a, b, c];
    for (let k = 0; k < 3; k++) {
      const corner = corners[k] as THREE.Vector3;
      const x = corner.x - centre.x;
      const y = corner.y - centre.y;
      const z = corner.z - centre.z;
      sx[k] = width / 2 + (x * right.x + y * right.y + z * right.z) * scale;
      sy[k] = height / 2 - (x * up.x + y * up.y + z * up.z) * scale;
      sz[k] = x * forward.x + y * forward.y + z * forward.z;
    }
    const x0 = sx[0] as number;
    const x1 = sx[1] as number;
    const x2 = sx[2] as number;
    const y0 = sy[0] as number;
    const y1 = sy[1] as number;
    const y2 = sy[2] as number;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (area === 0) continue;
    const left = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const top = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const far = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const bottom = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (left > far || top > bottom) continue;
    budget.left -= (far - left + 1) * (bottom - top + 1);
    if (budget.left < 0) return false;
    // Lit from both sides: a face wound the other way is still a face seen.
    normal.subVectors(b, a).cross(c.sub(a)).normalize();
    const lit = 0.38 + 0.62 * Math.abs(normal.dot(light));
    const red = toByte((colours[t * 3] as number) * lit);
    const green = toByte((colours[t * 3 + 1] as number) * lit);
    const blue = toByte((colours[t * 3 + 2] as number) * lit);
    const z0 = sz[0] as number;
    const z1 = sz[1] as number;
    const z2 = sz[2] as number;
    for (let py = top; py <= bottom; py++) {
      const y = py + 0.5;
      for (let px = left; px <= far; px++) {
        const x = px + 0.5;
        const w0 = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) / area;
        const w1 = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * z0 + w1 * z1 + w2 * z2;
        const cell = py * width + px;
        if (z >= (depth[cell] as number)) continue;
        depth[cell] = z;
        pixels[cell * 3] = red;
        pixels[cell * 3 + 1] = green;
        pixels[cell * 3 + 2] = blue;
      }
    }
  }
  return true;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let value = n;
  for (let k = 0; k < 8; k++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes)
    value = (CRC[(value ^ byte) & 0xff] as number) ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** RGB pixels as a PNG. The compression is the platform's own (a worker and
 *  node both have `CompressionStream`), so nothing is bundled for it. */
export async function encodePng(
  pixels: Uint8Array,
  width: number,
  height: number,
): Promise<Uint8Array<ArrayBuffer>> {
  // Each row begins with the byte that says it is not filtered.
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y++)
    raw.set(
      pixels.subarray(y * width * 3, (y + 1) * width * 3),
      y * (width * 3 + 1) + 1,
    );
  const packed = new Uint8Array(
    await new Response(
      new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  );
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB, no interlace
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", packed),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The four views as RGB pixels, or null for a model with no picture: no mesh,
 *  more triangles than `MOST_SHEET_TRIANGLES`, or more work than
 *  `mostPixelTests`. */
export function sheetPixels(
  root: THREE.Object3D,
  options: SheetOptions = {},
): { pixels: Uint8Array; width: number; height: number } | null {
  const triangles = trianglesOf(root);
  if (!triangles) return null;
  const tileWidth = options.tileWidth ?? 384;
  const tileHeight = options.tileHeight ?? 288;
  const samples = options.samples ?? 2;
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let k = 0; k < triangles.count * 3; k++)
    box.expandByPoint(point.fromArray(triangles.positions, k * 3));
  const centre = box.getCenter(new THREE.Vector3());
  const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-9);

  const width = tileWidth * 2 + 1;
  const height = tileHeight * 2 + 1;
  const pixels = new Uint8Array(width * height * 3);
  for (let k = 0; k < width * height; k++) pixels.set(GAP, k * 3);

  const bigWidth = tileWidth * samples;
  const bigHeight = tileHeight * samples;
  const big = new Uint8Array(bigWidth * bigHeight * 3);
  const budget = { left: options.mostPixelTests ?? MOST_SHEET_PIXEL_TESTS };
  for (const [at, look] of LOOKS.entries()) {
    for (let k = 0; k < bigWidth * bigHeight; k++) big.set(BACKGROUND, k * 3);
    if (
      !drawLook(
        triangles,
        look,
        centre,
        radius,
        big,
        bigWidth,
        bigHeight,
        budget,
      )
    )
      return null;
    const left = (at % 2) * (tileWidth + 1);
    const top = Math.floor(at / 2) * (tileHeight + 1);
    for (let y = 0; y < tileHeight; y++)
      for (let x = 0; x < tileWidth; x++)
        for (let channel = 0; channel < 3; channel++) {
          let sum = 0;
          for (let dy = 0; dy < samples; dy++)
            for (let dx = 0; dx < samples; dx++)
              sum += big[
                ((y * samples + dy) * bigWidth + x * samples + dx) * 3 + channel
              ] as number;
          pixels[((top + y) * width + left + x) * 3 + channel] = Math.round(
            sum / (samples * samples),
          );
        }
  }
  return { pixels, width, height };
}

/** The four views as a PNG, or null where `sheetPixels` is. */
export async function renderSheet(
  root: THREE.Object3D,
  options: SheetOptions = {},
): Promise<Uint8Array<ArrayBuffer> | null> {
  const sheet = sheetPixels(root, options);
  return sheet ? encodePng(sheet.pixels, sheet.width, sheet.height) : null;
}

/** A card is this many pixels: what X and others show of an address posted. */
export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

/**
 * One view of a model, from the front right and above, as a PNG: the picture
 * a shared model's address shows where it is posted. Null where `sheetPixels`
 * is: no mesh, too many triangles, or too much work.
 */
export async function renderCard(
  root: THREE.Object3D,
  options: {
    width?: number;
    height?: number;
    samples?: number;
    mostPixelTests?: number;
  } = {},
): Promise<Uint8Array<ArrayBuffer> | null> {
  const triangles = trianglesOf(root);
  if (!triangles) return null;
  const width = options.width ?? CARD_WIDTH;
  const height = options.height ?? CARD_HEIGHT;
  const samples = options.samples ?? 2;
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let k = 0; k < triangles.count * 3; k++)
    box.expandByPoint(point.fromArray(triangles.positions, k * 3));
  const look = LOOKS[0] as Look;
  // Fitted to the card as the model is seen, not to the ball around it: a
  // long model fills a wide card.
  const forward = new THREE.Vector3(...look.toward).normalize();
  const right = new THREE.Vector3()
    .crossVectors(forward, new THREE.Vector3(...look.up))
    .normalize();
  const up = new THREE.Vector3().crossVectors(right, forward);
  const middle = box.getCenter(new THREE.Vector3());
  let left = Infinity;
  let far = -Infinity;
  let low = Infinity;
  let high = -Infinity;
  for (let k = 0; k < triangles.count * 3; k++) {
    point.fromArray(triangles.positions, k * 3).sub(middle);
    const across = point.dot(right);
    const along = point.dot(up);
    left = Math.min(left, across);
    far = Math.max(far, across);
    low = Math.min(low, along);
    high = Math.max(high, along);
  }
  const centre = middle
    .clone()
    .addScaledVector(right, (left + far) / 2)
    .addScaledVector(up, (low + high) / 2);
  const scale = Math.min(
    (width * 0.84) / Math.max(far - left, 1e-9),
    (height * 0.8) / Math.max(high - low, 1e-9),
  );
  // (As `drawLook` is told how large: the ball that would fit at this scale.)
  const radius = (Math.min(width, height) * 0.46) / scale;
  const bigWidth = width * samples;
  const bigHeight = height * samples;
  const big = new Uint8Array(bigWidth * bigHeight * 3);
  for (let k = 0; k < bigWidth * bigHeight; k++) big.set(BACKGROUND, k * 3);
  const budget = { left: options.mostPixelTests ?? MOST_SHEET_PIXEL_TESTS };
  if (
    !drawLook(triangles, look, centre, radius, big, bigWidth, bigHeight, budget)
  )
    return null;
  const pixels = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let channel = 0; channel < 3; channel++) {
        let sum = 0;
        for (let dy = 0; dy < samples; dy++)
          for (let dx = 0; dx < samples; dx++)
            sum += big[
              ((y * samples + dy) * bigWidth + x * samples + dx) * 3 + channel
            ] as number;
        pixels[(y * width + x) * 3 + channel] = Math.round(
          sum / (samples * samples),
        );
      }
  return encodePng(pixels, width, height);
}
