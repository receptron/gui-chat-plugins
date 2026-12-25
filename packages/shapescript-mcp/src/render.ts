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

/** What is written along the top of a sheet that is not the whole model at
 *  the usual resolution (PREVIEWS.md). */
export const APPROXIMATE_LABEL = "APPROXIMATE PREVIEW";

/** What the picture shows, for the sentence that goes with it. */
export const SHEET_CAPTION = `The picture is the model as built, in four views, left to right and top to bottom: ${LOOKS.map((look, at) => `${at + 1}) ${look.name}`).join("; ")}. Every view is orthographic and scaled alike, flat-shaded, with transparency and bare paths left out. If an amber band reading ${APPROXIMATE_LABEL} runs along its top, the model is more than is drawn whole here: the views are from an even sample of its triangles or at a coarser resolution, so read them for what is where and which way it faces, not for fine detail, pinholes or thin parts, and say so if you describe it. The report is of the whole model either way.`;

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

/** Up to this many triangles the four views are still drawn, from a sample
 *  of at most `MOST_SHEET_TRIANGLES` of them, or of fewer past
 *  `REDUCED_SHEET_TRIANGLES` (PREVIEWS.md). Past it, no picture, as before:
 *  counting and stepping over the model is itself work. */
export const MOST_SAMPLED_SHEET_TRIANGLES = 3_200_000;

/** Past this many triangles the sample is the reduced one (PREVIEWS.md):
 *  stepping over the model is by then most of the work, so less is drawn, at
 *  one sample a pixel, and no skinned mesh is posed. */
export const REDUCED_SHEET_TRIANGLES = 1_600_000;

/** The most triangles the reduced sample draws. */
export const MOST_REDUCED_SHEET_TRIANGLES = 100_000;

/** A kept triangle is grown by no more than this along each side, however
 *  many it stands for: one large face grown by √32 is a sheet across the
 *  picture. Past 16 triangles to one the sample has gaps instead. */
export const MOST_SAMPLE_GROWTH = 4;

/** A mesh of no more triangles than this is kept whole in a sample (a floor,
 *  a wall, a box: few faces and each of them large), while such meshes are
 *  together no more than a quarter of what is drawn. */
const WHOLE_MESH_TRIANGLES = 64;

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
  /** 1 for every triangle of the model; N where the heavy meshes are drawn
   *  from one triangle in N. */
  stride: number;
  /** True for the reduced sample of a model past `REDUCED_SHEET_TRIANGLES`:
   *  it is drawn at one sample a pixel. */
  reduced?: boolean;
  /** Where a picture is laid by the shape's own coordinates (an
   *  `animeHead`'s): six numbers a triangle (u, v of each corner), the
   *  picture a triangle has (an index into `maps`, or -1 for none). Absent
   *  when no triangle has one. */
  uvs?: Float32Array;
  mapAt?: Int16Array;
  maps?: MapPixels[];
}

/** A picture laid by texture coordinates, as the bytes the texture holds:
 *  RGBA, sRGB, the bottom row first (as `textureFromAsset` makes it). */
interface MapPixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** The pixels of the picture `material` has laid by texture coordinates. */
const mapOf = (material: THREE.Material | undefined): MapPixels | undefined => {
  const image = (
    material as { map?: { image?: Partial<MapPixels> | null } } | undefined
  )?.map?.image;
  return image?.data && image.width && image.height
    ? (image as MapPixels)
    : undefined;
};

/** sRGB bytes as linear light, so a picture is lit as colours are. */
const LINEAR = new Float32Array(256).map((_, byte) => {
  const encoded = byte / 255;
  return encoded <= 0.04045
    ? encoded / 12.92
    : Math.pow((encoded + 0.055) / 1.055, 2.4);
});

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

