// What a site around an MCP server stands on (signing in with X, the
// assistants signed in for somebody, what they then keep there): the database
// as it is asked, what a deployment gives, what a site says of itself, and
// the few things every part uses. No Cloudflare in it: a D1 database fits `Database` as it is, and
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
  /** Execute as one transaction, rolling back all statements on failure. */
  batch?(statements: Statement[]): Promise<{ results: unknown[] }[]>;
}

/** What a deployment gives a site that signs people in. */
export interface SiteEnv {
  /** Where everything is kept (schema.sql, and the site's own tables).
   *  Without it nobody signs in and nothing is kept. A database is one
   *  site's: a session, a code and a token in it are good for whichever
   *  `Site` reads it, so two sites never share one. */
  db?: Database;
  /** The X app people sign in through. Without it, and `db`, nobody signs
   *  in. The app only says who somebody is, so one app serves several sites:
   *  each adds its own callback address, `<origin>/api/auth/x/callback`. */
  xClientId?: string;
  /** Its secret, for an app registered as a web app. */
  xClientSecret?: string;
  /** Whoever sends this (as a bearer token) runs the site: `keeper`. */
  adminToken?: string;
  /** How X is asked, in place of `fetch`: for a test, and for trying it. */
  outside?: typeof fetch;
  /** Where somebody is sent to sign in, in place of X's own page: likewise. */
  xAuthorize?: string;
}

/** What a site says of itself, where the parts here must name it: the same
 *  code signs people in to a site of 3D models and to one of jingles. */
export interface Site {
  /** What it is called: on the page that asks, and to a host. */
  name: string;
  /** What an assistant signed in may do there, as OAuth names it
   *  ("shapes:share"). There is one. */
  scope: string;
  /** What the scope was called before, where it was renamed: a host that
   *  still asks for one of these is given the scope there is. */
  formerScopes?: readonly string[];
  /** A few letters in the names of this site's cookies and at the start of
   *  its tokens: "ss" makes the cookie `__Host-ss_session` and tokens that
   *  begin `sso_`. They keep a cookie from being taken for another site's on
   *  the same host, and say whose a token found somewhere is. They are no
   *  wall between two sites: that is each having its own database. Changed,
   *  everybody is signed out. */
  key: string;
  /** What the page says that asks whether an assistant may act for
   *  somebody. English always; another language where it is written. */
  consent: { en: Consent; ja?: Consent };
  /** The site's MCP servers: one for each kind of thing made there, as a
   *  rule. A token is for one of them. */
  servers: readonly Server[];
  /** The kinds of thing people share here. One page of a maker's shows all
   *  of them. */
  kinds: readonly Kind[];
  /** What the front page says the site is, in a sentence. */
  about: string;
  /** Where the site's own source is, for the front page. */
  source?: string;
  /** The site's other pages to be found from the front page and a maker's:
   *  each at a path on the site ("/library"), which the site's own worker
   *  answers, with a few words for its link. */
  tools?: readonly { path: `/${string}`; label: string }[];
  /** The address what is shared is shown at ("https://share.example"),
   *  where the site is reached at more than one: a page asked at another is
   *  sent on to this one, and an address a tool gives is at this one.
   *  Signing in and the MCP servers answer wherever they are reached. Left
   *  out, everything is where it was asked. */
  origin?: string;
}
/** One of a site's MCP servers. */
export interface Server {
  /** Its path on the site: "/mcp/shapescript". */
  path: string;
  /** What it is called, to a host and on the front page. */
  name: string;
  /** The server a host means that names none: the one the site had when it
   *  had one, kept for the hosts that found it so. At most one. */
  unnamed?: boolean;
  /** What is made with it, in a sentence, for the front page. Left out, it
   *  is not on the front page: an address kept for the hosts that have it. */
  about?: string;
}
/** A kind of thing people share: a 3D model, a jingle. What is kept of one
 *  is a title, a text (its source) and a picture; what the text means, and
 *  how it is shown, is the kind's own. */
export interface Kind {
  /** As it is kept in the database: "shape". Never changed. */
  key: string;
  /** In words: "3D model", "3D models". */
  one: string;
  many: string;
  /** What it is made with, as its page's site name: "ShapeScript". */
  madeWith: string;
  /** What one's page says of itself where its address is posted, before
   *  "shared under …": "A 3D model to turn, read and download". */
  describes: string;
  /** The page one is shown in: a whole HTML document, into whose head the
   *  tags for where its address is posted are put, and the work itself as
   *  JSON in `<script type="application/json" id="shared">` for the page's
   *  own script to show. */
  page: () => Promise<string>;
  /** Resolve public dependencies when opening a work. Return undefined to
   *  use the stored script, or null if the work is no longer available.
   *  Anything more it answers (where the work's public files are) is given
   *  to the page beside the work, under names the work's own fields keep. */
  pageData?: (
    db: Database,
    work: { script: string; source?: string; assetKey?: string },
    origin: string,
  ) => Promise<
    | { script: string; stream?: unknown; [more: string]: unknown }
    | undefined
    | null
  >;
  /** The page's Content-Security-Policy. */
  csp: string;
}
/** The words of the asking that are the site's own. */
export interface Consent {
  /** The question: may this assistant do it as this account? */
  ask(client: string, handle: string): string;
  /** What a yes lets the assistant do, and what it does not: said whole. */
  what: string;
  /** Said to an account that was set aside. */
  blocked: string;
}

/** Whether people sign in here. */
export const signsIn = (env: SiteEnv): boolean =>
  Boolean(env.db && env.xClientId);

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

/** Whether a request is from whoever runs the site: it carries their token
 *  (`SiteEnv.adminToken`, of 24 characters or more) as a bearer token. */
export async function keeper(request: Request, env: SiteEnv): Promise<boolean> {
  const sent = /^Bearer\s+(.+)$/i
    .exec(request.headers.get("authorization") ?? "")?.[1]
    ?.trim();
  if (!sent || !env.adminToken || env.adminToken.length < 24) return false;
  // (Compared as hashes: how long the comparing takes says nothing of either.)
  return (await hashed(sent)) === (await hashed(env.adminToken));
}
