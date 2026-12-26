// A deployment's textures on their way from the server to the view
// (`_meta.shape.textures`): what one answer may carry, and how the view reads
// what came. No DOM and nothing of the server: both ends load this.
import {
  MAX_TEXTURE_BYTES,
  textureAssetFromJson,
  textureAssetJsonBytes,
  type TextureAsset,
  type TextureAssetJson,
  type TextureAssets,
} from "@gui-chat-plugin/shapescript";

import { unzlibSync } from "three/examples/jsm/libs/fflate.module.js";
import { crc32 } from "./png";
import { toBase64 } from "./animation";

export const VIEW_REVISION = 59;
export const MAP_BYTES = 3_000_000 * 4;

/** The most pixel bytes of textures (a deployment's `McpEnv.textures`, and the
 *  pictures a call sends, excluding texture.png and named surface maps)
 *  that go to the view with one model: 4 MiB. They travel in the
 *  tool's answer, as base64. A texture past this stays behind, is said so,
 *  and the view draws its shape in its plain colour. The view holds what it
 *  is sent to the same. */
export const MOST_VIEW_TEXTURE_BYTES = 4 * 512 * 512 * 4;

/** The textures of one model as they travel, by the name a script writes: the
 *  pixels, or null for a picture the deployment has under that name and did
 *  not send (too large, or not one that can be drawn). The null is what keeps
 *  the view from drawing anything else under the name: the engine's generated
 *  `test-pattern`, where a deployment has a picture of its own by that name. */
export type TexturesJson = Record<
  string,
  (TextureAssetJson & { surface?: true }) | null
>;

/** A dictionary by names a script or a server wrote: with no prototype, so
 *  `__proto__` and `constructor` are names like any other. */
export const named = <T>(): Record<string, T> =>
  Object.create(null) as Record<string, T>;

// Keep each string short. Only the original resolution is sent.
const PART = 8192;
// r15 carried up to 1,954 raw RGBA strings in one array. Keep both
// strings and collections small across the host bridge. Subtract the
// previous pixel before DEFLATE so smooth colour gradients compress well.
const CHUNK = 4096;
const PAGE = 64;
export async function forView(textures: TexturesJson) {
  const map = textures["texture.png"];
  if (!map || map.rgba.length <= PART) return textures;
  const asset = textureAssetFromJson(map, MAP_BYTES);
  if (!asset) return { ...textures, "texture.png": null };
  const { width, height } = asset;
  const data = new Uint8Array(
    asset.data.buffer,
    asset.data.byteOffset,
    asset.data.byteLength,
  );
  const checksum = crc32(data);
  for (let i = data.length - 1; i >= 4; --i)
    data[i] = (data[i] as number) - (data[i - 4] as number);
  // Store green and the differences from green in separate planes.
  const planes = new Uint8Array(data.length);
  const n = width * height;
  for (let i = 0; i < n; i++) {
    const green = data[4 * i + 1] as number;
    planes[i] = green;
    planes[n + i] = (data[4 * i] as number) - green;
    planes[2 * n + i] = (data[4 * i + 2] as number) - green;
    planes[3 * n + i] = data[4 * i + 3] as number;
  }
  const compressed = new Blob([planes])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  const encoded = toBase64(
    new Uint8Array(await new Response(compressed).arrayBuffer()),
  );
  const pages: string[][] = [];
  for (let i = 0; i < encoded.length; i += CHUNK * PAGE) {
    const page: string[] = [];
    for (let j = i; j < Math.min(i + CHUNK * PAGE, encoded.length); j += CHUNK)
      page.push(encoded.slice(j, j + CHUNK));
    pages.push(page);
  }
  return {
    ...textures,
    "texture.png": {
      width,
      height,
      checksum,
      length: encoded.length,
      pages,
    },
  };
}

