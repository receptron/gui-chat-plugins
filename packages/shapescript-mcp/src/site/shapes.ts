// The models people shared: kept, read, listed on their maker's page, taken
// down by their maker or by whoever runs the site, and reported by anybody.
// Each has one address, /shapes/<its maker's handle now>/<id>, and is shared
// under CC BY 4.0: said when it is shared and on its page.
import { shownHandle, userOf, type Member } from "./auth";
import {
  callerOf,
  counted,
  countOf,
  drawn,
  escaped,
  fromHere,
  hashed,
  json,
  refused,
  shows,
  signsIn,
  type Database,
  type Env,
} from "./base";

export const LICENSE = "CC BY 4.0";
export const LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";

/** A title is at most this long. */
export const MOST_TITLE = 100;
/** One account shares or updates at most this many models in a day. */
export const MOST_SHARES_A_DAY = 40;
/** One account keeps at most this many models. */
export const MOST_SHAPES = 500;
/** Reports from one address in a day. */
export const MOST_REPORTS_A_DAY = 20;
const MOST_REASON = 500;
/** A card larger than this is not kept: a row has room for the model and
 *  its picture, and a picture of flat colours is far smaller. */
const MOST_CARD_BYTES = 1_000_000;
const DRAFT_SECONDS = 172_800;

const SHAPE_ID = /^[A-Za-z0-9]{10}$/;
const DRAFT_ID = /^[A-Za-z0-9]{12}$/;

/** A shared model, as it is read. */
export type Shared = {
  id: string;
  title: string;
  script: string;
  listed: boolean;
  created: string;
  updated: string;
  author: { id: string; handle: string | null; name: string };
};

/** A title as it is kept: what shows, on one line, to a length. */
export const titleOf = (raw: unknown): string =>
  (typeof raw === "string"
    ? [...raw]
        .map((one) => (/\s/.test(one) ? " " : one))
        .filter(shows)
        .join("")
        .replace(/ +/g, " ")
        .trim()
        .slice(0, MOST_TITLE)
        .trim()
    : "") || "3D model";
const keyOf = (title: string): string => title.normalize("NFKC").toLowerCase();

/** A shared model's address on this site. Its maker's handle is in it as it
 *  is now; "-" stands for a maker with none at the moment. */
export const pathOf = (shape: Pick<Shared, "id" | "author">): string =>
  `/shapes/${shape.author.handle ?? "-"}/${shape.id}`;

/** The id in what somebody gave for a shared model: the id itself, or its
 *  address, as a user pastes it. */
