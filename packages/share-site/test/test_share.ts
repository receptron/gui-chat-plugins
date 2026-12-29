import { sharedViewMap, encodePng } from "@gui-chat-plugin/shapescript-mcp";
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
import { challengeOf } from "@gui-chat-plugin/mcp-site";
import { database, fakeX } from "@gui-chat-plugin/mcp-site/testing";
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

/** Every address the 3D server answers at. */
const SERVED = [
  `${SHARE}/mcp/mulmo3d`,
  `${SHARE}/mcp/shapescript`,
  `${SHARE}/mcp`,
  `${BEGAN}/mcp/mulmo3d`,
  `${BEGAN}/mcp/shapescript`,
  `${BEGAN}/mcp`,
];
const sha = async (text: string): Promise<string> =>
  Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  ).toString("hex");
/** The token of the host `connected` signs in at `address`: one for each
 *  address, as a token is. */
const hostAt = async (address: string): Promise<string> =>
  `sso_${(await sha(`host ${address.replace(/\/+$/, "")}`)).slice(0, 48)}`;
/** Signs a host in for Alice at each address the 3D server answers at: it
 *  answers nobody else. */
async function connected(db: Db): Promise<void> {
  for (const address of SERVED)
    db.raw
      .prepare(
        "INSERT INTO oauth_tokens (token_hash, client_id, user_id, resource, expires_at, created_at) VALUES (?, 'c1', 'u1', ?, 4000000000, 'then')",
      )
      .run(await sha(await hostAt(address)), address);
}

/** Asks the server at `address`, as the host `connected` signed in there;
 *  with a `token`, as that one's; with null, as nobody. */