function unpack(
  value: unknown,
  budget: number,
  reject: (reason: string) => null,
): TextureAsset | null {
  const size = textureAssetJsonBytes(value);
  if (!size || size > budget) return reject("dimensions");
  const { width, height, checksum, length, pages } = value as {
    width: number;
    height: number;
    checksum: number;
    length: number;
    pages: unknown;
  };
  if (
    !Number.isInteger(length) ||
    length < 8 ||
    length > 17_000_000 ||
    !Array.isArray(pages) ||
    pages.length !== Math.ceil(length / (CHUNK * PAGE))
  )
    return reject("page-count");
  const chunks: string[] = [];
  let left = length;
  for (const page of pages) {
    if (
      !Array.isArray(page) ||
      page.length !== Math.min(PAGE, Math.ceil(left / CHUNK))
    )
      return reject("chunk-count");
    for (const part of page) {
      if (typeof part !== "string" || part.length !== Math.min(left, CHUNK))
        return reject("chunk-length");
      chunks.push(part);
      left -= part.length;
    }
  }
  try {
    const raw = atob(chunks.join(""));
    const packed = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) packed[i] = raw.charCodeAt(i);
    const planes = unzlibSync(packed, { out: new Uint8Array(size + 1) });
    if (planes.length !== size) return reject("inflated-length");
    const data = new Uint8Array(size);
    const n = width * height;
    for (let i = 0; i < n; i++) {
      const green = planes[i] as number;
      data[4 * i] = (planes[n + i] as number) + green;
      data[4 * i + 1] = green;
      data[4 * i + 2] = (planes[2 * n + i] as number) + green;
      data[4 * i + 3] = planes[3 * n + i] as number;
    }
    for (let i = 4; i < size; i++)
      data[i] = (data[i] as number) + (data[i - 4] as number);
    return crc32(data) === checksum
      ? { width, height, data }
      : reject("checksum");
  } catch {
    return reject("base64-or-deflate");
  }
}

function fullPicture(value: unknown, left: number): TextureAsset | null {
  const full = (value as { full?: { parts?: unknown } } | null)?.full;
  const bytes = textureAssetJsonBytes(full);
  const parts = full?.parts;
  if (!bytes || bytes > left || !Array.isArray(parts)) return null;
  const length = Math.ceil(bytes / 3) * 4;
  if (parts.length !== Math.ceil(length / PART)) return null;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (
      typeof part !== "string" ||
      part.length !== Math.min(PART, length - i * PART)
    )
      return null;
  }
  return textureAssetFromJson({ ...full, rgba: parts.join("") }, left);
}

/** What stands under a name whose picture did not come: no picture at all,
 *  which the engine reports and draws the shape's plain colour for. */
const WITHHELD: TextureAsset = Object.freeze({
  width: 0,
  height: 0,
  data: new Uint8Array(0),
});

// Preserve the surface designation when opening the View in a browser.
export const namedSurfaces = new WeakSet<TextureAsset>();

/** The textures a server sent, as the view gives them to the engine; nothing
 *  where it sent none. Read as what a stranger may have written: each
 *  picture's size is checked, and counted against what one answer carries
 *  (32 MiB total, `MAP_BYTES` for texture.png, `MOST_VIEW_TEXTURE_BYTES`
 *  for ordinary pictures) before a byte of it is
 *  decoded, and one that is past it, or is no picture, is withheld like one
 *  the server sent null for. */
export function texturesIn(
  value: unknown,
  onMapError?: (reason: string) => void,
): TextureAssets | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const found = named<TextureAsset>();
  let total = MAX_TEXTURE_BYTES;
  let left = MOST_VIEW_TEXTURE_BYTES;
  for (const [name, json] of Object.entries(value)) {
    const surface = name !== "texture.png" && json?.surface === true;
    const budget = Math.min(
      total,
      name === "texture.png" ? MAP_BYTES : surface ? total : left,
    );
    // Never fall back to the thumbnail of an earlier answer.
    const asset =
      name === "texture.png" &&
      json &&
      typeof json === "object" &&
      Object.hasOwn(json, "pages")
        ? unpack(json, budget, (reason) => {
            onMapError?.(reason);
            return null;
          })
        : json && typeof json === "object" && Object.hasOwn(json, "full")
          ? fullPicture(json, budget)
          : textureAssetFromJson(json, budget);
    if (asset) {
      total -= asset.data.length;
      if (surface) namedSurfaces.add(asset);
      else if (name !== "texture.png") left -= asset.data.length;
    }
    found[name] = asset ?? WITHHELD;
  }
  return Object.keys(found).length ? found : undefined;
}

/** True when two sets of textures are the same pictures under the same names:
 *  every pixel, not only the names and the sizes. */
export function sameTextures(
  a: TextureAssets | undefined,
  b: TextureAssets | undefined,
): boolean {
  const names = Object.keys(a ?? {});
  if (names.length !== Object.keys(b ?? {}).length) return false;
  return names.every((name) => {
    const one = a?.[name];
    const other = b && Object.hasOwn(b, name) ? b[name] : undefined;
    if (!one || !other) return false;
    if (one === other) return true;
    if (
      one.width !== other.width ||
      one.height !== other.height ||
      one.data.length !== other.data.length
    )
      return false;
    for (let i = 0; i < one.data.length; i++)
      if (one.data[i] !== other.data[i]) return false;
    return true;
  });
}
