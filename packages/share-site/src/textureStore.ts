import type { Database } from "@gui-chat-plugin/mcp-site";
import {
  sharedViewId,
  sharedViewMap,
  textureTag,
  type TextureStore,
} from "@gui-chat-plugin/shapescript-mcp";

type ObjectInfo = {
  uploaded: Date;
  customMetadata?: Record<string, string>;
  size: number;
};
interface Bucket {
  list(options: {
    prefix: string;
    cursor?: string;
  }): Promise<
    { objects: { key: string }[] } & (
      { truncated: false } | { truncated: true; cursor: string }
    )
  >;
  delete(keys: string[]): Promise<void>;
  put(
    key: string,
    bytes: Uint8Array | ReadableStream<Uint8Array>,
    options: { customMetadata: Record<string, string> },
  ): Promise<unknown>;
  head(key: string): Promise<ObjectInfo | null>;
  get(key: string): Promise<
    | (ObjectInfo & {
        body: ReadableStream<Uint8Array>;
        arrayBuffer(): Promise<ArrayBuffer>;
      })
    | null
  >;
}
interface Images {
  info(
    input: ReadableStream,
  ): Promise<{ width?: number; height?: number; format: string }>;
  input(input: ReadableStream): {
    output(opts: { format: string }): Promise<{ response(): Response }>;
  };
}
export interface TextureBindings {
  TEXTURES: Bucket;
  IMAGES: Images;
  TEXTURE_LIMIT: {
    limit(opts: { key: string }): Promise<{ success: boolean }>;
  };
  SHARE_ORIGIN: string;
}

function assetContentType(kind: string | undefined): string {
  switch (kind) {
    case "physics":
      return "application/json";
    case "maps":
      return "application/octet-stream";
    case "zip":
      return "application/zip";
    case "glb":
      return "model/gltf-binary";
    default:
      return "image/png";
  }
}

const random = () => crypto.randomUUID().replaceAll("-", "");
const live = (obj: ObjectInfo) =>
  Date.now() < obj.uploaded.getTime() + 86400000;
const keyOf = (id: string) => "draft/" + id;

const publicPng = /^permanent\/[a-f0-9]{32}-\d+-\d+-\d+\.png$/;
const mapChild = /^permanent\/[a-f0-9]{32}\.maps\/(?:0|[1-9]\d*)\.png$/;

export function textureStore(bindings: TextureBindings): TextureStore {
  const { TEXTURES: bucket, SHARE_ORIGIN: origin, IMAGES: images } = bindings;
  return {
    origin,
    async publish(key, png) {
      if (!key.startsWith("permanent/")) throw Error("Invalid public key");
      await bucket.put(key, png, { customMetadata: {} });
    },
    async copyPublished(from, to) {
      if (
        !(publicPng.test(from) || mapChild.test(from)) ||
        !(publicPng.test(to) || mapChild.test(to))
      )
        throw Error("Invalid public PNG key");
      const source = await bucket.get(from);
      if (!source) throw Error("Published texture unavailable");
      // R2 already provides a byte-length stream. Forward it untouched so
      // publishing never has to hold the source PNG in Worker memory.
      await bucket.put(to, source.body, { customMetadata: {} });
    },
    async shared(key) {
      if (!key.startsWith("permanent/")) return null;
      const obj = await bucket.get(key);
      return obj ? new Uint8Array(await obj.arrayBuffer()) : null;
    },
    async allow(owner) {
      return (await bindings.TEXTURE_LIMIT.limit({ key: owner })).success;
    },
    async convert(bytes) {
      const stream = () => new Blob([bytes.slice()]).stream();
      const info = await images.info(stream()).catch(() => null);
      if (
        !info ||
        !/^(image\/)?(jpeg|jpg|webp)$/i.test(info.format) ||
        !info.width ||
        !info.height
      )
        throw Error("Expected a PNG, JPEG or WebP image.");
      if (
        Math.max(info.width, info.height) > 2048 ||
        info.width * info.height > 3000000
      )
        throw Error("Image exceeds 2048 pixels per side or 3 million pixels.");
      const output = await images
        .input(stream())
        .output({ format: "image/png" })
        .catch(() => null);
      if (!output) throw Error("Could not convert the image to PNG.");
      const png = new Uint8Array(await output.response().arrayBuffer());
      if (png.length > 16000000) throw Error("Converted PNG too large.");
      return png;
    },
    async save(owner, png, kind) {
      const id = random();
      // The read capability is independent of the model-visible id.
      await bucket.put(keyOf(id), png, {
        customMetadata: { owner, token: random(), ...(kind ? { kind } : {}) },
      });
      return id;
    },
    async read(owner, id) {
      if (!/^[a-f0-9]{32}$/.test(id)) return null;
      const obj = await bucket.get(keyOf(id));
      if (
        !obj ||
        !live(obj) ||
        obj.customMetadata?.owner !== owner ||
        !obj.customMetadata.token
      )
        return null;
      return {
        png: new Uint8Array(await obj.arrayBuffer()),
        url:
          origin + "/api/textures/" + id + "?token=" + obj.customMetadata.token,
      };
    },
  };
}

