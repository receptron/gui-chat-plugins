// Signing in with X: the authorization-code flow with PKCE, as a function
// from a Request and a database. X is asked one thing — who this is — and its
// token is dropped as soon as it has answered: nothing is ever read or
// written there on anybody's behalf. What a browser holds afterwards is a
// cookie of this site's own; only the hash of its token is kept.
//
// As MulmoGames signs people in (its share/auth.ts), which this follows.
// Nothing here knows what the site is of: its cookies' names come from `Site`.
import {
  drawn,
  fromHere,
  hashed,
  json,
  refused,
  signsIn,
  type Database,
  type Site,
  type SiteEnv,
} from "./base";

/** Somebody signed in, as a page may know them. */
export type User = {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
};
/** Somebody signed in, as the service knows them: `blocked` when whoever runs
 *  the site has set them aside. */
export type Member = User & { blocked: boolean };

// `__Host-`: sent only to this host, only over https, for every path. The
// site's own letters are in the name, so two sites on one domain (one under
// a path of the other) keep theirs apart.
const sessionOf = (site: Site): string => `__Host-${site.key}_session`;
const oauthOf = (site: Site): string => `__Host-${site.key}_oauth`;
const DAY = 86_400;
/** A browser stays signed in this long after it was last seen, and is given a
 *  new term once half of it has passed. */
export const SESSION_SECONDS = 30 * DAY;
/** The way to X and back is finished within this, or begun again. */
const OAUTH_SECONDS = 600;

const AUTHORIZE = "https://x.com/i/oauth2/authorize";
const TOKEN = "https://api.x.com/2/oauth2/token";
const ME =
  "https://api.x.com/2/users/me?user.fields=profile_image_url,created_at";
// Who the account is, and nothing else. X gives `/2/users/me` only to a token
// with both.
const SCOPE = "tweet.read users.read";

const cookieOf = (request: Request, name: string): string | undefined => {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name)
      return part.slice(at + 1).trim();
  }
  return undefined;
};
// `__Host-`: sent only to this host, only over https, for every path. Never
// readable by a page's script.
const cookie = (name: string, value: string, seconds: number): string =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;

/**
 * Where to go after signing in: a path of this site, or the front page. Never
 * another site — and written as an address is on the wire, since it goes out
 * in a header.
 */
export function nextOf(asked: string | null): string {
  if (
    !asked ||
    asked.length > 512 ||
    !/^\/(?![/\\])/.test(asked) ||
    // eslint-disable-next-line no-control-regex -- a control character is exactly what is being turned away
    /[\\\u0000- \u007f]/.test(asked)
  )
    return "/";
  try {
    const to = new URL(asked, "https://here.invalid");
    return to.origin === "https://here.invalid"
      ? `${to.pathname}${to.search}${to.hash}`
      : "/";
  } catch {
    return "/";
  }
}

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export const challengeOf = async (verifier: string): Promise<string> =>
  base64url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );

const redirect = (to: string, cookies: string[] = []): Response => {
  const headers = new Headers({ location: to, "cache-control": "no-store" });
  for (const one of cookies) headers.append("set-cookie", one);
  return new Response(null, { status: 302, headers });
};

/**
 * A handle as it may be shown and written in an address: null for the
 * stand-in ("!…") of somebody whose X handle went to another account and who
 * has not signed in since — it is no handle, and it holds their id.
 */
export const shownHandle = (
  handle: string | null | undefined,
): string | null => (handle && !handle.startsWith("!") ? handle : null);

type Row = {
  id: string;
  handle: string;
  display_name: string;
  avatar_url: string | null;
  blocked: number;
};
/** A row of `users` as the service knows somebody. */
export const memberOf = (row: Row): Member => ({
  id: row.id,
  handle: shownHandle(row.handle) ?? "",
  displayName: row.display_name,
  avatarUrl: row.avatar_url,
  blocked: row.blocked !== 0,
});