function trianglesOf(
  root: THREE.Object3D,
  /** Only the meshes this accepts (the head, to frame it). */
  only?: (mesh: THREE.Mesh) => boolean,
  /** Whether a model of more than `MOST_SHEET_TRIANGLES` (and no more than
   *  `MOST_SAMPLED_SHEET_TRIANGLES`) is answered with a sample of its
   *  triangles rather than null. The sheet alone asks for it. */
  sample = false,
): Triangles | null {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  /** The whole triangles of each mesh, in the order of `meshes`. */
  const counts: number[] = [];
  let total = 0;
  let pictured = false;
  root.traverseVisible((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.getAttribute("position")) return;
    if (only && !only(mesh)) return;
    if (mesh.geometry.getAttribute("uv"))
      for (const material of [mesh.material].flat())
        if (mapOf(material)) pictured = true;
    const geometry = mesh.geometry;
    const own =
      (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
    total += own;
    meshes.push(mesh);
    counts.push(Math.floor(own));
  });
  total = Math.floor(total);
  if (total === 0) return null;
  // A model past the most that is drawn whole: one triangle in `stride` of
  // its heavy meshes, counted in the order the model is walked, so the same
  // model gives the same sample. Nothing here reads a vertex yet.
  let stride = 1;
  let whole = 0;
  let capacity = total;
  // The reduced sample of a model past `REDUCED_SHEET_TRIANGLES`: a quarter
  // of the triangles, and no skinned mesh, whose every vertex would be posed.
  const reduced = total > REDUCED_SHEET_TRIANGLES;
  const skinned = (mesh: THREE.Mesh): boolean =>
    (mesh as Partial<THREE.SkinnedMesh>).isSkinnedMesh === true;
  if (total > MOST_SHEET_TRIANGLES) {
    if (!sample || total > MOST_SAMPLED_SHEET_TRIANGLES) return null;
    const most = reduced ? MOST_REDUCED_SHEET_TRIANGLES : MOST_SHEET_TRIANGLES;
    let light = 0;
    let heavy = 0;
    for (const [which, count] of counts.entries()) {
      if (reduced && skinned(meshes[which] as THREE.Mesh)) continue;
      if (count <= WHOLE_MESH_TRIANGLES) light += count;
      else heavy += count;
    }
    if (light <= most / 4) whole = WHOLE_MESH_TRIANGLES;
    else {
      // Too many small meshes to keep them all: they are sampled as the rest.
      heavy += light;
      light = 0;
    }
    stride = Math.max(2, Math.ceil(heavy / (most - light)));
    capacity = light + Math.ceil(heavy / stride) + 1;
  }
  // A kept triangle of a sampled mesh is grown about its middle to the area
  // of the `stride` it stands for, so a surface stays mostly closed: but by
  // no more than `MOST_SAMPLE_GROWTH`, which only the reduced sample reaches.
  const grown = Math.min(Math.sqrt(stride), MOST_SAMPLE_GROWTH);
  let ordinal = 0;
  const positions = new Float32Array(capacity * 9);
  const colours = new Float32Array(capacity * 3);
  const uvs = pictured ? new Float32Array(capacity * 6) : undefined;
  const mapAt = pictured ? new Int16Array(capacity).fill(-1) : undefined;
  const maps: MapPixels[] = [];
  const point = new THREE.Vector3();
  let at = 0;
  for (const [which, mesh] of meshes.entries()) {
    if (reduced && skinned(mesh)) continue;
    const sampled = stride > 1 && (counts[which] as number) > whole;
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
      const coords = geometry.getAttribute("uv");
      const picture = coords ? mapOf(material) : undefined;
      let pictureAt = -1;
      if (picture) {
        pictureAt = maps.indexOf(picture);
        if (pictureAt < 0) pictureAt = maps.push(picture) - 1;
      }
      const perVertex =
        painted !== undefined &&
        (material as { vertexColors?: boolean } | undefined)?.vertexColors ===
          true;
      const end = Math.min(corners, group.start + group.count);
      for (let corner = group.start; corner + 2 < end; corner += 3) {
        if (sampled && ordinal++ % stride !== 0) continue;
        if (at >= capacity) break;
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
          if (uvs && coords && pictureAt >= 0) {
            uvs[at * 6 + k * 2] = coords.getX(vertex);
            uvs[at * 6 + k * 2 + 1] = coords.getY(vertex);
          }
          if (perVertex) {
            red += painted.getX(vertex) * flat.r;
            green += painted.getY(vertex) * flat.g;
            blue += painted.getZ(vertex) * flat.b;
          }
        }
        if (sampled)
          for (let axis = 0; axis < 3; axis++) {
            const first = at * 9 + axis;
            const middle =
              ((positions[first] as number) +
                (positions[first + 3] as number) +
                (positions[first + 6] as number)) /
              3;
            for (let k = 0; k < 3; k++) {
              const was = positions[first + k * 3] as number;
              positions[first + k * 3] = middle + (was - middle) * grown;
            }
          }
        colours[at * 3] = perVertex ? red / 3 : flat.r;
        colours[at * 3 + 1] = perVertex ? green / 3 : flat.g;
        colours[at * 3 + 2] = perVertex ? blue / 3 : flat.b;
        if (mapAt) mapAt[at] = pictureAt;
        at++;
      }
    }
  }
  // Every mesh of the reduced sample was skinned: nothing to draw.
  if (reduced && at === 0) return null;
  return {
    positions,
    colours,
    count: at,
    stride,
    ...(reduced ? { reduced } : {}),
    ...(uvs && mapAt && maps.length ? { uvs, mapAt, maps } : {}),
  };
}

