/** Only the stateless MCP request crosses to the inference service.
 * Never forward the site's OAuth credentials, cookies or arbitrary headers. */
export interface VoiceService {
  origin: string;
  key: string;
  send?: (request: Request) => Promise<Response>;
}
export async function voice(
  request: Request,
  service: VoiceService,
): Promise<Response> {
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin)
    return new Response(null, { status: 403 });
  if (
    request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  )
    return new Response(null, { status: 415 });
  const limit = 100 * 1024;
  const length = Number(request.headers.get("Content-Length"));
  if (length > limit) return new Response(null, { status: 413 });
  try {
    const target = new URL(service.origin);
    if (
      target.protocol !== "https:" ||
      target.origin !== service.origin ||
      !service.key
    )
      return new Response(null, { status: 503 });
    const headers = new Headers({
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "X-Yomi-Service-Key": service.key,
    });
    const version = request.headers.get("MCP-Protocol-Version");
    if (version) headers.set("MCP-Protocol-Version", version);
    const bytes = await readLimited(request, limit);
    if (!bytes) return new Response(null, { status: 413 });
    const upstream = new Request(new URL("/mcp", target), {
      method: "POST",
      headers,
      body: bytes,
      redirect: "manual",
      signal: AbortSignal.timeout(55000),
    });
    const response = await (service.send ?? fetch)(upstream);
    if (
      (response.status >= 300 && response.status < 400) ||
      response.status >= 500 ||
      response.status === 403
    )
      return new Response(null, { status: 502 });
    return new Response(response.body, {
      status: response.status,
      headers: {
        "Content-Type":
          response.headers.get("Content-Type") ?? "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}

async function readLimited(
  request: Request,
  limit: number,
): Promise<ArrayBuffer | null> {
  const stream = request.body?.getReader();
  const bytes = new Uint8Array(limit);
  let n = 0;
  while (stream) {
    const { value, done } = await stream.read();
    if (done) break;
    if (n + value.byteLength > limit) {
      await stream.cancel();
      return null;
    }
    bytes.set(value, n);
    n += value.byteLength;
  }
  return bytes.buffer.slice(0, n);
}
