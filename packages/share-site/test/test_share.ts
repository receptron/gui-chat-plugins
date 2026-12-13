// The one site, as it is deployed: its database made by the migrations (and
// what was shared before the second of them kept), ShapeScript's server at
// the address it has now and at the one it began with, and the pages of the
// site as it began sent on to where they are now.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { database } from "@gui-chat-plugin/mcp-site/testing";
import { answer, siteOf, type ShareEnv } from "../src/site";

const SHARE = "https://share.mulmocast.com";
const BEGAN = "https://shapescript.mulmocast.com";
const VIEW =
  '<!doctype html><html><head><title>A 3D model — ShapeScript</title></head><body><div id="stage"></div></body></html>';

const folder = new URL("../migrations/", import.meta.url);
const MIGRATIONS = readdirSync(folder)
  .sort()
  .map((name) => readFileSync(new URL(name, folder), "utf8"));
const SCHEMA = readFileSync(
  createRequire(import.meta.url).resolve(
    "@gui-chat-plugin/mcp-site/schema.sql",
  ),
  "utf8",
);

type Db = ReturnType<typeof database>;
const envOf = (db: Db): ShareEnv => ({
  shapescriptView: async () => VIEW,
  origin: SHARE,
  db,
  xClientId: "x-app",
});
/** A database as it was when the site was ShapeScript's alone, with somebody
 *  in it, a host signed in for them, and what they shared. */
async function before(): Promise<{ db: Db; token: string }> {
  const db = database(String(MIGRATIONS[0]));
  const run = (sql: string, ...values: (string | number | Uint8Array)[]) =>
    db.raw.prepare(sql).run(...values);
  run(
    "INSERT INTO users (id, handle, handle_lower, display_name, blocked, created_at, updated_at) VALUES ('u1', 'Alice_3D', 'alice_3d', 'Alice', 0, 'then', 'then')",
  );
  run(
    "INSERT INTO shapes (id, user_id, title, title_key, script, card, listed, hidden, created_at, updated_at) VALUES ('aaaaaaaaaa', 'u1', 'A cube', 'a cube', 'cube', ?, 1, 0, '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z')",
    new Uint8Array([137, 80, 78, 71]),
  );
  run(
    "INSERT INTO shapes (id, user_id, title, title_key, script, card, listed, hidden, created_at, updated_at) VALUES ('bbbbbbbbbb', 'u1', 'Off my page', 'off my page', 'sphere', NULL, 0, 0, '2026-12-03T00:00:00.000Z', '2026-12-03T00:00:00.000Z')",
  );
  run(
    "INSERT INTO drafts (id, user_id, title, script, expires_at) VALUES ('dddddddddddd', 'u1', 'A draft', 'cone', 4000000000)",
  );
  run(
    "INSERT INTO reports (id, shape_id, reason, created_at) VALUES ('r1', 'aaaaaaaaaa', 'not a cube', 'then')",
  );
  run(
    "INSERT INTO oauth_requests (id, client_id, redirect_uri, code_challenge, state, expires_at) VALUES ('waiting', 'c1', 'https://host.example/cb', 'x', NULL, 4000000000)",
  );
  // A host connected at the address the site began with.
  const token = `sso_${"t".repeat(48)}`;
  const hash = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
  ).toString("hex");
  run(
    "INSERT INTO oauth_tokens (token_hash, client_id, user_id, resource, expires_at, created_at) VALUES (?, 'c1', 'u1', ?, 4000000000, 'then')",
    hash,
    `${BEGAN}/mcp`,
  );
  return { db, token };
}

