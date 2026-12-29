// The one place a host's file is read from an address: the pictures ChatGPT
// hands a tool as files (`openai/fileParams`, see
// https://developers.openai.com/plugins/reference), as `{ download_url,
// file_id, mime_type, file_name }`.
//
// A `download_url` is an address somebody else wrote, so it is fetched only
// under rules that leave nothing to be aimed with:
//   - https, the default port, no credentials in it;
//   - a host that is `oaiusercontent.com` or a real subdomain of it (never
//     "oaiusercontent.com.example", "xoaiusercontent.com", an IP address or a
//     name with a trailing dot) — OpenAI's own file delivery;
//   - GET, no cookies and no headers of the caller's, no referrer, no
//     redirects (a redirect is a refusal, so a trusted host cannot send the
//     server elsewhere);
//   - a time limit, and the body read as a stream that is stopped at the most
//     a picture may be, however large the server says it is;
//   - the same PNG limits as a picture sent inline, in the same decoder.
// Only a surface map ID goes to the private view metadata. No URL is returned.
import type { TextureAsset } from "@gui-chat-plugin/shapescript";
import { decodePng, fitPixels, PngError } from "./png";
import {
  KEPT_PICTURE_PIXELS,
  MOST_MAP_BYTES,
  MOST_PICTURE_BYTES,
  MOST_PICTURE_PIXELS,
  MOST_PICTURE_SIDE,
  MOST_PICTURES,
} from "./pictures";

/** The inputs a host may fill with a file, and the name a script reads each
 *  by. The same names an inline `textures` entry uses, so a script does
 *  not change with how the picture came. */
export const FILE_PARAMS = [
  { property: "frontImage", name: "front.png", what: "front" },
  {
    property: "sideImage",
    name: "side.png",
    what: "side (profile, facing right)",
  },
  { property: "textureImage", name: "texture.png", what: "surface texture" },
] as const;

export { MOST_MAP_BYTES } from "./pictures";

/** The host whose files are read, and no other. */
export const TRUSTED_FILE_HOST = "oaiusercontent.com";
/** How long the whole read of one file may take. */
export const FILE_TIMEOUT_MS = 10_000;

/** The schema of a file input, as the host's file parameters are described
 *  (the properties the host fills in; only the first two are always there). */
export const FILE_INPUT = {
  type: "object",
  properties: {
    download_url: { type: "string" },
    file_id: { type: "string" },
    mime_type: { type: "string" },
    file_name: { type: "string" },
  },
  required: ["download_url", "file_id"],
};

/** Whether `address` is one of the trusted host's files: a plain https
 *  address with no credentials and no port, on the host or its subdomain. */
export function trustedFileAddress(address: string): URL | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port !== "") return null;
  const host = url.hostname.toLowerCase();
  if (host !== TRUSTED_FILE_HOST && !host.endsWith(`.${TRUSTED_FILE_HOST}`))
    return null;
  // Labels of letters, digits and hyphens only: no IP address, no empty
  // label (a trailing dot), no odd character that parses to a host.
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) return null;
  return url;
}

/** What a file could not be read as, in a sentence that names no address. */
export class FileError extends Error {
  override readonly name = "FileError";
}

/** The bytes at a trusted address: refused for any other, for a redirect, a
 *  status that is not 200, a page that says it is not a PNG or is larger than
 *  a picture may be, and for one that turns out longer than it said. */
export async function fetchFile(
  address: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = FILE_TIMEOUT_MS,
  maxBytes = MOST_PICTURE_BYTES,
  upload: boolean | "glb" = false,
): Promise<Uint8Array> {
  const url = trustedFileAddress(address);
  if (!url)
    throw new FileError(
      `its address is not one of ${TRUSTED_FILE_HOST}'s files (only an https address on ${TRUSTED_FILE_HOST}, with no port and no credentials, is read)`,
    );
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetcher(url.href, {
        method: "GET",
        // Nothing of the caller's goes with it (no cookie, no authorisation,
        // no forwarded header: only what is written here), and no redirect
        // is followed. (Not `credentials` or `referrerPolicy`: a Worker
        // refuses the one and has no use for the other, and neither it nor
        // node sends a cookie or a referrer of its own.)
        headers: {
          accept:
            upload === "glb"
              ? "model/gltf-binary, application/zip, application/x-zip-compressed, application/octet-stream"
              : upload
                ? "image/png, image/jpeg, image/webp"
                : "image/png",
        },
        redirect: "manual",
        signal: abort.signal,
      });
    } catch {
      throw new FileError(
        abort.signal.aborted
          ? "it took too long to read"
          : "it could not be read (the host's file service did not answer)",
      );
    }
    if (response.status >= 300 && response.status < 400)
      throw new FileError("it is behind a redirect, which is not followed");
    if (response.status !== 200)
      throw new FileError(
        `it could not be read (the host's file service answered ${response.status})`,
      );
    const type = response.headers.get("content-type");
    if (
      upload === "glb" &&
      type &&
      !/^(model\/gltf-binary|application\/(?:octet-stream|json|zip|x-zip-compressed))(;|$)/i.test(
        type,
      )
    )
      throw new FileError("Expected a GLB file, physics JSON or terrain ZIP");
    if (
      upload === true &&
      type &&
      !/^(image\/(png|jpeg|webp)|application\/octet-stream)(;|$)/i.test(type)
    )
      throw new FileError("expected PNG, JPEG or WebP");
    if (!upload && type && !/^image\/png\b/i.test(type))
      throw new FileError(
        "it is not a PNG (send a PNG: the picture the host made, or saved as PNG)",
      );
    const said = Number(response.headers.get("content-length"));
    if (Number.isFinite(said) && said > maxBytes)
      throw new FileError(`it is ${said} bytes, and the most is ${maxBytes}`);
    if (!response.body) throw new FileError("it came with no content");
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    // The time limit holds for the body too, whether or not the stream is
    // tied to the signal: a body that stalls is cancelled at the limit.
    const stalled = new Promise<never>((_, reject) =>
      abort.signal.addEventListener("abort", () => {
        reader.cancel().catch(() => undefined);
        reject(new Error("aborted"));
      }),
    );
    stalled.catch(() => undefined);
    try {
      for (;;) {
        const { done, value } = await Promise.race([reader.read(), stalled]);
        if (abort.signal.aborted) throw new Error("aborted");
        if (done) break;
        total += value.length;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new FileError(
            `it is longer than ${maxBytes} bytes, the most a picture may be`,
          );
        }
        parts.push(value);
      }
    } catch (cause) {
      if (cause instanceof FileError) throw cause;
      throw new FileError(
        abort.signal.aborted
          ? "it took too long to read"
          : "it could not be read to its end",
      );
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      bytes.set(part, at);
      at += part.length;
    }
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}

