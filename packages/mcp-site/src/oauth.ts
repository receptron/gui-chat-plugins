// An assistant signed in for somebody. The MCP server at /mcp is a protected
// resource in OAuth's words, and this site is its own authorization server:
// an assistant's host finds both here (RFC 9728, RFC 8414), registers itself
// (RFC 7591), sends the person to /oauth/authorize — who signs in with X as
// on any page and says yes — and trades the code it gets for a token
// (authorization code with PKCE, S256 alone; a host holds no secret). The
// token says who shares a model, and nothing else: it is no cookie, and no
// page's way in.
//
// As MulmoGames does it (its share/oauth.ts), which this follows. What the
// site is called, its one scope and what its asking says come from `Site`.
import { challengeOf, memberOf, userOf, type Member } from "./auth";
import {
  counted,
  drawn,
  escaped,
  fromHere,
  hashed,
  shows,
  signsIn,
  type Consent,
  type Site,
  type SiteEnv,
} from "./base";

const REQUEST_SECONDS = 600;
const CODE_SECONDS = 300;
export const TOKEN_SECONDS = 30 * 86_400;
/** A token is told apart from anything else, and from another site's, by
 *  how it begins: the site's letters and an "o". */
const startOf = (site: Site): string => `${site.key}o_`;
const isToken = (site: Site, sent: string): boolean =>
  sent.startsWith(startOf(site)) &&
  /^[A-Za-z0-9]{48}$/.test(sent.slice(startOf(site).length));
/** Six: Gemini registers six callbacks at once (three hosts, two paths). */
const MOST_REDIRECTS = 6;
const MOST_ADDRESS = 512;
/** Gemini on the web sends a state of over 1 KiB. */
const MOST_STATE = 4096;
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

/** What an MCP server is called as a resource: the address it is reached
 *  at, as the request to it has it. A site may have several, and a token is
 *  for one. */
export const resourceOf = (request: Request): string => {
  const { origin, pathname } = new URL(request.url);
  return `${origin}${pathname.replace(/\/+$/, "")}`;
};
/** The site's MCP servers as resources, where the site is reached at
 *  `origin`. */
const resourcesOf = (origin: string, site: Site): string[] =>
  site.servers.map((server) => `${origin}${server.path}`);
/** The server a host means that names none: the only one, or the one the
 *  site says (`Server.unnamed`). */
const unnamedOf = (site: Site): Site["servers"][number] | undefined =>
  site.servers.length === 1
    ? site.servers[0]
    : site.servers.find((server) => server.unnamed);
/** The one of the site's resources a host asks for, or null for none of
 *  them. A host that names none (or the site itself) means the only one,
 *  where there is only one. */
const resourceIn = (
  origin: string,
  site: Site,
  asked: string | null,
): string | null => {
  const all = resourcesOf(origin, site);
  const named = asked?.replace(/\/+$/, "");
  if (named === undefined || named === origin) {
    const meant = unnamedOf(site);
    return meant ? `${origin}${meant.path}` : null;
  }
  return all.includes(named) ? named : null;
};
const resourcesSaid = (origin: string, site: Site): string =>
  `the resource here is ${resourcesOf(origin, site).join(" or ")}`;
/** What a host is told when it must sign somebody in (RFC 6750;
 *  `resource_metadata` is RFC 9728's). `resource` is the MCP server asked
 *  (`resourceOf`). */
export const challenge = (
  resource: string,
  site: Site,
  error?: string,
  description?: string,
): string => {
  const { origin, pathname } = new URL(resource);
  return `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${pathname}", scope="${site.scope}"${error ? `, error="${error}"` : ""}${description ? `, error_description="${description}"` : ""}`;
};

/**
 * Who a call to the MCP server is from: somebody, nobody (no token was sent),
 * or `"refused"` — a token that is not one of ours, or is past its time,
 * which a host must be told so that it gets another.
 */
