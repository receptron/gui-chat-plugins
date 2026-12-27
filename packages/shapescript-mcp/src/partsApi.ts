// The part catalog over plain HTTP, for a reader that is not an MCP host (the
// Mulmo3D CLI): what `search_parts` and `get_part` answer to anybody, read
// with the same queries, and a part's own lines and surface picture so that a
// pinned import can be built away from this server, and a terrain part's
// survey, the ZIP itself. Read only, and nothing that is not already public:
// no draft, no storage key, no unlisted work.
import type { Database } from "@gui-chat-plugin/mcp-site";
import {
  getPart,
  readVersion,
  partManifest,
  partLinks,
  publicManifests,
  levelSource,
  holdsTerrain,
  partTerrainZip,
  searchParts,
  PartError,
} from "./parts";
import { crc32 } from "./png";
import { storageKey, sharedViewMap } from "./sharedMap";
import { readMap, type TextureStore } from "./upload";

/** Where a site answers the catalog. */
export { PARTS_API } from "./parts";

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
  const png = await store.shared(storageKey(image.key));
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

// (A part taken down or hidden is gone from the next answer.)
const HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
const answer = (body: unknown, status = 200, more?: Record<string, string>) =>
  Response.json(body, { status, headers: { ...HEADERS, ...more } });
const refused = (
  error: string,
  status: number,
  more?: Record<string, string>,
) => answer({ error }, status, more);

/** What `asset` may ask for. */
const TERRAIN = "terrain";

/** A terrain part's archive, raw: the bytes it was published with, read and
 *  validated again (`partTerrainZip`), under the visibility of `get_part`.
 *  Nothing says where they are kept. */
async function terrainZip(
  env: { db: Database; textureStore?: TextureStore },
  ref: string,
): Promise<Response> {
  const found = await partTerrainZip(env.db, env.textureStore, ref).catch(
    () => undefined,
  );
  if (found === undefined)
    return refused("The terrain of " + ref + " is not available.", 404);
  if (found === null) {
    // Why not, as `ref` alone is answered: 400 for what is no exact version,
    // 404 for a part that is not there for whoever asks.
    await getPart(env.db, ref);
    return refused(ref + " is not a terrain part.", 404);
  }
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      ...HEADERS,
      "content-type": "application/zip",
      "content-length": String(found.bytes.length),
    },
  });
}

/** Answers `GET PARTS_API`: with `ref` (an exact version, `author/slug@1.0`)
 *  that part flat, as `get_part` describes it, with its `block` and, for a
 *  textured one, `texture` (a PNG data URL); with `asset=terrain` beside it,
 *  a terrain part's ZIP itself (`application/zip`), which the flat answer
 *  only announces (`terrain: true`). A static LOD part can also be read as a
 *  small JSON `asset=manifest` and an independent `asset=level&level=N`
 *  text script. Without a ref, return `{ parts }`, the listed parts
 *  matching `query`, `kind` and `category` as `search_parts` finds them. A
 *  mistake is `{ error }`: 400 for what was asked, 404 for a part (or a
 *  catalog) that is not available. */
export async function partsCatalog(
  request: Request,
  env: { db?: Database; textureStore?: TextureStore },
): Promise<Response> {
  if (request.method !== "GET")
    return refused("The part catalog is read with GET.", 405, { allow: "GET" });
  if (!env.db) return refused("The part catalog is not available.", 404);
  const asked = new URL(request.url).searchParams;
  for (const name of ["ref", "asset", "level"])
    if (asked.getAll(name).length > 1)
      return refused(`${name} is given once.`, 400);
  const ref = asked.get("ref");
  const asset = asked.get("asset");
  if (
    asset !== null &&
    ![TERRAIN, "source", "manifest", "level"].includes(asset)
  )
    return refused(
      'asset is "terrain", "source", "manifest" or "level". Omit it for the part itself.',
      400,
    );
  if (asset !== null && ref === null)
    return refused("asset needs ref: an exact part version.", 400);
  const number = asked.get("level");
  if (asset === "level" ? !/^[012]$/.test(number ?? "") : number !== null)
    return refused("Specify level 0, 1 or 2 only with asset=level.", 400);
  try {
    if ((asset === "manifest" || asset === "level") && ref !== null) {
      const cors = { "access-control-allow-origin": "*" };
      if (asset === "manifest") {
        const manifest = (await publicManifests(env.db, [ref])).get(ref);
        return manifest
          ? answer(manifest, 200, cors)
          : refused("No independent levels for " + ref, 404);
      }
      const { part, id } = await readVersion(env.db, ref);
      const manifest = partManifest(ref, part, id);
      if (!manifest) return refused("No independent levels for " + ref, 404);

      const layer = part.lod?.levels[Number(number)];
      if (!layer) return refused("Level unavailable", 404);
      return new Response(levelSource(part.block, layer), {
        headers: {
          ...HEADERS,
          ...cors,
          "content-type": "text/plain; charset=utf-8",
        },
      });
    }
    if (asset === "source" && ref !== null) {
      const { part, info } = await getPart(env.db, ref);
      return answer({ block: part.block, kind: info.kind }, 200, {
        "access-control-allow-origin": "*",
      });
    }
    if (asset === TERRAIN && ref !== null)
      return await terrainZip({ ...env, db: env.db }, ref);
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
    // (A terrain part's file is its ZIP, asked for apart: `info` says so.)
    if (!part.textureKey || holdsTerrain(part))
      return answer({ ...info, block: part.block });
    if (part.maps)
      return answer({
        ...info,
        block: part.block,
        textureLinks: partLinks(part, info.workId),
      });
    // The CLI can verify pixels locally. Give it the public, pinned View
    // address without reading, inflating or base64-encoding a PNG here.
    if (request.headers.get("X-Mulmo-Texture") === "link" && env.textureStore) {
      return answer({
        ...info,
        block: part.block,
        textureLink: sharedViewMap("", info.workId, part.textureKey),
      });
    }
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
