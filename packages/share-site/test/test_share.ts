import { sharedViewMap } from "@gui-chat-plugin/shapescript-mcp";
import {
  textureResponse,
  sweepTextures,
  type TextureBindings,
} from "../src/textureStore";
// The one site, as it is deployed: its database made by the migrations (and
// what was shared before the second of them kept), ShapeScript's server at
// the address it has now and at the one it began with, and the pages of the
// site as it began sent on to where they are now.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import zlib from "node:zlib";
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
  it("make the tables @gui-chat-plugin/mcp-site reads and writes, and the avatars'", () => {
    const made = database(...MIGRATIONS);
    const shared = database(SCHEMA);
    const laid = (db: Db) =>
      db.raw
        .prepare(
          "SELECT type, name, tbl_name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
        )
        .all()
        .map((row) => ({
          type: row.type,
          name: row.name,
          tbl_name: row.tbl_name,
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
    // `avatars` (0003) is this site's own; all else is mcp-site's.
    const own = laid(made).filter((row) => row.tbl_name === "avatars");
    const rest = laid(made).filter((row) => row.tbl_name !== "avatars");
    assert.deepEqual(rest, laid(shared));
    assert.ok(rest.length >= 15);
    assert.deepEqual(
      own.map((row) => `${String(row.type)} ${String(row.name)}`),
      ["index avatars_listed", "index avatars_user", "table avatars"],
    );
  });

  it("keep what was shared when the site was ShapeScript's alone, as 3D models", async () => {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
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
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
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
    // (The kind's own name for what a model is made with: shapescript-mcp's.)
    assert.match(html, /<title>A cube — Mulmo3D<\/title>/);
    assert.doesNotMatch(html, /<title>[^<]*ShapeScript/);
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
          "list_features",
          "get_feature",
          "search_features",
          "check_shapescript",
          "present_shapescript",
          "list_characters",
          "get_motion_info",
          "list_shots",
          "search_shots",
          "get_shot",
          "get_timeline",
          "get_exploded_view",
          "show_shapescript",
          "search_parts",
          "get_part",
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

  it("is named Mulmo3D to a host, at the address it has and at its own", async () => {
    const { env } = await moved();
    const told = async (address: string): Promise<Record<string, unknown>> => {
      const answered = await get(env, address);
      assert.equal(answered.status, 200, address);
      return (await answered.json()) as Record<string, unknown>;
    };
    const WELL_KNOWN = "/.well-known/oauth-protected-resource";
    // What it is called changed; what a host checks and asks for did not.
    for (const [asked, resource] of [
      [`${SHARE}${WELL_KNOWN}/mcp/shapescript`, `${SHARE}/mcp/shapescript`],
      [`${SHARE}${WELL_KNOWN}/mcp`, `${SHARE}/mcp`],
      [`${SHARE}${WELL_KNOWN}`, `${SHARE}/mcp`],
      [`${BEGAN}${WELL_KNOWN}/mcp`, `${BEGAN}/mcp`],
      [`${BEGAN}${WELL_KNOWN}`, `${BEGAN}/mcp`],
      [`${BEGAN}${WELL_KNOWN}/mcp/shapescript`, `${BEGAN}/mcp/shapescript`],
    ] as const)
      assert.deepEqual(
        await told(asked),
        {
          resource,
          authorization_servers: [new URL(asked).origin],
          scopes_supported: ["works:share"],
          bearer_methods_supported: ["header"],
          resource_name: "Mulmo3D",
        },
        asked,
      );
    for (const origin of [SHARE, BEGAN]) {
      const server = await told(
        `${origin}/.well-known/oauth-authorization-server`,
      );
      assert.deepEqual(
        [
          server.issuer,
          server.authorization_endpoint,
          server.token_endpoint,
          server.registration_endpoint,
          server.scopes_supported,
        ],
        [
          origin,
          `${origin}/oauth/authorize`,
          `${origin}/oauth/token`,
          `${origin}/oauth/register`,
          ["works:share"],
        ],
      );
    }
    assert.deepEqual(
      siteOf([], SHARE, true).servers.map((server) => [
        server.path,
        server.name,
      ]),
      [
        ["/mcp/shapescript", "Mulmo3D"],
        ["/mcp/yomiscript", "YomiScript"],
        ["/mcp", "Mulmo3D"],
      ],
    );
    // The server still says the name hosts know it by: that is its own.
    const begun = await rpc(env, `${SHARE}/mcp/shapescript`, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "host", version: "1" },
    });
    assert.equal(
      (begun.result.serverInfo as { name: string }).name,
      "shapescript",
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
    assert.match(html, /<h2>Mulmo3D<\/h2>/);
    assert.doesNotMatch(html, /ShapeScript/);
    const site = siteOf([]);
    assert.deepEqual(
      [site.scope, site.formerScopes, site.key],
      ["works:share", ["shapes:share"], "ss"],
    );
  });
});

describe("a character's pictures, through the deployed path", () => {
  /** A 4 × 4 RGBA PNG of one colour. */
  const png = (): Uint8Array => {
    const raw = new Uint8Array((4 * 4 + 1) * 4);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++)
        raw.set([240, 200, 180, 255], y * 17 + 1 + x * 4);
    const chunk = (type: string, data: Uint8Array): Buffer => {
      const body = Buffer.concat([Buffer.from(type), data]);
      const out = Buffer.alloc(12 + data.length);
      out.writeUInt32BE(data.length, 0);
      body.copy(out, 4);
      out.writeUInt32BE(zlib.crc32(body), 8 + data.length);
      return out;
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(4, 0);
    header.writeUInt32BE(4, 4);
    header.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", header),
      chunk("IDAT", zlib.deflateSync(raw)),
      chunk("IEND", new Uint8Array(0)),
    ]);
  };
  const call = (env: ShareEnv, name: string, args: Record<string, unknown>) =>
    rpc(env, `${SHARE}/mcp/shapescript`, "tools/call", {
      name,
      arguments: args,
    });

  it("offers the file inputs the host fills, and reads them from its own file service alone", async () => {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    const asked: string[] = [];
    const env: ShareEnv = {
      ...envOf(db),
      fetch: (async (input: RequestInfo | URL) => {
        asked.push(String(input));
        return new Response(png() as BodyInit, {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      }) as typeof fetch,
    };
    const listed = await rpc(env, `${SHARE}/mcp/shapescript`, "tools/list");
    const tools = listed.result.tools as {
      name: string;
      inputSchema: { properties: Record<string, unknown> };
      _meta?: Record<string, unknown>;
    }[];
    for (const name of ["check_shapescript", "present_shapescript"]) {
      const tool = tools.find((one) => one.name === name);
      assert.deepEqual(tool?._meta?.["openai/fileParams"], [
        "frontImage",
        "sideImage",
        "textureImage",
      ]);
      assert.ok(tool?.inputSchema.properties.frontImage);
      assert.ok(tool?.inputSchema.properties.sideImage);
      assert.ok(tool?.inputSchema.properties.textureImage);
    }
    const publish = tools.find((one) => one.name === "share_shapescript");
    assert.deepEqual(publish?._meta?.["openai/fileParams"], ["textureImage"]);
    const script =
      'rig anime {\n  animeHead {\n    front "front.png"\n    side "side.png" facing right\n  }\n}';
    const file = (name: string) => ({
      download_url: `https://files.oaiusercontent.com/${name}?sig=SECRET`,
      file_id: `file_${name}`,
      mime_type: "image/png",
      file_name: `${name}.png`,
    });
    const result = await call(env, "check_shapescript", {
      script,
      frontImage: file("front"),
      sideImage: file("side"),
    });
    const said = JSON.stringify(result.result.content);
    assert.notEqual(result.result.isError, true, said);
    assert.match(said, /frontImage as \\"front.png\\"/);
    assert.equal(asked.length, 2);
    assert.ok(
      asked.every((url) => url.startsWith("https://files.oaiusercontent.com/")),
    );
    assert.doesNotMatch(said, /SECRET|file_front/);
    // Any other address is refused, and nothing is fetched for it.
    asked.length = 0;
    const other = await call(env, "check_shapescript", {
      script,
      frontImage: { download_url: "https://evil.example/a.png", file_id: "f" },
    });
    assert.equal(other.result.isError, true);
    assert.equal(asked.length, 0);
    assert.doesNotMatch(JSON.stringify(other.result), /evil\.example/);
  });
});

it("serves only the current visible version and retries failed R2 cleanup", async () => {
  const { db } = await before();
  for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
  const key = "permanent/" + "b".repeat(32) + "-2-1-456.png";
  const bytes = new Uint8Array([1, 2, 3]);
  const deleted: string[] = [];
  const bucket: TextureBindings["TEXTURES"] = {
    async put() {},
    async head() {
      return null;
    },
    async get(path) {
      assert.equal(path, key);
      return {
        uploaded: new Date(0),
        size: bytes.length,
        body: new Blob([bytes]).stream(),
        arrayBuffer: async () => bytes.buffer,
      };
    },
    async delete(keys) {
      deleted.push(...keys);
    },
  };
  const bindings = {
    DB: db,
    TEXTURES: bucket,
    SHARE_ORIGIN: SHARE,
    IMAGES: {
      info: async () => ({ format: "png" }),
      input: () => {
        throw Error();
      },
    },
    TEXTURE_LIMIT: { limit: async () => ({ success: true }) },
  };
  const get = () =>
    textureResponse(
      new Request(SHARE + "/api/textures/aaaaaaaaaa/" + key),
      bindings,
    );
  const alias = sharedViewMap(SHARE, "aaaaaaaaaa", key).url;
  const preview = (url = alias) => textureResponse(new Request(url), bindings);
  assert.equal((await preview()).status, 404);
  db.raw.prepare("INSERT INTO texture_gc(asset_key) VALUES (?)").run(key);
  assert.equal((await get()).status, 404);
  db.raw.prepare("UPDATE works SET asset_key=? WHERE id='aaaaaaaaaa'").run(key);
  await sweepTextures(db, bucket);
  assert.deepEqual(deleted, []);
  assert.deepEqual(
    new Uint8Array(await (await preview()).arrayBuffer()),
    bytes,
  );
  assert.equal(
    (await preview(alias.replace(/token=.*/, "token=" + "a".repeat(32))))
      .status,
    404,
  );
  const res = await get();
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), bytes);
  db.raw.exec("UPDATE works SET hidden=1");
  assert.equal((await preview()).status, 404);
  assert.equal((await get()).status, 404);
  const publishPart = db.raw.prepare(
    "UPDATE works SET part=?,asset_key=?,hidden=0 WHERE id='aaaaaaaaaa'",
  );
  publishPart.run(
    JSON.stringify({ path: "alice/ball", version: 1, textureKey: key }),
    key,
  );
  publishPart.run(JSON.stringify({ path: "alice/ball", version: 2 }), null);
  assert.equal((await preview()).status, 200);
  assert.equal((await get()).status, 404);
  await sweepTextures(db, bucket);
  assert.deepEqual(deleted, []);
  db.raw.exec("UPDATE works SET listed=0 WHERE id='aaaaaaaaaa'");
  assert.equal((await preview()).status, 404);
  db.raw.exec("DELETE FROM works WHERE id='aaaaaaaaaa'");
  assert.equal((await preview()).status, 404);
  assert.equal((await get()).status, 404);
  await assert.rejects(
    sweepTextures(db, {
      ...bucket,
      delete: async () => {
        throw Error("offline");
      },
    }),
  );
  await sweepTextures(db, bucket);
  await sweepTextures(db, bucket);
  assert.deepEqual(deleted, [key]);
});

