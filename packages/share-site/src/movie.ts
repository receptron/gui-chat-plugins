// Temporary recordings share the draft/ bucket lifecycle, never public works.
// An authenticated tool issues a short-lived write ticket. Only the successful
// writer receives the independent read URL. Neither token belongs in logs.
type Info = {
  uploaded: Date;
  customMetadata?: Record<string, string>;
  size: number;
};
export interface MovieBucket {
  head(key: string): Promise<Info | null>;
  get(
    key: string,
  ): Promise<(Info & { body: ReadableStream<Uint8Array> }) | null>;
  put(
    key: string,
    body: ReadableStream<Uint8Array>,
    options: {
      onlyIf: { etagDoesNotMatch: string };
      customMetadata: Record<string, string>;
    },
  ): Promise<unknown>;
}

export async function movieResponse(req: Request, bucket: MovieBucket) {
  const path = new URL(req.url).pathname;
  const headers = new Headers({
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Referrer-Policy": "no-referrer",
  });
  const empty = (status = 404) => new Response(null, { status, headers });
  const ticket = /^\/api\/movies\/upload\/([0-9a-f]{32})$/.exec(path)?.[1];
  if (ticket && req.method === "POST") {
    const length = Number(req.headers.get("Content-Length"));
    if (
      !Number.isSafeInteger(length) ||
      length < 1 ||
      length > 90000000 ||
      !req.body
    )
      return empty(413);
    const info = await bucket.head("draft/movie-ticket-" + ticket);
    const id = info?.customMetadata?.id;
    if (!info || !id || Date.now() - info.uploaded.getTime() > 300000)
      return empty();
    // The edge supplies Content-Length for the File body. Stream to R2
    // directly, with an atomic create so concurrent requests cannot replace it.
    const ext = new URL(req.url).searchParams.get("ext");
    if (ext !== "mp4" && ext !== "webm") return empty(400);
    const saved = await bucket.put("draft/movie-" + id, req.body, {
      onlyIf: { etagDoesNotMatch: "*" },
      customMetadata: { ext },
    });
    if (!saved) return empty(409);
    console.info("[ShapeScript movie]", { action: "stored", length, ext });
    return new Response(id, { headers });
  }
  const id = /^\/api\/movies\/([0-9a-f]{32})$/.exec(path)?.[1];
  if (!id || !["GET", "HEAD"].includes(req.method)) return empty();
  const key = "draft/movie-" + id;
  const info = await bucket.head(key);
  if (!info || Date.now() - info.uploaded.getTime() >= 3600000) return empty();
  const ext = info.customMetadata?.ext;
  if (ext !== "webm" && ext !== "mp4") return empty();
  headers.set("Content-Type", "application/octet-stream");
  headers.set(
    "Content-Disposition",
    'attachment; filename="shapescript.' + ext + '"',
  );
  headers.set("Content-Length", String(info.size));
  if (req.method === "HEAD") return empty(200);
  const obj = await bucket.get(key);
  if (!obj) return empty();
  console.info("[ShapeScript movie]", { action: "download", bytes: obj.size });
  return new Response(obj.body, { headers });
}
