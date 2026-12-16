// Texture assets: the pictures a script's `texture "name"` may draw.
//
// A script names a texture; it never loads one. The only pictures there are
// are the ones the host put in memory, by name, before the script ran
// (`setTextureAssets`, or `ConversionOptions.textures` for one conversion),
// and one this package generates (`TEST_PATTERN_TEXTURE`). A name is looked up
// as written, never read as a path or an address: nothing here touches a file
// system or a network, and nothing here touches the DOM, so a picture is
// pixels already decoded (`TextureAsset`), which a host with a file layer or a
// canvas makes however it likes.

import * as THREE from "three";
import { cloneModel } from "./skin";

/** One picture: `width` × `height` pixels of red, green, blue and alpha, a
 *  byte each (sRGB), row by row from the TOP row, left to right. A browser's
 *  `ImageData` is one as it stands. The alpha is carried and not drawn. */
export interface TextureAsset {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** Pictures by the name a script writes: `texture "Earth.png"` draws
 *  `assets["Earth.png"]`. */
export type TextureAssets = Readonly<Record<string, TextureAsset>>;

/** The longest side of a picture that is drawn, in pixels. */
export const MAX_TEXTURE_SIZE = 2048;
/** The most pixel bytes the pictures one script draws may hold together:
 *  two of the largest. */
export const MAX_TEXTURE_BYTES = 2 * MAX_TEXTURE_SIZE * MAX_TEXTURE_SIZE * 4;

/** The one name that needs no host: a generated grid for checking how a
 *  picture lies on a shape (`testPatternTexture`). A host's asset of the same
 *  name takes its place. */
export const TEST_PATTERN_TEXTURE = "test-pattern";

const PATTERN_COLUMNS = 8;
const PATTERN_ROWS = 4;
/** Top row to bottom: light to dark, so which way is up can be read. */
const PATTERN_LIGHTNESS = [0.78, 0.64, 0.5, 0.36];

/** A generated picture to check a mapping with, `size` × `size / 2` pixels:
 *  eight columns, each its own hue (red at the left edge, then through the
 *  spectrum), four rows from light at the top to dark at the bottom, a dark
 *  line between cells, and a white square in each cell's top left corner, so
 *  a picture drawn mirrored or upside down shows. */
export function testPatternTexture(size = 256): TextureAsset {
  const width = Math.max(PATTERN_COLUMNS * 4, Math.floor(size));
  const height = Math.max(PATTERN_ROWS * 4, Math.floor(width / 2));
  const data = new Uint8Array(width * height * 4);
  const cellWidth = width / PATTERN_COLUMNS;
  const cellHeight = height / PATTERN_ROWS;
  const colour = new THREE.Color();
  for (let y = 0; y < height; y++) {
    const row = Math.min(PATTERN_ROWS - 1, Math.floor(y / cellHeight));
    const inY = (y - row * cellHeight) / cellHeight;
    for (let x = 0; x < width; x++) {
      const column = Math.min(PATTERN_COLUMNS - 1, Math.floor(x / cellWidth));
      const inX = (x - column * cellWidth) / cellWidth;
      const line = inX < 0.04 || inY < 0.04;
      const mark = !line && inX < 0.3 && inY < 0.3;
      if (line) colour.setRGB(0.1, 0.1, 0.1, THREE.SRGBColorSpace);
      else if (mark) colour.setRGB(1, 1, 1, THREE.SRGBColorSpace);
      else
        colour.setHSL(
          column / PATTERN_COLUMNS,
          0.7,
          PATTERN_LIGHTNESS[row] ?? 0.5,
          THREE.SRGBColorSpace,
        );
      const at = (y * width + x) * 4;
      const rgb = colour.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
      data[at] = Math.round(rgb.r * 255);
      data[at + 1] = Math.round(rgb.g * 255);
      data[at + 2] = Math.round(rgb.b * 255);
      data[at + 3] = 255;
    }
  }
  return { width, height, data };
}

let hostAssets: TextureAssets = {};
let builtInPattern: TextureAsset | undefined;

/** The pictures every conversion in this JavaScript realm may draw, unless
 *  it is given its own (`ConversionOptions.textures`). Takes the place of the
 *  set before; `null` leaves none but the test pattern. A host whose tool
 *  runs on a server and whose View runs in a page sets them in both. The
 *  assets are held, not copied: the host keeps them unchanged while set. */
export function setTextureAssets(assets: TextureAssets | null): void {
  hostAssets = assets ?? {};
}

/** The pictures set with `setTextureAssets`. */
export function textureAssets(): TextureAssets {
  return hostAssets;
}

/** The asset a name stands for, in `assets` or else the built-in pattern. */
export function findTextureAsset(
  name: string,
  assets: TextureAssets,
): TextureAsset | undefined {
  if (Object.hasOwn(assets, name)) return assets[name];
  if (name === TEST_PATTERN_TEXTURE)
    return (builtInPattern ??= testPatternTexture());
  return undefined;
}

/** Why an asset cannot be drawn, or null for one that can. */
export function textureAssetProblem(asset: unknown): string | null {
  const { width, height, data } = (asset ?? {}) as Partial<TextureAsset>;
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1
  )
    return "its width and height are not whole numbers of pixels";
  if (width > MAX_TEXTURE_SIZE || height > MAX_TEXTURE_SIZE)
    return `it is ${width} × ${height} pixels, and the most that is drawn is ${MAX_TEXTURE_SIZE} on a side`;
  if (!(data instanceof Uint8Array) && !(data instanceof Uint8ClampedArray))
    return "its pixels are not bytes (a Uint8Array or a Uint8ClampedArray of RGBA)";
  if (data.length !== width * height * 4)
    return `it holds ${data.length} bytes, not the ${width * height * 4} of ${width} × ${height} RGBA pixels`;
  return null;
}

