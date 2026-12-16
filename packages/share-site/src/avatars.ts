// The Avatar Library: VRM avatars, their facts in the database (migrations/
// 0003_avatars.sql) and their files in a private bucket, which only this code
// reads. Signing in is the site's own (mcp-site); a version, once uploaded, is
// never changed, and a withdrawn one's number is never used again.
import {
  counted,
  fromHere,
  json,
  refused,
  shownHandle,
  shows,
  userOf,
  type Database,
  type Member,
  type Site,
  type SiteEnv,
} from "@gui-chat-plugin/mcp-site";
import { validateAvatar } from "./validateAvatar";

/** As much of an R2 bucket as is used: an `R2Bucket` fits as it is. */
export interface AvatarBucket {
  put(
    key: string,
    value: Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream } | null>;
  delete(key: string): Promise<void>;
}

export type AvatarEnv = SiteEnv & {
  avatars?: AvatarBucket;
  /** In place of `validateAvatar`: for a test. */
  validateAvatar?: (bytes: Uint8Array) => void;
};

export type Visibility = "private" | "unlisted" | "public";
export type AvatarLicense = "CC0-1.0" | "CC-BY-4.0" | "private";

export interface Avatar {
  id: string;
  name: string;
  version: string;
  sha256: string;
  owner: string;
  visibility: Visibility;
  license: AvatarLicense;
  bytes: number;
  ref: string;
}

export const MOST_AVATAR_BYTES = 48 * 1024 * 1024;
/** Uploads begun in a day, whether or not they were kept. */
export const MOST_UPLOADS_A_DAY = 20;
/** Versions one person keeps at once, and the bytes of them all. */
export const MOST_VERSIONS = 100;
export const MOST_STORED_BYTES = 1024 * 1024 * 1024;
const MOST_NAME = 100;
const MOST_LISTED = 100;
/** An upload not finished in this long never will be. */
const PENDING_MS = 3_600_000;

// `userOf` takes of a site only the letters in its cookie's name (site.ts's
// `key`); site.ts itself is not imported, as it is the one importing this.
const SITE = { key: "ss" } as Site;

const VISIBILITIES: readonly string[] = ["private", "unlisted", "public"];
const LICENSES: readonly string[] = ["CC0-1.0", "CC-BY-4.0", "private"];
const VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const ID = /^[0-9a-f]{16}$/;
const FILE = /^\/avatars\/([0-9a-f]{16})\/([0-9.]+)\/([0-9a-f]{64})\.vrm$/;

const hex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const refOf = (id: string, version: string, sha256: string): string =>
  `avatars/${id}/${version}/${sha256}.vrm`;

type Row = {
  id: string;
  version: string;
  name: string;
  sha256: string;
  bytes: number;
  visibility: Visibility;
  license: AvatarLicense;
  user_id: string;
  handle: string;
};
const COLUMNS =
  "a.id, a.version, a.name, a.sha256, a.bytes, a.visibility, a.license, a.user_id, u.handle";
/** What may be shown to anybody at all: finished, not withdrawn, and of
 *  somebody who was not set aside. */
const SHOWN = "a.ready = 1 AND a.withdrawn = 0 AND u.blocked = 0";
const FROM = "FROM avatars a JOIN users u ON u.id = a.user_id";

const avatarOf = (row: Row): Avatar => ({
  id: row.id,
  name: row.name,
  version: row.version,
  sha256: row.sha256,
  owner: shownHandle(row.handle) ?? "",
  visibility: row.visibility,
  license: row.license,
  bytes: row.bytes,
  ref: refOf(row.id, row.version, row.sha256),
});

/** Whose an avatar is, for whoever shows it: JSON, percent-encoded as a
 *  header holds no other letters than Latin ones. */
function creditHeader(row: Row): string {
  const { name, owner, version, license } = avatarOf(row);
  return encodeURIComponent(JSON.stringify({ name, owner, version, license }));
}

/** Each avatar once, as its highest version among those `where` lets through;
 *  newest first. */
