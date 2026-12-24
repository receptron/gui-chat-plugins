// The Avatar Library as part of the one site: where its pages and files
// answer, what the files it began with are served as, and what ShapeScript's
// server is told of it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { database } from "@gui-chat-plugin/mcp-site/testing";
import {
  HATENA_REF,
  HATENA_REF_010,
  ANI_COMMIT,
  ANI_FILES,
} from "@gui-chat-plugin/shapescript-mcp";
import type { AvatarBucket } from "../src/avatars";
import { libraryCalls } from "../src/library";
import { answer, type ShareEnv } from "../src/site";

const SHARE = "https://share.mulmocast.com";
const BEGAN = "https://shapescript.mulmocast.com";

const folder = new URL("../migrations/", import.meta.url);
const MIGRATIONS = readdirSync(folder)
  .sort()
  .map((name) => readFileSync(new URL(name, folder), "utf8"));

const bucketOf = (...keys: string[]): AvatarBucket => {
  const held = new Set(keys);
  return {
    put: async (key) => held.add(key),
    get: async (key) =>
      held.has(key) ? { body: new Response(key).body as ReadableStream } : null,
    delete: async (key) => void held.delete(key),
  };
};

const envOf = (more: Partial<ShareEnv> = {}): ShareEnv => ({
  shapescriptView: async () => "<!doctype html>",
  avatarPreview: async () => "<!doctype html><p>preview</p>",
  origin: SHARE,
  ...more,
});

const ask = (env: ShareEnv, address: string, method = "GET") =>
  answer(new Request(address, { method }), env);

/** The tools a host signed in at `address` is offered: the 3D server
 *  answers nobody else. */
const toolsAt = async (given: ShareEnv, address: string): Promise<string[]> =>
  (await listedAt(given, address)).map((tool) => tool.name);

type Listed = {
  name: string;
  securitySchemes?: unknown;
  _meta?: { securitySchemes?: unknown };
};
/** The same, with what each tool declares. */
const listedAt = async (
  given: ShareEnv,
  address: string,
): Promise<Listed[]> => {
  // (Always a database of the test's own: `ShareEnv`'s has no `raw`.)
  const db = database(...MIGRATIONS);
  const env: ShareEnv = {
    ...given,
    db,
    xClientId: "x-app",
    xClientSecret: "x-secret",
  };
  const token = `sso_${"h".repeat(48)}`;
  const hash = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
  ).toString("hex");
  db.raw
    .prepare(
      "INSERT INTO users (id, handle, handle_lower, display_name, blocked, created_at, updated_at) VALUES ('h1', 'host', 'host', 'Host', 0, 'then', 'then')",
    )
    .run();
  db.raw
    .prepare(
      "INSERT INTO oauth_tokens (token_hash, client_id, user_id, resource, expires_at, created_at) VALUES (?, 'c1', 'h1', ?, 4000000000, 'then')",
    )
    .run(hash, address);
  const got = await answer(
    new Request(address, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }),
    env,
  );
  assert.equal(got.status, 200);
  const said = (await got.json()) as { result: { tools: Listed[] } };
  return said.result.tools;
};

describe("the files the library began with", () => {
  const keys = [...ANI_FILES, "credits.txt"].map(
    (file) => `assets/${ANI_COMMIT}/vrm/${file}`,
  );
  const env = envOf({ avatars: bucketOf(...keys) });

  it("serves the hashed Hatena ref from the same bundled object", async () => {
    const old = "assets/hatena/0.1.0/HatenaSensei.vrm";
    const key = "assets/hatena/0.1.1/HatenaSensei.vrm";
    const env = envOf({ avatars: bucketOf(old, key) });
    assert.equal(
      await (await ask(env, SHARE + "/" + HATENA_REF_010)).text(),
      old,
    );
    const got = await ask(env, SHARE + "/" + HATENA_REF);
    assert.equal(got.status, 200);
    assert.equal(await got.text(), key);
  });

  it("are served from the bucket, to any origin, for good", async () => {
    for (const key of keys) {
      const got = await ask(env, `${SHARE}/${key}`);
      assert.equal(got.status, 200, key);
      assert.equal(await got.text(), key);
      assert.equal(got.headers.get("access-control-allow-origin"), "*");
      assert.match(got.headers.get("cache-control") ?? "", /immutable/);
    }
    const head = await ask(env, `${SHARE}/${keys[0]}`, "HEAD");
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
  });

  it("are nothing else, nowhere else, and fetched from nowhere", async (t) => {
    const fetched = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("no request goes out");
    });
    const other = `assets/${ANI_COMMIT}/vrm/Other.vrm`;
    const refused: [ShareEnv, string, string][] = [
      [envOf({ avatars: bucketOf(other) }), `${SHARE}/${other}`, "GET"],
      [env, `${BEGAN}/${keys[0]}`, "GET"],
      [env, `${SHARE}/${keys[0]}`, "POST"],
      [envOf({ avatars: bucketOf() }), `${SHARE}/${keys[0]}`, "GET"],
      [envOf(), `${SHARE}/${keys[0]}`, "GET"],
    ];
    for (const [from, address, method] of refused)
      assert.equal((await ask(from, address, method)).status, 404, address);
    assert.equal(fetched.mock.callCount(), 0);
  });
});

