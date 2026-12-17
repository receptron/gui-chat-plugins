// The Avatar Library, on the site's database made by its migrations, with a
// bucket in memory and a validator of the test's own.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { database } from "@gui-chat-plugin/mcp-site/testing";
import {
  avatars,
  MOST_AVATAR_BYTES,
  MOST_STORED_BYTES,
  MOST_UPLOADS_A_DAY,
  type Avatar,
  type AvatarBucket,
  type AvatarEnv,
} from "../src/avatars";

const SITE = "https://share.mulmocast.com";
const folder = new URL("../migrations/", import.meta.url);
const MIGRATIONS = readdirSync(folder)
  .sort()
  .map((name) => readFileSync(new URL(name, folder), "utf8"));

type Who = "alice" | "bob" | null;
const SESSIONS = { alice: "a".repeat(40), bob: "b".repeat(40) };

/** A stand-in for a VRM, as the test's validator knows one. */
const model = (text = "one"): Uint8Array<ArrayBuffer> =>
  new Uint8Array(new TextEncoder().encode(`glTF ${text}`));

async function setup() {
  const db = database(...MIGRATIONS);
  for (const [name, token] of Object.entries(SESSIONS)) {
    db.raw
      .prepare(
        "INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, 'then', 'then')",
      )
      .run(name, name, name, name);
    const hash = Buffer.from(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
    ).toString("hex");
    db.raw
      .prepare("INSERT INTO sessions VALUES (?, ?, 4000000000, 'then')")
      .run(hash, name);
  }
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  const bucket: AvatarBucket = {
    put: async (key, value) => void files.set(key, new Uint8Array(value)),
    get: async (key) => {
      const found = files.get(key);
      return found ? { body: new Blob([found]).stream() } : null;
    },
    delete: async (key) => void files.delete(key),
  };
  const env: AvatarEnv = {
    db,
    avatars: bucket,
    validateAvatar: (bytes) => {
      if (new TextDecoder().decode(bytes.subarray(0, 4)) !== "glTF")
        throw new Error("not a VRM");
    },
  };
  const ask = async (
    path: string,
    who: Who = null,
    init: RequestInit & { duplex?: "half" } = {},
    from: string | null = SITE,
  ): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (who) headers.set("cookie", `__Host-ss_session=${SESSIONS[who]}`);
    if (from && init.method && init.method !== "GET")
      headers.set("origin", from);
    const answer = await avatars(
      new Request(`${SITE}${path}`, { ...init, headers }),
      env,
    );
    assert.ok(answer);
    return answer;
  };
  const post = (who: Who, query: Record<string, string> = {}, body = model()) =>
    ask(
      `/api/avatars?${new URLSearchParams({ name: "Robo", version: "1.0.0", ...query })}`,
      who,
      { method: "POST", body },
    );
  const made = async (
    who: Who,
    query: Record<string, string> = {},
  ): Promise<Avatar> => {
    const answer = await post(who, query);
    assert.equal(answer.status, 201, await answer.clone().text());
    return ((await answer.json()) as { item: Avatar }).item;
  };
  const items = async (path: string, who: Who = null): Promise<Avatar[]> =>
    ((await (await ask(path, who)).json()) as { items: Avatar[] }).items;
  return { db, env, files, bucket, ask, post, made, items };
}

const open = { visibility: "public", license: "CC0-1.0", rights: "1" };

describe("the avatars migration", () => {
  it("adds its table to a database already in use, and changes nothing in it", () => {
    const at = MIGRATIONS.findIndex((sql) =>
      sql.includes("CREATE TABLE avatars"),
    );
    const db = database(...MIGRATIONS.slice(0, at));
    db.raw.exec(
      "INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES ('u', 'u', 'u', 'u', 't', 't'); INSERT INTO works (id, user_id, kind, title, title_key, script, created_at, updated_at) VALUES ('w', 'u', 'shape', 'T', 't', 'cube', 't', 't')",
    );
    const laid = () =>
      db.raw
        .prepare(
          "SELECT name, sql FROM sqlite_master WHERE tbl_name <> 'avatars' ORDER BY name",
        )
        .all();
    const before = laid();
    db.raw.exec(String(MIGRATIONS[at]));
    assert.deepEqual(laid(), before);
    assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM works").get()?.n, 1);
    assert.equal(
      db.raw.prepare("SELECT COUNT(*) AS n FROM avatars").get()?.n,
      0,
    );
  });
});

