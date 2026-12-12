// What the site around the MCP server stands on (sharing a model: signing in
// with X, the assistants signed in for somebody, the models they shared): the
// database as it is asked, what a deployment gives, and the few things every
// part uses. No Cloudflare in it: a D1 database fits `Database` as it is, and
// the tests give SQLite.

/** One question to the database, as D1 asks it. */
export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
/** The database: Cloudflare's D1, or anything that answers as it does. */
export interface Database {
  prepare(sql: string): Statement;
}

/** What a deployment gives the server and the site around it. */
export interface Env {
  /** The view's page (this package's `view.html`), read however the
   *  deployment keeps files. A shared model's own page is this page too. */
  view: () => Promise<string>;
  /** Origins the view may load from and call, for a deployment whose view is
   *  not the one self-contained file. The shipped view needs none. */
  viewDomains?: readonly string[];
  /** The origins a browser page may call the MCP server from. A request that
   *  names another `Origin` is refused (403); one that names none — an
   *  assistant's host calling from its own servers — is always taken. Left
   *  out, any page may call. */
  allowedOrigins?: readonly string[];
  /** Where sharing is kept (migrations/). Without it nothing is shared: the
   *  server shows models and keeps nothing, as before. */
  db?: Database;
  /** The X app people sign in through. Without it, and `db`, nobody signs
   *  in and nothing new is shared; what was shared is still shown. */
  xClientId?: string;
  /** Its secret, for an app registered as a web app. */
  xClientSecret?: string;
  /** Whoever sends this (as a bearer token) to /api/admin/ runs the site:
   *  they read reports, take a model down and set an account aside. */
  adminToken?: string;
  /** How X is asked, in place of `fetch`: for a test, and for trying it. */
  outside?: typeof fetch;
  /** Where somebody is sent to sign in, in place of X's own page: likewise. */
  xAuthorize?: string;
}

/** Whether people sign in here: where they can, a model can be shared. */
export const signsIn = (env: Env): boolean => Boolean(env.db && env.xClientId);

const LETTERS =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** Letters drawn from the machine's own randomness: an address, or a token,
 *  that cannot be guessed. */
export function drawn(length: number): string {
  let text = "";
  while (text.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const byte of bytes) {
      // (Past 247 a byte would favour the first letters: left out.)
      if (byte >= 248 || text.length === length) continue;
      text += LETTERS[byte % 62];
    }
  }
  return text;
}

/** The SHA-256 of a text, as hex: what is kept of a token. */
export async function hashed(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });

export const refused = (
  status: number,
  error: string,
  more: Record<string, unknown> = {},
): Response => json({ error, ...more }, status);

/** A text as it may stand in a page. */
export const escaped = (text: string): string =>
  text.replace(/[&<>"']/g, (one) => `&#${one.charCodeAt(0)};`);

/** Whether a character is one to show: none that is a control, hides, or
 *  turns the line about. */
export const shows = (one: string): boolean => {
  const code = one.codePointAt(0) ?? 0;
  return !(
    code < 0x20 ||
    code === 0x7f ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
};

/** Whether a request was made by a page of this site. A cookie goes with a
 *  request from any page; this does not. */
export const fromHere = (request: Request): boolean =>
  request.headers.get("origin") === new URL(request.url).origin;

/**
 * Counts one more of something done today, and says how many that makes:
 * what there is a most of in a day (a model shared, a report sent, a host
 * registered) asks here first. Counted and read at once, so two at the same
 * moment are two.
 */
export async function counted(
  db: Database,
  what: string,
  who: string,
  now = Date.now(),
): Promise<number> {
  const day = new Date(now).toISOString().slice(0, 10);
  await db.prepare("DELETE FROM counts WHERE day < ?").bind(day).run();
  const row = await db
    .prepare(
      `INSERT INTO counts (key, day, n) VALUES (?, ?, 1)
       ON CONFLICT (key) DO UPDATE SET n = n + 1 RETURNING n`,
    )
    .bind(`${what}:${day}:${who}`, day)
    .first<{ n: number }>();
  return row?.n ?? 1;
}

/** How many of something were done today, with nothing counted. */
export async function countOf(
  db: Database,
  what: string,
  who: string,
  now = Date.now(),
): Promise<number> {
  const day = new Date(now).toISOString().slice(0, 10);
  const row = await db
    .prepare("SELECT n FROM counts WHERE key = ?")
    .bind(`${what}:${day}:${who}`)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Who a request is from, for a count: never the address itself. */
export const callerOf = async (request: Request): Promise<string> =>
  (
    await hashed(
      `${request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for") ?? "local"}`,
    )
  ).slice(0, 24);
