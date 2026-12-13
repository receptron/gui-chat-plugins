// An MCP server's way in, as every server here has it: stateless JSON-RPC
// over HTTP, written out by hand as MulmoGames' is, so that it runs anywhere a
// Request can be answered (a Cloudflare Worker, a Firebase function, node's
// own http). The server says what each method answers; this reads the
// request to a limit, tells whose it is by the token a host sends once
// somebody signed in through it, and answers in the order asked.
import type { Member } from "./auth";
import type { Site, SiteEnv } from "./base";
import { bearer, challenge, resourceOf } from "./oauth";

/** A JSON-RPC message, as it is acted on. */
export type Rpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

/** What a server gives the way in. */
export interface RpcOptions {
  env: SiteEnv;
  /** The site the server is one of the servers of. Without one nobody is
   *  signed in, and a token is not read. */
  site?: Site;
  /** The origins a browser page may call from. A request that names another
   *  `Origin` is refused (403); one that names none — an assistant's host
   *  calling from its own servers — is always taken. Left out, any page may
   *  call. */
  allowedOrigins?: readonly string[];
  /** The most bytes in one request. */
  mostRequestBytes: number;
  /** The most messages in one batch. */
  mostBatch: number;
  /** The methods a batch may hold one of between them: the ones that are
   *  work, or a long answer (`tools/call`, `resources/read`). */
  heavy: readonly string[];
  /** What a method answers, for whoever is signed in through the host that
   *  calls (null for nobody). Throw a `TypeError` for a method there is not
   *  (-32601) and a `RangeError` for what it was asked with (-32602);
   *  anything else thrown is an internal error, told as no more than that. */
  answer(message: Rpc, user: Member | null): Promise<unknown>;
}

/** What a tool that needs somebody answers nobody, in its `_meta`: the host
 *  reads `mcp/www_authenticate` (an error and its description both), signs
 *  them in, and calls again. */
export const signInMeta = (
  request: Request,
  site: Site,
  what: string,
): Record<string, unknown> => ({
  "mcp/www_authenticate": [
    challenge(resourceOf(request), site, "insufficient_scope", what),
  ],
});

/** How a tool says who it is for, beside its name and in its `_meta`: for
 *  anybody, for somebody signed in, or for either. */
export const schemesOf = (
  site: Site,
  needs: "nobody" | "somebody" | "either",
): { type: string; scopes?: string[] }[] => {
  const signed = { type: "oauth2", scopes: [site.scope] };
  return needs === "somebody"
    ? [signed]
    : needs === "either"
      ? [{ type: "noauth" }, signed]
      : [{ type: "noauth" }];
};

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers":
    "content-type, authorization, mcp-protocol-version, mcp-session-id, accept",
  "access-control-expose-headers": "mcp-session-id, www-authenticate",
};
const sent = (body: unknown, status = 200): Response =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(body === null ? {} : { "content-type": "application/json" }),
      "cache-control": "no-store",
      ...CORS,
    },
  });

async function one(
  message: Rpc,
  answer: RpcOptions["answer"],
  user: Member | null,
): Promise<unknown | undefined> {
  // A notification is not answered.
  if (message.id === undefined || message.id === null) return undefined;
  try {
    return {
      jsonrpc: "2.0",
      id: message.id,
      result: await answer(message, user),
    };
  } catch (error) {
    const code =
      error instanceof TypeError
        ? -32601
        : error instanceof RangeError
          ? -32602
          : -32603;
    return {
      jsonrpc: "2.0",
      id: message.id,
      error: {
        code,
        message:
          error instanceof Error && code !== -32603
            ? error.message
            : "internal error",
      },
    };
  }
}

/** The request's body as text, or null when it is longer than `most` bytes —
 *  by what it says of itself, or, said or not, by what arrives. */
