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
  material.color.setRGB(1, 1, 1);
  material.map = texture;
  material.needsUpdate = true;
}

/** Run `run` with every picture under `root` taken off and each shape in its
 *  plain colour, then put the pictures back: for a serialiser that cannot
 *  write one. The textures themselves are untouched. */
export async function withoutTextures<T>(
  root: THREE.Object3D,
  run: () => Promise<T>,
): Promise<T> {
  const taken = new Map<
    THREE.MeshStandardMaterial,
    { map: THREE.Texture; colour: THREE.Color }
  >();
  root.traverse((object) => {
    const { material } = object as Partial<THREE.Mesh>;
    for (const each of [material ?? []].flat()) {
      const standard = each as THREE.MeshStandardMaterial;
      const plain = plainColours.get(standard);
      if (!plain || !standard.map || taken.has(standard)) continue;
      taken.set(standard, {
        map: standard.map,
        colour: standard.color.clone(),
      });
      standard.map = null;
      standard.color.copy(plain);
    }
  });
  try {
    return await run();
  } finally {
    for (const [material, { map, colour }] of taken) {
      material.map = map;
      material.color.copy(colour);
    }
  }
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

/** The asset a JSON value says, or null for one that is not a drawable
 *  asset. */
export function textureAssetFromJson(value: unknown): TextureAsset | null {
  const { width, height, rgba } = (value ?? {}) as Partial<TextureAssetJson>;
  if (typeof rgba !== "string") return null;
  let binary: string;
  try {
    binary = atob(rgba);
  } catch {
    return null;
  }
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
  const asset = { width, height, data } as TextureAsset;
  return textureAssetProblem(asset) === null ? asset : null;
}