describe("avatars", () => {
  it("leaves the rest of the site alone", async () => {
    const { env } = await setup();
    for (const path of [
      "/",
      "/avatars",
      "/avatars/0123456789",
      "/api/avatarsx",
    ])
      assert.equal(await avatars(new Request(SITE + path), env), null, path);
  });

  it("keeps an upload private unless said otherwise", async () => {
    const { ask, made, items } = await setup();
    const item = await made("alice");
    assert.match(item.id, /^[0-9a-f]{16}$/);
    assert.equal(item.ref, `avatars/${item.id}/1.0.0/${item.sha256}.vrm`);
    assert.deepEqual(
      [item.owner, item.visibility, item.license, item.bytes],
      ["alice", "private", "private", model().length],
    );
    for (const who of [null, "bob"] as const) {
      assert.equal((await ask(`/${item.ref}`, who)).status, 404);
      assert.equal((await ask(`/api/avatars/${item.id}`, who)).status, 404);
    }
    assert.deepEqual(await items("/api/avatars"), []);
    assert.deepEqual(await items("/api/avatars?mine=1", "alice"), [item]);
    assert.equal((await ask("/api/avatars?mine=1")).status, 401);
    const own = await ask(`/${item.ref}`, "alice");
    assert.equal(own.headers.get("access-control-allow-origin"), null);
    assert.equal(own.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(new Uint8Array(await own.arrayBuffer()), model());
  });

  it("lists public ones, not unlisted ones, and serves both to anybody", async () => {
    const { ask, made, items } = await setup();
    const shown = await made("alice", open);
    const hidden = await made("alice", { ...open, visibility: "unlisted" });
    assert.deepEqual(await items("/api/avatars?q=rob"), [shown]);
    assert.deepEqual(await items("/api/avatars?q=ALI"), [shown]);
    assert.deepEqual(await items("/api/avatars?q=zzz"), []);
    assert.deepEqual(await items(`/api/avatars/${hidden.id}`), [hidden]);
    for (const item of [shown, hidden]) {
      const got = await ask(`/${item.ref}`);
      assert.equal(got.status, 200);
      assert.equal(got.headers.get("access-control-allow-origin"), "*");
    }
  });

  it("says whose a file others can get is, and nothing with a private one", async () => {
    const { ask, made } = await setup();
    const name = 'Ro"bo <b> ロボ';
    for (const visibility of ["public", "unlisted"]) {
      const item = await made("alice", { ...open, visibility, name });
      for (const method of ["GET", "HEAD"]) {
        const { headers } = await ask(`/${item.ref}`, null, { method });
        assert.equal(
          headers.get("access-control-expose-headers"),
          "X-Avatar-Credit",
        );
        assert.deepEqual(
          JSON.parse(
            decodeURIComponent(headers.get("x-avatar-credit") as string),
          ),
          { name, owner: "alice", version: "1.0.0", license: "CC0-1.0" },
        );
      }
    }
    const kept = await made("alice");
    const { headers } = await ask(`/${kept.ref}`, "alice");
    assert.equal(headers.get("x-avatar-credit"), null);
    assert.equal(headers.get("access-control-expose-headers"), null);
  });

  it("adds versions for the owner only, in numeric order", async () => {
    const { post, made, items } = await setup();
    const first = await made("alice", { ...open, version: "0.9.0" });
    const next = await made("alice", {
      ...open,
      version: "0.14.0",
      id: first.id,
    });
    assert.deepEqual(await items(`/api/avatars/${first.id}`), [next, first]);
    assert.deepEqual(await items("/api/avatars"), [next]);
    assert.equal(
      (await post("bob", { version: "2.0.0", id: first.id })).status,
      404,
    );
  });

  it("never changes a version, nor uses a withdrawn one again", async () => {
    const { ask, post, made, files, items } = await setup();
    const item = await made("alice", open);
    const again = { ...open, id: item.id };
    assert.equal((await post("alice", again, model("two"))).status, 409);
    assert.equal(files.size, 1);
    const path = `/api/avatars/${item.id}/1.0.0`;
    const gone = { method: "DELETE" };
    assert.equal((await ask(path, null, gone)).status, 401);
    assert.equal((await ask(path, "bob", gone)).status, 404);
    assert.equal(
      (await ask(path, "alice", gone, "https://evil.example")).status,
      403,
    );
    assert.equal(files.size, 1);
    assert.equal((await ask(path, "alice", gone)).status, 200);
    assert.equal(files.size, 0);
    assert.equal((await ask(`/${item.ref}`)).status, 404);
    assert.deepEqual(await items("/api/avatars?mine=1", "alice"), []);
    assert.equal((await post("alice", again)).status, 409);
  });

  it("asks for a sign-in, from this site, of somebody not set aside", async () => {
    const { db, ask, post, made, items } = await setup();
    const item = await made("alice", open);
    assert.equal((await post(null)).status, 401);
    const foreign = await ask(
      "/api/avatars?name=x&version=1.0.0",
      "alice",
      { method: "POST", body: "glTF" },
      null,
    );
    assert.equal(foreign.status, 403);
    db.raw.exec("UPDATE users SET blocked = 1 WHERE id = 'alice'");
    assert.equal((await post("alice", { version: "2.0.0" })).status, 403);
    assert.deepEqual(await items("/api/avatars"), []);
    assert.equal((await ask(`/${item.ref}`, "alice")).status, 404);
  });

  it("refuses what is not as it should be, and keeps nothing of it", async () => {
    const { db, post, files } = await setup();
    const wrong: Record<string, string>[] = [
      { name: " " },
      { version: "1.0" },
      { version: "01.0.0" },
      { visibility: "all" },
      { license: "MIT" },
      { ...open, rights: "0" },
      { ...open, license: "private" },
      { visibility: "unlisted", rights: "1" },
    ];
    for (const query of wrong)
      assert.equal(
        (await post("alice", query)).status,
        400,
        JSON.stringify(query),
      );
    const bad = await post(
      "alice",
      {},
      new Uint8Array(new TextEncoder().encode("PNG")),
    );
    assert.deepEqual(await bad.json(), { error: "not a VRM" });
    assert.equal(files.size, 0);
    assert.equal(
      db.raw.prepare("SELECT COUNT(*) AS n FROM avatars").get()?.n,
      0,
    );
  });

  it("takes at most 48 MiB, with a content-length or without", async () => {
    const { ask, files } = await setup();
    const path = "/api/avatars?name=big&version=1.0.0";
    const said = await ask(path, "alice", {
      method: "POST",
      headers: { "content-length": String(MOST_AVATAR_BYTES + 1) },
      body: "glTF",
    });
    assert.equal(said.status, 413);
    let sent = 0;
    const chunk = new Uint8Array(1024 * 1024);
    const streamed = await ask(path, "alice", {
      method: "POST",
      duplex: "half",
      body: new ReadableStream({
        pull(controller) {
          if (sent++ > 48) controller.close();
          else controller.enqueue(chunk);
        },
      }),
    });
    assert.equal(streamed.status, 413);
    assert.equal(files.size, 0);
  });

  it("has a most in a day, and a most kept", async () => {
    const { db, post, made } = await setup();
    await made("alice");
    db.raw.exec(`UPDATE avatars SET bytes = ${MOST_STORED_BYTES}`);
    assert.equal((await post("alice", { version: "2.0.0" })).status, 409);
    for (let n = 2; n < MOST_UPLOADS_A_DAY; n++) await post("alice");
    assert.equal((await post("alice")).status, 429);
    await made("bob");
  });

  it("gives the number back when the file could not be stored", async () => {
    const { bucket, post, made } = await setup();
    const put = bucket.put;
    bucket.put = async () => {
      throw new Error("R2 is down");
    };
    assert.equal((await post("alice")).status, 502);
    bucket.put = put;
    await made("alice");
  });
});