export const idIn = (given: unknown): string | null => {
  // (No address here is long, and what is given may be as long as a request:
  // cut by hand, a piece at a time, with nothing tried again.)
  if (typeof given !== "string" || given.length > 600) return null;
  const whole = (given.trim().split(/[?#]/, 1)[0] ?? "").replace(/\/$/, "");
  const id = whole.slice(whole.lastIndexOf("/") + 1);
  return SHAPE_ID.test(id) ? id : null;
};

type Row = {
  id: string;
  title: string;
  script: string;
  listed: number;
  created_at: string;
  updated_at: string;
  user_id: string;
  handle: string;
  display_name: string;
};
const sharedOf = (row: Row): Shared => ({
  id: row.id,
  title: row.title,
  script: row.script,
  listed: row.listed !== 0,
  created: row.created_at,
  updated: row.updated_at,
  author: {
    id: row.user_id,
    handle: shownHandle(row.handle),
    name: row.display_name,
  },
});

/** A shared model by its id: null for none, for one taken down, and for one
 *  whose maker was set aside. */
export async function shapeOf(
  db: Database,
  id: string,
): Promise<Shared | null> {
  if (!SHAPE_ID.test(id)) return null;
  const row = await db
    .prepare(
      `SELECT s.id, s.title, s.script, s.listed, s.created_at, s.updated_at, s.user_id, u.handle, u.display_name
       FROM shapes s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.hidden = 0 AND u.blocked = 0`,
    )
    .bind(id)
    .first<Row>();
  return row ? sharedOf(row) : null;
}

/** The models somebody shared under a title, the newest first: what a model
 *  about to be shared may be a newer writing of. */
export async function alike(
  db: Database,
  userId: string,
  title: string,
): Promise<{ id: string; title: string; updated: string }[]> {
  const found = await db
    .prepare(
      `SELECT id, title, updated_at AS updated FROM shapes
       WHERE user_id = ? AND title_key = ? AND hidden = 0 ORDER BY updated_at DESC LIMIT 5`,
    )
    .bind(userId, keyOf(title))
    .all<{ id: string; title: string; updated: string }>();
  return found.results;
}

/** What keeping a model came to. */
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
 * Keeps a model as somebody's: a new one, or — with `update` — in place of
 * one of theirs, at the same address. `card` is the picture its address shows
 * where it is posted, when one could be drawn.
 */
export async function keep(
  db: Database,
  user: Member,
  given: {
    title: string;
    script: string;
    card: Uint8Array | null;
    update?: string;
    /** A new model is kept although the user shares one of the same title. */
    fresh?: boolean;
  },
): Promise<Kept> {
  if (user.blocked)
    return { ok: false, error: "this account cannot share models here" };
  // Asked before, counted after: what was not kept is not one of the day's.
  if ((await countOf(db, "share", user.id)) >= MOST_SHARES_A_DAY)
    return {
      ok: false,
      error: `that is ${MOST_SHARES_A_DAY} models shared or updated today, which is the most in a day: try tomorrow`,
    };
  const at = new Date().toISOString();
  const title = titleOf(given.title);
  // Written with the model, in one statement: a model is never kept with the
  // picture of another, and one that was not kept changed no picture.
  const card =
    given.card && given.card.length <= MOST_CARD_BYTES ? given.card : null;
  let id: string;
  let listed = true;
  if (given.update !== undefined) {
    const changed = await db
      .prepare(
        `UPDATE shapes SET title = ?, title_key = ?, script = ?, card = ?, updated_at = ?
         WHERE id = ? AND user_id = ? AND hidden = 0 RETURNING id, listed`,
      )
      .bind(title, keyOf(title), given.script, card, at, given.update, user.id)
      .first<{ id: string; listed: number }>();
    if (!changed)
      return {
        ok: false,
        error: `there is no model "${given.update}" of this user's to update`,
      };
    id = changed.id;
    listed = changed.listed !== 0;
  } else {
    id = drawn(10);
    // Looked at and written at once: of two shared at the same moment, the
    // second is the one too many, or the second of its title.
    const made = await db
      .prepare(
        `INSERT INTO shapes (id, user_id, title, title_key, script, card, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM shapes WHERE user_id = ?) < ?
           AND (? = 1 OR NOT EXISTS (SELECT 1 FROM shapes WHERE user_id = ? AND title_key = ? AND hidden = 0))
         RETURNING id`,
      )
      .bind(
        id,
        user.id,
        title,
        keyOf(title),
        given.script,
        card,
        at,
        at,
        user.id,
        MOST_SHAPES,
        given.fresh ? 1 : 0,
        user.id,
        keyOf(title),
      )
      .first<{ id: string }>();
    if (!made) {
      const has = await db
        .prepare("SELECT COUNT(*) AS n FROM shapes WHERE user_id = ?")
        .bind(user.id)
        .first<{ n: number }>();
      return (has?.n ?? 0) >= MOST_SHAPES
        ? {
            ok: false,
            error: `this user already shares ${MOST_SHAPES} models, which is the most: one has to be deleted first`,
          }
        : {
            ok: false,
            titled: true,
            error: "the user already shares a model of this title",
          };
    }
  }
  await counted(db, "share", user.id);
  return {
    ok: true,
    id,
    updated: given.update !== undefined,
    carded: card !== null,
    listed,
  };
}

/** Takes a model away for good, with what was said of it. */
async function remove(db: Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM shapes WHERE id = ?").bind(id).run();
  await db.prepare("DELETE FROM reports WHERE shape_id = ?").bind(id).run();
}

/**
 * Keeps a model the present tool showed somebody signed in, and says the id
 * to share it by. The id is made of what is kept, whose it is and the day, so
 * the same model shown again writes nothing. Undefined when it was not kept:
 * showing a model never depends on this.
 */
export async function saveDraft(
  db: Database,
  user: Member,
  title: string,
  script: string,
): Promise<string | undefined> {
  try {
    const now = Math.floor(Date.now() / 1000);
    const day = new Date(now * 1000).toISOString().slice(0, 10);
    // (Each part told from the next, whatever is in it: a title may have a
    // line's end in it as a script has.)
    const digest = await hashed(JSON.stringify([day, user.id, title, script]));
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
        `INSERT INTO drafts (id, user_id, title, script, expires_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET expires_at = excluded.expires_at`,
      )
      .bind(id, user.id, title, script, now + DRAFT_SECONDS)
      .run();
    return id;
  } catch {
    return undefined;
  }
}

/**
 * Takes away what is past its time: drafts, which are somebody's own writing
 * and were said to be kept two days. Asked on every call to a tool and, on a
 * deployment that has a clock of its own (the worker's), once a day whether
 * or not anybody calls.
 */
export async function tidy(db: Database): Promise<void> {
  await db
    .prepare("DELETE FROM drafts WHERE expires_at <= ?")
    .bind(Math.floor(Date.now() / 1000))
    .run();
}

/** A draft by its id, for whose it is; otherwise why not, in words. */
export async function loadDraft(
  db: Database,
  user: Member,
  raw: unknown,
): Promise<{ title: string; script: string } | string> {
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!DRAFT_ID.test(id))
    return `"${id.slice(0, 40)}" is not a draft id (the 12 characters the present tool answered with)`;
  const kept = await db
    .prepare(
      "SELECT user_id, title, script FROM drafts WHERE id = ? AND expires_at > ?",
    )
    .bind(id, Math.floor(Date.now() / 1000))
    .first<{ user_id: string; title: string; script: string }>();
  if (!kept)
    return `draft "${id}" was not found or is past its two days: pass \`title\` and \`script\` instead`;
  if (kept.user_id !== user.id) return "that draft belongs to another account";
  return { title: kept.title, script: kept.script };
}

/** Whether a request is from whoever runs the site: it carries their token. */
async function runs(request: Request, env: Env): Promise<boolean> {
  const sent = /^Bearer\s+(.+)$/i
    .exec(request.headers.get("authorization") ?? "")?.[1]
    ?.trim();
  if (!sent || !env.adminToken || env.adminToken.length < 24) return false;
  // (Compared as hashes: how long the comparing takes says nothing of either.)
  return (await hashed(sent)) === (await hashed(env.adminToken));
}

/** Everything under /api/shapes/ and /api/admin/. `parts` is the path after
 *  /api/. */
export async function api(
  request: Request,
  env: Env,
  parts: string[],
): Promise<Response> {
  const db = env.db;
  if (!db) return refused(404, "nothing is shared on this site");
  const method = request.method;
  const body = async (): Promise<Record<string, unknown>> =>
    ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  if (parts[0] === "admin") {
    if (!(await runs(request, env))) return refused(401, "not for you");
    if (parts[1] === "reports" && parts.length === 2 && method === "GET") {
      const found = await db
        .prepare(
          `SELECT r.id, r.shape_id AS shape, r.reason, r.created_at AS at, s.title, s.hidden, u.handle
           FROM reports r LEFT JOIN shapes s ON s.id = r.shape_id LEFT JOIN users u ON u.id = s.user_id
           ORDER BY r.created_at DESC LIMIT 200`,
        )
        .all();
      return json({ reports: found.results });
    }
    if (parts[1] === "reports" && parts.length === 3 && method === "DELETE") {
      await db.prepare("DELETE FROM reports WHERE id = ?").bind(parts[2]).run();
      return json({ ok: true });
    }
    // A model taken down is hidden, not gone: it can be put back.
    if (parts[1] === "shapes" && parts.length === 3 && method === "POST") {
      const changed = await db
        .prepare("UPDATE shapes SET hidden = ? WHERE id = ? RETURNING id")
        .bind((await body()).hidden === false ? 0 : 1, parts[2])
        .first();
      return changed ? json({ ok: true }) : refused(404, "no such model");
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
  if (parts[0] !== "shapes" || !SHAPE_ID.test(id))
    return refused(404, "no such thing here");
  const shape = await shapeOf(db, id);
  if (!shape) return refused(404, "no such model");

  if (parts.length === 2 && method === "GET")
    return json({
      id: shape.id,
      title: shape.title,
      script: shape.script,
      path: pathOf(shape),
      author: { handle: shape.author.handle, name: shape.author.name },
      license: LICENSE,
      created: shape.created,
      updated: shape.updated,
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
        "INSERT INTO reports (id, shape_id, reason, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(drawn(16), shape.id, reason, new Date().toISOString())
      .run();
    return json({ ok: true }, 201);
  }

  // What is left is the maker's own to do, signed in, from this site's page.
  if (parts.length !== 2 || (method !== "DELETE" && method !== "POST"))
    return refused(404, "no such thing here");
  if (!fromHere(request)) return refused(403, "not from this site");
  const user = await userOf(request, env);
  if (!user) return refused(401, "sign in with X", { signIn: signsIn(env) });
  if (user.id !== shape.author.id || user.blocked)
    return refused(403, "this model is somebody else's");
  if (method === "DELETE") {
    await remove(db, shape.id);
    return json({ ok: true });
  }
  // On their page of models, or off it: its address opens either way.
  const listed = (await body()).listed;
  if (typeof listed !== "boolean")
    return refused(400, "`listed` is true or false");
  await db
    .prepare("UPDATE shapes SET listed = ? WHERE id = ?")
    .bind(listed ? 1 : 0, shape.id)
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
main{max-width:60rem;margin:0 auto;padding:1.5rem 1rem 3rem}h1{font-size:1.4rem;margin:0 0 .2rem}a{color:var(--link)}
.quiet{color:var(--quiet);font-size:.9rem}code{background:var(--raised);border:1px solid var(--line);border-radius:.3rem;padding:.1rem .35rem;font-size:.9em}
ul.shapes{list-style:none;padding:0;margin:1.2rem 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:1rem}
ul.shapes a{display:block;border:1px solid var(--line);border-radius:.6rem;overflow:hidden;background:var(--raised);color:inherit;text-decoration:none}
ul.shapes img{display:block;width:100%;aspect-ratio:1200/630;object-fit:cover;background:#969eaa}
ul.shapes span{display:block;padding:.5rem .7rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
ul.shapes small{display:block;padding:0 .7rem .6rem;color:var(--quiet);font-weight:400}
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

const gone = (): Response =>
  plain(
    "Not here — ShapeScript",
    `<h1>There is no model here</h1><p class="quiet">It may have been deleted by its maker, or the address is not whole.</p><p><a href="/">ShapeScript</a></p>`,
    404,
  );

/** The front page: what this is, and how an assistant is connected to it. */
export function home(request: Request, env: Env): Response {
  const origin = new URL(request.url).origin;
  return plain(
    "ShapeScript — 3D models, written with an assistant",
    `<h1>ShapeScript</h1>
<p>3D models written as text with an assistant, shown in the conversation to turn, read and download as USDZ, GLB or STL${env.db ? ", and shared here at an address of their own" : ""}.</p>
<p>To make one, add this MCP server to ChatGPT (developer mode) or Claude as a custom connector:</p>
<p><code>${escaped(origin)}/mcp</code></p>
<p class="quiet">${
      signsIn(env)
        ? `Making and showing a model needs no account. Sharing one asks you to sign in with X, and publishes it under <a href="${LICENSE_URL}">${LICENSE}</a>.`
        : "No account is needed."
    } The engine and this server are open source: <a href="https://github.com/receptron/gui-chat-plugins/tree/main/packages/shapescript-mcp">receptron/gui-chat-plugins</a>.</p>`,
  );
}

/** A JSON text as it may stand inside a page's `<script>`. */
const inScript = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

/**
 * Everything under /shapes/: a shared model's own page (the view's page, with
 * the model in it and the card an address shows where it is posted), its
 * card's picture, and its maker's page. Null for any other address.
 */
export async function pages(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] !== "shapes" || parts.length < 2 || parts.length > 4)
    return null;
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response("GET only", { status: 405, headers: { allow: "GET" } });
  const db = env.db;
  if (!db) return gone();

  if (parts.length === 2) {
    const handle = String(parts[1]);
    const maker = await db
      .prepare(
        "SELECT id, handle, display_name FROM users WHERE handle_lower = ? AND blocked = 0",
      )
      .bind(handle.toLowerCase())
      .first<{ id: string; handle: string; display_name: string }>();
    if (!maker || !shownHandle(maker.handle)) return gone();
    const found = await db
      .prepare(
        `SELECT s.id, s.title, s.updated_at, s.card IS NOT NULL AS carded
         FROM shapes s WHERE s.user_id = ? AND s.listed = 1 AND s.hidden = 0
         ORDER BY s.updated_at DESC LIMIT ?`,
      )
      // (Every one they may keep: none is listed and not to be found.)
      .bind(maker.id, MOST_SHAPES)
      .all<{
        id: string;
        title: string;
        updated_at: string;
        carded: number | null;
      }>();
    const items = found.results
      .map((one) => {
        const at = `/shapes/${maker.handle}/${one.id}`;
        const picture = one.carded
          ? `<img src="${at}/card.png?v=${Date.parse(one.updated_at)}" alt="" loading="lazy">`
          : `<img alt="">`;
        return `<li><a href="${at}">${picture}<span>${escaped(one.title)}</span><small>${escaped(one.updated_at.slice(0, 10))}</small></a></li>`;
      })
      .join("");
    return plain(
      `${maker.display_name} (@${maker.handle}) — ShapeScript`,
      `<h1>${escaped(maker.display_name)}</h1><p class="quiet"><a href="https://x.com/${escaped(maker.handle)}" rel="noopener">@${escaped(maker.handle)}</a> · 3D models shared under <a href="${LICENSE_URL}">${LICENSE}</a> · <a href="/">ShapeScript</a></p>` +
        (items
          ? `<ul class="shapes">${items}</ul>`
          : `<p class="quiet">Nothing is shared here yet.</p>`),
    );
  }

  const shape = await shapeOf(db, String(parts[2]));
  if (!shape) return gone();
  const path = pathOf(shape);

  if (parts.length === 4) {
    if (parts[3] !== "card.png") return gone();
    const card = await db
      .prepare("SELECT card AS png FROM shapes WHERE id = ?")
      .bind(shape.id)
      .first<{ png: ArrayBuffer | ArrayLike<number> | null }>();
    if (!card?.png) return new Response("no picture", { status: 404 });
    // Kept by whoever fetched it, and asked about every time: a model that
    // was deleted or taken down has no picture from then on. Its tag is the
    // model's date, so one that has not changed is not sent again.
    const tag = `"${shape.id}-${Date.parse(shape.updated)}"`;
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
  if (url.pathname !== path)
    // (For now, not for good: a handle changes, and may change back.)
    return new Response(null, {
      status: 302,
      headers: { location: path, "cache-control": "no-store" },
    });

  const origin = url.origin;
  const carded = await db
    .prepare("SELECT 1 AS n FROM shapes WHERE id = ? AND card IS NOT NULL")
    .bind(shape.id)
    .first();
  const by = shape.author.handle
    ? `${shape.author.name} (@${shape.author.handle})`
    : shape.author.name;
  const title = `${shape.title} — by ${by}`;
  const description = `A 3D model to turn, read and download — made with ShapeScript, shared under ${LICENSE}.`;
  const image = `${origin}${path}/card.png?v=${Date.parse(shape.updated)}`;
  const tags = [
    `<meta name="description" content="${escaped(description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="ShapeScript" />`,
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
    // What the page's own script shows: the model, whose it is, and where
    // its maker's others are.
    `<script type="application/json" id="shared">${inScript({
      id: shape.id,
      title: shape.title,
      script: shape.script,
      listed: shape.listed,
      updated: shape.updated,
      author: shape.author,
      authorPath: shape.author.handle ? `/shapes/${shape.author.handle}` : null,
      license: { name: LICENSE, url: LICENSE_URL },
    })}</script>`,
  ].join("\n    ");
  const html = (await env.view())
    .replace(
      /<title>[^<]*<\/title>/,
      () => `<title>${escaped(shape.title)} — ShapeScript</title>`,
    )
    .replace("</head>", () => `${tags}\n  </head>`);
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      "x-frame-options": "DENY",
      // The page is one file: its script and style are in it, it loads
      // nothing, and it asks only this site (who is signed in, a report).
      "content-security-policy":
        "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      ...SECURE,
    },
  });
}
