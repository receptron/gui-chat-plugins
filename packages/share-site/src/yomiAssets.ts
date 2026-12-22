// The files a view needs to say Japanese aloud in the page, from the bucket
// under yomi/v1/ or yomi/v2/ (put there by scripts/seed-yomi.mjs). Only the names below are
// ever read. An address never changes what it answers: other bytes need a new
// version in the path.
import type { AvatarBucket } from "./avatars";

const CHIBI = "/yomi/chibi-0.2.0/";
const PREFIXES = [CHIBI, "/yomi/v1/", "/yomi/v2/"];

const SCRIPT = "text/javascript; charset=utf-8";
const BINARY = "application/octet-stream";

export const CHIBI_FILES: ReadonlyMap<string, string> = new Map([
  ["browser.mjs", SCRIPT],
  ["ja-chibi_engine.mjs", SCRIPT],
  ["ja-chibi_voices.mjs", SCRIPT],
  ["CHIBI-LICENSE", "text/plain; charset=utf-8"],
]);

/** Each file and its content type. */
export const YOMI_FILES: ReadonlyMap<string, string> = new Map([
  ["prosody_runtime.mjs", SCRIPT],
  ["prosody_worker.mjs", SCRIPT],
  ["word_gain.mjs", SCRIPT],
  ["lib/core.mjs", SCRIPT],
  ["lib/kokoro.mjs", SCRIPT],
  ["ort/ort.wasm.min.mjs", SCRIPT],
  ["ort/ort-wasm-simd-threaded.mjs", SCRIPT],
  ["ort/ort-wasm-simd-threaded.wasm", "application/wasm"],
  ["models/enc_w16.onnx", BINARY],
  ["models/f0n_w16.onnx", BINARY],
  ["models/dec_w16.onnx", BINARY],
  ["voices/jf_alpha.bin", BINARY],
  ["voices/jm_kumo.bin", BINARY],
  ["voices/am_santa.bin", BINARY],
  ["voices/jf_nezumi.bin", BINARY],
  ["NOTICE.txt", "text/plain; charset=utf-8"],
]);

const notFound = (): Response => new Response("not found", { status: 404 });

/** Answers GET and HEAD for pinned Chibi and Kokoro assets; null for anything else. `origin`,
 *  where given, is the one address the files are at. */
export async function yomiAsset(
  request: Request,
  bucket: AvatarBucket | undefined,
  origin?: string,
): Promise<Response | null> {
  const url = new URL(request.url);
  const prefix = PREFIXES.find((path) => url.pathname.startsWith(path));
  if (!prefix) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (origin && url.origin !== new URL(origin).origin) return null;
  const file = url.pathname.slice(prefix.length);
  const type = (prefix === CHIBI ? CHIBI_FILES : YOMI_FILES).get(file);
  if (!type) return notFound();
  const object = await bucket?.get(url.pathname.slice(1));
  if (!object) return notFound();
  const head = request.method === "HEAD";
  if (head) await object.body.cancel();
  return new Response(head ? null : object.body, {
    headers: {
      "content-type": type,
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      link: `<${prefix}${prefix === CHIBI ? "CHIBI-LICENSE" : "NOTICE.txt"}>; rel="license"`,
    },
  });
}
