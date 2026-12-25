// The part catalog over plain HTTP, for a reader that is not an MCP host (the
// Mulmo3D CLI): what `search_parts` and `get_part` answer to anybody, read
// with the same queries, and a part's own lines and surface picture so that a
// pinned import can be built away from this server. Read only, and nothing
// that is not already public: no draft, no storage key, no unlisted work.
import type { Database } from "@gui-chat-plugin/mcp-site";
import { getPart, searchParts, PartError } from "./parts";
import { crc32 } from "./png";
import { sharedViewMap } from "./sharedMap";
import { readMap, type TextureStore } from "./upload";

/** Where a site answers the catalog. */
export const PARTS_API = "/api/mulmo3d/parts";

/** The longest `query` or `category` read. */
const MOST_WORDS = 200;

/** A published part's surface picture, checked against what its key says of
 *  it (size and pixels), as an import of the part is given it. */
export async function publishedTexture(
  store: TextureStore | undefined,
  image: { id: string; key: string },
) {
  if (!store) throw Error("Part texture storage unavailable.");
  const map = sharedViewMap(store.origin, image.id, image.key);
  const png = await store.shared(image.key);
  if (!png) throw Error("Missing published part texture.");
  const asset = await readMap(png);
  if (
    asset.width !== map.width ||
    asset.height !== map.height ||
    crc32(asset.data) !== map.checksum
  )
    throw Error("Invalid published part texture.");
  return { png, asset, url: map.url };
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

const answer = (body: unknown, status = 200, more?: Record<string, string>) =>
  Response.json(body, {
    status,
    headers: {
      // (A part taken down or hidden is gone from the next answer.)
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...more,
    },
  });
const refused = (
  error: string,
  status: number,
  more?: Record<string, string>,
) => answer({ error }, status, more);

/** Answers `GET PARTS_API`: with `ref` (an exact version, `author/slug@1.0`)
 *  that part flat, as `get_part` describes it, with its `block` and, for a
 *  textured one, `texture` (a PNG data URL); otherwise `{ parts }`, the
 *  listed parts matching `query`, `kind` and `category` as `search_parts`
 *  finds them. A mistake is `{ error }`: 400 for what was asked, 404 for a
 *  part (or a catalog) that is not available. */
export async function partsCatalog(
  request: Request,
  env: { db?: Database; textureStore?: TextureStore },
): Promise<Response> {
  if (request.method !== "GET")
    return refused("The part catalog is read with GET.", 405, { allow: "GET" });
  if (!env.db) return refused("The part catalog is not available.", 404);
  const asked = new URL(request.url).searchParams;
  const ref = asked.get("ref");
  try {
    if (ref === null) {
      const args: Record<string, string> = {};
      for (const name of ["query", "kind", "category"]) {
        const value = asked.get(name);
        if (value === null) continue;
        if (value.length > MOST_WORDS)
          return refused(`${name} is at most ${MOST_WORDS} characters.`, 400);
        args[name] = value;
      }
      return answer({ parts: await searchParts(env.db, args) });
    }
    const { part, info } = await getPart(env.db, ref);
    if (!part.textureKey) return answer({ ...info, block: part.block });
    const png = await publishedTexture(env.textureStore, {
      id: info.workId,
      key: part.textureKey,
    }).then(
      (found) => found.png,
      () => null,
    );
    // (Never half a part: without its picture it would be built plain.)
    if (!png)
      return refused("The texture of " + ref + " is not available.", 404);
    return answer({
      ...info,
      block: part.block,
      texture: "data:image/png;base64," + base64(png),
    });
  } catch (error) {
    if (error instanceof PartError) return refused(error.message, error.status);
    return refused("The part catalog could not be read.", 500);
  }
}