async function latest(
  db: Database,
  where: string,
  values: unknown[],
  q: string,
): Promise<Avatar[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT ${COLUMNS}, a.created_at,
           ROW_NUMBER() OVER (PARTITION BY a.id ORDER BY a.major DESC, a.minor DESC, a.patch DESC) AS place
         ${FROM} WHERE ${SHOWN} AND ${where}
       )
       WHERE place = 1 AND (? = '' OR instr(lower(name), lower(?)) > 0 OR instr(lower(handle), lower(?)) > 0)
       ORDER BY created_at DESC, id LIMIT ?`,
    )
    .bind(...values, q, q, q, MOST_LISTED)
    .all<Row>();
  return results.map(avatarOf);
}

/** The body, no longer than the most: null when it is longer, whatever its
 *  content-length said (or did not). */
async function bodyOf(request: Request): Promise<Uint8Array | null> {
  const said = request.headers.get("content-length");
  if (said !== null && Number(said) > MOST_AVATAR_BYTES) return null;
  // One buffer, filled as it comes: chunks joined at the end would be two of
  // them at once, which a Worker has no memory for.
  const room =
    said !== null && /^\d+$/.test(said) ? Number(said) : MOST_AVATAR_BYTES;
  const buffer = new Uint8Array(room);
  let length = 0;
  const reader = request.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > room) {
      await reader.cancel();
      return null;
    }
    buffer.set(value, length);
    length += value.length;
  }
  return buffer.subarray(0, length);
}

async function upload(
  request: Request,
  env: AvatarEnv,
  db: Database,
  bucket: AvatarBucket,
  user: Member,
): Promise<Response> {
  const asked = new URL(request.url).searchParams;
  const given = asked.get("id");
  // Whose it is comes first: nothing else is said of another's.
  if (given !== null) {
    const theirs =
      ID.test(given) &&
      (await db
        .prepare("SELECT 1 FROM avatars WHERE id = ? AND user_id = ? LIMIT 1")
        .bind(given, user.id)
        .first());
    if (!theirs) return refused(404, "no such avatar of yours");
  }
  const name = (asked.get("name") ?? "").trim();
  if (!name || name.length > MOST_NAME || ![...name].every(shows))
    return refused(400, `a name of 1 to ${MOST_NAME} characters is needed`);
  const version = asked.get("version") ?? "";
  const numbers = VERSION.exec(version);
  if (!numbers) return refused(400, 'a version like "1.0.0" is needed');
  const visibility = asked.get("visibility") ?? "private";
  if (!VISIBILITIES.includes(visibility))
    return refused(400, "visibility is private, unlisted or public");
  const license =
    asked.get("license") ?? (visibility === "private" ? "private" : "");
  if (!LICENSES.includes(license))
    return refused(400, "license is CC0-1.0, CC-BY-4.0 or private");
  if (visibility !== "private") {
    if (license === "private")
      return refused(400, "what others can get needs a CC license");
    if (asked.get("rights") !== "1")
      return refused(400, "say you have the right to share it (rights=1)");
  }

  if ((await counted(db, "avatar", user.id)) > MOST_UPLOADS_A_DAY)
    return refused(429, "that is the most uploads in a day: try tomorrow");

  const bytes = await bodyOf(request);
  if (!bytes) return refused(413, "an avatar is at most 48 MiB");
  try {
    (env.validateAvatar ?? validateAvatar)(bytes);
  } catch (error) {
    return refused(400, error instanceof Error ? error.message : "not a VRM");
  }
  const sha256 = hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>),
    ),
  );
  const id = given ?? hex(crypto.getRandomValues(new Uint8Array(8)));
  const now = Date.now();

  // The row is made first, so that the number is taken before anything is
  // stored: a second upload of it never touches the first one's file.
  await db
    .prepare(
      "DELETE FROM avatars WHERE user_id = ? AND ready = 0 AND withdrawn = 0 AND created_at < ?",
    )
    .bind(user.id, new Date(now - PENDING_MS).toISOString())
    .run();
  const kept = "FROM avatars WHERE user_id = ? AND withdrawn = 0";
  const made = await db
    .prepare(
      `INSERT INTO avatars (id, version, major, minor, patch, user_id, name, sha256, bytes, visibility, license, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) ${kept}) < ?
         AND (SELECT COALESCE(SUM(bytes), 0) ${kept}) + ? <= ?
       ON CONFLICT (id, version) DO NOTHING RETURNING id`,
    )
    .bind(
      id,
      version,
      Number(numbers[1]),
      Number(numbers[2]),
      Number(numbers[3]),
      user.id,
      name,
      sha256,
      bytes.length,
      visibility,
      license,
      new Date(now).toISOString(),
      user.id,
      MOST_VERSIONS,
      user.id,
      bytes.length,
      MOST_STORED_BYTES,
    )
    .first();
  if (!made) {
    const used = await db
      .prepare("SELECT 1 FROM avatars WHERE id = ? AND version = ?")
      .bind(id, version)
      .first();
    return used
      ? refused(409, "that version was already used: give a new one")
      : refused(409, "your library is full: withdraw a version first");
  }

  const key = refOf(id, version, sha256);
  try {
    await bucket.put(key, bytes, {
      httpMetadata: { contentType: "model/gltf-binary" },
    });
  } catch {
    // Never shown to anybody, so the number is given back.
    await db
      .prepare(
        "DELETE FROM avatars WHERE id = ? AND version = ? AND ready = 0 AND withdrawn = 0",
      )
      .bind(id, version)
      .run();
    return refused(502, "the file could not be stored: try again");
  }
  const done = await db
    .prepare(
      "UPDATE avatars SET ready = 1 WHERE id = ? AND version = ? AND withdrawn = 0 RETURNING id",
    )
    .bind(id, version)
    .first();
  if (!done) {
    await bucket.delete(key);
    return refused(409, "withdrawn while it was being stored");
  }
  const item: Avatar = {
    id,
    name,
    version,
    sha256,
    owner: user.handle,
    visibility: visibility as Visibility,
    license: license as AvatarLicense,
    bytes: bytes.length,
    ref: key,
  };
  return json({ item }, 201);
}

async function withdraw(
  db: Database,
  bucket: AvatarBucket,
  user: Member,
  id: string,
  version: string,
): Promise<Response> {
  // Marked first: from here on it is not served, whatever the bucket does.
  // Asked again, the file is deleted again.
  const row = await db
    .prepare(
      "UPDATE avatars SET withdrawn = 1 WHERE id = ? AND version = ? AND user_id = ? RETURNING sha256",
    )
    .bind(id, version, user.id)
    .first<{ sha256: string }>();
  if (!row) return refused(404, "no such avatar of yours");
  await bucket.delete(refOf(id, version, row.sha256));
  return json({ ok: true });
}

async function file(
  request: Request,
  env: AvatarEnv,
  db: Database,
  bucket: AvatarBucket,
  [id, version, sha256]: [string, string, string],
): Promise<Response> {
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} ${FROM} WHERE ${SHOWN} AND a.id = ? AND a.version = ? AND a.sha256 = ?`,
    )
    .bind(id, version, sha256)
    .first<Row>();
  if (!row) return refused(404, "no such avatar");
  const open = row.visibility !== "private";
  if (!open && (await userOf(request, env, SITE))?.id !== row.user_id)
    return refused(404, "no such avatar");
  const object = await bucket.get(refOf(id, version, sha256));
  if (!object) return refused(404, "no such avatar");
  const head = request.method === "HEAD";
  if (head) await object.body.cancel();
  return new Response(head ? null : object.body, {
    headers: {
      "content-type": "model/gltf-binary",
      "content-length": String(row.bytes),
      "content-disposition": `attachment; filename="${sha256}.vrm"`,
      "x-content-type-options": "nosniff",
      // Not for long: a version can be withdrawn.
      "cache-control": open ? "public, max-age=300" : "private, no-store",
      ...(open
        ? {
            "access-control-allow-origin": "*",
            "access-control-expose-headers": "X-Avatar-Credit",
            "x-avatar-credit": creditHeader(row),
          }
        : {}),
    },
  });
}

