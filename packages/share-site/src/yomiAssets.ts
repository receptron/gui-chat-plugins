// The files a view needs to say Japanese aloud in the page, from the bucket
// under yomi/v1/ (put there by scripts/seed-yomi.mjs). Only the names below are
// ever read. An address never changes what it answers: other bytes need a new
// version in the path.
import type { AvatarBucket } from "./avatars";

const PREFIX = "/yomi/v1/";

const SCRIPT = "text/javascript; charset=utf-8";
const BINARY = "application/octet-stream";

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
  ["NOTICE.txt", "text/plain; charset=utf-8"],
]);

/** The licenses and notices of the files, named on each answer. */
const LICENSE_LINK = `<${PREFIX}NOTICE.txt>; rel="license"`;

const notFound = (): Response => new Response("not found", { status: 404 });

/** Answers GET and HEAD under /yomi/v1/; null for anything else. `origin`,
 *  where given, is the one address the files are at. */
export async function yomiAsset(
  request: Request,
  bucket: AvatarBucket | undefined,
  origin?: string,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(PREFIX)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (origin && url.origin !== new URL(origin).origin) return null;
  const file = url.pathname.slice(PREFIX.length);
  const type = YOMI_FILES.get(file);
  if (!type) return notFound();
  const object = await bucket?.get(`yomi/v1/${file}`);
  if (!object) return notFound();
  const head = request.method === "HEAD";
  if (head) await object.body.cancel();
  return new Response(head ? null : object.body, {
    headers: {
      "content-type": type,
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      link: LICENSE_LINK,
    },
  });
}