describe("the library's pages", () => {
  const env = envOf({ avatars: bucketOf() });

  it("answer at the address the site shows at, with a bucket", async () => {
    for (const path of ["/avatars", `/avatars/${"a".repeat(16)}`]) {
      const got = await ask(env, SHARE + path);
      assert.equal(got.status, 200, path);
      assert.match(got.headers.get("content-type") ?? "", /text\/html/);
      // (The old address sends a page on, or has none: it serves none.)
      assert.notEqual((await ask(env, BEGAN + path)).status, 200, path);
      assert.equal((await ask(envOf(), SHARE + path)).status, 404, path);
    }
  });

  it("hold the preview in a sandbox that reaches nothing", async () => {
    const got = await ask(env, `${SHARE}/avatar-preview`);
    assert.equal(got.status, 200);
    assert.match(await got.text(), /preview/);
    const csp = got.headers.get("content-security-policy") ?? "";
    for (const rule of [
      "sandbox allow-scripts;",
      "default-src 'none'",
      "connect-src blob:",
      "frame-ancestors 'self'",
    ])
      assert.ok(csp.includes(rule), rule);
    assert.ok(!csp.includes("allow-same-origin"));
    assert.equal((await ask(env, `${BEGAN}/avatar-preview`)).status, 404);
    assert.equal((await ask(envOf(), `${SHARE}/avatar-preview`)).status, 404);
  });

  it("leave the server at the site's first address answering", async () => {
    assert.ok((await toolsAt(env, `${BEGAN}/mcp`)).length > 0);
  });
});

describe("what ShapeScript's server is told", () => {
  const PUBLIC = "1".repeat(16);
  const UNLISTED = "2".repeat(16);
  const PRIVATE = "3".repeat(16);
  const sha = "f".repeat(64);
  const refOf = (id: string) => `avatars/${id}/1.0.0/${sha}.vrm`;

  const filled = (): ShareEnv => {
    const db = database(...MIGRATIONS);
    db.raw
      .prepare(
        "INSERT INTO users (id, handle, handle_lower, display_name, blocked, created_at, updated_at) VALUES ('u1', 'alice', 'alice', 'Alice', 0, 'then', 'then')",
      )
      .run();
    for (const [id, visibility] of [
      [PUBLIC, "public"],
      [UNLISTED, "unlisted"],
      [PRIVATE, "private"],
    ] as const)
      db.raw
        .prepare(
          "INSERT INTO avatars (id, version, major, minor, patch, user_id, name, sha256, bytes, visibility, license, ready, created_at) VALUES (?, '1.0.0', 1, 0, 0, 'u1', 'Robot', ?, 1, ?, 'CC0-1.0', 1, 'then')",
        )
        .run(id, sha, visibility);
    return envOf({ db, avatars: bucketOf() });
  };

  const refsOf = (found: unknown) =>
    (found as { items: { ref: string }[] }).items.map((one) => one.ref);

  it("finds public avatars, and by id an unlisted one, never a private one", async () => {
    const { searchAvatars } = libraryCalls(filled(), SHARE);
    assert.ok(searchAvatars);
    assert.deepEqual(refsOf(await searchAvatars("rob")), [refOf(PUBLIC)]);
    assert.deepEqual(refsOf(await searchAvatars("", UNLISTED)), [
      refOf(UNLISTED),
    ]);
    assert.deepEqual(refsOf(await searchAvatars("", PRIVATE)), []);
    assert.deepEqual(refsOf(await searchAvatars("", "../mine")), []);
  });

  it("lets only an exact ref others can load be shared", async () => {
    const { checkAvatar } = libraryCalls(filled(), SHARE);
    assert.ok(checkAvatar);
    assert.equal(await checkAvatar(refOf(PUBLIC)), true);
    assert.equal(await checkAvatar(refOf(UNLISTED)), true);
    assert.equal(await checkAvatar(refOf(PRIVATE)), false);
    assert.equal(
      await checkAvatar(refOf(PUBLIC).replace("1.0.0", "1.0.1")),
      false,
    );
    assert.equal(await checkAvatar("Ani.vrm"), false);
  });

  it("offers the search tools only with a library", async () => {
    const at = `${SHARE}/mcp/shapescript`;
    assert.ok((await toolsAt(filled(), at)).includes("search_avatars"));
    assert.ok(!(await toolsAt(envOf(), at)).includes("search_avatars"));
    assert.deepEqual(libraryCalls(envOf(), SHARE), {});
  });

  it("declares oauth2 only for every hosted tool, the model and library tools too", async () => {
    const oauth = [{ type: "oauth2", scopes: ["works:share"] }];
    // (Only its presence matters for `tools/list`: it turns the upload tools on.)
    const textureStore = {} as NonNullable<ShareEnv["textureStore"]>;
    for (const at of [
      `${SHARE}/mcp/mulmo3d`,
      `${SHARE}/mcp/shapescript`,
      `${SHARE}/mcp`,
    ]) {
      const tools = await listedAt({ ...filled(), textureStore }, at);
      const names = tools.map((tool) => tool.name);
      for (const name of [
        "present_shapescript",
        "show_shapescript",
        "share_shapescript",
        "upload_texture",
        "upload_model",
        "search_avatars",
        "list_avatar_versions",
      ])
        assert.ok(names.includes(name), `${name} at ${at}`);
      for (const tool of tools) {
        assert.deepEqual(tool.securitySchemes, oauth, `${tool.name} at ${at}`);
        assert.deepEqual(
          tool._meta?.securitySchemes,
          oauth,
          `${tool.name} at ${at}`,
        );
      }
    }
  });
});