/** Answers what is the Avatar Library's: /api/avatars… and the files under
 *  /avatars/. Null for anything else. */
export async function avatars(
  request: Request,
  env: AvatarEnv,
): Promise<Response | null> {
  const url = new URL(request.url);
  const found = FILE.exec(url.pathname);
  const api = /^\/api\/avatars(?:\/(.*))?$/.exec(url.pathname);
  if (!found && !api) return null;
  const db = env.db;
  const bucket = env.avatars;
  if (!db || !bucket) return refused(503, "avatars are not set up here");
  const method = request.method;

  if (found) {
    if (method !== "GET" && method !== "HEAD")
      return refused(405, "only read here");
    const [, id = "", version = "", sha256 = ""] = found;
    return file(request, env, db, bucket, [id, version, sha256]);
  }

  const parts = (api?.[1] ?? "").split("/").filter(Boolean);
  const [id, version] = parts;
  const uploading = method === "POST" && parts.length === 0;

  if (uploading || (method === "DELETE" && parts.length === 2)) {
    // A cookie goes with a request from any page: this one must come from a
    // page of this site.
    if (!fromHere(request)) return refused(403, "not from this site");
    const user = await userOf(request, env, SITE);
    if (!user) return refused(401, "sign in first");
    if (user.blocked) return refused(403, "this account cannot share here");
    return uploading
      ? upload(request, env, db, bucket, user)
      : withdraw(db, bucket, user, id ?? "", version ?? "");
  }
  if (method !== "GET" || parts.length > 1)
    return refused(404, "no such thing here");

  if (id === undefined) {
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, MOST_NAME);
    if (url.searchParams.get("mine") !== "1")
      return json({
        items: await latest(db, "a.visibility = 'public'", [], q),
      });
    const user = await userOf(request, env, SITE);
    if (!user) return refused(401, "sign in first");
    return json({ items: await latest(db, "a.user_id = ?", [user.id], q) });
  }

  if (!ID.test(id)) return refused(404, "no such avatar");
  const user = await userOf(request, env, SITE);
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} ${FROM}
       WHERE ${SHOWN} AND a.id = ? AND (a.visibility <> 'private' OR a.user_id = ?)
       ORDER BY a.major DESC, a.minor DESC, a.patch DESC`,
    )
    .bind(id, user?.id ?? "")
    .all<Row>();
  return results.length
    ? json({ items: results.map(avatarOf) })
    : refused(404, "no such avatar");
}