const rpc = async (
  env: ShareEnv,
  address: string,
  method: string,
  params: Record<string, unknown> = {},
  token?: string,
): Promise<{ status: number; result: Record<string, unknown> }> => {
  const answered = await answer(
    new Request(address, {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
  );
  const said = (await answered.json().catch(() => ({}))) as {
    result?: Record<string, unknown>;
  };
  return { status: answered.status, result: said.result ?? {} };
};

describe("the migrations", () => {
  it("make the tables @gui-chat-plugin/mcp-site reads and writes, and no other", () => {
    const made = database(...MIGRATIONS);
    const shared = database(SCHEMA);
    const laid = (db: Db): unknown =>
      db.raw
        .prepare(
          "SELECT type, name, tbl_name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
        )
        .all()
        .map((row) => ({
          ...row,
          columns:
            row.type === "table"
              ? db.raw
                  .prepare(`PRAGMA table_info(${String(row.name)})`)
                  .all()
                  .map((column) => ({ ...column }))
              : db.raw
                  .prepare(`PRAGMA index_info(${String(row.name)})`)
                  .all()
                  .map((column) => ({ ...column })),
        }));
    assert.deepEqual(laid(made), laid(shared));
    assert.ok((laid(made) as unknown[]).length >= 15);
  });

  it("keep what was shared when the site was ShapeScript's alone, as 3D models", async () => {
    const { db } = await before();
    db.raw.exec(String(MIGRATIONS[1]));
    const rows = (sql: string): unknown[] =>
      db.raw
        .prepare(sql)
        .all()
        .map((row) => ({ ...row }));
    assert.deepEqual(
      rows(
        "SELECT id, user_id, kind, title, title_key, script, hex(card) AS card, listed, hidden, created_at, updated_at FROM works ORDER BY id",
      ),
      [
        {
          id: "aaaaaaaaaa",
          user_id: "u1",
          kind: "shape",
          title: "A cube",
          title_key: "a cube",
          script: "cube",
          card: "89504E47",
          listed: 1,
          hidden: 0,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-02T00:00:00.000Z",
        },
        {
          id: "bbbbbbbbbb",
          user_id: "u1",
          kind: "shape",
          title: "Off my page",
          title_key: "off my page",
          script: "sphere",
          card: "",
          listed: 0,
          hidden: 0,
          created_at: "2026-12-03T00:00:00.000Z",
          updated_at: "2026-12-03T00:00:00.000Z",
        },
      ],
    );
    assert.deepEqual(rows("SELECT id, kind, title, script FROM drafts"), [
      { id: "dddddddddddd", kind: "shape", title: "A draft", script: "cone" },
    ]);
    assert.deepEqual(rows("SELECT id, work_id, reason FROM reports"), [
      { id: "r1", work_id: "aaaaaaaaaa", reason: "not a cube" },
    ]);
    // Who signed in, and the hosts signed in for them, are as they were.
    assert.equal(rows("SELECT id FROM users").length, 1);
    assert.equal(rows("SELECT token_hash FROM oauth_tokens").length, 1);
    assert.deepEqual(
      rows("SELECT name FROM sqlite_master WHERE name = 'shapes'"),
      [],
    );
  });
});

describe("the site, after it was ShapeScript's alone", () => {
  const moved = async (): Promise<{ env: ShareEnv; token: string }> => {
    const { db, token } = await before();
    db.raw.exec(String(MIGRATIONS[1]));
    return { env: envOf(db), token };
  };
  const get = (env: ShareEnv, address: string): Promise<Response> =>
    answer(new Request(address), env);

  it("sends a model's address as it was on to the one it has now", async () => {
    const { env } = await moved();
    for (const [asked, now] of [
      [`${BEGAN}/shapes/Alice_3D/aaaaaaaaaa`, "/Alice_3D/aaaaaaaaaa"],
      [
        `${BEGAN}/shapes/Alice_3D/aaaaaaaaaa/card.png?v=1`,
        "/Alice_3D/aaaaaaaaaa/card.png?v=1",
      ],
      [`${BEGAN}/shapes/Alice_3D`, "/Alice_3D"],
      [`${BEGAN}/`, "/"],
    ]) {
      const sent = await get(env, String(asked));
      assert.equal(sent.status, 301, asked);
      assert.equal(sent.headers.get("location"), `${SHARE}${now}`);
    }
    const page = await get(env, `${SHARE}/Alice_3D/aaaaaaaaaa`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /<title>A cube — ShapeScript<\/title>/);
    assert.match(
      html,
      /og:image" content="https:\/\/share\.mulmocast\.com\/Alice_3D\/aaaaaaaaaa\/card\.png\?v=\d+"/,
    );
    const card = await get(env, `${SHARE}/Alice_3D/aaaaaaaaaa/card.png`);
    assert.deepEqual(
      [...new Uint8Array(await card.arrayBuffer())],
      [137, 80, 78, 71],
    );
    // Their page lists what was on it, and not what they had taken off.
    const theirs = await (await get(env, `${SHARE}/Alice_3D`)).text();
    assert.match(theirs, /A cube<\/span><small>3D model · 2026-12-02/);
    assert.doesNotMatch(theirs, /Off my page/);
    assert.equal((await get(env, `${SHARE}/Alice_3D/bbbbbbbbbb`)).status, 200);
  });

  it("answers ShapeScript's hosts where they have its address, and a new one at its own", async () => {
    const { env, token } = await moved();
    for (const address of [`${BEGAN}/mcp`, `${SHARE}/mcp/shapescript`]) {
      const listed = await rpc(env, address, "tools/list");
      assert.deepEqual(
        (listed.result.tools as { name: string }[]).map((tool) => tool.name),
        [
          "get_shapescript_guide",
          "check_shapescript",
          "present_shapescript",
          "show_shapescript",
          "share_shapescript",
        ],
        address,
      );
    }
    // The host connected before is still signed in, at the address it has…
    const shown = await rpc(
      env,
      `${BEGAN}/mcp`,
      "tools/call",
      {
        name: "share_shapescript",
        arguments: {
          title: "A cube",
          script: "cube",
          update: "aaaaaaaaaa",
          acceptLicense: true,
        },
      },
      token,
    );
    assert.equal(shown.status, 200);
    const content = shown.result.structuredContent as {
      updated: boolean;
      url: string;
    };
    // …and what it shares is at the address the site shows it at now.
    assert.deepEqual(
      [content.updated, content.url],
      [true, `${SHARE}/Alice_3D/aaaaaaaaaa`],
    );
    // That token is for that address: at the new one the host connects anew.
    const elsewhere = await rpc(
      env,
      `${SHARE}/mcp/shapescript`,
      "tools/list",
      {},
      token,
    );
    assert.equal(elsewhere.status, 401);
    // Somebody not signed in is asked to, for the server they called.
    const nobody = await rpc(env, `${SHARE}/mcp/shapescript`, "tools/call", {
      name: "share_shapescript",
      arguments: { title: "A cube", script: "cube", acceptLicense: true },
    });
    assert.match(
      String(
        (nobody.result._meta as Record<string, string[]>)[
          "mcp/www_authenticate"
        ]?.[0],
      ),
      /resource_metadata="https:\/\/share\.mulmocast\.com\/\.well-known\/oauth-protected-resource\/mcp\/shapescript", scope="works:share"/,
    );
  });

  it("lets a host that found the server where it began find it there again", async () => {
    const { env } = await moved();
    const found = (await (
      await get(env, `${BEGAN}/.well-known/oauth-protected-resource`)
    ).json()) as { resource: string; authorization_servers: string[] };
    assert.deepEqual(
      [found.resource, found.authorization_servers],
      [`${BEGAN}/mcp`, [BEGAN]],
    );
    // It asks to sign somebody in without saying for which server, as then.
    const client = (
      (await (
        await answer(
          new Request(`${BEGAN}/oauth/register`, {
            method: "POST",
            body: JSON.stringify({
              redirect_uris: ["https://host.example/cb"],
            }),
          }),
          env,
        )
      ).json()) as { client_id: string }
    ).client_id;
    const begun = await get(
      env,
      `${BEGAN}/oauth/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: client,
        redirect_uri: "https://host.example/cb",
        code_challenge: "c".repeat(43),
        code_challenge_method: "S256",
        scope: "shapes:share",
      })}`,
    );
    assert.match(
      begun.headers.get("location") ?? "",
      /^https:\/\/shapescript\.mulmocast\.com\/oauth\/authorize\?request=/,
    );
    assert.deepEqual(
      (
        await env.db
          ?.prepare("SELECT resource FROM oauth_requests")
          .all<{ resource: string }>()
      )?.results.map((row) => row.resource),
      [`${BEGAN}/mcp`],
    );
  });

  it("opens a model shared before, by the address it had then", async () => {
    const { env } = await moved();
    const opened = await rpc(env, `${SHARE}/mcp/shapescript`, "tools/call", {
      name: "show_shapescript",
      arguments: { shape: `${BEGAN}/shapes/Alice_3D/aaaaaaaaaa` },
    });
    const content = opened.result.structuredContent as {
      title: string;
      url: string;
    };
    assert.deepEqual(
      [content.title, content.url],
      ["A cube", `${SHARE}/Alice_3D/aaaaaaaaaa`],
    );
  });

  it("says on its front page where a new host is connected", async () => {
    const { env } = await moved();
    const html = await (await get(env, `${SHARE}/`)).text();
    assert.match(html, /<h1>Mulmocast<\/h1>/);
    assert.match(
      html,
      /<code>https:\/\/share\.mulmocast\.com\/mcp\/shapescript<\/code>/,
    );
    assert.doesNotMatch(html, /mulmocast\.com\/mcp<\/code>/);
    const site = siteOf([]);
    assert.deepEqual(
      [site.scope, site.formerScopes, site.key],
      ["works:share", ["shapes:share"], "ss"],
    );
  });
});
