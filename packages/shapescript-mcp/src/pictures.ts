// Pictures a host hands over in a tool call (`textures`): the front and side
// of a character, to be named in a script's `animeHead` (`front "front.png"`).
//
// What a call may carry is small and fixed, and all of it is checked before a
// byte is decoded. The pictures come INLINE, as base64 of a PNG (or a
// `data:image/png;base64,` address): the server never fetches an address a
// caller puts in `textures` (a URL, a file id, a host's download link),
// whatever it points at. The one exception is the host's own file given as
// `frontImage` / `sideImage`, read by files.ts from one trusted host only. Nothing is kept: the pictures live as long as the call, go to the
// view of that call alone, and are never saved with a draft or a shared model.
import type { TextureAsset, TextureAssets } from "@gui-chat-plugin/shapescript";
import { decodePng, fitPixels, PngError } from "./png";
import { named } from "./textures";

/** The most pictures one call may carry. */
export const MOST_PICTURES = 4;
/** The most bytes one character PNG file may be, decoded from base64. */
export const MOST_PICTURE_BYTES = 1_500_000;
export const MOST_MAP_BYTES = 4_000_000;
export const MOST_MAP_TEXT = Math.ceil(MOST_MAP_BYTES / 3) * 4 + 64;
/** The longest side, and the most pixels, of a picture sent: past these it is
 *  refused before it is inflated. */
export const MOST_PICTURE_SIDE = 2048;
export const MOST_PICTURE_PIXELS = 3_000_000;
/** What the engine and the view are given of a character picture: it is made smaller to
 *  this many pixels (a 724 × 362 picture is 1 MiB), so that a call's pictures
 *  together fit what one answer carries to the view. */
export const KEPT_PICTURE_PIXELS = 512 * 512;

/** The characters of base64 the most bytes need, with the prefix of a data
 *  address. */
export const MOST_PICTURE_TEXT = Math.ceil((MOST_PICTURE_BYTES * 4) / 3) + 64;

/** The name a picture may be given: what a script writes between quotes. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/;
/** The keys of an entry: `name`, and the PNG itself under `data`. */
const KEYS = new Set(["name", "data", "surface"]);
/** Keys that name where a picture is rather than what it is. */
const ADDRESSES = new Set([
  "url",
  "uri",
  "href",
  "src",
  "path",
  "file",
  "file_id",
  "fileId",
  "download_url",
  "downloadUrl",
]);

export type Pictures =
  | {
      ok: true;
      /** The pictures, by name, as the engine takes them. */
      assets: TextureAssets;
      /** What was done to them, for the answer: one sentence each. */
      notes: string[];
    }
  | { ok: false; message: string };

/** The PNG of a `data` string: base64, or a `data:image/png;base64,` address.
 *  A message when it is neither. */
export function bytesOf(
  data: unknown,
  label: string,
  map: boolean,
): Uint8Array | string {
  if (typeof data !== "string" || data === "")
    return `${label}: \`data\` is the PNG as base64 text.`;
  const limit = map ? MOST_MAP_BYTES : MOST_PICTURE_BYTES;
  if (data.length > (map ? MOST_MAP_TEXT : MOST_PICTURE_TEXT))
    return `${label}: the picture is longer than ${limit} bytes.`;
  let text = data;
  if (/^data:/i.test(text)) {
    const match = /^data:image\/png;base64,/i.exec(text);
    if (!match)
      return `${label}: only a PNG is read (\`data:image/png;base64,…\`), not another kind of picture.`;
    text = text.slice(match[0].length);
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || text.startsWith("/")) {
    return `${label}: this server does not fetch addresses or read files. Send the picture itself, as base64 text of the PNG.`;
  }
  text = text.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 === 1)
    return `${label}: \`data\` is not valid base64.`;
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return `${label}: \`data\` is not valid base64.`;
  }
  if (binary.length > limit)
    return `${label}: the picture is ${binary.length} bytes, and the most is ${limit}.`;
  const bytes = new Uint8Array(binary.length);
  for (let k = 0; k < binary.length; k++) bytes[k] = binary.charCodeAt(k);
  return bytes;
}

/**
 * The pictures of a call: `value` is its `textures` argument, an array of
 * `{ name, data }`. Refused whole, with the reason, when any one is wrong: a
 * half-read set would draw a face from one picture and say nothing of the
 * other.
 */
export async function picturesIn(value: unknown): Promise<Pictures> {
  const assets = named<TextureAsset>();
  if (value === undefined || value === null)
    return { ok: true, assets, notes: [] };
  if (!Array.isArray(value))
    return {
      ok: false,
      message:
        '`textures` is a list of pictures, each `{ "name": "front.png", "data": "<base64 of a PNG>" }`.',
    };
  if (value.filter((t) => t?.surface !== true).length > MOST_PICTURES)
    return {
      ok: false,
      message: `\`textures\` has ${value.length} pictures, and the most is ${MOST_PICTURES}.`,
    };
  const notes: string[] = [];
  let total = 0;
  for (const [at, entry] of value.entries()) {
    const label = `textures[${at}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      return {
        ok: false,
        message: `${label} is not a picture: expected { name, data }.`,
      };
    const keys = Object.keys(entry);
    const address = keys.find((key) => ADDRESSES.has(key));
    if (address)
      return {
        ok: false,
        message: `${label} gives \`${address}\`: this server does not fetch addresses or read files, and never will for a caller. Send the PNG itself as base64 in \`data\`. If this host cannot send an image it made, say so to the user and build the character without pictures (no \`front\` or \`side\` line in its \`animeHead\`).`,
      };
    const stray = keys.find((key) => !KEYS.has(key));
    if (stray)
      return {
        ok: false,
        message: `${label} has \`${stray}\`: a picture is \`{ name, data }\` only.`,
      };
    const { name, data } = entry as { name?: unknown; data?: unknown };
    if (typeof name !== "string" || !NAME.test(name))
      return {
        ok: false,
        message: `${label}: \`name\` is the name the script writes (letters, digits, space, . _ -; up to 64, such as "front.png").`,
      };
    if (Object.hasOwn(assets, name))
      return {
        ok: false,
        message: `${label}: two pictures are named "${name}".`,
      };
    if (entry.surface !== undefined && entry.surface !== true)
      return {
        ok: false,
        message: label + ": surface must be true when supplied",
      };
    const surface = entry.surface === true || name === "texture.png";
    const bytes = bytesOf(data, `${label} ("${name}")`, surface);
    if (typeof bytes === "string") return { ok: false, message: bytes };
    let decoded: TextureAsset;
    try {
      decoded = await decodePng(bytes, {
        maxSide: MOST_PICTURE_SIDE,
        maxPixels: MOST_PICTURE_PIXELS,
      });
    } catch (cause) {
      if (cause instanceof PngError)
        return {
          ok: false,
          message: `${label} ("${name}") is not read: ${cause.message}.`,
        };
      throw cause;
    }
    const kept = surface ? decoded : fitPixels(decoded, KEPT_PICTURE_PIXELS);
    total += kept.data.byteLength;
    if (total > 32 * 1024 * 1024)
      return {
        ok: false,
        message: "Combined images exceed 32 MiB of decoded pixels.",
      };
    assets[name] = kept;
    notes.push(
      kept === decoded
        ? `"${name}" (${decoded.width} × ${decoded.height})`
        : `"${name}" (${decoded.width} × ${decoded.height}, drawn from a copy of ${kept.width} × ${kept.height})`,
    );
  }
  return { ok: true, assets, notes };
}