/** Who a request is from, by its cookie, with when their term ends. */
async function signedIn(
  request: Request,
  db: Database | undefined,
  site: Site,
  now: number,
): Promise<{ user: Member; token: string; expires: number } | null> {
  const token = cookieOf(request, sessionOf(site));
  if (!db || !token || !/^[A-Za-z0-9]{40}$/.test(token)) return null;
  const row = await db
    .prepare(
      `SELECT u.id, u.handle, u.display_name, u.avatar_url, u.blocked, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .bind(await hashed(token), now)
    .first<Row & { expires_at: number }>();
  return row ? { user: memberOf(row), token, expires: row.expires_at } : null;
}

/** Who a request is from, for the rest of the site: null for anybody not
 *  signed in. */
export const userOf = async (
  request: Request,
  env: SiteEnv,
  site: Site,
): Promise<Member | null> =>
  (await signedIn(request, env.db, site, Math.floor(Date.now() / 1000)))
    ?.user ?? null;

/** What X says of an account, when it is what it should be. */
type Account = {
  sub: string;
  handle: string;
  name: string;
  avatar: string | null;
  created: string | null;
};
function accountOf(body: unknown): Account | null {
  const data = (body as { data?: Record<string, unknown> } | null)?.data;
  if (!data || typeof data.id !== "string" || !/^\d{1,32}$/.test(data.id))
    return null;
  if (
    typeof data.username !== "string" ||
    !/^[A-Za-z0-9_]{1,15}$/.test(data.username)
  )
    return null;
  const name =
    typeof data.name === "string" ? data.name.trim().slice(0, 50) : "";
  // A picture is taken only from where X keeps pictures.
  const avatar =
    typeof data.profile_image_url === "string" &&
    /^https:\/\/pbs\.twimg\.com\/[\w\-./%]+$/.test(data.profile_image_url)
      ? data.profile_image_url
      : null;
  const created =
    typeof data.created_at === "string" &&
    !Number.isNaN(Date.parse(data.created_at))
      ? data.created_at
      : null;
  return {
    sub: data.id,
    handle: data.username,
    name: name || data.username,
    avatar,
    created,
  };
}

/**
 * The user an X account is: made on their first sign-in, and brought up to
 * date (the handle too) on every other. Two browsers may sign the same new
 * account in at one moment, and there is no holding the database between
 * statements, so the order is what makes it safe: a user is made under a
 * handle nobody can have, the account is claimed for it only if nobody
 * claimed it meanwhile, and whoever holds the claim is the user — a user made
 * in vain is taken away again. Only then is the handle given.
 */
async function userFor(
  db: Database,
  account: Account,
  at: string,
): Promise<string> {
  const lower = account.handle.toLowerCase();
  const claimed = () =>
    db
      .prepare(
        "SELECT user_id FROM identities WHERE provider = 'x' AND provider_sub = ?",
      )
      .bind(account.sub)
      .first<{ user_id: string }>();
  let id = (await claimed())?.user_id;
  if (id === undefined) {
    const made = drawn(16);
    await db
      .prepare(
        "INSERT INTO users (id, handle, handle_lower, display_name, avatar_url, created_at, updated_at) VALUES (?, '!' || ?, '!' || ?, ?, ?, ?, ?)",
      )
      .bind(made, made, made, account.name, account.avatar, at, at)
      .run();
    await db
      .prepare(
        `INSERT INTO identities (provider, provider_sub, provider_created_at, user_id, created_at) VALUES ('x', ?, ?, ?, ?)
         ON CONFLICT (provider, provider_sub) DO NOTHING`,
      )
      .bind(account.sub, account.created, made, at)
      .run();
    id = (await claimed())?.user_id ?? made;
    if (id !== made)
      await db.prepare("DELETE FROM users WHERE id = ?").bind(made).run();
  }
  // X says whose a handle is now. Somebody who had it and gave it up keeps
  // everything of theirs, under a handle that is no X handle, until they sign
  // in again and are given their present one.
  await db
    .prepare(
      "UPDATE users SET handle = '!' || id, handle_lower = '!' || id, updated_at = ? WHERE handle_lower = ? AND id <> ?",
    )
    .bind(at, lower, id)
    .run();
  await db
    .prepare(
      "UPDATE users SET handle = ?, handle_lower = ?, display_name = ?, avatar_url = ?, updated_at = ? WHERE id = ?",
    )
    .bind(account.handle, lower, account.name, account.avatar, at, id)
    .run();
  return id;
}

/** Everything under /api/auth/. `parts` is the path after it. */
export async function auth(
  request: Request,
  env: SiteEnv,
  site: Site,
  parts: string[],
): Promise<Response> {
  const SESSION = sessionOf(site);
  const OAUTH = oauthOf(site);
  const db = env.db;
  const url = new URL(request.url);
  const now = Math.floor(Date.now() / 1000);
  const route = `${request.method} ${parts.join("/")}`;

  // Whether anybody is signed in is asked by every page, on a site that has
  // signing in and on one that has not.
  if (route === "GET me") {
    const here = await signedIn(request, db, site, now);
    // A page is told who it is; whether they were set aside is the service's
    // to know.
    const user: User | null = here
      ? {
          id: here.user.id,
          handle: here.user.handle,
          displayName: here.user.displayName,
          avatarUrl: here.user.avatarUrl,
        }
      : null;
    const answer = json({ user, signIn: signsIn(env) });
    if (db && here && here.expires - now < SESSION_SECONDS / 2) {
      await db
        .prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?")
        .bind(now + SESSION_SECONDS, await hashed(here.token))
        .run();
      answer.headers.append(
        "set-cookie",
        cookie(SESSION, here.token, SESSION_SECONDS),
      );
    }
    return answer;
  }
  if (route === "POST logout") {
    // A cookie goes with a request from any page: this one must come from a
    // page of this site.
    if (!fromHere(request)) return refused(403, "not from this site");
    const token = cookieOf(request, SESSION);
    if (db && token)
      await db
        .prepare("DELETE FROM sessions WHERE token_hash = ?")
        .bind(await hashed(token))
        .run();
    const answer = json({ ok: true });
    answer.headers.append("set-cookie", cookie(SESSION, "", 0));
    return answer;
  }

  if (!db || !env.xClientId)
    return refused(503, "signing in is not set up on this site yet");
  const callback = `${url.origin}/api/auth/x/callback`;

  if (route === "GET x/start") {
    const state = drawn(32);
    const verifier = drawn(64);
    const kept = encodeURIComponent(
      JSON.stringify({
        state,
        verifier,
        next: nextOf(url.searchParams.get("next")),
      }),
    );
    const asked = new URLSearchParams({
      response_type: "code",
      client_id: env.xClientId,
      redirect_uri: callback,
      scope: SCOPE,
      state,
      code_challenge: await challengeOf(verifier),
      code_challenge_method: "S256",
    });
    // URLSearchParams writes a space as "+"; X's examples write scopes apart
    // with %20.
    return redirect(
      `${env.xAuthorize ?? AUTHORIZE}?${asked.toString().replace(/\+/g, "%20")}`,
      [cookie(OAUTH, kept, OAUTH_SECONDS)],
    );
  }

  if (route === "GET x/callback") {
    const done = cookie(OAUTH, "", 0);
    let kept: { state?: unknown; verifier?: unknown; next?: unknown } = {};
    try {
      kept = JSON.parse(
        decodeURIComponent(cookieOf(request, OAUTH) ?? ""),
      ) as typeof kept;
    } catch {
      // No cookie, or not ours: nothing was begun from this browser.
    }
    const next = nextOf(typeof kept.next === "string" ? kept.next : null);
    // Turned down at X, or come back to by itself: back where they were.
    const code = url.searchParams.get("code");
    if (url.searchParams.has("error") || !code)
      return redirect(
        // (An assistant's host that waits for an answer is given one:
        // src/site/oauth.ts.)
        next.startsWith("/oauth/authorize?request=")
          ? `${next}&declined=1`
          : next,
        [done],
      );
    const state = url.searchParams.get("state");
    if (
      typeof kept.state !== "string" ||
      typeof kept.verifier !== "string" ||
      !state ||
      state !== kept.state
    ) {
      const answer = refused(
        400,
        "this sign-in was not begun from this browser: try again",
      );
      answer.headers.append("set-cookie", done);
      return answer;
    }
    // X is asked with a limit of time, and X not answering is X not
    // confirming: no error of ours, and the cookie of the sign-in that was
    // begun goes all the same.
    const asked = env.outside ?? fetch;
    const outside = (
      address: string,
      init: RequestInit,
    ): Promise<Response | null> =>
      asked(address, { ...init, signal: AbortSignal.timeout(8000) }).catch(
        () => null,
      );
    const failed = (): Response => {
      const answer = refused(502, "X did not confirm the sign-in: try again");
      answer.headers.append("set-cookie", done);
      return answer;
    };
    const secret = env.xClientSecret;
    const exchange = await outside(TOKEN, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        // An app registered as a web app has a secret and says who it is in
        // the header; one without says so in the body.
        ...(secret
          ? { authorization: `Basic ${btoa(`${env.xClientId}:${secret}`)}` }
          : {}),
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: callback,
        code_verifier: kept.verifier,
        ...(secret ? {} : { client_id: env.xClientId }),
      }).toString(),
    });
    if (!exchange?.ok) return failed();
    const token = (
      (await exchange.json().catch(() => null)) as {
        access_token?: unknown;
      } | null
    )?.access_token;
    if (typeof token !== "string" || !token) return failed();
    // The one thing X's token is used for. It is kept nowhere.
    const me = await outside(ME, {
      headers: { authorization: `Bearer ${token}` },
    });
    const account = me?.ok
      ? accountOf(await me.json().catch(() => null))
      : null;
    if (!account) return failed();

    const at = new Date(now * 1000).toISOString();
    const user = await userFor(db, account, at);
    const session = drawn(40);
    await db
      .prepare("DELETE FROM sessions WHERE expires_at <= ?")
      .bind(now)
      .run();
    await db
      .prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(await hashed(session), user, now + SESSION_SECONDS, at)
      .run();
    return redirect(next, [done, cookie(SESSION, session, SESSION_SECONDS)]);
  }
  return refused(404, "no such thing here");
}
