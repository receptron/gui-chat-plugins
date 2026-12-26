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
  if (pixels > 32 * 1024 * 1024) throw Error("Maps exceed 32 MiB");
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
    if (pixels > 32 * 1024 * 1024) throw Error("Maps exceed 32 MiB");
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

// Large works store each image as a separate PNG under the same work ACL.
// Indices are implicit: an index never supplies a URL or storage key.
export type MapEntry = {
  name: string;
  width: number;
  height: number;
  checksum: number;
};
export function checkMapEntries(entries: MapEntry[]) {
  if (!Array.isArray(entries) || !entries.length)
    throw Error("Invalid map index");
  const names = new Set<string>();
  let bytes = 0;
  for (const e of entries) {
    if (
      !e ||
      typeof e.name !== "string" ||
      !validName.test(e.name) ||
      names.has(e.name) ||
      !Number.isInteger(e.width) ||
      !Number.isInteger(e.height) ||
      Math.min(e.width, e.height) < 1 ||
      Math.max(e.width, e.height) > MAX_TEXTURE_SIZE ||
      e.width * e.height > 3_000_000 ||
      !Number.isInteger(e.checksum) ||
      e.checksum < 0 ||
      e.checksum > 0xffffffff
    )
      throw Error("Invalid map index entry");
    names.add(e.name);
    bytes += e.width * e.height * 4;
    if (bytes > MAX_TEXTURE_BYTES)
      throw Error("Part textures exceed 128 MiB decoded");
  }
  return bytes;
}
export function readMapIndex(bytes: Uint8Array): MapEntry[] | undefined {
  if (
    bytes.length >= 4 &&
    new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0) === MAGIC
  )
    return;
  if (bytes.length > 4 * 1024 * 1024) throw Error("Map index too large");
  const index = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
  );
  if (index?.version !== 2) throw Error("Invalid map index version");
  checkMapEntries(index.maps);
  return index.maps;
}