export async function bearer(
  request: Request,
  env: SiteEnv,
  site: Site,
): Promise<Member | null | "refused"> {
  const sent = /^Bearer\s+(.+)$/i
    .exec(request.headers.get("authorization") ?? "")?.[1]
    ?.trim();
  const db = env.db;
  // (A site that signs nobody in reads no token: whatever a host sends there
  // is not for it.)
  if (!sent || !db || !signsIn(env)) return null;
  if (!isToken(site, sent)) return "refused";
  const row = await db
    .prepare(
      `SELECT u.id, u.handle, u.display_name, u.avatar_url, u.blocked
       FROM oauth_tokens t JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ? AND t.expires_at > ? AND t.resource = ?`,
    )
    // (For this MCP server: a token got for another of the site's, or at
    // another address the site is reached at, is not one of this one's.)
    .bind(
      await hashed(sent),
      Math.floor(Date.now() / 1000),
      resourceOf(request),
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

/** The words of the asking that are the same at every site. */
const WORDS = {
  en: {
    title: (name: string) => `Connect to ${name}`,
    to: "You will be sent back to",
    allow: "Allow",
    deny: "Cancel",
    gone: "This request is no longer waiting: go back to your assistant and connect again.",
    someone: "an assistant",
    noHandle: "yourself",
  },
  ja: {
    title: (name: string) => `${name} に接続`,
    to: "許可すると次へ戻ります:",
    allow: "許可する",
    deny: "キャンセル",
    gone: "この接続の依頼はもう待っていません。アシスタントに戻って、もう一度接続してください。",
    someone: "アシスタント",
    noHandle: "あなた",
  },
};
type Words = Omit<(typeof WORDS)["en"], "title"> & Consent & { title: string };
/** The page's words: in Japanese for a browser that asks for it, where the
 *  site wrote its own part in Japanese; in English otherwise. */
const wordsOf = (request: Request, site: Site): Words => {
  const ja =
    /^\s*ja\b/i.test(request.headers.get("accept-language") ?? "") &&
    site.consent.ja;
  const shared = ja ? WORDS.ja : WORDS.en;
  return {
    ...shared,
    ...(ja || site.consent.en),
    title: shared.title(site.name),
  };
};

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
  resource: string;
  expires_at: number;
};

/**
 * `/.well-known/oauth-protected-resource`,
 * `/.well-known/oauth-authorization-server`, and `/oauth/register`,
 * `/oauth/authorize`, `/oauth/token`. Null for any other address.
 */
export async function oauth(
  request: Request,
  env: SiteEnv,
  site: Site,
): Promise<Response | null> {
  const SCOPE = site.scope;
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

  // Where an MCP server's metadata is looked for: at its own path, and — a
  // site with one server — at the root.
  const WELL_KNOWN = "/.well-known/oauth-protected-resource";
  if (
    request.method === "GET" &&
    (path === WELL_KNOWN || path.startsWith(`${WELL_KNOWN}/`))
  ) {
    const rest = path.slice(WELL_KNOWN.length).replace(/\/+$/, "");
    const server =
      rest === ""
        ? unnamedOf(site)
        : site.servers.find((one) => one.path === rest);
    if (!server) return null;
    return said({
      // A host checks that this is the address it is connected to.
      resource: `${origin}${server.path}`,
      authorization_servers: [origin],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ["header"],
      resource_name: server.name,
    });
  }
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
    const words = wordsOf(request, site);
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
      if (state !== null && state.length > MOST_STATE)
        return refuse(
          "invalid_request",
          `state is at most ${MOST_STATE} characters`,
        );
      // (No scope asked is the one there is; another is not given as it.)
      const scopes = (q.get("scope") ?? "").split(/\s+/).filter(Boolean);
      if (
        scopes.some((one) => one !== SCOPE && !site.formerScopes?.includes(one))
      )
        return refuse("invalid_scope", `the scope here is ${SCOPE}`);
      // Which of the site's MCP servers the token will be for: kept with
      // the request, so that what is allowed is what was asked.
      const resource = resourceIn(origin, site, q.get("resource"));
      if (resource === null)
        return refuse("invalid_target", resourcesSaid(origin, site));
      const id = drawn(32);
      await db
        .prepare("DELETE FROM oauth_requests WHERE expires_at <= ?")
        .bind(now)
        .run();
      await db
        .prepare(
          "INSERT INTO oauth_requests (id, client_id, redirect_uri, code_challenge, state, resource, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          id,
          client.client_id,
          redirect,
          asks,
          state,
          resource,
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
    const user = await userOf(request, env, site);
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
    const words = wordsOf(request, site);
    // The answer is somebody signed in's, given on this site's own page: a
    // cookie alone, from elsewhere, says nothing.
    if (!fromHere(request))
      return page(words.title, `<p>Not from this site.</p>`, 403);
    const user = await userOf(request, env, site);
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
        asked.resource,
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
      !resourcesOf(origin, site).includes(kept.resource) ||
      kept.expires_at <= now ||
      kept.client_id !== form.get("client_id") ||
      kept.redirect_uri !== form.get("redirect_uri") ||
      kept.code_challenge !== (await challengeOf(verifier))
    )
      return wrong(
        "invalid_grant",
        "the code is not known, was used, is past its time, or was not given to this client for this address",
      );
    // (Named again here, it is the one the code was asked for.)
    const resource = form.get("resource");
    if (
      resource !== null &&
      resource.replace(/\/+$/, "") !== kept.resource &&
      !(
        resource.replace(/\/+$/, "") === origin &&
        resourceIn(origin, site, null) === kept.resource
      )
    )
      return wrong("invalid_target", `the code is for ${kept.resource}`);
    const token = `${startOf(site)}${drawn(48)}`;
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