export type FilePictures =
  | { ok: true; assets: Record<string, TextureAsset>; notes: string[] }
  | { ok: false; message: string };

/** What an argument that is a file object must be: strings under the names
 *  the host fills in. A message when it is not (naming no address). */
export function fileObject(
  value: unknown,
  property: string,
  requireId = true,
): { download_url: string } | string {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return `\`${property}\` is a file the host gives: { download_url, file_id, mime_type, file_name }.`;
  const file = value as Record<string, unknown>;
  for (const key of ["download_url", "file_id", "mime_type", "file_name"])
    if (file[key] !== undefined && typeof file[key] !== "string")
      return `\`${property}.${key}\` is a string.`;
  if (typeof file.download_url !== "string" || file.download_url === "")
    return `\`${property}\` has no \`download_url\`: it is a file the host exposes to tools, and this host did not.`;
  if (requireId && (typeof file.file_id !== "string" || file.file_id === ""))
    return `\`${property}\` has no \`file_id\`.`;
  if (file.download_url.length > 4096)
    return `\`${property}.download_url\` is not an address of a file.`;
  return { download_url: file.download_url };
}

/**
 * The pictures given as host files (including `textureImage`): each read
 * under the rules above, decoded by the PNG reader with the inline pixel limits,
 * and named for the script (`front.png`, `side.png`, `texture.png`). Whole or not at all, as
 * inline pictures are: a half-read set would draw a face from one picture and
 * say nothing of the other. `taken` is the names already in use.
 */
export async function filePicturesIn(
  args: Record<string, unknown>,
  taken: ReadonlySet<string>,
  fetcher?: typeof fetch,
): Promise<FilePictures> {
  const assets: Record<string, TextureAsset> = Object.create(null);
  const notes: string[] = [];
  const given = FILE_PARAMS.filter(({ property }) => args[property] != null);
  const parsed = [];
  for (const param of given) {
    const file = fileObject(args[param.property], param.property);
    if (typeof file === "string") return { ok: false, message: file };
    if (taken.has(param.name))
      return {
        ok: false,
        message: `\`${param.property}\` is read as "${param.name}", which \`textures\` has too: give the ${param.what} picture one way.`,
      };
    parsed.push({ param, file });
  }
  // Before any network: the files and the inline pictures together may not
  // pass the most a call may carry (`taken` holds the inline names).
  if (taken.size + parsed.length > MOST_PICTURES)
    return {
      ok: false,
      message: `more than ${MOST_PICTURES} pictures in all (\`textures\` and the files together)`,
    };
  // One at a time, and at most these three: each is read, decoded and fitted to
  // its small copy before the next is fetched, so only one full-size decode
  // is alive at once, and a call cannot make the server read more.
  for (const { param, file } of parsed) {
    let decoded;
    try {
      const bytes = await fetchFile(
        file.download_url,
        fetcher,
        FILE_TIMEOUT_MS,
        param.property === "textureImage" ? MOST_MAP_BYTES : MOST_PICTURE_BYTES,
      );
      decoded = await decodePng(bytes, {
        maxSide: MOST_PICTURE_SIDE,
        maxPixels: MOST_PICTURE_PIXELS,
      });
    } catch (cause) {
      if (cause instanceof FileError || cause instanceof PngError)
        return {
          ok: false,
          message: `\`${param.property}\` (the ${param.what} picture) was not used: ${cause.message}.`,
        };
      throw cause;
    }
    const kept =
      param.property === "textureImage"
        ? decoded
        : fitPixels(decoded, KEPT_PICTURE_PIXELS);
    assets[param.name] = kept;
    notes.push(
      kept === decoded
        ? `${param.property} as "${param.name}" (${decoded.width} × ${decoded.height})`
        : `${param.property} as "${param.name}" (${decoded.width} × ${decoded.height}, drawn from a copy of ${kept.width} × ${kept.height})`,
    );
  }
  return { ok: true, assets, notes };
}
