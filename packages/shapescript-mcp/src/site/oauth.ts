// An assistant signed in for somebody. The MCP server at /mcp is a protected
// resource in OAuth's words, and this site is its own authorization server:
// an assistant's host finds both here (RFC 9728, RFC 8414), registers itself
// (RFC 7591), sends the person to /oauth/authorize — who signs in with X as
// on any page and says yes — and trades the code it gets for a token
// (authorization code with PKCE, S256 alone; a host holds no secret). The
// token says who shares a model, and nothing else: it is no cookie, and no
// page's way in.
//
// As MulmoGames does it (its share/oauth.ts), which this follows.
import { challengeOf, memberOf, userOf, type Member } from "./auth";
import {
  counted,
  drawn,
  escaped,
  fromHere,
  hashed,
  shows,
  signsIn,
  type Env,
} from "./base";

export const SCOPE = "shapes:share";
const REQUEST_SECONDS = 600;
const CODE_SECONDS = 300;
export const TOKEN_SECONDS = 30 * 86_400;
/** A token is told apart from anything else by how it begins. */
const TOKEN = /^sso_[A-Za-z0-9]{48}$/;
const MOST_REDIRECTS = 5;
const MOST_ADDRESS = 512;
const MOST_NAME = 80;
/** So many hosts may register in a day: each is a row, and anybody may ask. */
export const MOST_CLIENTS_A_DAY = 2000;

const OPEN = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers":
    "content-type, authorization, mcp-protocol-version",
};
const said = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...OPEN,
    },
  });
const wrong = (error: string, description: string, status = 400): Response =>
  said({ error, error_description: description }, status);

/** What the MCP server is called as a resource. */
export const resourceOf = (origin: string): string => `${origin}/mcp`;
const isResource = (origin: string, resource: string): boolean => {
  const asked = resource.replace(/\/+$/, "");
  return asked === resourceOf(origin) || asked === origin;
};
/** What a host is told when it must sign somebody in (RFC 6750;
 *  `resource_metadata` is RFC 9728's). */
export const challenge = (
  origin: string,
  error?: string,
  description?: string,
): string =>
  `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="${SCOPE}"${error ? `, error="${error}"` : ""}${description ? `, error_description="${description}"` : ""}`;

/**
 * Who a call to the MCP server is from: somebody, nobody (no token was sent),
 * or `"refused"` — a token that is not one of ours, or is past its time,
 * which a host must be told so that it gets another.
 */
export async function bearer(
  request: Request,
  env: Env,
): Promise<Member | null | "refused"> {
  const sent = /^Bearer\s+(.+)$/i
    .exec(request.headers.get("authorization") ?? "")?.[1]
    ?.trim();
  const db = env.db;
  // (A site that signs nobody in reads no token: whatever a host sends there
  // is not for it.)
  if (!sent || !db || !signsIn(env)) return null;
  if (!TOKEN.test(sent)) return "refused";
  const row = await db
    .prepare(
      `SELECT u.id, u.handle, u.display_name, u.avatar_url, u.blocked
       FROM oauth_tokens t JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ? AND t.expires_at > ? AND t.resource = ?`,
    )
    // (For this MCP server: a token got at another address that keeps the
    // same tables is not one of this one's.)
    .bind(
      await hashed(sent),
      Math.floor(Date.now() / 1000),
      resourceOf(new URL(request.url).origin),
    )
    .first<Parameters<typeof memberOf>[0]>();
  return row ? memberOf(row) : "refused";
}

/** An address a code may be sent to: https, or this machine's own (a host
 *  that runs on the person's computer). */
function redirectProblem(address: unknown): string | null {
  if (typeof address !== "string" || address.length > MOST_ADDRESS)
    return "each redirect URI is text, at most 512 characters";
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return `"${address.slice(0, 80)}" is not an address`;
  }
  if (url.hash) return "a redirect URI has no fragment";
  const local =
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    return "a redirect URI is https, or http on localhost";
  return null;
}