describe("browser movie recording", () => {
  it("serves a model-free shell and restricts the draft to its signed-in owner", async () => {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    const env = envOf(db);
    const token = "a".repeat(40);
    const hash = Buffer.from(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
    ).toString("hex");
    db.raw
      .prepare("INSERT INTO sessions VALUES (?, 'u1', 4000000000, 'then')")
      .run(hash);
    const shell = await answer(
      new Request(SHARE + "/movie/open/dddddddddddd"),
      env,
    );
    assert.equal(shell.headers.get("x-frame-options"), "DENY");
    const html = await shell.text();
    assert.match(html, /<body data-movie>/);
    assert.doesNotMatch(html, /A draft/);
    const read = (signed = true) =>
      answer(
        new Request(SHARE + "/api/movie/dddddddddddd", {
          headers: signed ? { cookie: "__Host-ss_session=" + token } : {},
        }),
        env,
      );
    assert.equal((await read(false)).status, 401);
    const owner = await read();
    assert.match(owner.headers.get("cache-control") ?? "", /no-store/);
    assert.deepEqual(await owner.json(), { title: "A draft", script: "cone" });
    db.raw.exec("UPDATE drafts SET expires_at=1");
    assert.equal((await read()).status, 404);
    db.raw.exec(
      "INSERT INTO users (id, handle, handle_lower, display_name, blocked, created_at, updated_at) VALUES ('u2','Bob','bob','Bob',0,'then','then')",
    );
    db.raw.exec("UPDATE drafts SET user_id='u2', expires_at=4000000000");
    assert.equal((await read()).status, 404);
  });
});