async function bounded(request: Request, most: number): Promise<string | null> {
  const said = Number(request.headers.get("content-length") ?? 0);
  if (said > most) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const pieces: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > most) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    pieces.push(value);
  }
  const whole = new Uint8Array(total);
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return new TextDecoder().decode(whole);
}

/** A JSON-RPC 2.0 request or notification: anything else is not acted on. */
const isRpc = (value: unknown): value is Rpc => {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const message = value as Rpc;
  return (
    message.jsonrpc === "2.0" &&
    typeof message.method === "string" &&
    (message.id === undefined ||
      message.id === null ||
      typeof message.id === "string" ||
      typeof message.id === "number")
  );
};

/**
 * Answers one request to an MCP server: stateless JSON-RPC over HTTP, one
 * POST and one JSON answer, with no session and no stream. What a method
 * answers is the server's own (`answer`); how a request is read, bounded,
 * told whose it is and answered in order is the same for every server.
 */
export async function serveRpc(
  request: Request,
  options: RpcOptions,
): Promise<Response> {
  const { env, site, answer } = options;
  const mostBytes = options.mostRequestBytes;
  const origin = request.headers.get("origin");
  if (
    origin !== null &&
    options.allowedOrigins &&
    !options.allowedOrigins.includes(origin)
  )
    return new Response("This origin may not call this server.", {
      status: 403,
    });
  if (request.method === "OPTIONS") return sent(null, 204);
  // There is no stream to open and no session to end: only questions and
  // answers.
  if (request.method !== "POST")
    return new Response("This is an MCP server: POST JSON-RPC here.", {
      status: 405,
      headers: { allow: "POST, OPTIONS", ...CORS },
    });
  // Read to a limit, not whole: the limits on a script and on a batch are
  // looked at after parsing, which a body of any length would never reach.
  const read = await bounded(request, mostBytes);
  if (read === null)
    return new Response(`A request is at most ${mostBytes} bytes.`, {
      status: 413,
      headers: CORS,
    });
  let body: unknown;
  try {
    body = JSON.parse(read);
  } catch {
    return sent(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "that is not JSON" },
      },
      400,
    );
  }
  // Who is asking, by the token an assistant's host sends once somebody
  // signed in through it. No token is nobody, and most of what is here is for
  // nobody; a token that is not ours, or is past its time, is told so, so
  // that the host gets another.
  const who = site ? await bearer(request, env, site) : null;
  if (site && who === "refused")
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32001,
          message:
            "that token is not known here, or is past its time: sign in again",
        },
      }),
      {
        status: 401,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
          "www-authenticate": challenge(
            resourceOf(request),
            site,
            "invalid_token",
            "The access token is not known here or has expired",
          ),
          ...CORS,
        },
      },
    );
  const user = who === "refused" ? null : who;
  const invalid = {
    jsonrpc: "2.0",
    id: null,
    error: { code: -32600, message: "that is not a JSON-RPC message" },
  };
  if (Array.isArray(body)) {
    if (body.length === 0 || !body.every(isRpc)) return sent(invalid, 400);
    // A batch is for the small questions of a handshake. Unbounded, it is a
    // way to ask for the view's page a hundred times in one answer, or for a
    // hundred builds in one request's time.
    const heavy = body.filter((message) =>
      options.heavy.includes(message.method ?? ""),
    ).length;
    if (body.length > options.mostBatch || heavy > 1)
      return sent(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32600,
            message: `a batch has at most ${options.mostBatch} messages, and at most one ${options.heavy.join(" or ")}`,
          },
        },
        400,
      );
    // One after another: a build holds the thread, so side by side gains
    // nothing, and the answers come in the order asked.
    const answers: unknown[] = [];
    for (const message of body) {
      const answered = await one(message, answer, user);
      if (answered !== undefined) answers.push(answered);
    }
    return answers.length > 0 ? sent(answers) : sent(null, 202);
  }
  if (!isRpc(body)) return sent(invalid, 400);
  const answered = await one(body, answer, user);
  return answered === undefined ? sent(null, 202) : sent(answered);
}