const WORDS = {
  en: {
    title: "Connect to ShapeScript",
    ask: (client: string, handle: string) =>
      `Let ${client} share 3D models on ShapeScript as ${handle}?`,
    what: "It will be able to publish the models you ask it to, under your name and under CC BY 4.0, and to replace a model you already shared here with a newer one (the older is not kept). It cannot read anything else of yours, and cannot post for you on X.",
    to: "You will be sent back to",
    allow: "Allow",
    deny: "Cancel",
    gone: "This request is no longer waiting: go back to your assistant and connect again.",
    blocked: "This account cannot share models here.",
    someone: "an assistant",
    noHandle: "yourself",
  },
  ja: {
    title: "ShapeScript に接続",
    ask: (client: string, handle: string) =>
      `${client} が ${handle} として ShapeScript に 3D モデルを公開することを許可しますか?`,
    what: "あなたが頼んだモデルを、あなたの名前で、CC BY 4.0 のもとに公開できるようになります。ここで公開済みのモデルを新しいものに置き換えることもできます(古いものは残りません)。それ以外のあなたの情報を読むことも、X に投稿することもできません。",
    to: "許可すると次へ戻ります:",
    allow: "許可する",
    deny: "キャンセル",
    gone: "この接続の依頼はもう待っていません。アシスタントに戻って、もう一度接続してください。",
    blocked: "このアカウントはここでモデルを公開できません。",
    someone: "アシスタント",
    noHandle: "あなた",
  },
};
const wordsOf = (request: Request): (typeof WORDS)["en"] =>
  /^\s*ja\b/i.test(request.headers.get("accept-language") ?? "")
    ? WORDS.ja
    : WORDS.en;

/** A page of this service's own: words only, no script, and shown inside no
 *  other page. */