/**
 * The pixels `drawLook` would try for one view at this size, counted as it
 * counts them (each triangle's box on the screen) without trying one: a pass
 * over the triangles alone. Stops counting once past `most`.
 */
function pixelTestsOf(
  triangles: Triangles,
  look: Look,
  centre: THREE.Vector3,
  radius: number,
  width: number,
  height: number,
  most: number,
): number {
  const forward = new THREE.Vector3(...look.toward).normalize();
  const right = new THREE.Vector3()
    .crossVectors(forward, new THREE.Vector3(...look.up))
    .normalize();
  const up = new THREE.Vector3().crossVectors(right, forward);
  const scale = (Math.min(width, height) * 0.46) / radius;
  const { positions, count } = triangles;
  const sx = new Float64Array(3);
  const sy = new Float64Array(3);
  let tests = 0;
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 3; k++) {
      const x = (positions[t * 9 + k * 3] as number) - centre.x;
      const y = (positions[t * 9 + k * 3 + 1] as number) - centre.y;
      const z = (positions[t * 9 + k * 3 + 2] as number) - centre.z;
      sx[k] = width / 2 + (x * right.x + y * right.y + z * right.z) * scale;
      sy[k] = height / 2 - (x * up.x + y * up.y + z * up.z) * scale;
    }
    const x0 = sx[0] as number;
    const x1 = sx[1] as number;
    const x2 = sx[2] as number;
    const y0 = sy[0] as number;
    const y1 = sy[1] as number;
    const y2 = sy[2] as number;
    if ((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0) === 0) continue;
    const left = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const top = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const far = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const bottom = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (left > far || top > bottom) continue;
    tests += (far - left + 1) * (bottom - top + 1);
    if (tests > most) return tests;
  }
  return tests;
}

/** The letters of `APPROXIMATE_LABEL`, five dots wide and seven high, a row
 *  to a number (the left dot is the high bit). */