/** An asset as a texture a material draws: a copy of its pixels, bottom row
 *  first, which is the order a data texture is read in (its first row is
 *  v = 0), so the picture's top row lies at v = 1. Repeats around (u) so the
 *  seam of a sphere is filtered across, and stops at the top and the bottom.
 *  The caller disposes of it with the model it is on. */
export function textureFromAsset(
  asset: TextureAsset,
  name: string,
): THREE.DataTexture {
  const { width, height, data } = asset;
  const rowBytes = width * 4;
  const pixels = new Uint8Array(data.length);
  for (let row = 0; row < height; row++)
    pixels.set(
      data.subarray(row * rowBytes, (row + 1) * rowBytes),
      (height - 1 - row) * rowBytes,
    );
  const texture = new THREE.DataTexture(
    pixels,
    width,
    height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.name = name;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** The colour each textured material has without its picture: what a shape
 *  is drawn in wherever the picture is not (an export, a renderer that draws
 *  none). Beside the material and not in its `userData`, which the GLB export
 *  writes out. */
const plainColours = new WeakMap<THREE.Material, THREE.Color>();

/** Put `texture` on `material`, drawn as it is (not tinted by the colour). */
export function applyTexture(
  material: THREE.MeshStandardMaterial,
  texture: THREE.Texture,
): void {
  plainColours.set(material, material.color.clone());
  projections.set(material, "uv");
  material.color.setRGB(1, 1, 1);
  material.map = texture;
  material.needsUpdate = true;
}

/** Put `texture` on `material` for a shader of the caller's to read over the
 *  colour, which stays (wood grain, `grain.ts`): not a picture, and laid no
 *  way (`textureProjectionOf` is undefined). `withoutTextures` takes it off
 *  like one. */
export function applyOverlayTexture(
  material: THREE.MeshStandardMaterial,
  texture: THREE.Texture,
): void {
  plainColours.set(material, material.color.clone());
  projections.delete(material);
  material.map = texture;
  material.needsUpdate = true;
}

/** The materials whose picture is laid by their shape's own, fixed texture
 *  coordinates and was made for it (an `animeHead`'s): the pictures a GLB
 *  keeps (`withoutTextures` with `keepMapped`). */
const mapped = new WeakSet<THREE.Material>();

/** Say that `material`'s picture is one its shape's own coordinates lay. */
export function markMapped(material: THREE.Material): void {
  mapped.add(material);
}

/** Whether `material` has a picture laid by its shape's own coordinates. */
export function isMapped(material: THREE.Material): boolean {
  return (
    mapped.has(material) &&
    Boolean((material as THREE.MeshStandardMaterial).map)
  );
}

/** How a material's picture is laid on its shape: by the shape's own texture
 *  coordinates (`uv`: a sphere's), or projected along the three axes
 *  (`triplanar`). */
export type TextureProjection = "uv" | "triplanar";
const projections = new WeakMap<THREE.Material, TextureProjection>();

/** `texture`, set to repeat as `projection` reads it: a projected picture
 *  tiles both ways, a sphere's stops at the top and the bottom. One name
 *  laid both ways in a model is two textures of the same pixels
 *  (`texture.clone()` shares them), each set here. */
export function wrapTextureFor(
  texture: THREE.Texture,
  projection: TextureProjection,
): THREE.Texture {
  texture.wrapT =
    projection === "triplanar"
      ? THREE.RepeatWrapping
      : THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** How the picture on `material` is laid, or undefined for a material with
 *  no picture. */
export function textureProjectionOf(
  material: THREE.Material,
): TextureProjection | undefined {
  return (material as THREE.MeshStandardMaterial).map
    ? projections.get(material)
    : undefined;
}

// The projection, in the shader and nowhere else: the geometry is not read
// and not changed. A point is where it is in the shape's own frame, measured
// in the model's units (the frame's axes, at the lengths the transforms
// above the shape give them), so a picture is one unit square whatever
// `size` the shape has, and it turns and moves with the shape.
const TRIPLANAR_VARYINGS = `
varying vec3 vTriplanarPosition;
varying vec3 vTriplanarNormal;
`;
const TRIPLANAR_VERTEX = `
{
  vec3 triplanarScale = max(
    vec3(
      length(modelMatrix[0].xyz),
      length(modelMatrix[1].xyz),
      length(modelMatrix[2].xyz)
    ),
    vec3(1e-6)
  );
  vTriplanarPosition = position * triplanarScale;
  vTriplanarNormal = normal / triplanarScale;
}
`;
// Each axis draws the picture as it is seen from outside along that axis:
// upright (+Y up) on the sides, its top towards -Z from above, and never
// mirrored. A unit cube at its origin has one whole picture a face. A face
// across an axis is drawn by that axis alone; a slope or a round blends the
// three by the fourth power of its normal.
const TRIPLANAR_FRAGMENT = `
#ifdef USE_MAP
{
  vec3 triplanarNormal = normalize(vTriplanarNormal);
  vec3 triplanarFacing = vec3(
    triplanarNormal.x < 0.0 ? -1.0 : 1.0,
    triplanarNormal.y < 0.0 ? -1.0 : 1.0,
    triplanarNormal.z < 0.0 ? -1.0 : 1.0
  );
  vec3 triplanarWeight = pow(abs(triplanarNormal), vec3(4.0));
  triplanarWeight /= triplanarWeight.x + triplanarWeight.y + triplanarWeight.z;
  vec3 triplanarAt = vTriplanarPosition;
  diffuseColor *=
    texture2D(map, vec2(-triplanarAt.z * triplanarFacing.x, triplanarAt.y) + 0.5) * triplanarWeight.x +
    texture2D(map, vec2(triplanarAt.x, -triplanarAt.z * triplanarFacing.y) + 0.5) * triplanarWeight.y +
    texture2D(map, vec2(triplanarAt.x * triplanarFacing.z, triplanarAt.y) + 0.5) * triplanarWeight.z;
}
#endif
`;
const TRIPLANAR_PROGRAM = "shapescript-triplanar-1";

/** Put `texture` (one that tiles, `wrapTextureFor`) on `material`, projected
 *  along the three axes of the shape's own frame: for a shape with no
 *  texture coordinates of its own to trust. Drawn as it is, not tinted, as
 *  `applyTexture` draws. The shape needs normals and nothing else. A copy of
 *  the material (`clone`) is not projected: it is a plain material with the
 *  picture as its map, which `withoutTextures` then takes off. */
export function applyTriplanarTexture(
  material: THREE.MeshStandardMaterial,
  texture: THREE.Texture,
): void {
  applyTexture(material, texture);
  projections.set(material, "triplanar");
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${TRIPLANAR_VARYINGS}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>${TRIPLANAR_VERTEX}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${TRIPLANAR_VARYINGS}`)
      .replace("#include <map_fragment>", TRIPLANAR_FRAGMENT);
  };
  material.customProgramCacheKey = () => TRIPLANAR_PROGRAM;
}

/** `root` as a serialiser that cannot write a picture is to read it: every
 *  shape in its plain colour, with no picture on it. `root` itself when it
 *  holds none; otherwise a copy of the tree whose textured materials are
 *  copies without their pictures (the geometries, the other materials and
 *  the textures are shared, and untouched). The tree handed in is never
 *  changed, so one that is on screen goes on being drawn with its pictures
 *  however long the serialiser takes. `dispose` releases the copies. */
export function withoutTextures(
  root: THREE.Object3D,
  /** Keep the pictures a shape's own coordinates lay (`markMapped`): for a
   *  writer that can carry them (GLB). */
  options: { keepMapped?: boolean } = {},
): {
  root: THREE.Object3D;
  dispose: () => void;
} {
  const pictured = (material: THREE.Material): boolean =>
    plainColours.has(material) &&
    Boolean((material as THREE.MeshStandardMaterial).map) &&
    !(options.keepMapped && mapped.has(material));
  let any = false;
  root.traverse((object) => {
    const { material } = object as Partial<THREE.Mesh>;
    any ||= [material ?? []].flat().some(pictured);
  });
  if (!any) return { root, dispose: () => undefined };

  const plain = new Map<THREE.Material, THREE.Material>();
  const plainOf = (material: THREE.Material): THREE.Material => {
    if (!pictured(material)) return material;
    let made = plain.get(material);
    if (!made) {
      const copy = (material as THREE.MeshStandardMaterial).clone();
      copy.map = null;
      copy.color.copy(plainColours.get(material) as THREE.Color);
      plain.set(material, (made = copy));
    }
    return made;
  };
  const copy = cloneModel(root);
  copy.traverse((object) => {
    const mesh = object as Partial<THREE.Mesh>;
    if (!mesh.material) return;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(plainOf)
      : plainOf(mesh.material);
  });
  return {
    root: copy,
    dispose: () => plain.forEach((material) => material.dispose()),
  };
}

/** An asset as JSON: for a host that hands pictures to a viewer in another
 *  realm (an MCP server to its view). */
export interface TextureAssetJson {
  width: number;
  height: number;
  /** The pixels, base64. */
  rgba: string;
}

export function textureAssetToJson(asset: TextureAsset): TextureAssetJson {
  let binary = "";
  // In pieces: one call with every byte as an argument overflows the stack.
  for (let at = 0; at < asset.data.length; at += 0x8000)
    binary += String.fromCharCode(...asset.data.subarray(at, at + 0x8000));
  return { width: asset.width, height: asset.height, rgba: btoa(binary) };
}

/** The pixel bytes a JSON value says its picture holds, read from its size
 *  alone, or null for a size no picture is drawn at (`MAX_TEXTURE_SIZE`):
 *  what a reader counts against a budget before it decodes anything. */
export function textureAssetJsonBytes(value: unknown): number | null {
  if (typeof value !== "object" || value === null) return null;
  const { width, height } = value as Partial<TextureAssetJson>;
  const side = (n: unknown): n is number =>
    typeof n === "number" &&
    Number.isInteger(n) &&
    n >= 1 &&
    n <= MAX_TEXTURE_SIZE;
  return side(width) && side(height) ? width * height * 4 : null;
}

/** The asset a JSON value says, or null for one that is not a drawable
 *  asset, or that holds more than `mostBytes` of pixels. Nothing is decoded
 *  until the size it states is one that is drawn and its text is exactly as
 *  long as that many pixels are in base64 (padded, as `textureAssetToJson`
 *  writes it): what a value costs to read is bounded by what it may hold. */
export function textureAssetFromJson(
  value: unknown,
  mostBytes = Infinity,
): TextureAsset | null {
  const bytes = textureAssetJsonBytes(value);
  if (bytes === null || bytes > mostBytes) return null;
  const { width, height, rgba } = value as Partial<TextureAssetJson>;
  if (typeof rgba !== "string" || rgba.length !== Math.ceil(bytes / 3) * 4)
    return null;
  let binary: string;
  try {
    binary = atob(rgba);
  } catch {
    return null;
  }
  if (binary.length !== bytes) return null;
  const data = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i++) data[i] = binary.charCodeAt(i);
  const asset = { width, height, data } as TextureAsset;
  return textureAssetProblem(asset) === null ? asset : null;
}
