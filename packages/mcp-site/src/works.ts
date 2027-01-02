// What people shared: kept, read, listed on their maker's page, taken down
// by their maker or by whoever runs the site, and reported by anybody. A
// work is of a kind (a 3D model, a jingle: `Site.kinds`), and a maker's page
// shows all of theirs, whatever the kind. Each has one address,
// /<its maker's handle now>/<id>, and is shared under CC BY 4.0: said when it
// is shared and on its page.
import { auth, shownHandle, userOf, type Member } from "./auth";
import { oauth } from "./oauth";
import {
  callerOf,
  counted,
  countOf,
  drawn,
  escaped,
  fromHere,
  hashed,
  json,
  keeper,
  refused,
  shows,
  signsIn,
  type Database,
  type Kind,
  type Site,
  type SiteEnv,
} from "./base";

export const LICENSE = "CC BY 4.0";
export const LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";

/** A title is at most this long. */
export const MOST_TITLE = 100;
/** One account shares or updates at most this many works in a day. */
export const MOST_SHARES_A_DAY = 40;
/** One account keeps at most this many works, of every kind together. */
export const MOST_WORKS = 500;
/** Reports from one address in a day. */
export const MOST_REPORTS_A_DAY = 20;
const MOST_REASON = 500;
/** A card larger than this is not kept: a row has room for the work and its
 *  picture, and a picture of flat colours is far smaller. */
const MOST_CARD_BYTES = 1_000_000;
const DRAFT_SECONDS = 172_800;

const WORK_ID = /^[A-Za-z0-9]{10}$/;
const DRAFT_ID = /^[A-Za-z0-9]{12}$/;

/** The first parts of a path that are the site's own, and so no maker's
 *  page: a maker whose handle is one of these has an address with "-" in its
 *  place, and no page of their own. */
const OWN = new Set(["api", "oauth", "mcp", "shapes", "dev", "-"]);
const HANDLE = /^[A-Za-z0-9_]{1,15}$/;
/** A handle as it is in an address. */
const inPath = (handle: string | null): string =>
  handle && HANDLE.test(handle) && !OWN.has(handle.toLowerCase())
    ? handle
    : "-";

/** A shared work, as it is read. */
export type Shared = {
  id: string;
  /** `Kind.key`. */
  kind: string;
  title: string;
  assetKey?: string;
  /** Its source, as its kind reads it. */
  script: string;
  source?: string;
  listed: boolean;
  created: string;
  updated: string;
  author: { id: string; handle: string | null; name: string };
};

/** A title as it is kept: what shows, on one line, to a length; `untitled`
 *  for none. */
export const titleOf = (raw: unknown, untitled = "Untitled"): string =>
  (typeof raw === "string"
    ? [...raw]
        .map((one) => (/\s/.test(one) ? " " : one))
        .filter(shows)
        .join("")
        .replace(/ +/g, " ")
        .trim()
        .slice(0, MOST_TITLE)
        .trim()
    : "") || untitled;
const keyOf = (title: string): string => title.normalize("NFKC").toLowerCase();

/** A shared work's path on the site. Its maker's handle is in it as it is
 *  now; "-" stands for a maker with none at the moment. */
export const pathOf = (work: Pick<Shared, "id" | "author">): string =>
  `/${inPath(work.author.handle)}/${work.id}`;

/** A maker's page, as a whole address, for a tool to give; null for a maker
 *  who has none (no handle at the moment, or one that is a word of the
 *  site's own). */
export const makerAddressOf = (
  request: Request,
  site: Site,
  handle: string | null,
): string | null =>
  inPath(handle) === "-"
    ? null
    : `${site.origin ?? new URL(request.url).origin}/${handle}`;

/** A shared work's whole address, for a tool to give: at the address the
 *  site shows what is shared (`Site.origin`), or where the tool was asked. */
export const addressOf = (
  request: Request,
  site: Site,
  work: Pick<Shared, "id" | "author">,
): string => `${site.origin ?? new URL(request.url).origin}${pathOf(work)}`;

/** The id in what somebody gave for a shared work: the id itself, or its
 *  address, as a user pastes it. */