const rpc = async (
  env: ShareEnv,
  address: string,
  method: string,
  params: Record<string, unknown> = {},
  token?: string | null,
): Promise<{ status: number; result: Record<string, unknown> }> => {
  const sent = token === undefined ? await hostAt(address) : token;
  const answered = await answer(
    new Request(address, {
      method: "POST",
      headers: sent ? { authorization: `Bearer ${sent}` } : {},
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
    await connected(db);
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
    for (const address of [
      `${BEGAN}/mcp`,
      `${SHARE}/mcp/shapescript`,
      `${SHARE}/mcp/mulmo3d`,
    ]) {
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
          "list_drafts",
          "get_draft_info",
          "get_draft_source",
          "edit_draft",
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
    // Somebody not signed in is asked to, for the server they called, before
    // anything they ask is answered.
    const nobody = await answer(
      new Request(`${SHARE}/mcp/shapescript`, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      env,
    );
    assert.equal(nobody.status, 401);
    assert.equal(
      nobody.headers.get("www-authenticate"),
      `Bearer resource_metadata="${SHARE}/.well-known/oauth-protected-resource/mcp/shapescript", scope="works:share"`,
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
      [`${SHARE}${WELL_KNOWN}/mcp/mulmo3d`, `${SHARE}/mcp/mulmo3d`],
      [`${BEGAN}${WELL_KNOWN}/mcp/mulmo3d`, `${BEGAN}/mcp/mulmo3d`],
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
        ["/mcp/mulmo3d", "Mulmo3D"],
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
    // The address a new host is given, once; the ones kept for the hosts
    // that have them are not offered.
    assert.deepEqual(html.match(/<code>[^<]*<\/code>/g), [
      "<code>https://share.mulmocast.com/mcp/mulmo3d</code>",
    ]);
    assert.equal(html.split("/mcp/mulmo3d").length - 1, 1);
    assert.doesNotMatch(html, /\/mcp\/shapescript|mulmocast\.com\/mcp</);
    assert.match(html, /<h2>Mulmo3D<\/h2>/);
    assert.doesNotMatch(html, /ShapeScript/);
    const site = siteOf([]);
    assert.deepEqual(
      [site.scope, site.formerScopes, site.key],
      ["works:share", ["shapes:share"], "ss"],
    );
  });

  // A host as one is: it knows the address it was given and nothing else,
  // and finds the rest by asking. Somebody's browser is `cookie`.
  const REDIRECT = "https://host.example/cb";
  const VERIFIER = "v".repeat(64);
  const signedIn = (db: Db): ShareEnv => ({
    ...envOf(db),
    outside: fakeX({ id: "2002", username: "Bob_3D", name: "Bob" }),
  });
  const cookiesOf = (response: Response): string =>
    response.headers
      .getSetCookie()
      .map((one) => one.split(";")[0])
      .filter((one) => !one?.endsWith("="))
      .join("; ");
  const signIn = async (env: ShareEnv, origin: string): Promise<string> => {
    const started = await get(env, `${origin}/api/auth/x/start`);
    const state = new URL(
      started.headers.get("location") ?? "",
    ).searchParams.get("state");
    return cookiesOf(
      await answer(
        new Request(`${origin}/api/auth/x/callback?code=c&state=${state}`, {
          headers: { cookie: cookiesOf(started) },
        }),
        env,
      ),
    );
  };
  const json = async <T>(response: Response): Promise<T> =>
    (await response.json()) as T;
  /** What the server at `address` tells a host that is not signed in. */
  const asked = async (env: ShareEnv, address: string): Promise<string> => {
    const nobody = await answer(
      new Request(address, {
        method: "POST",
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {},
        }),
      }),
      env,
    );
    assert.equal(nobody.status, 401, address);
    return String(nobody.headers.get("www-authenticate"));
  };
  /** The host connects to `address`, from the challenge to the code: where
   *  each next thing is, it is told. */
  const allowed = async (
    env: ShareEnv,
    address: string,
    cookie: string,
  ): Promise<{
    client: string;
    code: string;
    tokenEndpoint: string;
    resource: string;
    name: unknown;
  }> => {
    const found = /resource_metadata="([^"]+)"/.exec(
      await asked(env, address),
    )?.[1];
    assert.ok(found, address);
    const metadata = await json<{
      resource: string;
      authorization_servers: string[];
      resource_name: string;
    }>(await get(env, found));
    const server = await json<Record<string, string>>(
      await get(
        env,
        `${metadata.authorization_servers[0]}/.well-known/oauth-authorization-server`,
      ),
    );
    const client = (
      await json<{ client_id: string }>(
        await answer(
          new Request(String(server.registration_endpoint), {
            method: "POST",
            body: JSON.stringify({ redirect_uris: [REDIRECT] }),
          }),
          env,
        ),
      )
    ).client_id;
    const begun = await get(
      env,
      `${server.authorization_endpoint}?${new URLSearchParams({
        response_type: "code",
        client_id: client,
        redirect_uri: REDIRECT,
        code_challenge: await challengeOf(VERIFIER),
        code_challenge_method: "S256",
        scope: "works:share",
        state: "s1",
        resource: metadata.resource,
      })}`,
    );
    const asking = begun.headers.get("location") ?? "";
    const page = await (
      await answer(new Request(asking, { headers: { cookie } }), env)
    ).text();
    const fields = Object.fromEntries(
      [...page.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((one) => [
        one[1],
        one[2],
      ]),
    );
    const yes = await answer(
      new Request(String(server.authorization_endpoint), {
        method: "POST",
        headers: { cookie, origin: new URL(asking).origin },
        body: new URLSearchParams({ ...fields, answer: "yes" }).toString(),
      }),
      env,
    );
    const back = new URL(yes.headers.get("location") ?? "");
    assert.equal(`${back.origin}${back.pathname}`, REDIRECT);
    assert.equal(back.searchParams.get("state"), "s1");
    return {
      client,
      code: back.searchParams.get("code") ?? "",
      tokenEndpoint: String(server.token_endpoint),
      resource: metadata.resource,
      name: metadata.resource_name,
    };
  };
  const traded = async (
    env: ShareEnv,
    given: { client: string; code: string; tokenEndpoint: string },
    resource: string,
  ): Promise<{ status: number; access_token?: string; error?: string }> => {
    const answered = await answer(
      new Request(given.tokenEndpoint, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: given.code,
          code_verifier: VERIFIER,
          client_id: given.client,
          redirect_uri: REDIRECT,
          resource,
        }).toString(),
      }),
      env,
    );
    return {
      status: answered.status,
      ...(await json<{ access_token?: string; error?: string }>(answered)),
    };
  };
  const MULMO3D_AT = `${SHARE}/mcp/mulmo3d`;
  const ALL = [
    MULMO3D_AT,
    `${SHARE}/mcp/shapescript`,
    `${SHARE}/mcp`,
    `${BEGAN}/mcp`,
  ];

  it("is the same server at /mcp/mulmo3d, answered there and not sent on", async () => {
    const { env } = await moved();
    const start = {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "host", version: "1" },
    };
    const direct = await answer(
      new Request(MULMO3D_AT, {
        method: "POST",
        headers: { authorization: `Bearer ${await hostAt(MULMO3D_AT)}` },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: start,
        }),
      }),
      env,
    );
    assert.equal(direct.status, 200);
    assert.equal(direct.headers.get("location"), null);
    const here = {
      begun: await rpc(env, MULMO3D_AT, "initialize", start),
      tools: await rpc(env, MULMO3D_AT, "tools/list"),
      resources: await rpc(env, MULMO3D_AT, "resources/list"),
    };
    // What it says it is, is what hosts have: the identifier it began with.
    const info = here.begun.result.serverInfo as Record<string, string>;
    assert.deepEqual([info.name, info.title], ["shapescript", "Mulmo3D"]);
    const names = (here.tools.result.tools as { name: string }[]).map(
      (tool) => tool.name,
    );
    assert.equal(names.length, 21);
    assert.ok(names.includes("present_shapescript"));
    assert.ok(names.includes("share_shapescript"));
    const views = here.resources.result.resources as { uri: string }[];
    assert.ok(views.length > 0);
    assert.ok(views.every((one) => one.uri.startsWith("ui://shapescript/")));
    // The same server and the same view at each address, to the letter.
    for (const address of ALL.slice(1)) {
      assert.deepEqual(
        await rpc(env, address, "initialize", start),
        here.begun,
        address,
      );
      assert.deepEqual(await rpc(env, address, "tools/list"), here.tools);
      assert.deepEqual(
        await rpc(env, address, "resources/list"),
        here.resources,
      );
    }
    const uri = views[0]?.uri;
    const view = await rpc(env, MULMO3D_AT, "resources/read", { uri });
    assert.match(JSON.stringify(view.result), /id=\\"stage\\"/);
    assert.deepEqual(
      await rpc(env, `${SHARE}/mcp/shapescript`, "resources/read", { uri }),
      view,
    );
    // A slash after it is the same address; a longer one is not the server.
    assert.equal((await rpc(env, `${MULMO3D_AT}/`, "tools/list")).status, 200);
    for (const not of ["/mcp/mulmo3d/x", "/mcp/Mulmo3D", "/mcp/mulmo3dscript"])
      assert.equal(
        (await rpc(env, `${SHARE}${not}`, "tools/list")).status,
        404,
        not,
      );
  });

  it("asks a host at each address to sign in for that address", async () => {
    const { env } = await moved();
    for (const address of ALL) {
      const { origin, pathname } = new URL(address);
      // (No token is no error: only where to get one, and for what.)
      assert.equal(
        await asked(env, address),
        `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${pathname}", scope="works:share"`,
        address,
      );
      // Whatever a host with no token sends is not read: not a request that
      // is no JSON, and not one that is not a POST.
      for (const init of [{ method: "POST", body: "{" }, { method: "GET" }]) {
        const unread = await answer(new Request(address, init), env);
        assert.equal(unread.status, 401, address);
        assert.match(
          unread.headers.get("www-authenticate") ?? "",
          /^Bearer resource_metadata="/,
        );
        assert.equal(unread.headers.get("access-control-allow-origin"), "*");
        assert.match(
          unread.headers.get("access-control-expose-headers") ?? "",
          /www-authenticate/,
        );
      }
      // A host's browser asks first what it may send, and is told as ever.
      const asking = await answer(
        new Request(address, { method: "OPTIONS" }),
        env,
      );
      assert.equal(asking.status, 204, address);
      assert.equal(asking.headers.get("www-authenticate"), null);
      assert.match(
        asking.headers.get("access-control-allow-headers") ?? "",
        /authorization/,
      );
      // And what it is sent to is there for anybody to read.
      assert.equal(
        (
          await get(
            env,
            `${origin}/.well-known/oauth-protected-resource${pathname}`,
          )
        ).status,
        200,
        address,
      );
      // Signed in, it is answered.
      assert.equal((await rpc(env, address, "tools/list")).status, 200);
    }
    // The pages around the server are anybody's, as they were.
    assert.equal((await get(env, `${SHARE}/`)).status, 200);
    // A token that is nobody's is refused, with the same asking.
    const refused = await answer(
      new Request(MULMO3D_AT, {
        method: "POST",
        headers: { authorization: `Bearer sso_${"x".repeat(48)}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      env,
    );
    assert.equal(refused.status, 401);
    assert.match(
      refused.headers.get("www-authenticate") ?? "",
      /resource_metadata="https:\/\/share\.mulmocast\.com\/\.well-known\/oauth-protected-resource\/mcp\/mulmo3d"/,
    );
  });

  it("signs a host in at /mcp/mulmo3d, for that address alone", async () => {
    const { db, token: old } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    const env = signedIn(db);
    const cookie = await signIn(env, SHARE);
    assert.match(cookie, /^__Host-ss_session=/);

    const given = await allowed(env, MULMO3D_AT, cookie);
    assert.deepEqual([given.resource, given.name], [MULMO3D_AT, "Mulmo3D"]);
    const got = await traded(env, given, MULMO3D_AT);
    assert.equal(got.status, 200);
    const token = String(got.access_token);
    assert.match(token, /^sso_[A-Za-z0-9]{48}$/);
    assert.deepEqual(
      (
        await db
          .prepare(
            "SELECT resource FROM oauth_tokens WHERE resource LIKE '%mulmo3d'",
          )
          .all<{ resource: string }>()
      ).results.map((row) => row.resource),
      [MULMO3D_AT],
    );

    // The host shares with it, as whoever said yes.
    const shared = await rpc(
      env,
      MULMO3D_AT,
      "tools/call",
      {
        name: "share_shapescript",
        arguments: { title: "A ball", script: "sphere", acceptLicense: true },
      },
      token,
    );
    assert.equal(shared.status, 200);
    assert.match(
      String((shared.result.structuredContent as { url: string }).url),
      /^https:\/\/share\.mulmocast\.com\/Bob_3D\/[A-Za-z0-9]+$/,
    );

    // It is for that address: nowhere else, not even the same server's
    // other addresses, nor the same path at the other domain.
    for (const elsewhere of [
      ...ALL.slice(1),
      `${BEGAN}/mcp/mulmo3d`,
      `${BEGAN}/mcp/shapescript`,
    ])
      assert.equal(
        (await rpc(env, elsewhere, "tools/list", {}, token)).status,
        401,
        elsewhere,
      );
    // And a token from before is for the address it was got at, still.
    assert.equal(
      (await rpc(env, `${BEGAN}/mcp`, "tools/list", {}, old)).status,
      200,
    );
    assert.equal(
      (await rpc(env, MULMO3D_AT, "tools/list", {}, old)).status,
      401,
    );

    // The two addresses hosts had sign one in as they did, each for itself.
    for (const address of [`${SHARE}/mcp/shapescript`, `${SHARE}/mcp`]) {
      const again = await allowed(env, address, cookie);
      assert.equal(again.resource, address);
      const theirs = String((await traded(env, again, address)).access_token);
      assert.equal(
        (await rpc(env, address, "tools/list", {}, theirs)).status,
        200,
        address,
      );
      assert.equal(
        (await rpc(env, MULMO3D_AT, "tools/list", {}, theirs)).status,
        401,
        address,
      );
    }
  });

  it("does not trade a code asked for one address as another's", async () => {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    const env = signedIn(db);
    const cookie = await signIn(env, SHARE);
    for (const [from, as] of [
      [MULMO3D_AT, `${SHARE}/mcp/shapescript`],
      [MULMO3D_AT, `${SHARE}/mcp`],
      // (The site itself means /mcp, which this code was not asked for.)
      [MULMO3D_AT, SHARE],
      [`${SHARE}/mcp/shapescript`, MULMO3D_AT],
      [`${SHARE}/mcp`, MULMO3D_AT],
    ] as const) {
      const given = await allowed(env, from, cookie);
      const got = await traded(env, given, as);
      assert.deepEqual(
        [got.status, got.error, got.access_token],
        [400, "invalid_target", undefined],
        `${from} as ${as}`,
      );
      // (And the code is spent.)
      assert.equal((await traded(env, given, from)).error, "invalid_grant");
    }
    assert.deepEqual(
      (
        await db
          .prepare("SELECT resource FROM oauth_tokens WHERE user_id != 'u1'")
          .all()
      ).results,
      [],
    );
  });

  it("means /mcp alone when a host names no server", async () => {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    const env = signedIn(db);
    assert.deepEqual(
      siteOf([], SHARE, true)
        .servers.filter((server) => server.unnamed)
        .map((server) => server.path),
      ["/mcp"],
    );
    const client = (
      await json<{ client_id: string }>(
        await answer(
          new Request(`${SHARE}/oauth/register`, {
            method: "POST",
            body: JSON.stringify({ redirect_uris: [REDIRECT] }),
          }),
          env,
        ),
      )
    ).client_id;
    const begin = async (resource?: string): Promise<URL> =>
      new URL(
        (
          await get(
            env,
            `${SHARE}/oauth/authorize?${new URLSearchParams({
              response_type: "code",
              client_id: client,
              redirect_uri: REDIRECT,
              code_challenge: await challengeOf(VERIFIER),
              code_challenge_method: "S256",
              ...(resource ? { resource } : {}),
            })}`,
          )
        ).headers.get("location") ?? "",
      );
    const kept = async (to: URL): Promise<unknown> =>
      (
        await db
          .prepare("SELECT resource FROM oauth_requests WHERE id = ?")
          .bind(to.searchParams.get("request"))
          .first<{ resource: string }>()
      )?.resource;
    assert.equal(await kept(await begin()), `${SHARE}/mcp`);
    assert.equal(await kept(await begin(SHARE)), `${SHARE}/mcp`);
    assert.equal(await kept(await begin(MULMO3D_AT)), MULMO3D_AT);
    assert.equal(await kept(await begin(`${MULMO3D_AT}/`)), MULMO3D_AT);
    // An address that is no server's is nobody's, whatever it begins with.
    for (const not of [
      `${SHARE}/mcp/mulmo3d/x`,
      `${SHARE}/mcp/mulmo`,
      `${SHARE}/mcp/Mulmo3D`,
      "https://elsewhere.example/mcp/mulmo3d",
    ]) {
      const back = await begin(not);
      assert.equal(back.searchParams.get("error"), "invalid_target", not);
      assert.equal(
        back.searchParams.get("error_description"),
        `the resource here is ${MULMO3D_AT} or ${SHARE}/mcp/shapescript or ${SHARE}/mcp`,
      );
    }
    assert.equal(
      (
        await get(
          env,
          `${SHARE}/.well-known/oauth-protected-resource/mcp/mulmo3d/x`,
        )
      ).status,
      404,
    );
  });

  it("leaves YomiScript where and as it was", async () => {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    const sent: Request[] = [];
    const env: ShareEnv = {
      ...envOf(db),
      yomiscript: {
        origin: "https://voice.example.org",
        key: "internal",
        send: async (request) => {
          sent.push(request);
          return Response.json({ jsonrpc: "2.0", id: 1, result: { voice: 1 } });
        },
      },
    };
    await connected(db);
    const call = (address: string, token?: string): Promise<Response> =>
      answer(
        new Request(address, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        }),
        env,
      );
    // (With no token: signing in before asking is the 3D server's alone.)
    const voiced = await call(`${SHARE}/mcp/yomiscript`);
    assert.deepEqual(
      [voiced.status, await voiced.json()],
      [200, { jsonrpc: "2.0", id: 1, result: { voice: 1 } }],
    );
    assert.deepEqual(
      sent.map((request) => request.url),
      ["https://voice.example.org/mcp"],
    );
    // The 3D server's addresses are the 3D server's, with it there or not.
    for (const address of ALL) {
      const listed = await json<{ result: { tools: { name: string }[] } }>(
        await call(address, await hostAt(address)),
      );
      assert.equal(listed.result.tools.length, 21, address);
    }
    assert.equal(sent.length, 1);
    assert.deepEqual(
      await json(
        await get(
          env,
          `${SHARE}/.well-known/oauth-protected-resource/mcp/yomiscript`,
        ),
      ),
      {
        resource: `${SHARE}/mcp/yomiscript`,
        authorization_servers: [SHARE],
        scopes_supported: ["works:share"],
        bearer_methods_supported: ["header"],
        resource_name: "YomiScript",
      },
    );
    const html = await (await get(env, `${SHARE}/`)).text();
    assert.deepEqual(html.match(/<code>[^<]*<\/code>/g), [
      "<code>https://share.mulmocast.com/mcp/mulmo3d</code>",
      "<code>https://share.mulmocast.com/mcp/yomiscript</code>",
    ]);
    // Without its service it is not there, as before.
    assert.equal(
      (
        await answer(
          new Request(`${SHARE}/mcp/yomiscript`, { method: "POST" }),
          envOf(db),
        )
      ).status,
      404,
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
    await connected(db);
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

it("streams motion JSON only for the published work and its current attachment", async () => {
  const { db } = await before();
  for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
  const key = "permanent/" + "a".repeat(32) + ".physics";
  const url = SHARE + "/api/textures/aaaaaaaaaa/" + key;
  const bytes = new TextEncoder().encode('{"version":1}');
  let reads = 0;
  const bindings: TextureBindings & { DB: typeof db } = {
    DB: db,
    SHARE_ORIGIN: SHARE,
    TEXTURE_LIMIT: { limit: async () => ({ success: true }) },
    IMAGES: {
      info: async () => assert.fail(),
      input: () => assert.fail(),
    },
    TEXTURES: {
      list: async () => ({ objects: [], truncated: false }),
      async put() {},
      async delete() {},
      async head() {
        return null;
      },
      async get(path) {
        assert.equal(path, key);
        reads++;
        return {
          uploaded: new Date(),
          size: bytes.length,
          body: new Blob([bytes]).stream(),
          arrayBuffer: async () => assert.fail("buffered a published take"),
        };
      },
    },
  };
  const get = (address = url) =>
    textureResponse(new Request(address), bindings);
  assert.equal((await get()).status, 404);
  db.raw.prepare("UPDATE works SET asset_key=? WHERE id='aaaaaaaaaa'").run(key);
  const result = await get();
  assert.equal(result.headers.get("content-type"), "application/json");
  assert.equal(result.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()), bytes);
  assert.equal((await get(url + "/0.png")).status, 404);
  assert.equal((await get(url.replace(".physics", ".zip"))).status, 404);
  db.raw.exec("UPDATE works SET hidden=1");
  assert.equal((await get()).status, 404);
  assert.equal(reads, 1);
});

it("serves only the current visible version and retries failed R2 cleanup", async () => {
  const { db } = await before();
  for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
  const key = "permanent/" + "b".repeat(32) + "-2-1-456.png";
  const bytes = new Uint8Array([1, 2, 3]);
  const deleted: string[] = [];
  const bucket: TextureBindings["TEXTURES"] = {
    list: async () => ({ objects: [], truncated: false }),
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

it("keeps a terrain part's archive at its address for as long as the version is offered", async () => {
  const { db } = await before();
  for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
  const archive = (n: string) => "permanent/" + n.repeat(32) + ".zip";
  const [first, second, stray] = [archive("c"), archive("d"), archive("e")];
  const kept = new Map([
    [first, new Uint8Array([80, 75, 1])],
    [second, new Uint8Array([80, 75, 2])],
    [stray, new Uint8Array([80, 75, 3])],
  ]);
  const bucket: TextureBindings["TEXTURES"] = {
    list: async () => ({ objects: [], truncated: false }),
    async put() {},
    async head() {
      return null;
    },
    async get(path) {
      const bytes = kept.get(path);
      return bytes
        ? {
            uploaded: new Date(0),
            size: bytes.length,
            body: new Blob([bytes]).stream(),
            arrayBuffer: async () => bytes.buffer,
          }
        : null;
    },
    async delete(keys) {
      for (const key of keys) kept.delete(key);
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
  const get = (key: string, work = "aaaaaaaaaa") =>
    textureResponse(
      new Request(`${SHARE}/api/textures/${work}/${key}`),
      bindings,
    );
  const publish = db.raw.prepare(
    "UPDATE works SET part=?,asset_key=? WHERE id='aaaaaaaaaa'",
  );
  const links = (version: number, more: object) =>
    JSON.stringify({ path: "alice/links", version, ...more });
  publish.run(links(1, { textureKey: first, terrain: true }), first);
  assert.equal((await get(first)).status, 200);
  // Updated with another archive, each version's is where it was published.
  publish.run(links(2, { textureKey: second, terrain: true }), second);
  for (const [key, last] of [
    [first, 1],
    [second, 2],
  ] as const) {
    const res = await get(key);
    assert.equal(res.headers.get("content-type"), "application/zip");
    assert.equal(new Uint8Array(await res.arrayBuffer())[2], last);
  }
  // The superseded archive is queued and kept: a version is pinned to it.
  assert.deepEqual(
    db.raw
      .prepare("SELECT asset_key FROM texture_gc")
      .all()
      .map((row) => row.asset_key),
    [first],
  );
  await sweepTextures(db, bucket);
  assert.equal((await get(first)).status, 200);
  // Nothing else is given at a work's address: an archive no version of it
  // names, one a version names without being a terrain part, another work's.
  assert.equal((await get(stray)).status, 404);
  publish.run(links(3, { textureKey: stray }), second);
  assert.equal((await get(stray)).status, 404);
  db.raw
    .prepare(
      "INSERT INTO works (id, user_id, kind, title, title_key, script, created_at, updated_at) SELECT 'zzzzzzzzzz', user_id, kind, 'Other', 'other', script, created_at, updated_at FROM works WHERE id='aaaaaaaaaa'",
    )
    .run();
  assert.equal((await get(first, "zzzzzzzzzz")).status, 404);
  // Offered as the part is: not off its maker's page, hidden, or once the
  // work is another part's or no part at all.
  for (const [off, on] of [
    ["listed=0", "listed=1"],
    ["hidden=1", "hidden=0"],
  ]) {
    db.raw.exec(`UPDATE works SET ${off} WHERE id='aaaaaaaaaa'`);
    assert.equal((await get(first)).status, 404);
    db.raw.exec(`UPDATE works SET ${on} WHERE id='aaaaaaaaaa'`);
    assert.equal((await get(first)).status, 200);
  }
  db.raw.exec("UPDATE works SET part=NULL WHERE id='aaaaaaaaaa'");
  assert.equal((await get(first)).status, 404);
  assert.equal((await get(second)).status, 200);
  // Deleted, its versions go with it, and then their archives.
  db.raw.exec("DELETE FROM works WHERE id='aaaaaaaaaa'");
  assert.equal((await get(first)).status, 404);
  await sweepTextures(db, bucket);
  assert.deepEqual([...kept.keys()], [stray]);
});

describe("browser movie recording", () => {
  it("restores only pinned, still-public part maps for the owner of a saved draft", async () => {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    const env = envOf(db);
    const token = "a".repeat(40);
    db.raw
      .prepare("INSERT INTO sessions VALUES (?, 'u1', 4000000000, 'then')")
      .run(await sha(token));
    const key = (v: number) =>
      "permanent/" + String(v).repeat(32) + "-2-1-123.png";
    const block = '{ cube { texture "texture.png" } }';
    const ref = "Alice_3D/front@1.0";
    for (const v of [1, 2]) {
      db.raw
        .prepare("UPDATE works SET part=?,asset_key=? WHERE id='aaaaaaaaaa'")
        .run(
          JSON.stringify({
            path: "Alice_3D/front",
            name: "Front",
            block,
            version: v,
            textureKey: key(v),
          }),
          key(v),
        );
    }
    const source = `import "${ref}" as Shop\nShop`;
    const script = `// @part ${ref} (CC BY 4.0)\npart define Shop ${block}\nShop`;
    db.raw.prepare("UPDATE drafts SET source=?,script=?").run(source, script);
    const read = () =>
      answer(
        new Request(SHARE + "/api/movie/dddddddddddd", {
          headers: { cookie: "__Host-ss_session=" + token },
        }),
        env,
      );
    const owner = await read();
    assert.equal(owner.status, 200);
    assert.equal(owner.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await owner.json(), {
      title: "A draft",
      source,
      script,
      partMaps: {
        "texture.png": sharedViewMap(SHARE, "aaaaaaaaaa", key(1)).url,
      },
    });
    // The caller's own images are absent. The imported map must retain its
    // exact slot, leaving both reserved names empty.
    db.raw
      .prepare("UPDATE drafts SET script=?")
      .run(
        "// @reserved-maps texture.png,part-1.png\n" +
          script.replace("texture.png", "part-2.png"),
      );
    const reserved = await read();
    assert.deepEqual(
      ((await reserved.json()) as { partMaps: unknown }).partMaps,
      { "part-2.png": sharedViewMap(SHARE, "aaaaaaaaaa", key(1)).url },
    );
    db.raw.exec("UPDATE works SET listed=0");
    const hidden = await read();
    assert.equal(hidden.status, 404);
    assert.doesNotMatch(await hidden.text(), /api\/textures/);
  });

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

  it("gives the assistant the address a draft plays at, which opens for its owner alone", async () => {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    await connected(db);
    const env = envOf(db);
    const script = "cube {\n    size 1\n    color 1 0 0\n}";
    type Told = {
      isError?: boolean;
      content: { type: string; text?: string }[];
      structuredContent?: { draft?: string; playbackUrl?: string };
      _meta?: { shape?: { title?: string; script?: string } };
    };
    const present = async (
      address: string,
      args: Record<string, unknown>,
      token?: string | null,
    ): Promise<Told> =>
      (
        await rpc(
          env,
          address,
          "tools/call",
          { name: "present_shapescript", arguments: args },
          token,
        )
      ).result as Told;
    const wordsOf = (told: Told): string =>
      told.content.map((part) => part.text ?? "").join("\n");

    const shown = await present(`${SHARE}/mcp/mulmo3d`, {
      title: "A secret cube",
      script,
    });
    assert.notEqual(shown.isError, true, wordsOf(shown));
    const draft = String(shown.structuredContent?.draft);
    assert.match(draft, /^[A-Za-z0-9]{12}$/);
    const address = `${SHARE}/movie/open/${draft}`;
    assert.equal(shown.structuredContent?.playbackUrl, address);
    assert.ok(wordsOf(shown).includes(address), wordsOf(shown));
    assert.doesNotMatch(wordsOf(shown), /is shown to the user/);
    // The view is told the model as before.
    assert.equal(shown._meta?.shape?.script, script);

    // Reopened by its draft, and asked at the address the site began with:
    // the same link, at the site's own origin.
    for (const at of [`${SHARE}/mcp/mulmo3d`, `${BEGAN}/mcp`]) {
      const again = await present(at, { draft });
      assert.notEqual(again.isError, true, wordsOf(again));
      assert.equal(again.structuredContent?.playbackUrl, address, at);
      assert.ok(wordsOf(again).includes(address), at);
    }

    // The link is an address the site answers, with nothing of the model in
    // the page; the model is read by its owner signed in, and nobody else.
    const page = await answer(new Request(address), env);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /<body data-movie>/);
    assert.doesNotMatch(html, /A secret cube|color 1 0 0/);
    const session = async (user: string, token: string) => {
      db.raw
        .prepare("INSERT INTO sessions VALUES (?, ?, 4000000000, 'then')")
        .run(await sha(token), user);
      return "__Host-ss_session=" + token;
    };
    db.raw.exec(
      "INSERT INTO users (id, handle, handle_lower, display_name, blocked, created_at, updated_at) VALUES ('u2','Bob','bob','Bob',0,'then','then')",
    );
    const read = (cookie?: string) =>
      answer(
        new Request(`${SHARE}/api/movie/${draft}`, {
          headers: cookie ? { cookie } : {},
        }),
        env,
      );
    assert.equal((await read()).status, 401);
    assert.equal((await read(await session("u2", "b".repeat(40)))).status, 404);
    const owner = await read(await session("u1", "a".repeat(40)));
    assert.equal(owner.status, 200);
    const kept = (await owner.json()) as { title: string; script: string };
    assert.deepEqual([kept.title, kept.script], ["A secret cube", script]);

    // Nobody signed in is kept no draft, and given no link.
    const nobody = await rpc(
      env,
      `${SHARE}/mcp/mulmo3d`,
      "tools/call",
      { name: "present_shapescript", arguments: { title: "A", script } },
      null,
    );
    assert.doesNotMatch(JSON.stringify(nobody.result), /\/movie\/open/);
  });
});

describe("the site, handed a renderer", () => {
  // The site draws nothing on a server: `answer` drops a browser handed to it
  // (src/site.ts), so the 3D server is as it is without one, at every address.
  it("offers neither render_frames nor animationReview, and never asks it", async () => {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    await connected(db);
    let asked = 0;
    const env = {
      ...envOf(db),
      animation: async () => {
        asked++;
        throw new Error("the renderer was asked");
      },
    } as ShareEnv;
    for (const address of SERVED) {
      const listed = await rpc(env, address, "tools/list");
      const tools = listed.result.tools as {
        name: string;
        inputSchema: { properties: Record<string, unknown> };
      }[];
      const check = tools.find((tool) => tool.name === "check_shapescript");
      assert.ok(check, address);
      assert.ok(!("animationReview" in check.inputSchema.properties), address);
      assert.ok(!tools.some((tool) => tool.name === "render_frames"), address);

      // Called all the same, by a host that kept them from before.
      const call = (name: string, args: Record<string, unknown>) =>
        rpc(env, address, "tools/call", { name, arguments: args });
      const frames = await call("render_frames", {
        script: "cube",
        times: [0],
      });
      assert.doesNotMatch(JSON.stringify(frames.result), /"image"/, address);
      const reviewed = await call("check_shapescript", {
        script: "cube",
        animationReview: {},
      });
      assert.equal(reviewed.result.isError, true, address);
      assert.match(JSON.stringify(reviewed.result), /no browser/, address);
    }
    assert.equal(asked, 0);
  });
});

describe("the part catalog over HTTP (/api/mulmo3d/parts)", () => {
  const API = `${SHARE}/api/mulmo3d/parts`;
  /** A site with somewhere to keep a part's picture, and Alice's host. */
  async function catalog() {
    const { db } = await before();
    for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
    await connected(db);
    const kept = new Map<string, Uint8Array>();
    const env: ShareEnv = {
      ...envOf(db),
      textureStore: {
        origin: SHARE,
        allow: async () => true,
        convert: async () => {
          throw Error("unexpected conversion");
        },
        save: async () => {
          throw Error("unexpected draft");
        },
        read: async () => null,
        publish: async (key, bytes) => {
          kept.set(key, bytes);
        },
        shared: async (key) => kept.get(key) ?? null,
      },
    };
    const share = async (args: Record<string, unknown>) => {
      const { result } = await rpc(env, `${SHARE}/mcp/mulmo3d`, "tools/call", {
        name: "share_shapescript",
        arguments: { ...args, acceptLicense: true },
      });
      assert.notEqual(result.isError, true, JSON.stringify(result.content));
      return result.structuredContent as { id: string; partRef: string };
    };
    /** Asked as anybody: no token and no cookie. */
    const read = async (query: string, init?: RequestInit) => {
      const answered = await answer(new Request(API + query, init), env);
      const text = await answered.text();
      return {
        status: answered.status,
        headers: answered.headers,
        text,
        body: JSON.parse(text) as Record<string, unknown>,
      };
    };
    return { db, env, kept, share, read };
  }
  const BALL =
    'export define Ball {\n option tint #ffffff\n sphere {\n  color tint\n  texture "texture.png"\n }\n}\nBall';
  const FROST =
    "export define Frost shader {\n color .8 .9 1\n roughness .2\n}\nsphere {\n material Frost\n}";
  const pngOf = async (fill: number) =>
    encodePng(new Uint8Array(32).fill(fill), 4, 2, 4);
  const withMap = (png: Uint8Array) => ({
    textures: [
      { name: "texture.png", data: Buffer.from(png).toString("base64") },
    ],
  });
  const refsOf = (body: Record<string, unknown>) =>
    (body.parts as { ref: string }[]).map((part) => part.ref);

  it("searches what search_parts finds, for anybody, and tells no key", async () => {
    const { env, share, read } = await catalog();
    const png = await pngOf(80);
    const ball = await share({
      title: "A ball",
      script: BALL,
      part: { name: "Ball", category: "Toys", tags: ["round"] },
      ...withMap(png),
    });
    const frost = await share({
      title: "Frost",
      script: FROST,
      part: { name: "Frost", category: "Ice" },
    });
    assert.equal(ball.partRef, "Alice_3D/ball@1.0");
    assert.equal(frost.partRef, "Alice_3D/frost@1.0");

    const all = await read("");
    assert.equal(all.status, 200);
    assert.match(all.headers.get("content-type") ?? "", /application\/json/);
    assert.equal(all.headers.get("cache-control"), "no-store");
    assert.deepEqual(refsOf(all.body).sort(), [ball.partRef, frost.partRef]);
    // The same answer as the tool's, word for word.
    const told = await rpc(env, `${SHARE}/mcp/mulmo3d`, "tools/call", {
      name: "search_parts",
      arguments: {},
    });
    assert.deepEqual(
      all.body.parts,
      (told.result.structuredContent as { parts: unknown }).parts,
    );
    assert.deepEqual(refsOf((await read("?kind=shader")).body), [
      frost.partRef,
    ]);
    assert.deepEqual(refsOf((await read("?kind=material")).body), [
      frost.partRef,
    ]);
    assert.deepEqual(refsOf((await read("?query=round&kind=shape")).body), [
      ball.partRef,
    ]);
    assert.deepEqual(refsOf((await read("?category=ice")).body), [
      frost.partRef,
    ]);
    assert.deepEqual(refsOf((await read("?query=frost&kind=shape")).body), []);
    // Listed, never written out: no lines of a part, no key of its picture.
    assert.doesNotMatch(all.text, /permanent\/|textureKey|"block"|roughness/);
    const [found] = (await read("?query=ball")).body.parts as Record<
      string,
      unknown
    >[];
    assert.deepEqual(found, {
      ref: ball.partRef,
      textured: true,
      name: "Ball",
      kind: "shape",
      category: "Toys",
      tags: ["round"],
      author: "Alice_3D",
      license: "CC BY 4.0",
      workId: ball.id,
      usage: `import "${ball.partRef}" as Ball\nBall`,
    });

    for (const kind of ["scatter", "motion", "behavior", "sound"]) {
      const rules = await read("?kind=" + kind);
      assert.equal(rules.status, 200);
      assert.deepEqual(refsOf(rules.body), []);
    }
    const wrong = await read("?kind=aurora");
    assert.equal(wrong.status, 400);
    assert.equal(
      wrong.body.error,
      'kind is "shape", "shader", "material", "generator", "scatter", "motion", "behavior" or "sound". Omit it for all.',
    );
    assert.equal((await read("?query=" + "a".repeat(201))).status, 400);
    const posted = await read("", { method: "POST", body: "{}" });
    assert.equal(posted.status, 405);
    assert.equal(typeof posted.body.error, "string");
  });

  it("publishes a material and returns its pinned definition for CLI imports", async () => {
    const { share, read } = await catalog();
    const made = await share({
      title: "Frost",
      script: FROST.replace("Frost shader", "Frost material"),
      part: { name: "Frost", kind: "material" },
    });
    const ref = "Alice_3D/frost@1.0";
    assert.equal(made.partRef, ref);
    assert.deepEqual(refsOf((await read("?kind=material")).body), [ref]);
    const result = await read("?ref=" + encodeURIComponent(ref));
    assert.equal(result.status, 200);
    assert.equal(result.body.kind, "material");
    assert.equal(result.body.shader, "material");
    assert.match(String(result.body.block), /^material\s*\{/);
  });

  it("finds a generator by its kind, and answers a pinned version with its inputs", async () => {
    const { env, share, read } = await catalog();
    const tower = `{
 option floors 3
 option footprint 8 6
 for i in 1 to floors {
  cube {
   position 0 (i * 3 - 1.5) 0
   size footprint.x 3 footprint.y
  }
 }
}`;
    const scene = (block: string) =>
      `export define Tower generator ${block}\nTower {\n floors 2\n}`;
    const part = { name: "Tower", category: "City", tags: ["building"] };
    const ball = await share({
      title: "A ball",
      script: BALL,
      part: { name: "Ball", category: "Toys" },
      ...withMap(await pngOf(80)),
    });
    const frost = await share({
      title: "Frost",
      script: FROST,
      part: { name: "Frost" },
    });
    const made = await share({ title: "Tower", script: scene(tower), part });
    const ref = "Alice_3D/tower@1.0";
    assert.equal(made.partRef, ref);
    const inputs = [
      { name: "floors", type: "number", default: 3 },
      { name: "footprint", type: "vector", default: [8, 6] },
    ];
    const usage = `import "${ref}" as Tower\nTower {\n floors 3\n footprint 8 6\n}`;

    // Its kind finds it alone, and neither other kind finds it.
    const found = await read("?kind=generator");
    assert.equal(found.status, 200);
    assert.deepEqual(found.body.parts, [
      {
        ref,
        name: "Tower",
        kind: "generator",
        inputs,
        category: "City",
        tags: ["building"],
        author: "Alice_3D",
        license: "CC BY 4.0",
        workId: made.id,
        usage,
      },
    ]);
    assert.doesNotMatch(found.text, /"block"|for i in/);
    assert.deepEqual(refsOf((await read("?kind=shape")).body), [ball.partRef]);
    assert.deepEqual(refsOf((await read("?kind=shader")).body), [
      frost.partRef,
    ]);
    assert.deepEqual(refsOf((await read("")).body).sort(), [
      ball.partRef,
      frost.partRef,
      ref,
    ]);
    // With the other filters, and by the word itself.
    for (const query of [
      "?query=generator",
      "?query=building&kind=generator",
      "?category=city&kind=generator",
    ])
      assert.deepEqual(refsOf((await read(query)).body), [ref], query);
    assert.deepEqual(refsOf((await read("?query=tower&kind=shape")).body), []);
    // The same answer as the tool's, word for word.
    const told = await rpc(env, `${SHARE}/mcp/mulmo3d`, "tools/call", {
      name: "search_parts",
      arguments: { kind: "generator" },
    });
    assert.deepEqual(
      found.body.parts,
      (told.result.structuredContent as { parts: unknown }).parts,
    );

    // The pinned version, flat: a shape's block and what it is made from.
    const one = await read("?ref=" + encodeURIComponent(ref));
    assert.equal(one.status, 200);
    assert.equal(one.body.ref, ref);
    assert.equal(one.body.kind, "generator");
    assert.deepEqual(one.body.inputs, inputs);
    assert.equal(one.body.usage, usage);
    assert.equal(one.body.block, tower);
    assert.equal("shader" in one.body, false);
    assert.equal("texture" in one.body, false);
    const inspected = (
      await rpc(env, `${SHARE}/mcp/mulmo3d`, "tools/call", {
        name: "get_part",
        arguments: { ref },
      })
    ).result.structuredContent as Record<string, unknown>;
    assert.equal(inspected.kind, "generator");
    for (const name of Object.keys(one.body))
      if (name !== "block") assert.deepEqual(one.body[name], inspected[name]);

    // A newer version: the search lists it alone, and 1.0 stays what it was.
    const taller = tower.replace("option floors 3", "option floors 5");
    const again = await share({
      title: "Tower",
      script: scene(taller),
      part,
      update: made.id,
    });
    assert.equal(again.partRef, "Alice_3D/tower@2.0");
    assert.deepEqual(refsOf((await read("?kind=generator")).body), [
      "Alice_3D/tower@2.0",
    ]);
    const pinned = await read("?ref=" + encodeURIComponent(ref));
    assert.deepEqual(pinned.body, one.body);
    const newer = await read("?ref=Alice_3D%2Ftower%402.0");
    assert.equal(newer.body.block, taller);
    assert.equal(newer.body.kind, "generator");
    assert.deepEqual(
      (newer.body.inputs as { default: unknown }[]).map((i) => i.default),
      [5, [8, 6]],
    );
    assert.equal((await read("?ref=Alice_3D%2Ftower%403.0")).status, 404);
  });

  it("answers an exact version flat, with its lines and its picture", async () => {
    const { env, share, read, kept } = await catalog();
    const png = await pngOf(80);
    const ball = await share({
      title: "A ball",
      script: BALL,
      part: { name: "Ball", category: "Toys" },
      ...withMap(png),
    });
    const frost = await share({
      title: "Frost",
      script: FROST,
      part: { name: "Frost" },
    });
    const one = await read("?ref=" + encodeURIComponent(ball.partRef));
    assert.equal(one.status, 200);
    assert.deepEqual(
      Object.keys(one.body).sort(),
      [
        "author",
        "block",
        "category",
        "kind",
        "license",
        "name",
        "options",
        "ref",
        "tags",
        "texture",
        "textured",
        "usage",
        "workId",
      ].sort(),
    );
    assert.equal(one.body.ref, ball.partRef);
    assert.match(String(one.body.block), /^\{[\s\S]*texture "texture\.png"/);
    // As `get_part` describes it, field for field.
    const told = (
      await rpc(env, `${SHARE}/mcp/mulmo3d`, "tools/call", {
        name: "get_part",
        arguments: { ref: ball.partRef },
      })
    ).result.structuredContent as Record<string, unknown>;
    assert.deepEqual(
      (one.body.options as { name: string }[]).map((option) => option.name),
      ["tint"],
    );
    for (const name of Object.keys(one.body))
      if (name !== "block" && name !== "texture")
        assert.deepEqual(one.body[name], told[name], name);
    const texture = String(one.body.texture);
    assert.ok(texture.startsWith("data:image/png;base64,"));
    assert.deepEqual(
      new Uint8Array(Buffer.from(texture.split(",")[1] ?? "", "base64")),
      png,
    );
    assert.doesNotMatch(one.text, /permanent\/|textureKey/);

    // A part with no picture has no `texture`, and a shader its own lines.
    const plain = await read("?ref=" + encodeURIComponent(frost.partRef));
    assert.equal(plain.status, 200);
    assert.equal("texture" in plain.body, false);
    assert.equal("textured" in plain.body, false);
    assert.equal(plain.body.shader, "material");
    assert.match(String(plain.body.block), /roughness \.2/);

    // A newer version: the search lists it alone, and the pinned one stays.
    const again = await share({
      title: "A ball",
      script: BALL.replace("#ffffff", "#ff0000"),
      part: { name: "Ball", category: "Toys" },
      update: ball.id,
      ...withMap(await pngOf(160)),
    });
    assert.equal(again.partRef, "Alice_3D/ball@2.0");
    assert.deepEqual(refsOf((await read("?query=ball")).body), [
      "Alice_3D/ball@2.0",
    ]);
    const pinned = await read("?ref=Alice_3D%2Fball%401.0");
    assert.equal(pinned.body.texture, texture);
    assert.match(String(pinned.body.block), /#ffffff/);
    const newer = await read("?ref=Alice_3D%2Fball%402.0");
    assert.notEqual(newer.body.texture, texture);
    assert.match(String(newer.body.block), /#ff0000/);

    // Exact versions only.
    for (const ref of [
      "Alice_3D/ball",
      "Alice_3D/ball@1",
      "Alice_3D/ball@latest",
      "Alice_3D/ball@1.1",
      "",
    ]) {
      const refused = await read("?ref=" + encodeURIComponent(ref));
      assert.equal(refused.status, 400, ref);
      assert.match(String(refused.body.error), /exact part version/);
    }
    const none = await read("?ref=Alice_3D%2Fball%403.0");
    assert.equal(none.status, 404);
    assert.deepEqual(none.body, {
      error: "No available part Alice_3D/ball@3.0",
    });

    // A picture that is gone: no part without it, and nothing of where it was.
    kept.clear();
    const bare = await read("?ref=Alice_3D%2Fball%402.0");
    assert.equal(bare.status, 404);
    assert.deepEqual(Object.keys(bare.body), ["error"]);
    assert.doesNotMatch(bare.text, /permanent\//);
    assert.equal((await read("?ref=Alice_3D%2Ffrost%401.0")).status, 200);
  });

  /** A ZIP of stored entries, as any archiver writes one. */
  function zipOf(files: Record<string, Uint8Array>): Uint8Array {
    const local: Buffer[] = [];
    const central: Buffer[] = [];
    let at = 0;
    for (const [name, data] of Object.entries(files)) {
      const head = Buffer.alloc(30);
      head.writeUInt32LE(0x04034b50, 0);
      head.writeUInt16LE(20, 4);
      head.writeUInt32LE(zlib.crc32(data), 14);
      head.writeUInt32LE(data.length, 18);
      head.writeUInt32LE(data.length, 22);
      head.writeUInt16LE(name.length, 26);
      const entry = Buffer.alloc(46);
      entry.writeUInt32LE(0x02014b50, 0);
      entry.writeUInt16LE(20, 4);
      head.copy(entry, 6, 4, 30);
      entry.writeUInt32LE(at, 42);
      local.push(head, Buffer.from(name), Buffer.from(data));
      central.push(entry, Buffer.from(name));
      at += 30 + name.length + data.length;
    }
    const directory = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length / 2, 8);
    end.writeUInt16LE(central.length / 2, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(at, 16);
    return new Uint8Array(Buffer.concat([...local, directory, end]));
  }

  it("gives a terrain part's ZIP raw (asset=terrain), and its part without it", async () => {
    const { db, share, read, env, kept } = await catalog();
    const grid = [2, 2, 0.5, 0.5, 0, 0.5, 0, 0.5];
    const zip = zipOf({
      "terrain.json": new TextEncoder().encode(
        JSON.stringify({ size: [2, 2], height: grid, surface: grid, datum: 0 }),
      ),
      "height.f32": new Uint8Array(new Float32Array([0, 1, 2, 3]).buffer),
      "surface.u8": new Uint8Array([3, 4, 5, 6]),
    });
    const hill = await share({
      title: "A hill",
      script: "export define Hill {\n cube {\n }\n}\nHill",
      part: { name: "Hill", category: "Land" },
    });
    const frost = await share({
      title: "Frost",
      script: FROST,
      part: { name: "Frost" },
    });
    // As a terrain part is kept: its version pinned to its published archive.
    // (Written into both records at once: the version is not a new one.)
    db.raw.exec("DROP TRIGGER part_updated");
    const key = "permanent/" + "ab".repeat(16) + ".zip";
    kept.set(key, zip);
    for (const [table, column] of [
      ["works", "part"],
      ["part_versions", "data"],
    ])
      db.raw
        .prepare(
          `UPDATE ${table} SET ${column}=json_set(${column},'$.textureKey',?,'$.terrain',json('true')) WHERE json_extract(${column},'$.name')='Hill'`,
        )
        .run(key);
    const ref = "?ref=" + encodeURIComponent(hill.partRef);
    const raw = async (query: string) => {
      const answered = await answer(new Request(API + query), env);
      return {
        status: answered.status,
        headers: answered.headers,
        bytes: new Uint8Array(await answered.arrayBuffer()),
      };
    };

    const got = await raw(ref + "&asset=terrain");
    assert.equal(got.status, 200);
    assert.equal(got.headers.get("content-type"), "application/zip");
    assert.equal(got.headers.get("cache-control"), "no-store");
    assert.equal(got.headers.get("content-length"), String(zip.length));
    assert.deepEqual(got.bytes, zip);
    assert.doesNotMatch(
      JSON.stringify([...got.headers]),
      /permanent|abababab|etag/i,
    );

    // The part itself: flat, saying it has a terrain, with no file in it.
    const one = await read(ref);
    assert.equal(one.status, 200);
    assert.equal(one.body.terrain, true);
    assert.match(String(one.body.block), /cube/);
    assert.equal("texture" in one.body, false);
    assert.equal("textured" in one.body, false);
    const [found] = (await read("?query=hill")).body.parts as Record<
      string,
      unknown
    >[];
    assert.equal(found?.terrain, true);
    assert.equal("textured" in (found ?? {}), false);
    assert.doesNotMatch(
      one.text + (await read("")).text,
      /permanent\/|textureKey/,
    );

    // What cannot be asked: 400, in words.
    for (const query of [
      "?asset=terrain",
      ref + "&asset=texture",
      ref + "&asset=",
      ref + "&asset=terrain&asset=terrain",
      ref + "&asset=terrain&ref=Alice_3D%2Ffrost%401.0",
      "?ref=Alice_3D%2Fhill&asset=terrain",
      "?ref=Alice_3D%2Fhill%40latest&asset=terrain",
      "?ref=&asset=terrain",
    ]) {
      const refused = await read(query);
      assert.equal(refused.status, 400, query);
      assert.equal(typeof refused.body.error, "string", query);
    }
    // No such version, and a part with no terrain: 404.
    assert.equal(
      (await read("?ref=Alice_3D%2Fhill%402.0&asset=terrain")).status,
      404,
    );
    const plain = await read(
      "?ref=" + encodeURIComponent(frost.partRef) + "&asset=terrain",
    );
    assert.equal(plain.status, 404);
    assert.match(String(plain.body.error), /not a terrain part/);
    assert.equal(
      (await read(ref + "&asset=terrain", { method: "POST" })).status,
      405,
    );

    // Under the catalog's own visibility.
    db.raw.prepare("UPDATE works SET listed=0").run();
    const unlisted = await read(ref + "&asset=terrain");
    assert.equal(unlisted.status, 404);
    assert.deepEqual(unlisted.body, {
      error: "No available part " + hill.partRef,
    });
    db.raw.prepare("UPDATE works SET listed=1").run();

    // An archive that is damaged or gone is never sent, nor where it was.
    kept.set(key, zip.slice(0, -1));
    const damaged = await read(ref + "&asset=terrain");
    assert.equal(damaged.status, 404);
    assert.doesNotMatch(damaged.text, /permanent\//);
    kept.delete(key);
    assert.equal((await read(ref + "&asset=terrain")).status, 404);
    // (The part's lines are still its own.)
    assert.equal((await read(ref)).status, 200);
  });

  it("has nothing hidden, off its maker's page, blocked, deleted or drafted", async () => {
    const { db, share, read } = await catalog();
    const ball = await share({
      title: "A ball",
      script: BALL,
      part: { name: "Ball" },
      ...withMap(await pngOf(80)),
    });
    const ref = "?ref=" + encodeURIComponent(ball.partRef);
    const seen = async () => [
      (await read(ref)).status,
      refsOf((await read("")).body).length,
    ];
    assert.deepEqual(await seen(), [200, 1]);
    // What was shared with no part, off the page, and a draft: never here.
    const everything = (await read("")).text + (await read(ref)).text;
    assert.doesNotMatch(
      everything,
      /bbbbbbbbbb|aaaaaaaaaa|dddddddddddd|draft/i,
    );

    const set = (sql: string) => db.raw.prepare(sql).run();
    // Hidden by moderation, and back.
    set("UPDATE works SET hidden=1");
    assert.deepEqual(await seen(), [404, 0]);
    assert.deepEqual((await read(ref)).body, {
      error: "No available part " + ball.partRef,
    });
    set("UPDATE works SET hidden=0");
    assert.deepEqual(await seen(), [200, 1]);
    // Taken off its maker's page.
    set("UPDATE works SET listed=0");
    assert.deepEqual(await seen(), [404, 0]);
    set("UPDATE works SET listed=1");
    // Its maker blocked.
    set("UPDATE users SET blocked=1");
    assert.deepEqual(await seen(), [404, 0]);
    set("UPDATE users SET blocked=0");
    assert.deepEqual(await seen(), [200, 1]);
    // Shared again as an ordinary work: no longer a part, at any version.
    await share({
      title: "A ball",
      script: BALL,
      update: ball.id,
      ...withMap(await pngOf(80)),
    });
    assert.deepEqual(await seen(), [404, 0]);
  });

  it("is told to an assistant where the CLI is handed out, and only there", async () => {
    const { env } = await catalog();
    const told = async (given: ShareEnv) =>
      String(
        (await rpc(given, `${SHARE}/mcp/mulmo3d`, "initialize")).result
          .instructions,
      );
    const lines = (await told({ ...env, cli: { manifest: async () => null } }))
      .split("\n")
      .filter((line) => line.includes("/api/mulmo3d/parts"));
    assert.equal(lines.length, 1);
    const [line] = lines as [string];
    assert.match(line, /resolves a pinned import/);
    assert.match(line, /local cache and builds offline/);
    assert.match(line, /search the catalog and fetch a part/);
    assert.match(line, /Keep the import line/);
    assert.match(line, /CLI from before/);
    assert.doesNotMatch(await told(env), /api\/mulmo3d\/parts/);
  });

  it("is not there on a site with no database", async () => {
    const answered = await answer(new Request(API), {
      shapescriptView: async () => VIEW,
      origin: SHARE,
    });
    assert.equal(answered.status, 404);
    assert.equal(typeof (await answered.json()).error, "string");
  });
});

it("serves a .maps bundle only at the current work key and retires it on replacement", async () => {
  const { db } = await before();
  for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
  const version = "d".repeat(32),
    key = "permanent/" + version + ".maps";
  const bytes = new Uint8Array([1, 2, 3]);
  const child = key + "/0.png";
  const deleted: string[] = [];
  const bindings: TextureBindings & { DB: typeof db } = {
    DB: db,
    SHARE_ORIGIN: SHARE,
    TEXTURE_LIMIT: { limit: async () => ({ success: true }) },
    IMAGES: {
      info: async () => ({ format: "png" }),
      input() {
        throw Error();
      },
    },
    TEXTURES: {
      async list({ prefix, cursor }) {
        assert.equal(prefix, key + "/");
        if (cursor) {
          assert.equal(cursor, "next");
          return { objects: [{ key: key + "/1.png" }], truncated: false };
        }
        return { objects: [{ key: child }], truncated: true, cursor: "next" };
      },
      async put() {},
      async head() {
        return null;
      },
      async get(path) {
        assert.ok(path === key || path === child);
        return {
          uploaded: new Date(),
          size: bytes.length,
          body: new Blob([bytes]).stream(),
          arrayBuffer: async () => bytes.buffer,
        };
      },
      async delete(keys) {
        deleted.push(...keys);
      },
    },
  };
  const url = SHARE + "/api/textures/aaaaaaaaaa/" + key;
  const get = (address = url) =>
    textureResponse(new Request(address), bindings);
  const set = db.raw.prepare(
    "UPDATE works SET asset_key=? WHERE id='aaaaaaaaaa'",
  );
  set.run(key);
  const response = await get();
  assert.equal(
    response.headers.get("content-type"),
    "application/octet-stream",
  );
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  assert.equal((await get(url.replace(version, "e".repeat(32)))).status, 404);
  const png = await get(url + "/0.png");
  assert.equal(png.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await png.arrayBuffer()), bytes);
  for (const path of [
    url.replace(version, "e".repeat(32)) + "/0.png",
    url + "/00.png",
    url + "/x.png",
    url + "/0.png/0.png",
    url + "/0.zip",
  ])
    assert.equal((await get(path)).status, 404);
  const alias = sharedViewMap(
    SHARE,
    "aaaaaaaaaa",
    "permanent/" + version + "-2-1-456.png",
  ).url;
  assert.equal((await get(alias)).status, 404);
  db.raw.exec("UPDATE works SET listed=0");
  assert.equal((await get()).status, 200);
  db.raw.exec("UPDATE works SET hidden=1");
  assert.equal((await get()).status, 404);
  assert.equal((await get(url + "/0.png")).status, 404);
  db.raw.exec("UPDATE works SET hidden=0");
  set.run(null);
  assert.equal((await get()).status, 404);
  assert.equal((await get(url + "/0.png")).status, 404);
  await assert.rejects(
    sweepTextures(db, {
      ...bindings.TEXTURES,
      async delete() {
        throw Error("offline");
      },
    }),
    /offline/,
  );
  await sweepTextures(db, bindings.TEXTURES);
  assert.deepEqual(deleted, [child, key + "/1.png", key]);
});

it("keeps only declared bundle children accessible while an old part version is listed", async () => {
  const { db } = await before();
  for (const sql of MIGRATIONS.slice(1)) db.raw.exec(sql);
  const bundle = "permanent/" + "e".repeat(32) + ".maps";
  const publish = db.raw.prepare(
    "UPDATE works SET part=?,asset_key=? WHERE id='aaaaaaaaaa'",
  );
  const path = "alice/city";
  publish.run(
    JSON.stringify({
      path,
      version: 1,
      textureKey: bundle,
      maps: [{ name: "near.png" }, { name: "far.png" }],
    }),
    bundle,
  );
  publish.run(JSON.stringify({ path, version: 2 }), null);
  const reads: string[] = [];
  const bucket: TextureBindings["TEXTURES"] = {
    list: async () => assert.fail("swept a pinned bundle"),
    delete: async () => assert.fail("removed a pinned bundle"),
    put: async () => {},
    head: async () => null,
    async get(key) {
      reads.push(key);
      const bytes = new Uint8Array([1]);
      return {
        uploaded: new Date(),
        size: 1,
        body: new Blob([bytes]).stream(),
        arrayBuffer: async () => bytes.buffer,
      };
    },
  };
  const get = (suffix: string) =>
    textureResponse(
      new Request(SHARE + "/api/textures/aaaaaaaaaa/" + bundle + suffix),
      {
        DB: db,
        TEXTURES: bucket,
        SHARE_ORIGIN: SHARE,
        TEXTURE_LIMIT: { limit: async () => ({ success: true }) },
        IMAGES: {
          info: async () => ({ format: "png" }),
          input: () => assert.fail(),
        },
      },
    );
  await sweepTextures(db, bucket);
  assert.equal((await get("/1.png")).status, 200);
  for (const suffix of ["", "/2.png", "/01.png", "/9999999999999999999.png"])
    assert.equal((await get(suffix)).status, 404);
  for (const [off, on] of [
    ["listed=0", "listed=1"],
    ["hidden=1", "hidden=0"],
  ]) {
    db.raw.exec("UPDATE works SET " + off);
    assert.equal((await get("/1.png")).status, 404);
    db.raw.exec("UPDATE works SET " + on);
  }
  db.raw.exec("UPDATE works SET part=NULL");
  assert.equal((await get("/1.png")).status, 404);
  assert.deepEqual(reads, [bundle + "/1.png"]);
});