export async function textureResponse(
  request: Request,
  { TEXTURES: bucket, DB }: TextureBindings & { DB?: Database },
): Promise<Response> {
  const url = new URL(request.url);
  const id = /^\/api\/textures\/([a-f0-9]{32})$/.exec(url.pathname)?.[1];
  const token = url.searchParams.get("token");
  const headers = new Headers({
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  const shared =
    /^\/api\/textures\/([a-zA-Z0-9]{10})\/(permanent\/[a-f0-9]{32}(?:-\d+-\d+-\d+\.png|\.(?:glb|zip|physics|maps)))(\/(?:0|[1-9]\d*)\.png)?$/.exec(
      url.pathname,
    );
  const workId = shared?.[1] ?? (id && sharedViewId(id));
  if (workId && DB && request.method === "GET") {
    // Authorize without transferring the work's full geometry for every PNG.
    const work = await DB.prepare(
      "SELECT w.id,w.asset_key AS assetKey FROM works w JOIN users u ON u.id=w.user_id WHERE w.id=? AND w.kind='shape' AND w.hidden=0 AND u.blocked=0",
    )
      .bind(workId)
      .first<{ id: string; assetKey: string | null }>();
    if (!work) return new Response(null, { status: 404, headers });
    let assetKey = work.assetKey;
    // An import uses the same View URL as a work, pinned to its own PNG.
    if (
      !shared &&
      token &&
      /^[a-f0-9]{32}$/.test(token) &&
      !assetKey?.startsWith("permanent/" + token + "-")
    ) {
      const row = await DB.prepare(
        `SELECT json_extract(p.data,'$.textureKey') AS key
        FROM part_versions p JOIN works w ON w.id=p.work_id
        WHERE p.work_id=? AND w.listed=1 AND p.path=json_extract(w.part,'$.path')
        AND json_extract(p.data,'$.textureKey') GLOB ?`,
      )
        .bind(workId, "permanent/" + token + "-*.png")
        .first<{ key: string }>();
      assetKey = row?.key ?? null;
    }
    // A superseded bundle only offers the individually declared images.
    // The parent manifest belongs to the old scene and need not be exposed.
    if (shared?.[3] && shared[2]?.endsWith(".maps") && assetKey !== shared[2]) {
      const index = Number(shared[3].slice(1, -4));
      if (!Number.isSafeInteger(index))
        return new Response(null, { status: 404, headers });
      const row = await DB.prepare(
        `SELECT json_extract(p.data,'$.textureKey') AS key
        FROM part_versions p JOIN works w ON w.id=p.work_id
        WHERE p.work_id=? AND w.listed=1 AND p.path=json_extract(w.part,'$.path')
        AND json_extract(p.data,'$.textureKey')=? AND json_array_length(p.data,'$.maps')>?`,
      )
        .bind(workId, shared[2], index)
        .first<{ key: string }>();
      assetKey = row?.key ?? null;
    }
    // A terrain part's archive is pinned to its version: it stays at this
    // address after its work is updated, for as long as the part is offered
    // (as `get_part` offers it: listed, and of the work's own part).
    if (shared && shared[2]?.endsWith(".zip") && assetKey !== shared[2]) {
      const row = await DB.prepare(
        `SELECT json_extract(p.data,'$.textureKey') AS key
        FROM part_versions p JOIN works w ON w.id=p.work_id
        WHERE p.work_id=? AND w.listed=1 AND w.part IS NOT NULL
        AND p.path=json_extract(w.part,'$.path')
        AND json_extract(p.data,'$.terrain')=1
        AND json_extract(p.data,'$.textureKey')=?`,
      )
        .bind(workId, shared[2])
        .first<{ key: string }>();
      if (row) assetKey = row.key;
    }
    if (!assetKey?.startsWith("permanent/"))
      return new Response(null, { status: 404, headers });
    if (
      shared
        ? assetKey !== shared[2]
        : /\.(glb|zip|physics|maps)$/.test(assetKey) ||
          sharedViewMap(url.origin, workId, assetKey).url !== url.href
    )
      return new Response(null, { status: 404, headers });
    // A v2 manifest and its indexed PNGs share the work’s exact version
    // key. No reference to the original imported work is needed here.
    const child = shared?.[3];
    if (child && !assetKey.endsWith(".maps"))
      return new Response(null, { status: 404, headers });
    const path = assetKey + (child ?? "");
    const obj = await bucket.get(path);
    if (!obj) return new Response(null, { status: 404, headers });
    headers.set("Content-Type", assetContentType(path.split(".").at(-1)));
    headers.set("Content-Length", String(obj.size));
    console.info("[ShapeScript texture]", {
      stage: "serve-shared",
      work: work.id,
      bytes: obj.size,
    });
    return new Response(obj.body, { headers });
  }
  const tag = await textureTag(id);
  const missing = (reason: string) => {
    console.info("[ShapeScript texture]", {
      stage: "serve-failed",
      tag,
      reason,
    });
    return new Response(null, { status: 404, headers });
  };
  if (
    request.method !== "GET" ||
    !id ||
    !token ||
    !/^[a-f0-9]{32}$/.test(token)
  )
    return missing("invalid-request");
  const head = await bucket.head(keyOf(id));
  if (!head || !live(head) || head.customMetadata?.token !== token)
    return missing(!head ? "missing" : !live(head) ? "expired" : "denied");
  const obj = await bucket.get(keyOf(id));
  if (!obj || !live(obj) || obj.customMetadata?.token !== token)
    return missing(!obj ? "missing" : !live(obj) ? "expired" : "denied");
  headers.set("Content-Type", assetContentType(obj.customMetadata.kind));
  headers.set("Content-Length", String(obj.size));
  console.info("[ShapeScript texture]", {
    stage: "serve",
    tag,
    bytes: obj.size,
  });
  return new Response(obj.body, { headers });
}

// Keys are unique per version and never reused. Keep the queue on failure
// so an interrupted delete can safely run again.
export async function sweepTextures(db: Database, bucket: Bucket) {
  const { results } = await db
    .prepare(
      "SELECT asset_key FROM texture_gc WHERE delete_after <= unixepoch() AND NOT EXISTS (SELECT 1 FROM part_versions WHERE json_extract(data,'$.textureKey')=texture_gc.asset_key) ORDER BY delete_after LIMIT 80",
    )
    .all<{ asset_key: string }>();
  const keys = results.map((row) => row.asset_key);
  if (!keys.length) return;
  // A publication may have stopped before writing its manifest. Sweep
  // by prefix even when the parent is missing. Each R2 page holds at most
  // 1,000 objects, also the limit for one delete.
  for (const key of keys) {
    if (!/^permanent\/[a-f0-9]{32}\.maps$/.test(key)) continue;
    let cursor: string | undefined;
    do {
      const page = await bucket.list({
        prefix: key + "/",
        ...(cursor ? { cursor } : {}),
      });
      if (page.objects.length)
        await bucket.delete(page.objects.map((object) => object.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  await bucket.delete(keys);
  await db
    .prepare(
      "DELETE FROM texture_gc WHERE asset_key IN (" +
        keys.map(() => "?").join(",") +
        ")",
    )
    .bind(...keys)
    .run();
}