export const idIn = (given: unknown): string | null => {
  // (No address here is long, and what is given may be as long as a request:
  // cut by hand, a piece at a time, with nothing tried again.)
  if (typeof given !== "string" || given.length > 600) return null;
  const whole = (given.trim().split(/[?#]/, 1)[0] ?? "").replace(/\/$/, "");
  const id = whole.slice(whole.lastIndexOf("/") + 1);
  return WORK_ID.test(id) ? id : null;
};

type Row = {
  asset_key: string | null;
  id: string;
  kind: string;
  title: string;
  script: string;
  source: string | null;
  listed: number;
  created_at: string;
  updated_at: string;
  user_id: string;
  handle: string;
  display_name: string;
};
const sharedOf = (row: Row): Shared => ({
  id: row.id,
  ...(row.asset_key ? { assetKey: row.asset_key } : {}),
  kind: row.kind,
  title: row.title,
  script: row.script,
  ...(row.source != null ? { source: row.source } : {}),
  listed: row.listed !== 0,
  created: row.created_at,
  updated: row.updated_at,
  author: {
    id: row.user_id,
    handle: shownHandle(row.handle),
    name: row.display_name,
  },
});

/** A shared work by its id: null for none, for one taken down, and for one
 *  whose maker was set aside. */
export async function workOf(db: Database, id: string): Promise<Shared | null> {
  if (!WORK_ID.test(id)) return null;
  const row = await db
    .prepare(
      `SELECT w.id, w.kind, w.title, w.script, w.source, w.asset_key, w.listed, w.created_at, w.updated_at, w.user_id, u.handle, u.display_name
       FROM works w JOIN users u ON u.id = w.user_id
       WHERE w.id = ? AND w.hidden = 0 AND u.blocked = 0`,
    )
    .bind(id)
    .first<Row>();
  return row ? sharedOf(row) : null;
}

/** Load only on a full page or when opening in the app, never on a listing. */
export async function assetOf(db: Database, work: Shared): Promise<unknown> {
  if (!work.assetKey) return undefined;
  if (work.assetKey.startsWith("permanent/"))
    return { textureKey: work.assetKey };
  // Legacy shared pages stored JSON in D1.
  const { results } = await db
    .prepare(
      "SELECT data FROM work_assets WHERE work_id = ? AND asset_key = ? ORDER BY part",
    )
    .bind(work.id, work.assetKey)
    .all<{ data: string }>();
  if (!results.length)
    throw new Error("The work changed while opening it. Reload.");
  return JSON.parse(results.map((row) => row.data).join(""));
}

/** The works of a kind somebody shared under a title, the newest first: what
 *  one about to be shared may be a newer writing of. */
export async function alike(
  db: Database,
  userId: string,
  kind: Kind,
  title: string,
): Promise<{ id: string; title: string; updated: string }[]> {
  const found = await db
    .prepare(
      `SELECT id, title, updated_at AS updated FROM works
       WHERE user_id = ? AND kind = ? AND title_key = ? AND hidden = 0 ORDER BY updated_at DESC LIMIT 5`,
    )
    .bind(userId, kind.key, keyOf(title))
    .all<{ id: string; title: string; updated: string }>();
  return found.results;
}

/** What keeping a work came to. */
export type Kept =
  | {
      ok: true;
      id: string;
      updated: boolean;
      carded: boolean;
      /** Whether it is on its maker's page: an update leaves that as it was. */
      listed: boolean;
    }
  /** `titled`: not kept because the user already shares one of this title. */
  | { ok: false; error: string; titled?: true };

/**
 * Keeps a work as somebody's: a new one, or — with `update` — in place of one
 * of theirs of the same kind, at the same address. `card` is the picture its
 * address shows where it is posted, when one could be drawn.
 */
export async function keep(
  db: Database,
  user: Member,
  kind: Kind,
  given: {
    title: string;
    script: string;
    card: Uint8Array | null;
    /** External asset reference, written atomically with this version. */
    assetKey?: string;
    part?: string;
    source?: string;
    update?: string;
    /** A new one is kept although the user shares one of the same title. */
    fresh?: boolean;
    /** Server configuration only. SHA-256 of the stable site member ID. */
    dailyShareExemptIdHash?: string | undefined;
  },
): Promise<Kept> {
  if (user.blocked)
    return { ok: false, error: `this account cannot share ${kind.many} here` };
  // Asked before, counted after: what was not kept is not one of the day's.
  const exempt =
    !!given.dailyShareExemptIdHash &&
    given.dailyShareExemptIdHash === (await hashed(user.id));
  if (!exempt && (await countOf(db, "share", user.id)) >= MOST_SHARES_A_DAY)
    return {
      ok: false,
      error: `that is ${MOST_SHARES_A_DAY} works shared or updated today, which is the most in a day: try tomorrow`,
    };
  const at = new Date().toISOString();
  const title = titleOf(given.title, kind.one);
  // Written with the work, in one statement: a work is never kept with the
  // picture of another, and one that was not kept changed no picture.
  const card =
    given.card && given.card.length <= MOST_CARD_BYTES ? given.card : null;
  const id = given.update ?? drawn(10);
  const key = given.assetKey ?? null;
  let listed = true;
  if (given.update !== undefined) {
    const changed = await db
      .prepare(
        `UPDATE works SET title = ?, title_key = ?, script = ?, card = ?, asset_key = ?, part = ?, source = ?, updated_at = ?
         WHERE id = ? AND user_id = ? AND kind = ? AND hidden = 0 RETURNING id, listed`,
      )
      .bind(
        title,
        keyOf(title),
        given.script,
        card,
        key,
        given.part ?? null,
        given.source ?? null,
        at,
        given.update,
        user.id,
        kind.key,
      )
      .first<{ id: string; listed: number }>();
    if (!changed)
      return {
        ok: false,
        error: `there is no ${kind.one} "${given.update}" of this user's to update`,
      };

    listed = changed.listed !== 0;
  } else {
    // Looked at and written at once: of two shared at the same moment, the
    // second is the one too many, or the second of its title.
    const made = await db
      .prepare(
        `INSERT INTO works (id, user_id, kind, title, title_key, script, card, asset_key, part, source, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM works WHERE user_id = ?) < ?
           AND (? = 1 OR NOT EXISTS (SELECT 1 FROM works WHERE user_id = ? AND kind = ? AND title_key = ? AND hidden = 0))
         RETURNING id`,
      )
      .bind(
        id,
        user.id,
        kind.key,
        title,
        keyOf(title),
        given.script,
        card,
        key,
        given.part ?? null,
        given.source ?? null,
        at,
        at,
        user.id,
        MOST_WORKS,
        given.fresh ? 1 : 0,
        user.id,
        kind.key,
        keyOf(title),
      )
      .first<{ id: string }>();
    if (!made) {
      const has = await db
        .prepare("SELECT COUNT(*) AS n FROM works WHERE user_id = ?")
        .bind(user.id)
        .first<{ n: number }>();
      return (has?.n ?? 0) >= MOST_WORKS
        ? {
            ok: false,
            error: `this user already shares ${MOST_WORKS} works, which is the most: one has to be deleted first`,
          }
        : {
            ok: false,
            titled: true,
            error: `the user already shares a ${kind.one} of this title`,
          };
    }
  }
  if (!exempt) await counted(db, "share", user.id);
  return {
    ok: true,
    id,
    updated: given.update !== undefined,
    carded: card !== null,
    listed,
  };
}

/** Takes a work away for good, with what was said of it. */
async function remove(db: Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM works WHERE id = ?").bind(id).run();
  await db.prepare("DELETE FROM reports WHERE work_id = ?").bind(id).run();
}

/**
 * Keeps what a tool showed somebody signed in, and says the id to share it
 * by. The id is made of what is kept, whose it is and the day, so the same
 * thing shown again writes nothing. Undefined when it was not kept: showing
 * never depends on this.
 */
export async function saveDraft(
  db: Database,
  user: Member,
  kind: Kind,
  title: string,
  script: string,
  source?: string,
): Promise<string | undefined> {
  try {
    const now = Math.floor(Date.now() / 1000);
    const day = new Date(now * 1000).toISOString().slice(0, 10);
    // (Each part told from the next, whatever is in it: a title may have a
    // line's end in it as a script has.)
    const digest = await hashed(
      JSON.stringify([
        day,
        user.id,
        kind.key,
        title,
        script,
        ...(source === undefined ? [] : [source]),
      ]),
    );
    // (Twelve letters of the hash, as letters and digits.)
    const id = (digest.match(/../g) ?? [])
      .slice(0, 12)
      .map(
        (pair) =>
          "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[
            parseInt(pair, 16) % 62
          ],
      )
      .join("");
    await tidy(db);
    await db
      .prepare(
        `INSERT INTO drafts (id, user_id, kind, title, script, source, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET expires_at = excluded.expires_at`,
      )
      .bind(
        id,
        user.id,
        kind.key,
        title,
        script,
        source ?? null,
        now + DRAFT_SECONDS,
      )
      .run();
    return id;
  } catch {
    return undefined;
  }
}

/**
 * Takes away what is past its time: drafts, which are somebody's own writing
 * and were said to be kept two days. Asked on every call to a tool and, on a
 * deployment that has a clock of its own (a worker's), once a day whether or
 * not anybody calls.
 */
export async function tidy(db: Database): Promise<void> {
  await db
    .prepare("DELETE FROM drafts WHERE expires_at <= ?")
    .bind(Math.floor(Date.now() / 1000))
    .run();
}

/** A draft of a kind by its id, for whose it is; otherwise why not, in
 *  words. */
export async function loadDraft(
  db: Database,
  user: Member,
  kind: Kind,
  raw: unknown,
): Promise<{ title: string; script: string; source?: string } | string> {
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!DRAFT_ID.test(id))
    return `"${id.slice(0, 40)}" is not a draft id (the 12 characters the present tool answered with)`;
  const kept = await db
    .prepare(
      "SELECT user_id, title, script, source FROM drafts WHERE id = ? AND kind = ? AND expires_at > ?",
    )
    .bind(id, kind.key, Math.floor(Date.now() / 1000))
    .first<{
      user_id: string;
      title: string;
      script: string;
      source: string | null;
    }>();
  if (!kept)
    return `draft "${id}" was not found or is past its two days: pass \`title\` and \`script\` instead`;
  if (kept.user_id !== user.id) return "that draft belongs to another account";
  return {
    title: kept.title,
    script: kept.script,
    ...(kept.source != null ? { source: kept.source } : {}),
  };
}

/** A draft as it is listed: never its script or source. */
export type DraftListed = {
  id: string;
  title: string;
  /** When it is taken away, in seconds since 1970. */
  expires: number;
  /** Whether what was written differs from what is run (`source`). */
  sourced: boolean;
};

/**
 * Somebody's own drafts of a kind that are still kept, the newest first (a
 * draft's time is the one it is kept until: shown again, it is new again),
 * at most `most` of them; with `id`, that one alone. Nothing for an account
 * set aside, and nothing of anybody else's.
 */
export async function listDrafts(
  db: Database,
  user: Member,
  kind: Kind,
  most: number,
  id?: string,
): Promise<DraftListed[]> {
  if (user.blocked || (id !== undefined && !DRAFT_ID.test(id))) return [];
  const limit = Math.max(1, Math.min(100, Math.floor(most) || 1));
  const found = await db
    .prepare(
      `SELECT id, title, expires_at, source IS NOT NULL AS sourced FROM drafts
       WHERE user_id = ? AND kind = ? AND expires_at > ? AND (? = '' OR id = ?)
       ORDER BY expires_at DESC, id LIMIT ?`,
    )
    .bind(
      user.id,
      kind.key,
      Math.floor(Date.now() / 1000),
      id ?? "",
      id ?? "",
      limit,
    )
    .all<{
      id: string;
      title: string;
      expires_at: number;
      sourced: number | null;
    }>();
  return found.results.map((row) => ({
    id: row.id,
    title: row.title,
    expires: row.expires_at,
    sourced: Boolean(row.sourced),
  }));
}

/** Everything under /api/works/ and /api/admin/. `parts` is the path after
 *  /api/. */
export async function api(
  request: Request,
  env: SiteEnv,
  site: Site,
  parts: string[],
): Promise<Response> {
  const db = env.db;
  if (!db) return refused(404, "nothing is shared on this site");
  const method = request.method;
  const body = async (): Promise<Record<string, unknown>> =>
    ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  if (parts[0] === "admin") {
    if (!(await keeper(request, env))) return refused(401, "not for you");
    if (parts[1] === "reports" && parts.length === 2 && method === "GET") {
      const found = await db
        .prepare(
          `SELECT r.id, r.work_id AS work, r.reason, r.created_at AS at, w.kind, w.title, w.hidden, u.handle
           FROM reports r LEFT JOIN works w ON w.id = r.work_id LEFT JOIN users u ON u.id = w.user_id
           ORDER BY r.created_at DESC LIMIT 200`,
        )
        .all();
      return json({ reports: found.results });
    }
    if (parts[1] === "reports" && parts.length === 3 && method === "DELETE") {
      await db.prepare("DELETE FROM reports WHERE id = ?").bind(parts[2]).run();
      return json({ ok: true });
    }
    // A work taken down is hidden, not gone: it can be put back.
    if (parts[1] === "works" && parts.length === 3 && method === "POST") {
      const changed = await db
        .prepare("UPDATE works SET hidden = ? WHERE id = ? RETURNING id")
        .bind((await body()).hidden === false ? 0 : 1, parts[2])
        .first();
      return changed ? json({ ok: true }) : refused(404, "no such work");
    }
    // An account set aside shares nothing more, and nothing of theirs shows.
    if (parts[1] === "users" && parts.length === 3 && method === "POST") {
      const changed = await db
        .prepare(
          "UPDATE users SET blocked = ? WHERE handle_lower = ? RETURNING id",
        )
        .bind(
          (await body()).blocked === false ? 0 : 1,
          String(parts[2]).toLowerCase(),
        )
        .first();
      return changed ? json({ ok: true }) : refused(404, "no such account");
    }
    return refused(404, "no such thing here");
  }

  const id = parts[1] ?? "";
  if (parts[0] !== "works" || !WORK_ID.test(id))
    return refused(404, "no such thing here");
  const work = await workOf(db, id);
  if (!work) return refused(404, "no such work");

  if (parts.length === 2 && method === "GET")
    return json({
      id: work.id,
      kind: work.kind,
      title: work.title,
      script: work.script,
      source: work.source,
      path: pathOf(work),
      author: { handle: work.author.handle, name: work.author.name },
      license: LICENSE,
      created: work.created,
      updated: work.updated,
    });

  if (parts.length === 3 && parts[2] === "report" && method === "POST") {
    if (!fromHere(request)) return refused(403, "not from this site");
    if (
      (await counted(db, "report", await callerOf(request))) >
      MOST_REPORTS_A_DAY
    )
      return refused(429, "that is enough reports for one day: thank you");
    const reason = String((await body()).reason ?? "")
      .trim()
      .slice(0, MOST_REASON);
    if (!reason) return refused(400, "say what is wrong with it");
    await db
      .prepare(
        "INSERT INTO reports (id, work_id, reason, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(drawn(16), work.id, reason, new Date().toISOString())
      .run();
    return json({ ok: true }, 201);
  }

  // What is left is the maker's own to do, signed in, from this site's page.
  if (parts.length !== 2 || (method !== "DELETE" && method !== "POST"))
    return refused(404, "no such thing here");
  if (!fromHere(request)) return refused(403, "not from this site");
  const user = await userOf(request, env, site);
  if (!user) return refused(401, "sign in with X", { signIn: signsIn(env) });
  if (user.id !== work.author.id || user.blocked)
    return refused(403, "this is somebody else's");
  if (method === "DELETE") {
    await remove(db, work.id);
    return json({ ok: true });
  }
  // On their page, or off it: its address opens either way.
  const listed = (await body()).listed;
  if (typeof listed !== "boolean")
    return refused(400, "`listed` is true or false");
  await db
    .prepare("UPDATE works SET listed = ? WHERE id = ?")
    .bind(listed ? 1 : 0, work.id)
    .run();
  return json({ ok: true, listed });
}

const SECURE = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};

/** A page of words and pictures: no script, and shown inside no other page. */
function plain(title: string, body: string, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escaped(title)}</title><style>
:root{color-scheme:light dark;--bg:#f5f6f8;--raised:#fff;--text:#1c2027;--quiet:#5d6675;--line:#d3d8e0;--link:#1d4ed8}
@media (prefers-color-scheme:dark){:root{--bg:#16181d;--raised:#20242b;--text:#e8ebf0;--quiet:#9aa3b2;--line:#343a45;--link:#8ab4ff}}
body{font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--text);margin:0}
main{max-width:60rem;margin:0 auto;padding:1.5rem 1rem 3rem}h1{font-size:1.4rem;margin:0 0 .2rem}h2{font-size:1.05rem;margin:1.4rem 0 .1rem}a{color:var(--link)}
.quiet{color:var(--quiet);font-size:.9rem}code{background:var(--raised);border:1px solid var(--line);border-radius:.3rem;padding:.1rem .35rem;font-size:.9em}
ul.works{list-style:none;padding:0;margin:1.2rem 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:1rem}
ul.works a{display:block;border:1px solid var(--line);border-radius:.6rem;overflow:hidden;background:var(--raised);color:inherit;text-decoration:none}
ul.works img{display:block;width:100%;aspect-ratio:1200/630;object-fit:cover;background:#969eaa}
ul.works span{display:block;padding:.5rem .7rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
ul.works small{display:block;padding:0 .7rem .6rem;color:var(--quiet);font-weight:400}
</style></head><body><main>${body}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...SECURE,
    },
  });
}

const gone = (site: Site): Response =>
  plain(
    `Not here — ${site.name}`,
    `<h1>There is nothing here</h1><p class="quiet">It may have been deleted by its maker, or the address is not whole.</p><p><a href="/">${escaped(site.name)}</a></p>`,
    404,
  );

/** The links to the site's other pages (`Site.tools`). */
const toolLinks = (site: Site): string[] =>
  (site.tools ?? []).map(
    (tool) => `<a href="${escaped(tool.path)}">${escaped(tool.label)}</a>`,
  );

/** The front page: what this is, and how an assistant is connected to it. */
export function home(request: Request, env: SiteEnv, site: Site): Response {
  const origin = new URL(request.url).origin;
  const servers = site.servers
    .filter((server) => server.about)
    .map(
      (server) =>
        `<h2>${escaped(server.name)}</h2><p>${escaped(server.about ?? "")}</p><p><code>${escaped(origin)}${escaped(server.path)}</code></p>`,
    )
    .join("");
  const tools = toolLinks(site).join(" · ");
  return plain(
    site.name,
    `<h1>${escaped(site.name)}</h1>
<p>${escaped(site.about)}</p>${tools && `\n<p>${tools}</p>`}
<p class="quiet">To make something, add one of these MCP servers to ChatGPT (developer mode) or Claude as a custom connector:</p>
${servers}
<p class="quiet">${
      signsIn(env)
        ? `Sign in with X when your assistant asks you to. What you share is published under <a href="${LICENSE_URL}">${LICENSE}</a>.`
        : "No account is needed."
    }${site.source ? ` This site is open source: <a href="${escaped(site.source)}">${escaped(site.source.replace(/^https:\/\/github\.com\//, "").split("/tree/")[0] ?? "")}</a>.` : ""}</p>`,
  );
}

/** A JSON text as it may stand inside a page's `<script>`. */
const inScript = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

/** Sent on, for now and not for good: a handle changes, and may change
 *  back. */
const sentOn = (to: string): Response =>
  new Response(null, {
    status: 302,
    headers: { location: to, "cache-control": "no-store" },
  });
/** Sent on for good: an address of the site as it was once laid out. */
const moved = (to: string): Response =>
  new Response(null, {
    status: 301,
    headers: { location: to, "cache-control": "public, max-age=86400" },
  });

/**
 * A maker's page, /<handle>; a shared work's own page, /<handle>/<id> (its
 * kind's page, with the work in it and the card an address shows where it is
 * posted); and its card's picture, /<handle>/<id>/card.png. Null for any
 * other address. An address as the site first had them, under /shapes/, is
 * sent on to the one it has now; and where the site shows what is shared at
 * one address (`Site.origin`), a page asked at another is sent on there.
 */
export async function pages(
  request: Request,
  env: SiteEnv,
  site: Site,
): Promise<Response | null> {
  const url = new URL(request.url);
  let parts = url.pathname.split("/").filter(Boolean);
  const first = (parts[0] ?? "").toLowerCase();
  const old = first === "shapes";
  if (old) {
    parts = parts.slice(1);
    // (As the address is now: a handle that is a word of the site's own was
    // a handle like any other under /shapes/.)
    if (parts.length > 1) parts[0] = inPath(parts[0] ?? "");
    else if (inPath(parts[0] ?? "") === "-") return null;
  }
  if (parts.length < 1 || parts.length > 3) return null;
  if (!old && first !== "-" && (OWN.has(first) || !HANDLE.test(first)))
    return null;
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response("GET only", { status: 405, headers: { allow: "GET" } });
  const home = site.origin ?? url.origin;
  if (old || home !== url.origin)
    return moved(`${home}/${parts.join("/")}${url.search}`);
  const db = env.db;
  if (!db) return gone(site);
  const kinds = new Map(site.kinds.map((kind) => [kind.key, kind]));

  if (parts.length === 1) {
    const handle = String(parts[0]);
    const maker = await db
      .prepare(
        "SELECT id, handle, display_name FROM users WHERE handle_lower = ? AND blocked = 0",
      )
      .bind(handle.toLowerCase())
      .first<{ id: string; handle: string; display_name: string }>();
    if (!maker || !shownHandle(maker.handle) || inPath(maker.handle) === "-")
      return gone(site);
    if (handle !== maker.handle) return sentOn(`/${maker.handle}`);
    const found = await db
      .prepare(
        `SELECT w.id, w.kind, w.title, w.updated_at, w.card IS NOT NULL AS carded
         FROM works w WHERE w.user_id = ? AND w.listed = 1 AND w.hidden = 0
         ORDER BY w.updated_at DESC LIMIT ?`,
      )
      // (Every one they may keep: none is listed and not to be found.)
      .bind(maker.id, MOST_WORKS)
      .all<{
        id: string;
        kind: string;
        title: string;
        updated_at: string;
        carded: number | null;
      }>();
    const items = found.results
      // (A kind the site no longer has is not shown: nothing would open it.)
      .filter((one) => kinds.has(one.kind))
      .map((one) => {
        const at = `/${maker.handle}/${one.id}`;
        const picture = one.carded
          ? `<img src="${at}/card.png?v=${Date.parse(one.updated_at)}" alt="" loading="lazy">`
          : `<img alt="">`;
        return `<li><a href="${at}">${picture}<span>${escaped(one.title)}</span><small>${escaped(kinds.get(one.kind)?.one ?? "")} · ${escaped(one.updated_at.slice(0, 10))}</small></a></li>`;
      })
      .join("");
    const links = [
      `<a href="/">${escaped(site.name)}</a>`,
      ...toolLinks(site),
    ].join(" · ");
    return plain(
      `${maker.display_name} (@${maker.handle}) — ${site.name}`,
      `<h1>${escaped(maker.display_name)}</h1><p class="quiet"><a href="https://x.com/${escaped(maker.handle)}" rel="noopener">@${escaped(maker.handle)}</a> · shared under <a href="${LICENSE_URL}">${LICENSE}</a> · ${links}</p>` +
        (items
          ? `<ul class="works">${items}</ul>`
          : `<p class="quiet">Nothing is shared here yet.</p>`),
    );
  }

  const work = await workOf(db, String(parts[1]));
  const kind = work ? kinds.get(work.kind) : undefined;
  if (!work || !kind) return gone(site);
  const path = pathOf(work);

  if (parts.length === 3) {
    if (parts[2] !== "card.png") return gone(site);
    const card = await db
      .prepare("SELECT card AS png FROM works WHERE id = ?")
      .bind(work.id)
      .first<{ png: ArrayBuffer | ArrayLike<number> | null }>();
    if (!card?.png) return new Response("no picture", { status: 404 });
    // Kept by whoever fetched it, and asked about every time: a work that
    // was deleted or taken down has no picture from then on. Its tag is the
    // work's date, so one that has not changed is not sent again.
    const tag = `"${work.id}-${Date.parse(work.updated)}"`;
    const headers = {
      "content-type": "image/png",
      "cache-control": "public, no-cache",
      etag: tag,
      ...SECURE,
    };
    if (request.headers.get("if-none-match") === tag)
      return new Response(null, { status: 304, headers });
    // (D1 hands a blob back as numbers; SQLite as bytes.)
    return new Response(new Uint8Array(card.png as ArrayBuffer), { headers });
  }

  // One address: the maker's handle as it is now.
  if (url.pathname !== path) return sentOn(path);

  const origin = url.origin;
  const data = await kind.pageData?.(db, work, origin);
  if (data === null) return gone(site);
  const carded = await db
    .prepare("SELECT 1 AS n FROM works WHERE id = ? AND card IS NOT NULL")
    .bind(work.id)
    .first();
  const by = work.author.handle
    ? `${work.author.name} (@${work.author.handle})`
    : work.author.name;
  const title = `${work.title} — by ${by}`;
  const description = `${kind.describes} — made with ${kind.madeWith}, shared under ${LICENSE}.`;
  const image = `${origin}${path}/card.png?v=${Date.parse(work.updated)}`;
  const authorPath =
    inPath(work.author.handle) === "-" ? null : `/${work.author.handle}`;
  const tags = [
    `<meta name="description" content="${escaped(description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${escaped(kind.madeWith)}" />`,
    `<meta property="og:title" content="${escaped(title)}" />`,
    `<meta property="og:description" content="${escaped(description)}" />`,
    `<meta property="og:url" content="${escaped(`${origin}${path}`)}" />`,
    ...(carded
      ? [
          `<meta property="og:image" content="${escaped(image)}" />`,
          `<meta property="og:image:width" content="1200" />`,
          `<meta property="og:image:height" content="630" />`,
          `<meta name="twitter:image" content="${escaped(image)}" />`,
        ]
      : []),
    `<meta name="twitter:card" content="${carded ? "summary_large_image" : "summary"}" />`,
    `<meta name="twitter:title" content="${escaped(title)}" />`,
    `<meta name="twitter:description" content="${escaped(description)}" />`,
    // What the page's own script shows: the work, whose it is, and where
    // its maker's others are.
    `<script type="application/json" id="shared">${inScript({
      ...data,
      id: work.id,
      kind: work.kind,
      title: work.title,
      script: data?.script ?? work.script,
      stream: data?.stream,
      source: work.source,
      asset: await assetOf(db, work),
      listed: work.listed,
      updated: work.updated,
      author: work.author,
      authorPath,
      license: { name: LICENSE, url: LICENSE_URL },
    })}</script>`,
  ].join("\n    ");
  const html = (await kind.page())
    .replace(
      /<title>[^<]*<\/title>/,
      () => `<title>${escaped(work.title)} — ${escaped(kind.madeWith)}</title>`,
    )
    .replace("</head>", () => `${tags}\n  </head>`);
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      "x-frame-options": "DENY",
      "content-security-policy": kind.csp,
      ...SECURE,
    },
  });
}

/**
 * The site around its MCP servers: signing in, the assistants signed in for
 * somebody, what is shared and what a page asks. One function from a Request
 * to a Response, or to null for an address that is not the site's (an MCP
 * server's own, which the server answers).
 */
export async function site(
  request: Request,
  env: SiteEnv,
  given: Site,
): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  const parts = pathname.split("/").filter(Boolean);
  try {
    const signing = await oauth(request, env, given);
    if (signing) return signing;
    if (parts[0] === "api" && parts[1] === "auth")
      return await auth(request, env, given, parts.slice(2));
    if (parts[0] === "api" && (parts[1] === "works" || parts[1] === "admin"))
      return await api(request, env, given, parts.slice(1));
    if (parts.length === 0 && request.method === "GET") {
      const { origin } = new URL(request.url);
      return given.origin && given.origin !== origin
        ? moved(`${given.origin}/`)
        : home(request, env, given);
    }
    return await pages(request, env, given);
  } catch (error) {
    console.error(error);
    return refused(500, "something went wrong here");
  }
}