const GLYPHS: Record<string, readonly number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17],
  P: [30, 17, 17, 30, 16, 16, 16],
  R: [30, 17, 17, 30, 20, 18, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  X: [17, 17, 10, 4, 10, 17, 17],
  I: [31, 4, 4, 4, 4, 4, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  T: [31, 4, 4, 4, 4, 4, 4],
  E: [31, 16, 16, 30, 16, 16, 31],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
};
const BAND: [number, number, number] = [236, 168, 32];
const INK: [number, number, number] = [30, 24, 12];
/** Dots of margin above and below the letters. */
const BAND_MARGIN = 3;

/** How large the label's dots are on a sheet this wide, in pixels. */
const labelDot = (width: number): number =>
  width >= APPROXIMATE_LABEL.length * 12 + 12 ? 2 : 1;
/** How high the band is on a sheet this wide. */
const bandHeight = (width: number): number =>
  7 * labelDot(width) + BAND_MARGIN * 2;

/** Paints the band and its label over the top rows of `pixels`. */
function drawBand(pixels: Uint8Array, width: number): void {
  const dot = labelDot(width);
  const high = bandHeight(width);
  for (let k = 0; k < width * high; k++) pixels.set(BAND, k * 3);
  for (const [at, letter] of [...APPROXIMATE_LABEL].entries()) {
    const rows = GLYPHS[letter];
    if (!rows) continue;
    for (const [row, bits] of rows.entries())
      for (let column = 0; column < 5; column++) {
        if (!(bits & (16 >> column))) continue;
        for (let dy = 0; dy < dot; dy++)
          for (let dx = 0; dx < dot; dx++) {
            const x = (4 + at * 6 + column) * dot + dx;
            const y = BAND_MARGIN + row * dot + dy;
            if (x < width) pixels.set(INK, (y * width + x) * 3);
          }
      }
  }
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
  /** Pixels to a unit, in place of the one the ball `radius` fits to. */
  fixedScale?: number,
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
  const scale = fixedScale ?? (Math.min(width, height) * 0.46) / radius;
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
    const picture =
      triangles.mapAt && triangles.maps && triangles.uvs
        ? triangles.maps[triangles.mapAt[t] as number]
        : undefined;
    const uvs = triangles.uvs;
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
        if (picture && uvs) {
          // The picture where the shape's coordinates put it (nearest pixel):
          // a face drawn from its photograph is looked at as drawn.
          const u =
            w0 * (uvs[t * 6] as number) +
            w1 * (uvs[t * 6 + 2] as number) +
            w2 * (uvs[t * 6 + 4] as number);
          const v =
            w0 * (uvs[t * 6 + 1] as number) +
            w1 * (uvs[t * 6 + 3] as number) +
            w2 * (uvs[t * 6 + 5] as number);
          const column = Math.min(
            picture.width - 1,
            Math.max(0, Math.floor((u - Math.floor(u)) * picture.width)),
          );
          const row = Math.min(
            picture.height - 1,
            Math.max(0, Math.floor(v * picture.height)),
          );
          const at = (row * picture.width + column) * 4;
          for (let channel = 0; channel < 3; channel++)
            pixels[cell * 3 + channel] = toByte(
              (LINEAR[picture.data[at + channel] as number] as number) * lit,
            );
          continue;
        }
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
  channels: 3 | 4 = 3,
): Promise<Uint8Array<ArrayBuffer>> {
  // Each row begins with the byte that says it is not filtered.
  const raw = new Uint8Array((width * channels + 1) * height);
  for (let y = 0; y < height; y++)
    raw.set(
      pixels.subarray(y * width * channels, (y + 1) * width * channels),
      y * (width * channels + 1) + 1,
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
  header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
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

/** How a sheet differs from the whole model at the usual resolution. */
export interface SheetApproximation {
  /** The heavy meshes are drawn from one triangle in this many (1: all). */
  stride: number;
  /** Each view was drawn at one pixel in this many along each axis and
   *  enlarged (1: the tile's own size). */
  divide: number;
  /** Samples per pixel along each axis that it was drawn with. */
  samples: number;
}

/** The four views as RGB pixels, or null for a model with no picture: no mesh,
 *  more triangles than `MOST_SAMPLED_SHEET_TRIANGLES`, only skinned meshes
 *  past `REDUCED_SHEET_TRIANGLES`, or more work than
 *  `mostPixelTests` even at the coarsest resolution. A model between what is
 *  drawn whole and those limits has `approximate`, and the label along the
 *  top (`height` includes its band). See PREVIEWS.md. */
export function sheetPixels(
  root: THREE.Object3D,
  options: SheetOptions = {},
): {
  pixels: Uint8Array;
  width: number;
  height: number;
  approximate?: SheetApproximation;
} | null {
  const triangles = trianglesOf(root, undefined, true);
  if (!triangles) return null;
  const tileWidth = options.tileWidth ?? 384;
  const tileHeight = options.tileHeight ?? 288;
  // The reduced sample is drawn at one sample a pixel, whatever was asked.
  const asked = triangles.reduced ? 1 : (options.samples ?? 2);
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let k = 0; k < triangles.count * 3; k++)
    box.expandByPoint(point.fromArray(triangles.positions, k * 3));
  const centre = box.getCenter(new THREE.Vector3());
  const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-9);

  // The resolution is chosen before a pixel is tried, by counting what each
  // would cost: the first that fits the one budget is drawn, once. The first
  // is the sheet as it always was.
  const most = options.mostPixelTests ?? MOST_SHEET_PIXEL_TESTS;
  const levels = [
    { divide: 1, samples: asked },
    ...(asked > 1 ? [{ divide: 1, samples: 1 }] : []),
    { divide: 2, samples: 1 },
  ];
  const level = levels.find((one) => {
    let tests = 0;
    for (const look of LOOKS) {
      tests += pixelTestsOf(
        triangles,
        look,
        centre,
        radius,
        Math.ceil(tileWidth / one.divide) * one.samples,
        Math.ceil(tileHeight / one.divide) * one.samples,
        most - tests,
      );
      if (tests > most) return false;
    }
    return true;
  });
  if (!level) return null;
  const { divide, samples } = level;
  const approximate = triangles.stride > 1 || level !== levels[0];

  const width = tileWidth * 2 + 1;
  const band = approximate ? bandHeight(width) : 0;
  const height = tileHeight * 2 + 1 + band;
  const pixels = new Uint8Array(width * height * 3);
  for (let k = 0; k < width * height; k++) pixels.set(GAP, k * 3);
  if (approximate) drawBand(pixels, width);

  const bigWidth = Math.ceil(tileWidth / divide) * samples;
  const bigHeight = Math.ceil(tileHeight / divide) * samples;
  const big = new Uint8Array(bigWidth * bigHeight * 3);
  const budget = { left: most };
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
    const top = band + Math.floor(at / 2) * (tileHeight + 1);
    for (let y = 0; y < tileHeight; y++)
      for (let x = 0; x < tileWidth; x++)
        for (let channel = 0; channel < 3; channel++) {
          if (divide > 1) {
            // Drawn smaller (one sample a pixel) and enlarged: the nearest.
            pixels[((top + y) * width + left + x) * 3 + channel] = big[
              (Math.floor(y / divide) * bigWidth + Math.floor(x / divide)) * 3 +
                channel
            ] as number;
            continue;
          }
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
  return {
    pixels,
    width,
    height,
    ...(approximate
      ? { approximate: { stride: triangles.stride, divide, samples } }
      : {}),
  };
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

/** One picture of a character an assistant looks at to compare it with the
 *  pictures it was drawn from: each is its own image, so a host shows each
 *  at the size it has. */
export interface Inspection {
  name: string;
  /** What it shows, for the sentence beside it. */
  says: string;
  png: Uint8Array<ArrayBuffer>;
}

/** The mesh an `animeHead` shapes: the one the figure's face is on. */
const isCharacterHead = (mesh: THREE.Mesh): boolean =>
  mesh.name === "anime head";

/** Whether `root` has an `animeHead` to look at. */
export function hasCharacterHead(root: THREE.Object3D): boolean {
  let found = false;
  root.traverse((object) => {
    if (isCharacterHead(object as THREE.Mesh)) found = true;
  });
  return found;
}

/**
 * The five views of a character: front, 45° (from its right, a little above),
 * side (its right), back, and a close-up of the face. Which way it faces is
 * read off its head (an `animeHead`'s mesh looks along its own +x); a model
 * without one is taken to face +Z, as the sheet's front view does. Drawn as
 * the sheet is, but with the pictures an `animeHead` lays by its own texture
 * coordinates, so the face is the one the user will see. Null where the sheet
 * has none (too many triangles, too much work).
 */
export async function renderInspection(
  root: THREE.Object3D,
  options: {
    tileWidth?: number;
    tileHeight?: number;
    samples?: number;
    mostPixelTests?: number;
  } = {},
): Promise<{ views: Inspection[]; facing: "head" | "+Z" } | null> {
  const triangles = trianglesOf(root);
  if (!triangles) return null;
  const headTriangles = trianglesOf(root, isCharacterHead);
  let forward = new THREE.Vector3(0, 0, 1);
  let facing: "head" | "+Z" = "+Z";
  if (headTriangles) {
    let head: THREE.Mesh | undefined;
    root.traverse((object) => {
      if (!head && isCharacterHead(object as THREE.Mesh))
        head = object as THREE.Mesh;
    });
    if (head) {
      const along = new THREE.Vector3(1, 0, 0).transformDirection(
        (head as THREE.Mesh).matrixWorld,
      );
      along.y = 0;
      if (along.lengthSq() > 1e-6) {
        forward = along.normalize();
        facing = "head";
      }
    }
  }
  const up = new THREE.Vector3(0, 1, 0);
  // Its right, as it stands: facing +x, the right is +z.
  const right = new THREE.Vector3().crossVectors(forward, up).normalize();
  const boxOf = (of: Triangles): THREE.Box3 => {
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let k = 0; k < of.count * 3; k++)
      box.expandByPoint(point.fromArray(of.positions, k * 3));
    return box;
  };
  const body = boxOf(triangles);
  const size = body.getSize(new THREE.Vector3());
  const middle = body.getCenter(new THREE.Vector3());
  const width = options.tileWidth ?? 360;
  const height = options.tileHeight ?? 480;
  const samples = options.samples ?? 2;
  const across = Math.max(Math.hypot(size.x, size.z), 1e-9);
  const high = Math.max(size.y, 1e-9);
  const bodyScale = Math.min((width * 0.9) / across, (height * 0.92) / high);
  // The face: the head's own box, with room for the hair around it.
  const headBox = headTriangles ? boxOf(headTriangles) : body;
  const headSize = headBox.getSize(new THREE.Vector3());
  const headScale =
    Math.min(width, height) /
    (Math.max(headSize.x, headSize.y, headSize.z, 1e-9) * 1.45);
  const headMiddle = headBox.getCenter(new THREE.Vector3());
  const toward = (
    ...parts: [THREE.Vector3, number][]
  ): [number, number, number] => {
    const v = new THREE.Vector3();
    for (const [direction, amount] of parts)
      v.addScaledVector(direction, amount);
    return v.toArray() as [number, number, number];
  };
  const looks: { name: string; says: string; look: Look; close?: boolean }[] = [
    {
      name: "front",
      says: "front: the character seen from the front, as a front picture of it is",
      look: { name: "front", toward: toward([forward, -1]), up: [0, 1, 0] },
    },
    {
      name: "45",
      says: "45°: from the character's right-front, a little above",
      look: {
        name: "45",
        toward: toward([forward, -0.7], [right, -0.7], [up, -0.15]),
        up: [0, 1, 0],
      },
    },
    {
      name: "side",
      says: "side: the character's right side (it faces to the viewer's right)",
      look: { name: "side", toward: toward([right, -1]), up: [0, 1, 0] },
    },
    {
      name: "back",
      says: "back: the character seen from behind",
      look: { name: "back", toward: toward([forward, 1]), up: [0, 1, 0] },
    },
    {
      name: "face",
      says: "face: a close-up of the head from the front",
      look: { name: "face", toward: toward([forward, -1]), up: [0, 1, 0] },
      close: true,
    },
  ];
  const views: Inspection[] = [];
  const budget = { left: options.mostPixelTests ?? MOST_SHEET_PIXEL_TESTS };
  const bigWidth = width * samples;
  const bigHeight = height * samples;
  const big = new Uint8Array(bigWidth * bigHeight * 3);
  for (const { name, says, look, close } of looks) {
    for (let k = 0; k < bigWidth * bigHeight; k++) big.set(BACKGROUND, k * 3);
    const scale = (close ? headScale : bodyScale) * samples;
    if (
      !drawLook(
        triangles,
        look,
        close ? headMiddle : middle,
        1,
        big,
        bigWidth,
        bigHeight,
        budget,
        scale,
      )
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
    views.push({ name, says, png: await encodePng(pixels, width, height) });
  }
  return { views, facing };
}