function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escaped(title)}</title><style>
body{font:16px/1.6 system-ui,sans-serif;background:#16181d;color:#e8ebf0;margin:0;display:grid;place-items:center;min-height:100vh}
main{max-width:26rem;padding:1.5rem}h1{font-size:1.2rem}p{margin:.8rem 0}.to{color:#9aa3b2;font-size:.85rem;word-break:break-all}
form{display:flex;gap:.6rem;margin-top:1.2rem}button{font:inherit;padding:.6rem 1.2rem;border-radius:.5rem;border:1px solid #4a5060;background:none;color:inherit;cursor:pointer}
button[value=yes]{background:#7aa7ff;border-color:#7aa7ff;color:#10141c;font-weight:600}
</style></head><body><main>${body}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      "x-frame-options": "DENY",
      "content-security-policy":
        // (No `form-action`: the form's answer goes on to the host's own
        // address, and a browser holds a form's redirects to that rule too.)
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      // Not "no-referrer": under it the browser sends this page's own form as
      // coming from nowhere (Origin: null), and the answer must be seen to
      // come from here. This tells this site alone where it was.
      "referrer-policy": "same-origin",
    },
  });
}
const sentOn = (to: string): Response =>
  new Response(null, {
    status: 302,
    headers: {
      location: to,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
/** Back to the host, with what it asked for or why not — and who is
 *  answering (RFC 9207). */
function back(
  redirect: string,
  origin: string,
  state: string | null,
  more: Record<string, string>,
): Response {
  const to = new URL(redirect);
  for (const [name, value] of Object.entries(more))
    to.searchParams.set(name, value);
  if (state !== null) to.searchParams.set("state", state);
  to.searchParams.set("iss", origin);
  return sentOn(to.toString());
}

type Client = {
  client_id: string;
  client_name: string | null;
  redirect_uris: string;
};
type Asked = {
  id: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  state: string | null;
  expires_at: number;
};

/**
 * `/.well-known/oauth-protected-resource`,
 * `/.well-known/oauth-authorization-server`, and `/oauth/register`,
 * `/oauth/authorize`, `/oauth/token`. Null for any other address.
 */
export async function oauth(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const known =
    path.startsWith("/.well-known/oauth-") || path.startsWith("/oauth/");
  if (!known) return null;
  if (request.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: {
        ...OPEN,
        "access-control-allow-methods": "GET, POST, OPTIONS",
      },
    });
  const db = env.db;
  if (!db || !signsIn(env))
    return wrong(
      "temporarily_unavailable",
      "signing in is not set up on this site",
      404,
    );
  const origin = url.origin;
  const now = Math.floor(Date.now() / 1000);
  const route = `${request.method} ${path}`;

  // Where the MCP server's metadata is looked for: at its own path first,
  // then at the root.
  if (
    route === "GET /.well-known/oauth-protected-resource" ||
    route === "GET /.well-known/oauth-protected-resource/mcp"
  )
    return said({
      // A host checks that this is the address it is connected to.
      resource: resourceOf(origin),
      authorization_servers: [origin],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ["header"],
      resource_name: "ShapeScript",
    });
  if (route === "GET /.well-known/oauth-authorization-server")
    return said({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [SCOPE],
      authorization_response_iss_parameter_supported: true,
    });

  if (route === "POST /oauth/register") {
    const asked = ((await request.json().catch(() => null)) ?? {}) as {
      redirect_uris?: unknown;
      client_name?: unknown;
    };
    if (
      !Array.isArray(asked.redirect_uris) ||
      asked.redirect_uris.length === 0 ||
      asked.redirect_uris.length > MOST_REDIRECTS
    )
      return wrong(
        "invalid_redirect_uri",
        `"redirect_uris" is a list of one to ${MOST_REDIRECTS} addresses`,
      );
    for (const address of asked.redirect_uris) {
      const problem = redirectProblem(address);
      if (problem) return wrong("invalid_redirect_uri", problem);
    }
    const name =
      typeof asked.client_name === "string"
        ? [...asked.client_name]
            .filter(shows)
            .join("")
            .trim()
            .slice(0, MOST_NAME)
        : "";
    // So many a day, whoever asks.
    if ((await counted(db, "client", "all")) > MOST_CLIENTS_A_DAY)
      return wrong(
        "temporarily_unavailable",
        "too many registrations today: try tomorrow",
        429,
      );
    const id = drawn(24);
    await db
      .prepare(
        "INSERT INTO oauth_clients (client_id, client_name, redirect_uris, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(
        id,
        name || null,
        JSON.stringify(asked.redirect_uris),
        new Date(now * 1000).toISOString(),
      )
      .run();
    return said(
      {
        client_id: id,
        client_id_issued_at: now,
        ...(name ? { client_name: name } : {}),
        redirect_uris: asked.redirect_uris,
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      201,
    );
  }

  const clientOf = (id: string) =>
    db
      .prepare(
        "SELECT client_id, client_name, redirect_uris FROM oauth_clients WHERE client_id = ?",
      )
      .bind(id)
      .first<Client>();

  if (route === "GET /oauth/authorize") {
    const words = wordsOf(request);
    const waiting = url.searchParams.get("request");
    if (waiting === null) {
      // What the host asks. Whatever is wrong with who it is or where it
      // wants the answer is said here, on this page: an answer is never sent
      // to an address that was not registered.
      const q = url.searchParams;
      const client = await clientOf(q.get("client_id") ?? "");
      if (!client)
        return page(
          words.title,
          `<p>This assistant is not registered here (unknown client_id).</p>`,
          400,
        );
      const redirect = q.get("redirect_uri") ?? "";
      if (!(JSON.parse(client.redirect_uris) as string[]).includes(redirect))
        return page(
          words.title,
          `<p>The address to return to is not one this assistant registered (redirect_uri).</p>`,
          400,
        );
      const state = q.get("state");
      const refuse = (error: string, description: string) =>
        back(redirect, origin, state, {
          error,
          error_description: description,
        });
      if (q.get("response_type") !== "code")
        return refuse("unsupported_response_type", "response_type is code");
      const asks = q.get("code_challenge") ?? "";
      if (
        q.get("code_challenge_method") !== "S256" ||
        !/^[A-Za-z0-9_-]{43}$/.test(asks)
      )
        return refuse("invalid_request", "PKCE with S256 is required");
      if (state !== null && state.length > MOST_ADDRESS)
        return refuse("invalid_request", "state is at most 512 characters");
      // (No scope asked is the one there is; another is not given as it.)
      const scopes = (q.get("scope") ?? "").split(/\s+/).filter(Boolean);
      if (scopes.some((one) => one !== SCOPE))
        return refuse("invalid_scope", `the scope here is ${SCOPE}`);
      const resource = q.get("resource");
      if (resource !== null && !isResource(origin, resource))
        return refuse(
          "invalid_target",
          `the resource here is ${resourceOf(origin)}`,
        );
      const id = drawn(32);
      await db
        .prepare("DELETE FROM oauth_requests WHERE expires_at <= ?")
        .bind(now)
        .run();
      await db
        .prepare(
          "INSERT INTO oauth_requests (id, client_id, redirect_uri, code_challenge, state, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(
          id,
          client.client_id,
          redirect,
          asks,
          state,
          now + REQUEST_SECONDS,
        )
        .run();
      return sentOn(`${origin}/oauth/authorize?request=${id}`);
    }
    const asked = await db
      .prepare("SELECT * FROM oauth_requests WHERE id = ? AND expires_at > ?")
      .bind(waiting, now)
      .first<Asked>();
    if (!asked) return page(words.title, `<p>${escaped(words.gone)}</p>`, 400);
    const user = await userOf(request, env);
    // Turned down at X on the way here: the host is told no, once. (Asked
    // again, they would be sent to X again, for as long as this waits.)
    if (!user && url.searchParams.has("declined")) {
      await db
        .prepare("DELETE FROM oauth_requests WHERE id = ?")
        .bind(asked.id)
        .run();
      return back(asked.redirect_uri, origin, asked.state, {
        error: "access_denied",
        error_description: "the person did not sign in",
      });
    }
    // Signing in is the same as on any page, and comes back here.
    if (!user)
      return sentOn(
        `${origin}/api/auth/x/start?next=${encodeURIComponent(`/oauth/authorize?request=${asked.id}`)}`,
      );
    if (user.blocked)
      return page(words.title, `<p>${escaped(words.blocked)}</p>`, 403);
    const client = await clientOf(asked.client_id);
    // The host names itself, so its name is shown as a name it gave: the
    // address the answer goes to is what is sure.
    const name = client?.client_name
      ? `“${client.client_name}”`
      : words.someone;
    return page(
      words.title,
      `<h1>${escaped(words.title)}</h1><p>${escaped(words.ask(name, user.handle ? `@${user.handle}` : words.noHandle))}</p><p>${escaped(words.what)}</p>` +
        `<p class="to">${escaped(words.to)} ${escaped(new URL(asked.redirect_uri).origin)}</p>` +
        // (Who is asked goes with the answer: a yes is theirs alone.)
        `<form method="post" action="/oauth/authorize"><input type="hidden" name="request" value="${escaped(asked.id)}"><input type="hidden" name="as" value="${escaped(user.id)}">` +
        `<button name="answer" value="yes">${escaped(words.allow)}</button><button name="answer" value="no">${escaped(words.deny)}</button></form>`,
    );
  }

  if (route === "POST /oauth/authorize") {
    const words = wordsOf(request);
    // The answer is somebody signed in's, given on this site's own page: a
    // cookie alone, from elsewhere, says nothing.
    if (!fromHere(request))
      return page(words.title, `<p>Not from this site.</p>`, 403);
    const user = await userOf(request, env);
    const form = new URLSearchParams(await request.text());
    if (!user) return page(words.title, `<p>${escaped(words.gone)}</p>`, 401);
    if (user.blocked)
      return page(words.title, `<p>${escaped(words.blocked)}</p>`, 403);
    // The yes is of whoever the page named. Somebody else signed in since
    // (another tab) is shown the question again, as themselves.
    if (form.get("as") !== user.id)
      return sentOn(
        `${origin}/oauth/authorize?request=${encodeURIComponent(form.get("request") ?? "")}`,
      );
    // Answered once.
    const asked = await db
      .prepare(
        "DELETE FROM oauth_requests WHERE id = ? AND expires_at > ? RETURNING *",
      )
      .bind(form.get("request") ?? "", now)
      .first<Asked>();
    if (!asked) return page(words.title, `<p>${escaped(words.gone)}</p>`, 400);
    if (form.get("answer") !== "yes")
      return back(asked.redirect_uri, origin, asked.state, {
        error: "access_denied",
        error_description: "the person said no",
      });
    const code = drawn(48);
    await db
      .prepare("DELETE FROM oauth_codes WHERE expires_at <= ?")
      .bind(now)
      .run();
    await db
      .prepare(
        "INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, resource, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        await hashed(code),
        asked.client_id,
        user.id,
        asked.redirect_uri,
        asked.code_challenge,
        resourceOf(origin),
        now + CODE_SECONDS,
      )
      .run();
    return back(asked.redirect_uri, origin, asked.state, { code });
  }

  if (route === "POST /oauth/token") {
    const kind = request.headers.get("content-type") ?? "";
    const text = await request.text();
    let form: URLSearchParams;
    try {
      form = kind.includes("json")
        ? new URLSearchParams(JSON.parse(text) as Record<string, string>)
        : new URLSearchParams(text);
    } catch {
      return wrong("invalid_request", "the body is a form");
    }
    if (form.get("grant_type") !== "authorization_code")
      return wrong(
        "unsupported_grant_type",
        "grant_type is authorization_code",
      );
    const code = form.get("code") ?? "";
    const verifier = form.get("code_verifier") ?? "";
    if (
      !/^[A-Za-z0-9]{48}$/.test(code) ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)
    )
      return wrong("invalid_grant", "the code or its verifier is not one");
    // A code is good once: it is gone whether or not the rest holds.
    const kept = await db
      .prepare(
        "DELETE FROM oauth_codes WHERE code_hash = ? RETURNING client_id, user_id, redirect_uri, code_challenge, resource, expires_at",
      )
      .bind(await hashed(code))
      .first<{
        client_id: string;
        user_id: string;
        redirect_uri: string;
        code_challenge: string;
        resource: string;
        expires_at: number;
      }>();
    if (
      !kept ||
      kept.resource !== resourceOf(origin) ||
      kept.expires_at <= now ||
      kept.client_id !== form.get("client_id") ||
      kept.redirect_uri !== form.get("redirect_uri") ||
      kept.code_challenge !== (await challengeOf(verifier))
    )
      return wrong(
        "invalid_grant",
        "the code is not known, was used, is past its time, or was not given to this client for this address",
      );
    const resource = form.get("resource");
    if (resource !== null && !isResource(origin, resource))
      return wrong(
        "invalid_target",
        `the resource here is ${resourceOf(origin)}`,
      );
    const token = `sso_${drawn(48)}`;
    await db
      .prepare("DELETE FROM oauth_tokens WHERE expires_at <= ?")
      .bind(now)
      .run();
    await db
      .prepare(
        "INSERT INTO oauth_tokens (token_hash, client_id, user_id, resource, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        await hashed(token),
        kept.client_id,
        kept.user_id,
        kept.resource,
        now + TOKEN_SECONDS,
        new Date(now * 1000).toISOString(),
      )
      .run();
    return said({
      access_token: token,
      token_type: "Bearer",
      expires_in: TOKEN_SECONDS,
      scope: SCOPE,
    });
  }
  return wrong("invalid_request", "no such thing here", 404);
}
