// MAP1, image count (u32 big-endian), then for each image: name length (u8),
// width and height (u16 big-endian), ASCII name, top-down RGBA bytes.
import {
  MAX_TEXTURE_BYTES,
  MAX_TEXTURE_SIZE,
  textureAssetProblem,
  type TextureAsset,
  type TextureAssets,
} from "@gui-chat-plugin/shapescript";

const MAX_BUNDLE_BYTES = 36 * 1024 * 1024;
const MAGIC = 0x4d415031;
const validName = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/;

export function packMaps(assets: TextureAssets): Uint8Array {
  const entries = Object.entries(assets);
  if (!entries.length) throw Error("Expected at least one map");
  let pixels = 0,
    header = 8;
  for (const [name, asset] of entries) {
    if (!validName.test(name)) throw Error("Invalid map name");
    const problem = textureAssetProblem(asset);
    if (problem) throw Error(name + ": " + problem);
    pixels += asset.data.length;
    header += 5 + name.length;
  }
  if (pixels > MAX_TEXTURE_BYTES) throw Error("Maps exceed 32 MiB");
  if (header + pixels > MAX_BUNDLE_BYTES)
    throw Error("Map bundle exceeds 36 MiB");
  const out = new Uint8Array(header + pixels),
    view = new DataView(out.buffer);
  view.setUint32(0, MAGIC);
  view.setUint32(4, entries.length);
  let cursor = 8;
  for (const [name, { width, height, data }] of entries) {
    out[cursor] = name.length;
    view.setUint16(cursor + 1, width);
    view.setUint16(cursor + 3, height);
    cursor += 5;
    for (const c of name) out[cursor++] = c.charCodeAt(0);
    out.set(data, cursor);
    cursor += data.length;
  }
  return out;
}

export function unpackMaps(bytes: Uint8Array): TextureAssets {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8 || bytes.length > MAX_BUNDLE_BYTES)
    throw Error("Invalid map bundle size");
  const count = view.getUint32(4);
  if (!count || count > (bytes.length - 8) / 10 || view.getUint32(0) !== MAGIC)
    throw Error("Invalid map bundle");
  const assets: Record<string, TextureAsset> = Object.create(null);
  let cursor = 8,
    pixels = 0;
  for (let i = 0; i < count; i++) {
    const n = bytes[cursor];
    if (!n || n > 64 || cursor + 5 + n > bytes.length)
      throw Error("Invalid map header");
    const width = view.getUint16(cursor + 1),
      height = view.getUint16(cursor + 3);
    if (!width || !height || Math.max(width, height) > MAX_TEXTURE_SIZE)
      throw Error("Invalid map dimensions");
    cursor += 5;
    const name = String.fromCharCode(...bytes.subarray(cursor, cursor + n));
    if (!validName.test(name) || Object.hasOwn(assets, name))
      throw Error("Invalid or duplicate map name");
    cursor += n;
    const size = width * height * 4;
    pixels += size;
    if (pixels > MAX_TEXTURE_BYTES) throw Error("Maps exceed 32 MiB");
    if (cursor + size > bytes.length) throw Error("Truncated map data");
    assets[name] = {
      width,
      height,
      data: bytes.subarray(cursor, cursor + size),
    };
    cursor += size;
  }
  if (cursor !== bytes.length) throw Error("Unexpected bytes after maps");
  return assets;
}
