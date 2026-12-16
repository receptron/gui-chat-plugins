// The bundled avatar's files, served to the view wherever it is (a host's
// frame is another origin). The files are not in the repository: whoever
// deploys puts them in worker/public/ani-v06/, and the worker hands out those
// named here and nothing else of that directory.
import { ANI_FILES } from "@gui-chat-plugin/shapescript-mcp";

/** Where the files are asked for. (No X handle has a "-", so no maker's page
 *  is under it.) */
export const ANI_PATH = "/ani-v06/";

const SERVED: ReadonlySet<string> = new Set([...ANI_FILES, "credits.txt"]);

/** The worker's static assets (`ASSETS`, wrangler.toml). */
export interface Assets {
  fetch(request: Request): Promise<Response>;
}

/** Answers a request under `ANI_PATH`; null for any other. */
export async function aniAsset(
  request: Request,
  assets: Assets | undefined,
): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith(ANI_PATH)) return null;
  const name = pathname.slice(ANI_PATH.length);
  const answer = (status: number, words: string, more = {}): Response =>
    new Response(request.method === "HEAD" ? null : words, {
      status,
      headers: {
        "access-control-allow-origin": "*",
        "cache-control": "no-store",
        "content-type": "text/plain; charset=utf-8",
        ...more,
      },
    });
  if (request.method !== "GET" && request.method !== "HEAD")
    return answer(405, "method not allowed", { allow: "GET, HEAD" });
  if (!SERVED.has(name) || !assets) return answer(404, "not found");
  const found = await assets.fetch(request);
  if (!found.ok && found.status !== 304)
    return answer(found.status === 404 ? 404 : 502, "not found");
  const headers = new Headers(found.headers);
  headers.set("access-control-allow-origin", "*");
  headers.set("x-content-type-options", "nosniff");
  // (A day: a file replaced under its name is had again by the next one.)
  headers.set("cache-control", "public, max-age=86400");
  headers.set(
    "content-type",
    name.endsWith(".txt") ? "text/plain; charset=utf-8" : "model/gltf-binary",
  );
  return new Response(found.body, { status: found.status, headers });
}
