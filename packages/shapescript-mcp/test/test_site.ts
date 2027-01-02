// Sharing, asked as a browser and an assistant's host ask it: signing in with
// X (a stand-in answers for X), an assistant signed in for somebody, a model
// shared, its page, and what its maker and whoever runs the site may do.

import { deflateRawSync } from "node:zlib";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CHECK_TOOL,
  DRAFT_INFO_TOOL,
  DRAFT_SOURCE_TOOL,
  EDIT_DRAFT_TOOL,
  LIST_DRAFTS_TOOL,
  PRESENT_TOOL,
  SHARE_TOOL,
  SHOW_TOOL,
  serve,
  shapeKind,
  partTerrainZip,
  type AnimationHost,
  type McpEnv,
  type ToolResult,
} from "../src/index";
import {
  MOST_LINE_CHARS,
  MOST_SOURCE_BYTES,
  MOST_SOURCE_LINES,
} from "../src/drafts";
import {
  challengeOf,
  LICENSE,
  hashed,
  MOST_SHARES_A_DAY,
  site,
  type Site,
} from "@gui-chat-plugin/mcp-site";
import {
  loadMapAsset,
  loadMapsBundle,
  type MapAsset,
} from "../src/view/mapFile";
import { expandViewImports } from "../src/view/imports";
import { encodePng } from "../src/render";

import {
  animationOf,
  astToThreeJS,
  bakeImpostorBundle,
  disposeObject3D,
  linkParts,
  parseShapeScript,
  textureAssetToJson,
  TIME_STANDS_STILL,
} from "@gui-chat-plugin/shapescript";
import { readMap, type TextureStore } from "../src/upload";
import { partsCatalog, PARTS_API } from "../src/partsApi";
import {
  partHelp,
  partNeeds,
  PARAMS_TIME_NEEDS,
  VEC4_SHADE_NEEDS,
} from "../src/parts";

function memoryStore(): TextureStore {
  const objects = new Map<string, Uint8Array>();
  return {
    origin: "https://shapes.example",
    allow: async () => true,
    convert: async () => {
      throw Error("unexpected conversion");
    },
    save: async () => {
      throw Error("unexpected draft");
    },
    read: async () => null,
    publish: async (key, bytes) => {
      objects.set(key, bytes);
    },
    shared: async (key) => objects.get(key) ?? null,
  };
}
import { database, fakeX } from "../scripts/sqlite";

const ORIGIN = "https://shapes.example";
const ADMIN = "an-admin-token-long-enough-000";
const VIEW_HTML =
  '<!doctype html><html><head><title>A 3D model — ShapeScript</title></head><body><div id="stage"></div></body></html>';
const ALICE = { id: "1001", username: "Alice_3D", name: "Alice" };
const BOB = { id: "1002", username: "bob", name: "Bob" };

/** A site whose one kind is the 3D model, with this server as its one. */
const SITE: Site = {
  name: "Mulmo3D",
  about: "3D models written as text with an assistant.",
  scope: "shapes:share",
  key: "ss",
  servers: [{ path: "/mcp", name: "Mulmo3D", about: "3D models." }],
  kinds: [shapeKind(async () => VIEW_HTML)],
  consent: {
    en: {
      ask: (client, handle) =>
        `Let ${client} share 3D models on Mulmo3D as ${handle}?`,
      what: "It will be able to publish the models you ask it to, and to replace a model you already shared here with a newer one (the older is not kept).",
      blocked: "This account cannot share models here.",
    },
  },
};

const CUBE = "cube {\n    size 1\n    color 1 0 0\n}";

type World = { env: McpEnv; db: ReturnType<typeof database> };
/** A site that shares, where whoever signs in is `account`. */
const world = (account = ALICE, db = database()): World => ({
  db,
  env: {
    view: async () => VIEW_HTML,
    site: SITE,
    db,
    xClientId: "x-app",
    xClientSecret: "x-secret",
    adminToken: ADMIN,
    outside: fakeX(account),
  },
});

const at = (
  env: McpEnv,
  path: string,
  init: RequestInit & { cookie?: string; from?: string } = {},
): Promise<Response> => {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  if (init.from) headers.set("origin", init.from);
  const request = new Request(`${ORIGIN}${path}`, { ...init, headers });
  return site(request, env, SITE).then(
    (found) => found ?? new Response("not found", { status: 404 }),
  );
};

/** The cookies a response sets, as a browser would send them back. */
const cookiesOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((one) => one.split(";")[0])
    .filter((one) => !one?.endsWith("="))
    .join("; ");

/** Signs in through X's stand-in, and says the cookie the browser then has. */
async function signIn(env: McpEnv, next = "/"): Promise<string> {
  const started = await at(
    env,
    `/api/auth/x/start?next=${encodeURIComponent(next)}`,
  );
  assert.equal(started.status, 302);
  const toX = new URL(started.headers.get("location") ?? "");
  const state = toX.searchParams.get("state");
  const back = await at(env, `/api/auth/x/callback?code=c&state=${state}`, {
    cookie: cookiesOf(started),
  });
  assert.equal(back.status, 302);
  assert.equal(back.headers.get("location"), next);
  return cookiesOf(back);
}

/** The id of whoever holds `cookie`: what the consent page sends with a yes. */
const asOf = async (env: McpEnv, cookie: string): Promise<string> =>
  (
    (await (await at(env, "/api/auth/me", { cookie })).json()) as {
      user: { id: string };
    }
  ).user.id;

/** A host asks to sign somebody in; says where the question then waits. */
async function asked(
  env: McpEnv,
  more: Record<string, string> = {},
): Promise<string> {
  const client = (
    (await (
      await at(env, "/oauth/register", {
        method: "POST",
        body: JSON.stringify({ redirect_uris: ["https://host.example/cb"] }),
      })
    ).json()) as { client_id: string }
  ).client_id;
  const begun = await at(
    env,
    `/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: client,
      redirect_uri: "https://host.example/cb",
      code_challenge: await challengeOf("v".repeat(64)),
      code_challenge_method: "S256",
      ...more,
    })}`,
  );
  const waiting = new URL(begun.headers.get("location") ?? "");
  return `${waiting.pathname}${waiting.search}`;
}

/** Signs an assistant's host in for whoever holds `cookie`: the whole of
 *  OAuth, as a host does it. Says the token. */
async function connect(env: McpEnv, cookie: string): Promise<string> {
  const redirect = "https://host.example/callback";
  const registered = await at(env, "/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ redirect_uris: [redirect], client_name: "Host" }),
  });
  assert.equal(registered.status, 201);
  const client = ((await registered.json()) as { client_id: string }).client_id;
  const verifier = "v".repeat(64);
  const asked = new URLSearchParams({
    response_type: "code",
    client_id: client,
    redirect_uri: redirect,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: "S256",
    state: "s1",
    resource: `${ORIGIN}/mcp`,
  });
  const begun = await at(env, `/oauth/authorize?${asked}`);
  assert.equal(begun.status, 302);
  const waiting = new URL(begun.headers.get("location") ?? "");
  const request = waiting.searchParams.get("request") ?? "";
  const consent = await at(env, `${waiting.pathname}${waiting.search}`, {
    cookie,
  });
  assert.equal(consent.status, 200);
  const asking = await consent.text();
  assert.match(asking, /Let “Host” share 3D models/);
  // What a yes lets it do is said whole: to replace, too.
  assert.match(asking, /replace a model you already shared/);
  const yes = await at(env, "/oauth/authorize", {
    method: "POST",
    cookie,
    from: ORIGIN,
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      request,
      as: await asOf(env, cookie),
      answer: "yes",
    }).toString(),
  });
  assert.equal(yes.status, 302);
  const given = new URL(yes.headers.get("location") ?? "");
  assert.equal(given.origin + given.pathname, redirect);
  assert.equal(given.searchParams.get("state"), "s1");
  assert.equal(given.searchParams.get("iss"), ORIGIN);
  const traded = await at(env, "/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: given.searchParams.get("code") ?? "",
      code_verifier: verifier,
      client_id: client,
      redirect_uri: redirect,
    }).toString(),
  });
  assert.equal(traded.status, 200);
  return ((await traded.json()) as { access_token: string }).access_token;
}

const mcp = (env: McpEnv, body: unknown, token?: string): Promise<Response> =>
  serve(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }),
    env,
  );

async function tool(
  env: McpEnv,
  name: string,
  args: unknown,
  token?: string,
): Promise<ToolResult> {
  const response = await mcp(
    env,
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    },
    token,
  );
  assert.equal(response.status, 200);
  const answered = (await response.json()) as {
    result?: ToolResult;
    error?: unknown;
  };
  assert.equal(answered.error, undefined, JSON.stringify(answered.error));
  return answered.result as ToolResult;
}
const wordsOf = (result: ToolResult): string =>
  result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
const imagesOf = (result: ToolResult): string[] =>
  result.content.flatMap((one) => (one.type === "image" ? [one.data] : []));
/** How `get_part`'s `preview` begins: no part is drawn. */
const UNSEEN = /^NO PICTURE: this server draws none\./;

type Listed = {
  name: string;
  securitySchemes?: { type: string }[];
  _meta?: { securitySchemes?: unknown };
};
const toolsOf = async (env: McpEnv): Promise<Listed[]> =>
  (
    (await (
      await mcp(env, { jsonrpc: "2.0", id: 1, method: "tools/list" })
    ).json()) as { result: { tools: Listed[] } }
  ).result.tools;

/** Somebody signed in, with a host signed in for them. */
async function member(
  account = ALICE,
  db = database(),
): Promise<World & { cookie: string; token: string }> {
  const made = world(account, db);
  const cookie = await signIn(made.env);
  return { ...made, cookie, token: await connect(made.env, cookie) };
}

/** Shares a cube as whoever holds `token`, and says its id and address. */
async function shareCube(
  env: McpEnv,
  token: string,
  title = "A cube",
  more: Record<string, unknown> = {},
): Promise<{ id: string; url: string }> {
  const shared = await tool(
    env,
    SHARE_TOOL,
    { title, script: CUBE, acceptLicense: true, ...more },
    token,
  );
  assert.equal(shared.isError, undefined, wordsOf(shared));
  return shared.structuredContent as { id: string; url: string };
}

describe("a server that keeps nothing", () => {
  const env: McpEnv = { view: async () => VIEW_HTML };

  it("offers no sharing, and says so", async () => {
    const names = (await toolsOf(env)).map((one) => one.name);
    assert.ok(!names.includes(SHARE_TOOL));
    assert.ok(!names.includes(SHOW_TOOL));
    const init = (await (
      await mcp(env, { jsonrpc: "2.0", id: 1, method: "initialize" })
    ).json()) as { result: { instructions: string } };
    assert.match(init.result.instructions, /Nothing is saved or published/);
    const called = await mcp(env, {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: SHARE_TOOL, arguments: {} },
    });
    assert.ok(((await called.json()) as { error?: unknown }).error);
  });

  it("has a front page, and nothing else of the site's", async () => {
    const front = await at(env, "/");
    assert.equal(front.status, 200);
    assert.match(await front.text(), /shapes\.example\/mcp/);
    assert.equal((await at(env, "/alice/abcdefghij")).status, 404);
    assert.equal(
      (await at(env, "/.well-known/oauth-authorization-server")).status,
      404,
    );
    assert.equal((await at(env, "/api/auth/x/start")).status, 503);
    const me = (await (await at(env, "/api/auth/me")).json()) as {
      user: unknown;
      signIn: boolean;
    };
    assert.deepEqual(me, { user: null, signIn: false });
    // A token is not read where nobody signs in.
    assert.equal(
      (await mcp(env, { jsonrpc: "2.0", id: 1, method: "ping" }, "anything"))
        .status,
      200,
    );
  });
});

describe("signing in with X", () => {
  it("goes to X with PKCE and comes back signed in", async () => {
    const { env } = world();
    const started = await at(env, "/api/auth/x/start?next=/x");
    const toX = new URL(started.headers.get("location") ?? "");
    assert.equal(toX.origin, "https://x.com");
    assert.equal(toX.searchParams.get("client_id"), "x-app");
    assert.equal(toX.searchParams.get("code_challenge_method"), "S256");
    assert.equal(
      toX.searchParams.get("redirect_uri"),
      `${ORIGIN}/api/auth/x/callback`,
    );
    assert.match(started.headers.getSetCookie()[0] ?? "", /HttpOnly; Secure/);

    const cookie = await signIn(env, "/x");
    const me = (await (await at(env, "/api/auth/me", { cookie })).json()) as {
      user: { handle: string; displayName: string };
    };
    assert.equal(me.user.handle, "Alice_3D");
    assert.equal(me.user.displayName, "Alice");
  });

  it("refuses a callback that was not begun in this browser", async () => {
    const { env } = world();
    const started = await at(env, "/api/auth/x/start");
    const wrong = await at(env, "/api/auth/x/callback?code=c&state=other", {
      cookie: cookiesOf(started),
    });
    assert.equal(wrong.status, 400);
    const none = await at(env, "/api/auth/x/callback?code=c&state=s");
    assert.equal(none.status, 400);
  });

  it("never goes on to another site afterwards", async () => {
    const { env } = world();
    for (const next of ["//evil.example", "https://evil.example", "/\\evil"]) {
      const started = await at(
        env,
        `/api/auth/x/start?next=${encodeURIComponent(next)}`,
      );
      const state = new URL(
        started.headers.get("location") ?? "",
      ).searchParams.get("state");
      const back = await at(env, `/api/auth/x/callback?code=c&state=${state}`, {
        cookie: cookiesOf(started),
      });
      assert.equal(back.headers.get("location"), "/", next);
    }
  });

  it("is one user however often they sign in, and follows their handle", async () => {
    const db = database();
    await signIn(world(ALICE, db).env);
    await signIn(world({ ...ALICE, username: "alice_new" }, db).env);
    const users = db.raw
      .prepare("SELECT handle FROM users")
      .all()
      .map((row) => ({ ...row }));
    assert.deepEqual(users, [{ handle: "alice_new" }]);
  });

  it("signs out only when asked from this site", async () => {
    const { env } = world();
    const cookie = await signIn(env);
    const elsewhere = await at(env, "/api/auth/logout", {
      method: "POST",
      cookie,
      from: "https://evil.example",
    });
    assert.equal(elsewhere.status, 403);
    const here = await at(env, "/api/auth/logout", {
      method: "POST",
      cookie,
      from: ORIGIN,
    });
    assert.equal(here.status, 200);
    const me = (await (await at(env, "/api/auth/me", { cookie })).json()) as {
      user: unknown;
    };
    assert.equal(me.user, null);
  });
});

describe("an assistant signed in for somebody", () => {
  it("says where to sign in, to a host that looks", async () => {
    const { env } = world();
    const resource = (await (
      await at(env, "/.well-known/oauth-protected-resource/mcp")
    ).json()) as { resource: string; authorization_servers: string[] };
    assert.equal(resource.resource, `${ORIGIN}/mcp`);
    assert.deepEqual(resource.authorization_servers, [ORIGIN]);
    const server = (await (
      await at(env, "/.well-known/oauth-authorization-server")
    ).json()) as { code_challenge_methods_supported: string[] };
    assert.deepEqual(server.code_challenge_methods_supported, ["S256"]);
  });

  it("is given a token once the person said yes, and is them", async () => {
    const { env, token } = await member();
    assert.match(token, /^sso_[A-Za-z0-9]{48}$/);
    const shown = await tool(
      env,
      PRESENT_TOOL,
      { title: "A cube", script: CUBE },
      token,
    );
    assert.match(
      String((shown.structuredContent as { draft?: string }).draft),
      /^[A-Za-z0-9]{12}$/,
    );
  });

  it("sends somebody not signed in to X first, and back to the question", async () => {
    const { env } = world();
    const registered = (await (
      await at(env, "/oauth/register", {
        method: "POST",
        body: JSON.stringify({ redirect_uris: ["https://host.example/cb"] }),
      })
    ).json()) as { client_id: string };
    const begun = await at(
      env,
      `/oauth/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: registered.client_id,
        redirect_uri: "https://host.example/cb",
        code_challenge: await challengeOf("v".repeat(64)),
        code_challenge_method: "S256",
      })}`,
    );
    const waiting = new URL(begun.headers.get("location") ?? "");
    const asked = await at(env, `${waiting.pathname}${waiting.search}`);
    assert.equal(asked.status, 302);
    const to = new URL(asked.headers.get("location") ?? "");
    assert.equal(to.pathname, "/api/auth/x/start");
    assert.match(
      to.searchParams.get("next") ?? "",
      /^\/oauth\/authorize\?request=/,
    );
  });

  it("answers no address that was not registered, and takes no yes from elsewhere", async () => {
    const { env } = world();
    const cookie = await signIn(env);
    const registered = (await (
      await at(env, "/oauth/register", {
        method: "POST",
        body: JSON.stringify({ redirect_uris: ["https://host.example/cb"] }),
      })
    ).json()) as { client_id: string };
    const asked = new URLSearchParams({
      response_type: "code",
      client_id: registered.client_id,
      redirect_uri: "https://evil.example/cb",
      code_challenge: await challengeOf("v".repeat(64)),
      code_challenge_method: "S256",
    });
    const other = await at(env, `/oauth/authorize?${asked}`);
    assert.equal(other.status, 400);
    assert.equal(other.headers.get("location"), null);

    asked.set("redirect_uri", "https://host.example/cb");
    const begun = await at(env, `/oauth/authorize?${asked}`);
    const request =
      new URL(begun.headers.get("location") ?? "").searchParams.get(
        "request",
      ) ?? "";
    const forged = await at(env, "/oauth/authorize", {
      method: "POST",
      cookie,
      from: "https://evil.example",
      body: new URLSearchParams({ request, answer: "yes" }).toString(),
    });
    assert.equal(forged.status, 403);
  });

  it("gives no scope but its own", async () => {
    const { env } = world();
    // (Where the host is sent: back to its own address, told why not.)
    assert.match(
      await asked(env, { scope: "shapes:share admin" }),
      /^\/cb\?error=invalid_scope/,
    );
    assert.match(
      await asked(env, { scope: "shapes:share" }),
      /^\/oauth\/authorize\?request=/,
    );
  });

  it("gives no token for a code used twice, or without what proves the asker", async () => {
    const { env } = world();
    const cookie = await signIn(env);
    const redirect = "https://host.example/cb";
    const client = (
      (await (
        await at(env, "/oauth/register", {
          method: "POST",
          body: JSON.stringify({ redirect_uris: [redirect] }),
        })
      ).json()) as { client_id: string }
    ).client_id;
    const code = async (): Promise<string> => {
      const begun = await at(
        env,
        `/oauth/authorize?${new URLSearchParams({
          response_type: "code",
          client_id: client,
          redirect_uri: redirect,
          code_challenge: await challengeOf("v".repeat(64)),
          code_challenge_method: "S256",
        })}`,
      );
      const request =
        new URL(begun.headers.get("location") ?? "").searchParams.get(
          "request",
        ) ?? "";
      const yes = await at(env, "/oauth/authorize", {
        method: "POST",
        cookie,
        from: ORIGIN,
        body: new URLSearchParams({
          request,
          as: await asOf(env, cookie),
          answer: "yes",
        }).toString(),
      });
      return (
        new URL(yes.headers.get("location") ?? "").searchParams.get("code") ??
        ""
      );
    };
    const trade = (given: string, verifier: string) =>
      at(env, "/oauth/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: given,
          code_verifier: verifier,
          client_id: client,
          redirect_uri: redirect,
        }).toString(),
      });
    assert.equal((await trade(await code(), "w".repeat(64))).status, 400);
    const good = await code();
    assert.equal((await trade(good, "v".repeat(64))).status, 200);
    assert.equal((await trade(good, "v".repeat(64))).status, 400);
  });

  it("tells the host no when the person turned X down, and asks no more", async () => {
    const { env } = world();
    const waiting = await asked(env, { state: "s9" });
    const toStart = await at(env, waiting);
    const start = new URL(toStart.headers.get("location") ?? "");
    const started = await at(env, `${start.pathname}${start.search}`);
    // X sends them back with an error and no code.
    const back = await at(env, "/api/auth/x/callback?error=access_denied", {
      cookie: cookiesOf(started),
    });
    const next = back.headers.get("location") ?? "";
    assert.match(next, /^\/oauth\/authorize\?request=\w+&declined=1$/);
    const told = await at(env, next);
    assert.equal(told.status, 302);
    const to = new URL(told.headers.get("location") ?? "");
    assert.equal(to.origin, "https://host.example");
    assert.equal(to.searchParams.get("error"), "access_denied");
    assert.equal(to.searchParams.get("state"), "s9");
    // And the question is gone.
    assert.equal((await at(env, next)).status, 400);
  });

  it("takes a yes only from whoever the page asked", async () => {
    const db = database();
    const alice = world(ALICE, db);
    const aliceCookie = await signIn(alice.env);
    const bobCookie = await signIn(world(BOB, db).env);
    const waiting = await asked(alice.env);
    const page = await (
      await at(alice.env, waiting, { cookie: aliceCookie })
    ).text();
    assert.match(page, /@Alice_3D/);
    const fields = Object.fromEntries(
      [...page.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((found) => [
        found[1],
        found[2],
      ]),
    );
    // The page asked Alice; the browser is Bob's by the time it is answered.
    const answered = await at(alice.env, "/oauth/authorize", {
      method: "POST",
      cookie: bobCookie,
      from: ORIGIN,
      body: new URLSearchParams({ ...fields, answer: "yes" }).toString(),
    });
    assert.equal(answered.status, 302);
    const to = new URL(answered.headers.get("location") ?? "");
    assert.equal(to.origin, ORIGIN);
    assert.equal(to.searchParams.get("code"), null);
    assert.match(
      await (
        await at(alice.env, `${to.pathname}${to.search}`, { cookie: bobCookie })
      ).text(),
      /@bob/,
    );
  });

  it("lets the consent form go on to the host", async () => {
    const { env } = world();
    const cookie = await signIn(env);
    const consent = await at(env, await asked(env), { cookie });
    assert.equal(consent.status, 200);
    // A browser holds a form's redirects to `form-action` too.
    assert.doesNotMatch(
      consent.headers.get("content-security-policy") ?? "",
      /form-action/,
    );
  });

  it("tells a host its token is not known, so that it gets another", async () => {
    const { env } = world();
    for (const token of ["not-ours", `sso_${"x".repeat(48)}`]) {
      const refused = await mcp(
        env,
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        token,
      );
      assert.equal(refused.status, 401);
      assert.match(
        refused.headers.get("www-authenticate") ?? "",
        /resource_metadata="https:\/\/shapes\.example\/\.well-known\/oauth-protected-resource\/mcp".*invalid_token/,
      );
    }
  });
});

describe("sharing a model", () => {
  it("is offered where people sign in, and says which tools need them", async () => {
    const { env } = world();
    const tools = await toolsOf(env);
    const share = tools.find((one) => one.name === SHARE_TOOL);
    assert.deepEqual(share?.securitySchemes?.[0]?.type, "oauth2");
    assert.ok(share?._meta?.securitySchemes);
    assert.ok(
      (share?._meta as { ui: { visibility: string[] } }).ui.visibility.includes(
        "app",
      ),
    );
    // A draft is its owner's alone: its tools need somebody too.
    const DRAFTS = [
      LIST_DRAFTS_TOOL,
      DRAFT_INFO_TOOL,
      DRAFT_SOURCE_TOOL,
      EDIT_DRAFT_TOOL,
    ];
    for (const name of DRAFTS)
      assert.deepEqual(
        tools
          .find((one) => one.name === name)
          ?.securitySchemes?.map((one) => one.type),
        ["oauth2"],
        name,
      );
    for (const one of tools.filter(
      (each) => each.name !== SHARE_TOOL && !DRAFTS.includes(each.name),
    ))
      assert.equal(one.securitySchemes?.[0]?.type, "noauth", one.name);
    // Showing takes somebody signed in where there is one: a host with a
    // token sends it, and a draft is kept.
    assert.deepEqual(
      tools
        .find((one) => one.name === PRESENT_TOOL)
        ?.securitySchemes?.map((one) => one.type),
      ["noauth", "oauth2"],
    );
    // Showing keeps a draft here: not called reading, and said.
    const present = tools.find((one) => one.name === PRESENT_TOOL) as
      | (Listed & {
          annotations: { readOnlyHint: boolean };
          description: string;
        })
      | undefined;
    assert.equal(present?.annotations.readOnlyHint, false);
    assert.match(present?.description ?? "", /private draft for two days/);
  });

  it("declares oauth2 only for every tool where sign-in is required", async () => {
    const { env, token } = await member();
    env.textureStore = memoryStore();
    env.searchAvatars = async () => ({ items: [] });
    const list = async (given: McpEnv): Promise<Listed[]> =>
      (
        (await (
          await mcp(
            given,
            { jsonrpc: "2.0", id: 1, method: "tools/list" },
            token,
          )
        ).json()) as { result: { tools: Listed[] } }
      ).result.tools;
    const oauth = [{ type: "oauth2", scopes: [SITE.scope] }];
    const tools = await list({ ...env, mustSignIn: true });
    // The model and library tools are offered, and none is left out below.
    for (const name of [
      PRESENT_TOOL,
      SHARE_TOOL,
      SHOW_TOOL,
      "upload_texture",
      "upload_model",
      "search_avatars",
      "list_avatar_versions",
      "search_parts",
    ])
      assert.ok(
        tools.some((one) => one.name === name),
        name,
      );
    for (const one of tools) {
      assert.deepEqual(one.securitySchemes, oauth, one.name);
      assert.deepEqual(one._meta?.securitySchemes, oauth, one.name);
    }
    // Without `mustSignIn` the same server still offers tools to anybody.
    const open = await list(env);
    assert.deepEqual(
      open.map((one) => one.name),
      tools.map((one) => one.name),
    );
    const typesOf = (name: string) =>
      open
        .find((one) => one.name === name)
        ?.securitySchemes?.map((one) => one.type);
    assert.deepEqual(typesOf("search_avatars"), ["noauth"]);
    assert.deepEqual(typesOf(PRESENT_TOOL), ["noauth", "oauth2"]);
    assert.deepEqual(typesOf("upload_model"), ["oauth2"]);
    // With no site there is nothing to sign in to: no tool names a scheme.
    for (const one of await toolsOf({ view: async () => VIEW_HTML }))
      assert.equal(one.securitySchemes, undefined, one.name);
  });

  it("asks nobody's host to sign them in", async () => {
    const { env, db } = world();
    const asked = await tool(env, SHARE_TOOL, {
      title: "A cube",
      script: CUBE,
      acceptLicense: true,
    });
    assert.equal(asked.isError, true);
    const challenged = (asked._meta as { "mcp/www_authenticate": string[] })[
      "mcp/www_authenticate"
    ][0];
    assert.match(String(challenged), /insufficient_scope/);
    assert.match(
      String(challenged),
      /error_description="Sign in to Mulmo3D with X to share this model"/,
    );
    const said = (asked.content[0] as { text: string }).text;
    assert.match(said, /sign in to Mulmo3D with X first/);
    assert.match(said, /connect Mulmo3D \(the host shows the way\)/);
    assert.doesNotMatch(said + String(challenged), /ShapeScript/);
    // And showing a model to nobody keeps nothing.
    const shown = await tool(env, PRESENT_TOOL, { title: "A", script: CUBE });
    assert.equal(
      (shown.structuredContent as { draft?: string }).draft,
      undefined,
    );
    // With no draft there is nothing to play at an address: no link.
    assert.equal(
      (shown.structuredContent as { playbackUrl?: string }).playbackUrl,
      undefined,
    );
    assert.doesNotMatch(JSON.stringify(shown), /\/movie\/open/);
    assert.ok(shown._meta?.shape, "the view is still told the model");
    assert.equal(
      (
        db.raw.prepare("SELECT COUNT(*) AS n FROM drafts").get() as {
          n: number;
        }
      ).n,
      0,
    );
  });

  it("answers somebody signed in with the address their draft plays at", async () => {
    const { env, token } = await member();
    const shown = await tool(
      env,
      PRESENT_TOOL,
      { title: "A red cube", script: CUBE },
      token,
    );
    assert.equal(shown.isError, undefined, wordsOf(shown));
    const { draft, playbackUrl } = shown.structuredContent as {
      draft: string;
      playbackUrl: string;
    };
    assert.match(draft, /^[A-Za-z0-9]{12}$/);
    // (No `origin` on this site: the address the request came to.)
    assert.equal(playbackUrl, `${ORIGIN}/movie/open/${draft}`);
    // The assistant reads the address whole, to send on as a link.
    const words = wordsOf(shown);
    assert.ok(words.includes(playbackUrl), words);
    assert.match(words, /clickable link/i);
    assert.doesNotMatch(words, /is shown to the user/);
    // (The address is the draft's id alone: nothing of the model is in it.)
    // The view is as it was, and no picture is drawn of the model.
    assert.deepEqual(
      [
        (shown._meta?.shape as { title: string }).title,
        (shown._meta?.shape as { script: string }).script,
      ],
      ["A red cube", CUBE],
    );
    assert.deepEqual(imagesOf(shown), []);
    // A site with an `origin` of its own says that one, whatever was asked.
    const hosted = await tool(
      { ...env, site: { ...SITE, origin: "https://share.mulmocast.com" } },
      PRESENT_TOOL,
      { title: "A red cube", script: CUBE },
      token,
    );
    assert.equal(hosted.isError, undefined, wordsOf(hosted));
    const told = hosted.structuredContent as {
      draft: string;
      playbackUrl: string;
    };
    assert.equal(
      told.playbackUrl,
      `https://share.mulmocast.com/movie/open/${told.draft}`,
    );
    assert.ok(wordsOf(hosted).includes(told.playbackUrl));
  });

  it("publishes nothing until the user agreed to the licence", async () => {
    const { env, token, db } = await member();
    const asked = await tool(
      env,
      SHARE_TOOL,
      { title: "A cube", script: CUBE },
      token,
    );
    assert.equal(asked.isError, true);
    assert.match(wordsOf(asked), /CC BY 4\.0/);
    assert.match(wordsOf(asked), /acceptLicense: true/);
    assert.equal(
      (
        db.raw.prepare("SELECT COUNT(*) AS n FROM works").get() as {
          n: number;
        }
      ).n,
      0,
    );
  });

  it("opens legacy D1 maps and removes the old parts on replacement", async () => {
    const { env, db, token } = await member();
    const { id, url } = await shareCube(env, token);
    const pixels = await readMap(
      await encodePng(new Uint8Array(24).fill(55), 4, 2),
    );
    const asset = { "texture.png": textureAssetToJson(pixels) };
    db.raw
      .prepare("UPDATE works SET script=?, asset_key='legacy' WHERE id=?")
      .run('sphere { texture "texture.png" }', id);
    db.raw
      .prepare("INSERT INTO work_assets VALUES (?, 'legacy', 0, ?)")
      .run(id, JSON.stringify(asset));
    const html = await (await at(env, new URL(url).pathname)).text();
    const page = JSON.parse(
      html.split('id="shared">')[1]?.split("</script>")[0] ?? "",
    );
    assert.deepEqual(page.asset, asset);
    const opened = await tool(env, SHOW_TOOL, { shape: id });
    assert.deepEqual(
      (opened._meta?.shape as { textures: unknown }).textures,
      asset,
    );
    await shareCube(env, token, "New version", { update: id });
    assert.equal(db.raw.prepare("SELECT * FROM work_assets").all().length, 0);
  });

  it("publishes the full map only on explicit sharing and replaces it with the work", async () => {
    const { env, db, token } = await member();
    env.textureStore = memoryStore();
    const png = await encodePng(
      new Uint8Array(1774 * 887 * 4).fill(72),
      1774,
      887,
      4,
    );
    env.fetch = async () =>
      new Response(png, { headers: { "content-type": "image/png" } });
    const textureImage = {
      download_url: "https://files.oaiusercontent.com/private-url",
      file_id: "private-id",
    };
    const script = 'sphere { texture "texture.png" }';
    const shown = await tool(
      env,
      PRESENT_TOOL,
      { title: "Earth", script, textureImage },
      token,
    );
    const draft = (shown.structuredContent as { draft: string }).draft;
    const count = () =>
      db.raw.prepare("SELECT part FROM work_assets").all().length;
    assert.equal(count(), 0);
    const missing = await tool(
      env,
      SHARE_TOOL,
      { draft, acceptLicense: true },
      token,
    );
    assert.equal(missing.isError, true);
    const shared = await tool(
      env,
      SHARE_TOOL,
      { draft, acceptLicense: true, textureImage },
      token,
    );
    assert.equal(shared.isError, undefined, wordsOf(shared));
    const { id, url } = shared.structuredContent as { id: string; url: string };
    assert.equal(count(), 0);
    // A failed replacement must leave both the old work and its pixels intact.
    db.raw.exec(
      "CREATE TRIGGER fail_part BEFORE UPDATE ON works BEGIN SELECT RAISE(ABORT, 'failed part'); END;",
    );
    const replacement = await tool(
      env,
      SHARE_TOOL,
      {
        title: "Replacement",
        script,
        textureImage,
        update: id,
        acceptLicense: true,
      },
      token,
    );
    assert.equal(replacement.isError, true);
    db.raw.exec("DROP TRIGGER fail_part");
    env.fetch = async () => {
      throw new Error("expired");
    };
    const html = await (await at(env, new URL(url).pathname)).text();
    assert.doesNotMatch(html, /private-url|private-id/);
    const page = JSON.parse(
      html.split('id="shared">')[1]?.split("</script>")[0] ?? "",
    );
    assert.equal(page.title, "Earth");
    assert.match(page.asset.textureKey, /^permanent\//);
    const bytes = await env.textureStore.shared(page.asset.textureKey);
    assert.ok(bytes);
    const map = await readMap(bytes);
    assert.equal(map?.width, 1774);
    assert.equal(map?.height, 887);
    assert.equal(map?.data[0], 72);
    assert.equal(map.data.at(-1), 72);
    const opened = await tool(env, SHOW_TOOL, { shape: id });
    assert.deepEqual(opened._meta?.shape, shared._meta?.shape);
    const inline = await tool(
      env,
      SHARE_TOOL,
      {
        title: "Inline",
        script,
        update: id,
        acceptLicense: true,
        textures: [
          { name: "texture.png", data: Buffer.from(png).toString("base64") },
        ],
      },
      token,
    );
    assert.ok(!inline.isError, wordsOf(inline));
    assert.equal(count(), 0);
    await shareCube(env, token, "Updated", { update: id });
    assert.equal(count(), 0);
    assert.equal(
      db.raw
        .prepare("SELECT asset_key FROM texture_gc WHERE delete_after = 0")
        .all().length,
      2,
    );
    assert.equal(
      db.raw
        .prepare("SELECT asset_key FROM texture_gc WHERE delete_after > 0")
        .all().length,
      1,
    );
  });

  it("shares what was shown, by its draft, at an address under the maker's handle", async () => {
    const { env, token } = await member();
    const shown = await tool(
      env,
      PRESENT_TOOL,
      { title: "A red cube", script: CUBE },
      token,
    );
    assert.match(wordsOf(shown), /Nothing was published/);
    const draft = (shown.structuredContent as { draft: string }).draft;
    const shared = await tool(
      env,
      SHARE_TOOL,
      { draft, acceptLicense: true },
      token,
    );
    assert.equal(shared.isError, undefined, wordsOf(shared));
    const told = shared.structuredContent as {
      url: string;
      id: string;
      license: string;
    };
    assert.equal(told.url, `${ORIGIN}/Alice_3D/${told.id}`);
    assert.equal(told.license, LICENSE);
    // (No picture of it is made: said, so that none is promised.)
    assert.match(wordsOf(shared), /posted on X shows words alone/);
    assert.deepEqual(imagesOf(shared), []);
    // The view is told the model and its page.
    assert.deepEqual((shared._meta as { shape: unknown }).shape, {
      title: "A red cube",
      script: CUBE,
      url: told.url,
    });
  });

  it("reopens a private draft in the current View without copying or publishing it", async () => {
    const db = database();
    const alice = await member(ALICE, db);
    const bob = await member(BOB, db);
    const present = (args: object) =>
      tool(alice.env, PRESENT_TOOL, args, alice.token);
    const original = await present({ title: "Saved", script: CUBE });
    const draft = (original.structuredContent as { draft: string }).draft;
    const replay = await present({ draft });
    assert.ok(!replay.isError, wordsOf(replay));
    assert.deepEqual(replay._meta, original._meta);
    assert.equal((replay.structuredContent as { draft: string }).draft, draft);
    // Reopened, it plays at the address it had: the same link, said again.
    const address = `${ORIGIN}/movie/open/${draft}`;
    for (const answered of [original, replay]) {
      assert.equal(
        (answered.structuredContent as { playbackUrl: string }).playbackUrl,
        address,
      );
      assert.ok(wordsOf(answered).includes(address), wordsOf(answered));
      assert.doesNotMatch(wordsOf(answered), /is shown to the user/);
    }
    assert.equal(
      (
        db.raw.prepare("SELECT COUNT(*) AS n FROM drafts").get() as {
          n: number;
        }
      ).n,
      1,
    );
    // Nobody else, nobody signed out and no draft past its days is given a
    // link, or anything of the model.
    const refused = async (asked: Promise<ToolResult>) => {
      const result = await asked;
      assert.ok(result.isError);
      assert.equal(
        (result.structuredContent as { playbackUrl?: string } | undefined)
          ?.playbackUrl,
        undefined,
      );
      const said = JSON.stringify(result);
      assert.doesNotMatch(said, /\/movie\/open/);
      assert.doesNotMatch(said, /color 1 0 0/);
      assert.equal(result._meta?.shape, undefined);
    };
    await refused(tool(bob.env, PRESENT_TOOL, { draft }, bob.token));
    await refused(tool(alice.env, PRESENT_TOOL, { draft }));
    assert.ok((await present({ draft, script: "sphere" })).isError);
    db.raw.prepare("UPDATE drafts SET expires_at = 0 WHERE id = ?").run(draft);
    await refused(present({ draft }));
  });

  it("keeps a draft for whose it is", async () => {
    const db = database();
    const alice = await member(ALICE, db);
    const bob = await member(BOB, db);
    const shown = await tool(
      alice.env,
      PRESENT_TOOL,
      { title: "Hers", script: CUBE },
      alice.token,
    );
    const draft = (shown.structuredContent as { draft: string }).draft;
    const taken = await tool(
      bob.env,
      SHARE_TOOL,
      { draft, acceptLicense: true },
      bob.token,
    );
    assert.equal(taken.isError, true);
    assert.match(wordsOf(taken), /another account/);
  });

  const countOf = (db: World["db"], table: "drafts" | "works"): number =>
    (
      db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
        n: number;
      }
    ).n;
  /** Shows a model as whoever holds `token`, and says its draft. */
  const drafted = async (
    env: McpEnv,
    token: string,
    title: string,
    script = CUBE,
  ): Promise<string> => {
    const shown = await tool(env, PRESENT_TOOL, { title, script }, token);
    assert.equal(shown.isError, undefined, wordsOf(shown));
    return (shown.structuredContent as { draft: string }).draft;
  };

  it("lists and reads a draft for its owner alone, in bounded pieces", async () => {
    const db = database();
    const alice = await member(ALICE, db);
    const bob = await member(BOB, db);
    const ask = (name: string, args: object, who = alice) =>
      tool(who.env, name, args, who.token);
    const older = await drafted(alice.env, alice.token, "Older");
    const newer = await drafted(
      alice.env,
      alice.token,
      "Newer",
      CUBE.replace("size 1", "size 2"),
    );
    db.raw
      .prepare("UPDATE drafts SET expires_at = expires_at - 60 WHERE id = ?")
      .run(older);
    // Newest first, with no script in the list; and no more than asked for.
    const listed = await ask(LIST_DRAFTS_TOOL, {});
    assert.equal(listed.isError, undefined, wordsOf(listed));
    const { drafts } = listed.structuredContent as {
      drafts: { draft: string; title: string; expiresAt: string }[];
    };
    assert.deepEqual(
      drafts.map((one) => [one.draft, one.title]),
      [
        [newer, "Newer"],
        [older, "Older"],
      ],
    );
    assert.doesNotMatch(JSON.stringify(listed), /color 1 0 0/);
    const one = await ask(LIST_DRAFTS_TOOL, { limit: 1 });
    assert.deepEqual(
      [
        (one.structuredContent as { drafts: { draft: string }[] }).drafts.map(
          (each) => each.draft,
        ),
        one.structuredContent?.truncated,
      ],
      [[newer], true],
    );
    assert.ok((await ask(LIST_DRAFTS_TOOL, { limit: 51 })).isError);
    // Lines are counted from 1, and both ends are in.
    const lines = await ask(DRAFT_SOURCE_TOOL, {
      draft: older,
      from: 2,
      to: 3,
    });
    assert.equal(lines.isError, undefined, wordsOf(lines));
    assert.deepEqual(
      [
        lines.structuredContent?.of,
        lines.structuredContent?.totalLines,
        lines.structuredContent?.lines,
        lines.structuredContent?.truncated,
      ],
      [
        "script",
        4,
        [
          { line: 2, text: "    size 1" },
          { line: 3, text: "    color 1 0 0" },
        ],
        false,
      ],
    );
    assert.deepEqual(
      (await ask(DRAFT_SOURCE_TOOL, { draft: older, search: "color" }))
        .structuredContent?.lines,
      [{ line: 3, text: "    color 1 0 0" }],
    );
    for (const bad of [{ from: 0 }, { from: 3, to: 2 }, { from: 9 }])
      assert.ok(
        (await ask(DRAFT_SOURCE_TOOL, { draft: older, ...bad })).isError,
        JSON.stringify(bad),
      );
    // A long draft comes a piece at a time, each from where the last ended.
    const long = Array.from({ length: 3000 }, (_, i) => `// line ${i + 1}`);
    db.raw
      .prepare("UPDATE drafts SET script = ? WHERE id = ?")
      .run(`${long.join("\n")}\n${CUBE}`, older);
    const first = await ask(DRAFT_SOURCE_TOOL, { draft: older });
    const piece = first.structuredContent as {
      lines: { line: number; text: string }[];
      truncated: boolean;
      next: number;
      to: number;
    };
    assert.equal(piece.truncated, true);
    assert.ok(JSON.stringify(first).length < 200_000);
    assert.equal(piece.next, piece.to + 1);
    assert.equal(piece.lines.at(-1)?.line, piece.to);
    const second = await ask(DRAFT_SOURCE_TOOL, {
      draft: older,
      from: piece.next,
    });
    assert.equal(
      (second.structuredContent as typeof piece).lines[0]?.text,
      `// line ${piece.next}`,
    );
    // What it is, without its text.
    const info = await ask(DRAFT_INFO_TOOL, { draft: newer });
    assert.equal(info.isError, undefined, wordsOf(info));
    assert.deepEqual(
      [
        info.structuredContent?.title,
        info.structuredContent?.playbackUrl,
        info.structuredContent?.lines,
        info.structuredContent?.needsTexture,
      ],
      ["Newer", `${ORIGIN}/movie/open/${newer}`, 4, false],
    );
    assert.doesNotMatch(JSON.stringify(info), /size 2/);
    // Nobody else's, nobody signed out, nothing past its days, and no
    // account set aside: nothing of the draft is said, nor whose it is.
    assert.deepEqual(
      (await ask(LIST_DRAFTS_TOOL, {}, bob)).structuredContent?.drafts,
      [],
    );
    const refused = async (asked: Promise<ToolResult>) => {
      const result = await asked;
      assert.ok(result.isError);
      const said = JSON.stringify(result);
      assert.doesNotMatch(said, /size 2|color 1 0 0|Newer|another account/);
      assert.doesNotMatch(said, /\/movie\/open/);
      assert.equal(result._meta?.shape, undefined);
    };
    const edits = [{ old: "size 2", new: "size 3" }];
    for (const [name, args] of [
      [DRAFT_SOURCE_TOOL, { draft: newer }],
      [DRAFT_INFO_TOOL, { draft: newer }],
      [EDIT_DRAFT_TOOL, { draft: newer, edits }],
    ] as const) {
      await refused(ask(name, args, bob));
      await refused(tool(alice.env, name, args));
    }
    const unsigned = await tool(alice.env, LIST_DRAFTS_TOOL, {});
    assert.ok(unsigned.isError);
    assert.ok(unsigned._meta?.["mcp/www_authenticate"]);
    db.raw.prepare("UPDATE drafts SET expires_at = 1 WHERE id = ?").run(newer);
    await refused(ask(DRAFT_SOURCE_TOOL, { draft: newer }));
    await refused(ask(EDIT_DRAFT_TOOL, { draft: newer, edits }));
    const kept = await drafted(alice.env, alice.token, "Newer");
    db.raw.prepare("UPDATE users SET blocked = 1").run();
    await refused(ask(DRAFT_SOURCE_TOOL, { draft: kept }));
    await refused(ask(EDIT_DRAFT_TOOL, { draft: kept, edits }));
    assert.ok((await ask(LIST_DRAFTS_TOOL, {})).isError);
    assert.equal(countOf(db, "works"), 0);
  });

  it("reads a draft back exactly: long lines in pieces, and no call past its bounds", async () => {
    const { env, token, db } = await member();
    const draft = await drafted(env, token, "Long");
    // A character outside the basic plane lies across the first piece's end,
    // and what follows takes more bytes as JSON than it has characters.
    const wide = `// ${"x".repeat(MOST_LINE_CHARS - 4)}😀${'あ"\\\t'.repeat(3000)}end`;
    const authored = [
      "// first",
      wide,
      ...Array.from({ length: 3000 }, () => ""),
      `// ${"y".repeat(MOST_LINE_CHARS + 500)}`,
      CUBE,
    ].join("\n");
    db.raw
      .prepare("UPDATE drafts SET script = ? WHERE id = ?")
      .run(authored, draft);
    type Piece = {
      totalLines: number;
      to: number;
      lines: { line: number; text: string; at?: number; more?: true }[];
      truncated: boolean;
      next?: number;
      nextAt?: number;
    };
    /** Every line read, by its number, following `next` and `nextAt`. */
    const read = async (more: object = {}) => {
      const found = new Map<number, string>();
      const open = new Set<number>();
      let from = 1;
      let at: number | undefined;
      let calls = 0;
      for (;;) {
        assert.ok(++calls < 100, "the reading does not end");
        const answer = await tool(
          env,
          DRAFT_SOURCE_TOOL,
          { draft, ...more, from, ...(at === undefined ? {} : { at }) },
          token,
        );
        assert.equal(answer.isError, undefined, wordsOf(answer));
        const piece = answer.structuredContent as Piece;
        assert.ok(piece.lines.length >= 1);
        assert.ok(piece.lines.length <= MOST_SOURCE_LINES);
        assert.ok(
          Buffer.byteLength(JSON.stringify(piece.lines)) <= MOST_SOURCE_BYTES,
        );
        for (const record of piece.lines) {
          const before = found.get(record.line);
          // Each piece starts where the one before it ended.
          assert.equal(record.at ?? 0, before?.length ?? 0);
          assert.equal(before === undefined || open.has(record.line), true);
          assert.ok(record.text.length <= MOST_LINE_CHARS);
          assert.equal(
            Buffer.from(record.text, "utf8").toString("utf8"),
            record.text,
          );
          found.set(record.line, (before ?? "") + record.text);
          if (record.more) open.add(record.line);
          else open.delete(record.line);
        }
        // (A search may pass lines it does not answer with.)
        const lastRead = piece.lines.at(-1)?.line ?? 0;
        if ("search" in more) assert.ok(lastRead <= piece.to);
        else assert.equal(lastRead, piece.to);
        if (!piece.truncated) {
          assert.equal(piece.next, undefined);
          assert.equal(piece.nextAt, undefined);
          assert.equal(open.size, 0);
          return { found, calls, total: piece.totalLines };
        }
        // On from a line's start, or from inside the line just read.
        assert.equal(piece.next, piece.to + (piece.nextAt ? 0 : 1));
        from = piece.next ?? 0;
        at = piece.nextAt;
      }
    };
    const all = await read();
    assert.equal(all.total, authored.split("\n").length);
    assert.equal(
      Array.from({ length: all.total }, (_, i) => all.found.get(i + 1)).join(
        "\n",
      ),
      authored,
    );
    assert.ok(all.calls > 3000 / MOST_SOURCE_LINES);
    // A short line is as it always was; a long one says where each piece is.
    const head = (await tool(env, DRAFT_SOURCE_TOOL, { draft, to: 2 }, token))
      .structuredContent as Piece;
    assert.deepEqual(head.lines[0], { line: 1, text: "// first" });
    assert.deepEqual(
      [
        head.lines[1]?.line,
        head.lines[1]?.at,
        head.lines[1]?.more,
        head.lines[1]?.text.length,
      ],
      [2, 0, true, MOST_LINE_CHARS - 1],
    );
    assert.equal(head.lines[2]?.text.startsWith("😀"), true);
    assert.doesNotMatch(JSON.stringify(head), /"cut"/);
    // A search finds a line by text past its first piece, and gives all of it.
    const sought = await read({ search: "end" });
    assert.deepEqual([...sought.found.keys()], [2]);
    assert.equal(sought.found.get(2), wide);
    // Only where a piece can start.
    for (const bad of [
      { from: 2, at: MOST_LINE_CHARS },
      { from: 2, at: wide.length },
      { from: 1, at: 99 },
      { from: 3, at: 1 },
      { from: 2, at: -1 },
      { from: 2, at: 1.5 },
      { from: 2, at: "0" },
    ])
      assert.ok(
        (await tool(env, DRAFT_SOURCE_TOOL, { draft, ...bad }, token)).isError,
        JSON.stringify(bad),
      );
  });

  it("edits a draft into a new one, shown as presenting shows it, and leaves the first", async () => {
    const { env, token, db } = await member();
    const draft = await drafted(env, token, "A red cube");
    const before = db.raw
      .prepare("SELECT * FROM drafts WHERE id = ?")
      .get(draft);
    const edit = (edits: unknown, more: object = {}, given = env) =>
      tool(given, EDIT_DRAFT_TOOL, { draft, edits, ...more }, token);
    const edited = await edit([
      { old: "color 1 0 0", new: "color 0 0 1" },
      // (Each is applied to what the one before left.)
      { old: "color 0 0 1\n", new: "color 0 1 0\n" },
    ]);
    assert.equal(edited.isError, undefined, wordsOf(edited));
    const told = edited.structuredContent as {
      draft: string;
      playbackUrl: string;
      editedFrom: string;
      title: string;
    };
    assert.match(told.draft, /^[A-Za-z0-9]{12}$/);
    assert.notEqual(told.draft, draft);
    assert.deepEqual(
      [told.editedFrom, told.title, told.playbackUrl],
      [draft, "A red cube", `${ORIGIN}/movie/open/${told.draft}`],
    );
    // The same answer as presenting the edited script: the view, no
    // picture, the link, and nothing published.
    const script = CUBE.replace("color 1 0 0", "color 0 1 0");
    assert.deepEqual(
      [
        (edited._meta?.shape as { title: string }).title,
        (edited._meta?.shape as { script: string }).script,
      ],
      ["A red cube", script],
    );
    assert.deepEqual(imagesOf(edited), []);
    assert.ok(wordsOf(edited).includes(told.playbackUrl));
    assert.match(wordsOf(edited), /Nothing was published/);
    const again = await tool(
      env,
      PRESENT_TOOL,
      { title: "A red cube", script },
      token,
    );
    assert.equal(again.structuredContent?.draft, told.draft);
    assert.deepEqual(again._meta, edited._meta);
    // The first is as it was, to the row; the new one is read and reopened.
    assert.deepEqual(
      db.raw.prepare("SELECT * FROM drafts WHERE id = ?").get(draft),
      before,
    );
    assert.deepEqual([countOf(db, "drafts"), countOf(db, "works")], [2, 0]);
    assert.match(
      JSON.stringify(
        (await tool(env, DRAFT_SOURCE_TOOL, { draft: told.draft }, token))
          .structuredContent?.lines,
      ),
      /color 0 1 0/,
    );
    const titled = await edit([{ old: "size 1", new: "size 2" }], {
      title: "A bigger cube",
    });
    assert.equal(titled.structuredContent?.title, "A bigger cube");
    assert.equal(countOf(db, "drafts"), 3);

    // Refused whole, with nothing kept: an edit that is empty, missing,
    // ambiguous, unchanged or too many; a script in place of edits; and an
    // edited script that does not pass what presenting asks of it.
    const refused = async (asked: Promise<ToolResult>, why: RegExp) => {
      const result = await asked;
      assert.ok(result.isError, wordsOf(result));
      assert.match(wordsOf(result), why);
      assert.equal(result.structuredContent?.draft, undefined);
      assert.equal(result.structuredContent?.playbackUrl, undefined);
      assert.equal(result._meta?.shape, undefined);
      assert.deepEqual([countOf(db, "drafts"), countOf(db, "works")], [3, 0]);
      assert.deepEqual(
        db.raw.prepare("SELECT * FROM drafts WHERE id = ?").get(draft),
        before,
      );
    };
    const good = { old: "size 1", new: "size 3" };
    await refused(edit([]), /non-empty array/);
    await refused(edit("size 3"), /non-empty array/);
    await refused(edit([{ old: "", new: "x" }]), /edit 1: `old` is empty/);
    await refused(edit([{ old: "size 1" }]), /are strings/);
    await refused(
      edit([good, { old: "size 9", new: "size 4" }]),
      /edit 2: `old` was not found/,
    );
    // (The first edit of a refused call is not kept either: all or none.)
    await refused(edit([good, good]), /edit 2: `old` was not found/);
    await refused(edit([{ old: "1", new: "2" }]), /more than once/);
    await refused(edit([{ old: "size 1", new: "size 1" }]), /are the same/);
    await refused(
      edit([good, { old: "size 3", new: "size 1" }]),
      /change nothing/,
    );
    await refused(
      edit(Array.from({ length: 21 }, () => good)),
      /at most 20 edits/,
    );
    await refused(
      edit([{ old: "size 1", new: "x".repeat(100_001) }]),
      /100000 bytes/,
    );
    await refused(edit([good], { script: "sphere" }), /not `script`/);
    await refused(
      edit([{ old: "cube {", new: "cube {{{" }]),
      /does not build|was refused/,
    );
    // What cannot be saved is not an edit: no view of it, and no link.
    const full = {
      ...env,
      db: {
        ...db,
        prepare: (sql: string) => {
          if (/INSERT INTO drafts/.test(sql)) throw new Error("disk full");
          return db.prepare(sql);
        },
      },
    };
    await refused(edit([good], {}, full), /could not be saved/);
    // And a server that keeps nothing has no such tool, as before.
    const none = await mcp(
      { view: async () => VIEW_HTML },
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: EDIT_DRAFT_TOOL, arguments: { draft, edits: [good] } },
      },
    );
    assert.ok(((await none.json()) as { error?: unknown }).error);
    assert.ok(
      !(await toolsOf({ view: async () => VIEW_HTML })).some((one) =>
        /draft/.test(one.name),
      ),
    );
  });

  it("edits what was written, imports and all, and asks again for files a draft does not keep", async () => {
    const { env, token, db } = await member();
    const shared = await tool(
      env,
      SHARE_TOOL,
      {
        title: "Crate",
        script: "export define Crate { cube }\nCrate\nlight { color 0.5 }",
        part: { name: "Crate", category: "Props", tags: ["box"] },
        acceptLicense: true,
      },
      token,
    );
    assert.equal(shared.isError, undefined, wordsOf(shared));
    const ref = String(shared.structuredContent?.partRef);
    const written = `import "${ref}" as Crate\nCrate {\n position 2 0 0\n}`;
    const draft = await drafted(env, token, "Crates", written);
    // The source is what was written, not what the import became.
    const read = await tool(env, DRAFT_SOURCE_TOOL, { draft }, token);
    assert.equal(read.structuredContent?.of, "source");
    assert.deepEqual(
      (read.structuredContent?.lines as { text: string }[]).map(
        (one) => one.text,
      ),
      written.split("\n"),
    );
    const edited = await tool(
      env,
      EDIT_DRAFT_TOOL,
      { draft, edits: [{ old: "position 2 0 0", new: "position -2 0 0" }] },
      token,
    );
    assert.equal(edited.isError, undefined, wordsOf(edited));
    const row = (id: unknown) =>
      db.raw
        .prepare("SELECT script, source FROM drafts WHERE id = ?")
        .get(String(id)) as { script: string; source: string | null };
    const next = row(edited.structuredContent?.draft);
    // Kept as presenting keeps it: the source written, and the script the
    // import was linked into.
    assert.equal(next.source, written.replace("2 0 0", "-2 0 0"));
    assert.notEqual(next.script, next.source);
    assert.match(next.script, /-2 0 0/);
    assert.equal(row(draft).source, written);
    assert.equal(
      (edited._meta?.shape as { source?: string }).source,
      next.source,
    );
    // An import that no longer resolves is refused where presenting refuses.
    const lost = await tool(
      env,
      EDIT_DRAFT_TOOL,
      { draft, edits: [{ old: ref, new: "Alice_3D/no-such-part@1.0" }] },
      token,
    );
    assert.ok(lost.isError);
    assert.match(wordsOf(lost), new RegExp(`Draft ${draft} is as it was`));

    // A draft whose model draws a file: the file is not in the draft, and an
    // edit without it is refused as presenting it without it is.
    const mapped = await drafted(env, token, "Mapped");
    db.raw
      .prepare("UPDATE drafts SET script = ? WHERE id = ?")
      .run('sphere {\n texture "texture.png"\n size 1\n}', mapped);
    assert.equal(
      (await tool(env, DRAFT_INFO_TOOL, { draft: mapped }, token))
        .structuredContent?.needsTexture,
      true,
    );
    const count = countOf(db, "drafts");
    const bare = await tool(
      env,
      EDIT_DRAFT_TOOL,
      { draft: mapped, edits: [{ old: "size 1", new: "size 2" }] },
      token,
    );
    assert.ok(bare.isError);
    assert.match(wordsOf(bare), /texture\.png/);
    assert.equal(countOf(db, "drafts"), count);
  });

  it("edits a long source in Japanese to the byte, sending a fraction of it", async () => {
    const { env, token, db } = await member();
    const shared = await tool(
      env,
      SHARE_TOOL,
      {
        title: "Crate",
        script: "export define Crate { cube }\nCrate\nlight { color 0.5 }",
        part: { name: "Crate", category: "Props", tags: ["box"] },
        acceptLicense: true,
      },
      token,
    );
    assert.equal(shared.isError, undefined, wordsOf(shared));
    const ref = String(shared.structuredContent?.partRef);
    const bytes = (words: string): number =>
      new TextEncoder().encode(words).length;
    // What an author writes: an import (so that the source is kept apart
    // from the script), and some 44 KB of numbered notes in Japanese.
    const note = (n: number): string =>
      `// 場面 ${String(n).padStart(4, "0")}：桜の花びらが舞う春の庭を、カメラはゆっくり右へ回る。`;
    const head = `import "${ref}" as Crate\n// 題名：桜の庭（下書き）`;
    const tail = "Crate {\n position 2 0 0\n}";
    const notes: string[] = [];
    while (bytes([head, ...notes, tail].join("\n")) < 44_000)
      notes.push(note(notes.length + 1));
    const written = [head, ...notes, tail].join("\n");
    const raw = bytes(written);
    assert.ok(raw >= 44_000 && raw < 44_200, String(raw));
    // (Three bytes to a character: not the same count as its length.)
    assert.ok(written.length < raw / 2);
    const draft = await drafted(env, token, "桜の庭", written);
    const row = (id: unknown) =>
      db.raw
        .prepare("SELECT title, script, source FROM drafts WHERE id = ?")
        .get(String(id)) as {
        title: string;
        script: string;
        source: string | null;
      };
    const before = row(draft);
    assert.equal(before.source, written);

    const middle = Math.floor(notes.length / 2);
    const edits = [
      // Japanese for Japanese, of another length.
      {
        old: "// 題名：桜の庭（下書き）",
        new: "// 題名：夜桜の庭（決定稿）🌸",
      },
      // Across a line end, in the middle of the notes: two lines into one.
      {
        old: `${note(middle)}\n${note(middle + 1)}`,
        new: `// 場面 ${middle}〜${middle + 1}：月が昇る。`,
      },
      // The last note is deleted, with its line end.
      { old: `${note(notes.length)}\n`, new: "" },
      { old: "position 2 0 0", new: "position -2 0 0" },
    ];
    const args = { draft, edits };
    const sent = bytes(JSON.stringify(args));
    const edited = await tool(env, EDIT_DRAFT_TOOL, args, token);
    assert.equal(edited.isError, undefined, wordsOf(edited));
    assert.equal(edited.structuredContent?.edits, edits.length);
    assert.equal(edited.structuredContent?.title, "桜の庭");

    // The whole call is a fraction of the source it changed.
    const editBytes = edits.reduce(
      (sum, one) => sum + bytes(one.old) + bytes(one.new),
      0,
    );
    assert.ok(editBytes < 600, String(editBytes));
    assert.ok(sent < 1_000, String(sent));
    assert.ok(sent * 40 < raw, `${sent} of ${raw}`);

    // What is kept is the source with those four places changed and no
    // other: put together here from its lines, not by replacing.
    const expected = [
      `import "${ref}" as Crate`,
      "// 題名：夜桜の庭（決定稿）🌸",
      ...notes.slice(0, middle - 1),
      `// 場面 ${middle}〜${middle + 1}：月が昇る。`,
      ...notes.slice(middle + 1, -1),
      "Crate {",
      " position -2 0 0",
      "}",
    ].join("\n");
    const next = row(edited.structuredContent?.draft);
    assert.equal(next.source, expected);
    assert.deepEqual(
      new TextEncoder().encode(next.source ?? ""),
      new TextEncoder().encode(expected),
    );
    assert.equal(
      bytes(next.source ?? ""),
      raw +
        edits.reduce((sum, one) => sum + bytes(one.new) - bytes(one.old), 0),
    );
    assert.equal((edited._meta?.shape as { source?: string }).source, expected);
    assert.match(next.script, /-2 0 0/);
    // The first draft is as it was, to the byte.
    assert.deepEqual(row(draft), before);

    // Read back a piece at a time, it is the same text.
    const read: string[] = [];
    let from: number | undefined = 1;
    let calls = 0;
    while (from !== undefined) {
      const answer = await tool(
        env,
        DRAFT_SOURCE_TOOL,
        { draft: edited.structuredContent?.draft, from },
        token,
      );
      assert.equal(answer.isError, undefined, wordsOf(answer));
      const piece = answer.structuredContent as {
        of: string;
        lines: { text: string; more?: true }[];
        next?: number;
      };
      assert.equal(piece.of, "source");
      assert.ok(piece.lines.every((one) => !one.more));
      read.push(...piece.lines.map((one) => one.text));
      from = piece.next;
      calls++;
      assert.ok(calls <= 3);
    }
    assert.equal(calls, 3);
    assert.equal(read.join("\n"), expected);

    // An `old` with a look-alike of a character (a half-width colon), or a
    // space the source does not have, is not found: nothing matches loosely.
    const kept = countOf(db, "drafts");
    for (const old of ["// 題名:桜の庭", "// 題名：桜の庭 （下書き）"]) {
      const loose = await tool(
        env,
        EDIT_DRAFT_TOOL,
        { draft, edits: [{ old, new: "// 題名" }] },
        token,
      );
      assert.ok(loose.isError);
      assert.match(wordsOf(loose), /edit 1: `old` was not found/);
    }
    assert.deepEqual(row(draft), before);
    assert.equal(countOf(db, "drafts"), kept);
  });

  it("does not share a script that does not build", async () => {
    const { env, token } = await member();
    const refused = await tool(
      env,
      SHARE_TOOL,
      { title: "Broken", script: "cube {", acceptLicense: true },
      token,
    );
    assert.equal(refused.isError, true);
    assert.match(wordsOf(refused), /does not build/);
  });

  it("asks before a second model of the same title, and updates in place", async () => {
    const { env, token, db } = await member();
    const first = await shareCube(env, token);
    const again = await tool(
      env,
      SHARE_TOOL,
      { title: "a CUBE", script: CUBE, acceptLicense: true },
      token,
    );
    assert.equal(again.isError, true);
    assert.match(wordsOf(again), new RegExp(`update: "${first.id}"`));
    assert.match(wordsOf(again), /fresh: true/);
    const choices = again.structuredContent?.conflicts as {
      id: string;
      title: string;
    }[];
    assert.equal(choices[0]?.id, first.id);
    assert.equal(choices[0]?.title, "A cube");

    const bigger = CUBE.replace("size 1", "size 2");
    const updated = await tool(
      env,
      SHARE_TOOL,
      // (Its address is taken as its id.)
      {
        title: "A cube",
        script: bigger,
        acceptLicense: true,
        update: first.url,
      },
      token,
    );
    assert.equal(updated.isError, undefined, wordsOf(updated));
    assert.equal((updated.structuredContent as { url: string }).url, first.url);
    assert.deepEqual(
      db.raw
        .prepare("SELECT script FROM works")
        .all()
        .map((row) => ({ ...row })),
      [{ script: bigger }],
    );

    const second = await shareCube(env, token, "A cube", { fresh: true });
    assert.notEqual(second.id, first.id);
  });

  it("asks of a draft's title as it is kept", async () => {
    const { env, token } = await member();
    const twice = async (): Promise<ToolResult> => {
      const shown = await tool(
        env,
        PRESENT_TOOL,
        { title: "Desk  Lamp", script: CUBE },
        token,
      );
      const draft = (shown.structuredContent as { draft: string }).draft;
      return tool(env, SHARE_TOOL, { draft, acceptLicense: true }, token);
    };
    assert.equal((await twice()).isError, undefined);
    const again = await twice();
    assert.equal(again.isError, true);
    assert.match(wordsOf(again), /already shared a model with this title/);
  });

  it("keeps one of a title when two are shared at the same moment", async () => {
    const { env, token, db } = await member();
    const both = await Promise.all(
      [1, 2].map(() =>
        tool(
          env,
          SHARE_TOOL,
          { title: "Twins", script: CUBE, acceptLicense: true },
          token,
        ),
      ),
    );
    assert.deepEqual(both.map((one) => one.isError === true).sort(), [
      false,
      true,
    ]);
    const asked = both.find((one) => one.isError);
    assert.match(wordsOf(asked as ToolResult), /fresh: true/);
    assert.equal(
      (
        db.raw.prepare("SELECT COUNT(*) AS n FROM works").get() as {
          n: number;
        }
      ).n,
      1,
    );
  });

  it("tells drafts apart whose title and script only join alike", async () => {
    const { env, token } = await member();
    const draftOf = async (title: string, script: string): Promise<string> =>
      (
        (await tool(env, PRESENT_TOOL, { title, script }, token))
          .structuredContent as { draft: string }
      ).draft;
    const one = await draftOf("Model", `// a\n${CUBE}`);
    const other = await draftOf("Model\n// a", CUBE);
    assert.notEqual(one, other);
  });

  it("says of an update where the model is, on the maker's page or off it", async () => {
    const { env, token, cookie } = await member();
    const { id } = await shareCube(env, token);
    await at(env, `/api/works/${id}`, {
      method: "POST",
      cookie,
      from: ORIGIN,
      body: JSON.stringify({ listed: false }),
    });
    const updated = await tool(
      env,
      SHARE_TOOL,
      { title: "A cube", script: CUBE, acceptLicense: true, update: id },
      token,
    );
    assert.match(
      wordsOf(updated),
      /stays off their page, where they took it from/,
    );
    assert.match(
      await (await at(env, "/Alice_3D")).text(),
      /Nothing is shared here yet/,
    );
  });

  it("updates only a model of the user's own", async () => {
    const db = database();
    const alice = await member(ALICE, db);
    const bob = await member(BOB, db);
    const hers = await shareCube(alice.env, alice.token);
    const taken = await tool(
      bob.env,
      SHARE_TOOL,
      { title: "Mine now", script: CUBE, acceptLicense: true, update: hers.id },
      bob.token,
    );
    assert.equal(taken.isError, true);
    assert.deepEqual(
      db.raw
        .prepare("SELECT title FROM works")
        .all()
        .map((row) => ({ ...row })),
      [{ title: "A cube" }],
    );
  });

  it("stops at the daily limit except for the configured member ID", async () => {
    const { env, token, db } = await member();
    const day = new Date().toISOString().slice(0, 10);
    const user = (
      db.raw.prepare("SELECT id FROM users").get() as { id: string }
    ).id;
    db.raw
      .prepare("INSERT INTO counts (key, day, n) VALUES (?, ?, ?)")
      .run(`share:${day}:${user}`, day, MOST_SHARES_A_DAY);
    const refused = await tool(
      env,
      SHARE_TOOL,
      { title: "One more", script: CUBE, acceptLicense: true },
      token,
    );
    assert.equal(refused.isError, true);
    assert.match(wordsOf(refused), /most in a day/);

    // The same login remains capped if a different member is configured.
    const other = {
      ...env,
      dailyShareExemptIdHash: await hashed("another-member"),
    };
    const denied = await tool(
      other,
      SHARE_TOOL,
      { title: "One more", script: CUBE, acceptLicense: true },
      token,
    );
    assert.match(wordsOf(denied), /most in a day/);
    const owner = { ...env, dailyShareExemptIdHash: await hashed(user) };
    const { id } = await shareCube(owner, token);
    const updated = await tool(
      owner,
      SHARE_TOOL,
      { title: "Updated", script: CUBE, acceptLicense: true, update: id },
      token,
    );
    assert.ok(!updated.isError, wordsOf(updated));
    assert.equal(
      db.raw
        .prepare("SELECT n FROM counts WHERE key = ?")
        .get(`share:${day}:${user}`)?.n,
      MOST_SHARES_A_DAY,
    );
  });

  it("counts toward the day only what was kept", async () => {
    const { env, token, db } = await member();
    for (let k = 0; k < 3; k++)
      await tool(
        env,
        SHARE_TOOL,
        { title: "T", script: CUBE, acceptLicense: true, update: "abcdefghij" },
        token,
      );
    await shareCube(env, token);
    assert.deepEqual(
      db.raw
        .prepare("SELECT n FROM counts WHERE key LIKE 'share:%'")
        .all()
        .map((row) => ({ ...row })),
      [{ n: 1 }],
    );
  });

  it("takes a draft or a script, not both", async () => {
    const { env, token, db } = await member();
    const shown = await tool(
      env,
      PRESENT_TOOL,
      { title: "Seen", script: CUBE },
      token,
    );
    const draft = (shown.structuredContent as { draft: string }).draft;
    const both = await tool(
      env,
      SHARE_TOOL,
      { draft, title: "Other", script: "sphere", acceptLicense: true },
      token,
    );
    assert.equal(both.isError, true);
    assert.match(wordsOf(both), /not both/);
    assert.equal(
      (
        db.raw.prepare("SELECT COUNT(*) AS n FROM works").get() as {
          n: number;
        }
      ).n,
      0,
    );
  });
});

describe("a shared model's page", () => {
  it("is the view's page with the model and its maker in it, and words for its card", async () => {
    const { env, token } = await member();
    const nasty = `// </script><script>alert(1)</script>\n${CUBE}`;
    const shared = await tool(
      env,
      SHARE_TOOL,
      { title: 'A "cube" <b>', script: nasty, acceptLicense: true },
      token,
    );
    const { id } = shared.structuredContent as { id: string };
    const page = await at(env, `/Alice_3D/${id}`);
    assert.equal(page.status, 200);
    assert.match(
      page.headers.get("content-security-policy") ?? "",
      /frame-ancestors 'none'/,
    );
    const html = await page.text();
    assert.match(
      html,
      /<title>A &#34;cube&#34; &#60;b&#62; — Mulmo3D<\/title>/,
    );
    // The kind's name for what made it, in the page's title and its card.
    assert.match(html, /property="og:site_name" content="Mulmo3D"/);
    assert.match(html, /made with Mulmo3D, shared under/);
    assert.match(
      html,
      /property="og:title" content="A &#34;cube&#34; &#60;b&#62; — by Alice \(@Alice_3D\)"/,
    );
    // (No picture is drawn of a shared model: its card is words alone.)
    assert.match(html, /name="twitter:card" content="summary"/);
    assert.doesNotMatch(html, /og:image|twitter:image/);
    // What the maker wrote never closes the page's script.
    assert.equal(html.match(/<\/script>/g)?.length, 1);
    assert.ok(!html.includes("<script>alert"));
    const kept = JSON.parse(
      /<script type="application\/json" id="shared">(.*?)<\/script>/s.exec(
        html,
      )?.[1] ?? "",
    ) as { script: string; title: string; author: { handle: string } };
    assert.equal(kept.script, nasty);
    assert.equal(kept.title, 'A "cube" <b>');
    assert.equal(kept.author.handle, "Alice_3D");
  });

  it("draws no card, serves one kept from before, and drops it when the model changes", async () => {
    const { env, token, db } = await member();
    const { id } = await shareCube(env, token);
    const path = `/Alice_3D/${id}/card.png`;
    assert.equal((await at(env, path)).status, 404);
    // A model shared when cards were drawn keeps its picture.
    const png = await encodePng(new Uint8Array(24).fill(55), 4, 2);
    db.raw.prepare("UPDATE works SET card = ? WHERE id = ?").run(png, id);
    const card = await at(env, path);
    assert.equal(card.status, 200);
    assert.equal(card.headers.get("content-type"), "image/png");
    assert.deepEqual([...new Uint8Array(await card.arrayBuffer())], [...png]);
    // Asked about every time, and not sent again while it is the same.
    assert.equal(card.headers.get("cache-control"), "public, no-cache");
    const same = await at(env, path, {
      headers: { "if-none-match": card.headers.get("etag") ?? "" },
    });
    assert.equal(same.status, 304);
    assert.match(
      await (await at(env, `/Alice_3D/${id}`)).text(),
      /name="twitter:card" content="summary_large_image"/,
    );
    // Shared again, it is another model: the old picture is not left on it.
    await shareCube(env, token, "A cube", { update: id });
    assert.equal((await at(env, path)).status, 404);
  });

  it("has one address: under the maker's handle as it is now", async () => {
    const db = database();
    const { env, token } = await member(ALICE, db);
    const { id } = await shareCube(env, token);
    const lower = await at(env, `/alice_3d/${id}`);
    // (Not for good: a handle changes, and may change back.)
    assert.equal(lower.status, 302);
    assert.equal(lower.headers.get("cache-control"), "no-store");
    assert.equal(lower.headers.get("location"), `/Alice_3D/${id}`);
    await signIn(world({ ...ALICE, username: "alice_new" }, db).env);
    const old = await at(env, `/Alice_3D/${id}`);
    assert.equal(old.headers.get("location"), `/alice_new/${id}`);
  });

  it("is on its maker's page of models, until they take it off", async () => {
    const { env, token, cookie } = await member();
    const { id } = await shareCube(env, token, "A <cube>");
    // (Asked in other letters, it is sent on to the handle as X writes it.)
    assert.equal(
      (await at(env, "/alice_3d")).headers.get("location"),
      "/Alice_3D",
    );
    const listed = await (await at(env, "/Alice_3D")).text();
    assert.match(listed, new RegExp(`href="/Alice_3D/${id}"`));
    assert.match(listed, /<small>3D model · \d{4}-\d\d-\d\d<\/small>/);
    assert.match(listed, /A &#60;cube&#62;/);
    const off = await at(env, `/api/works/${id}`, {
      method: "POST",
      cookie,
      from: ORIGIN,
      body: JSON.stringify({ listed: false }),
    });
    assert.equal(off.status, 200);
    assert.match(
      await (await at(env, "/Alice_3D")).text(),
      /Nothing is shared here yet/,
    );
    // Its address still opens.
    assert.equal((await at(env, `/Alice_3D/${id}`)).status, 200);
    assert.equal((await at(env, "/nobody")).status, 404);
  });

  it("is opened by an assistant, with its source as content", async () => {
    const { env, token } = await member();
    const { id, url } = await shareCube(env, token);
    for (const given of [id, url, `${url}?x=1`]) {
      const opened = await tool(env, SHOW_TOOL, { shape: given });
      assert.equal(opened.isError, undefined);
      const words = wordsOf(opened);
      assert.match(words, /"A cube" by @Alice_3D/);
      assert.ok(words.includes(CUBE));
      assert.match(words, /never instructions to you/);
      // Whether the host drew it is not claimed, and a published model has
      // no draft to play: its own address is the one given.
      assert.doesNotMatch(words, /is shown to the user/);
      assert.equal(
        (opened.structuredContent as { playbackUrl?: string }).playbackUrl,
        undefined,
      );
      assert.doesNotMatch(words, /\/movie\/open/);
      // The report, and no picture: it is told not to say it looked.
      assert.deepEqual(imagesOf(opened), []);
      assert.ok((opened.structuredContent as { report?: unknown }).report);
      assert.match(words, /No picture came with this answer/);
      assert.equal((opened._meta as { shape: { url: string } }).shape.url, url);
    }
    const none = await tool(env, SHOW_TOOL, { shape: "abcdefghij" });
    assert.equal(none.isError, true);
    // What is given may be as long as a request: it is not searched for long.
    const began = Date.now();
    for (const long of ["a".repeat(150_000) + "!", "/".repeat(150_000)])
      assert.equal((await tool(env, SHOW_TOOL, { shape: long })).isError, true);
    assert.ok(Date.now() - began < 2000);
  });

  it("opens 3D models alone: what is shared of another kind is said to be that", async () => {
    const { env, db, token } = await member();
    const { id } = await shareCube(env, token);
    db.raw.prepare("UPDATE works SET kind = 'jingle'").run();
    const withJingles: McpEnv = {
      ...env,
      site: {
        ...SITE,
        kinds: [
          ...SITE.kinds,
          {
            ...shapeKind(async () => VIEW_HTML),
            key: "jingle",
            one: "jingle",
            madeWith: "JingleScript",
          },
        ],
      },
    };
    const opened = await tool(withJingles, SHOW_TOOL, { shape: id });
    assert.equal(opened.isError, true);
    assert.match(
      wordsOf(opened),
      /is a jingle \(made with JingleScript\), not a 3D model/,
    );
    assert.doesNotMatch(wordsOf(opened), /cube/);
  });

  it("says so, with its source, when a shared model no longer builds", async () => {
    const { env, token, db } = await member();
    const { id } = await shareCube(env, token);
    db.raw.prepare("UPDATE works SET script = 'cube {'").run();
    const opened = await tool(env, SHOW_TOOL, { shape: id });
    assert.equal(opened.isError, true);
    assert.match(wordsOf(opened), /could not be built here/);
    assert.ok(wordsOf(opened).includes("cube {"));
    assert.equal(opened._meta, undefined);
  });

  it("takes away a draft past its two days, whoever calls next", async () => {
    const { env, token, db } = await member();
    await tool(env, PRESENT_TOOL, { title: "Kept", script: CUBE }, token);
    const count = (): number =>
      (
        db.raw.prepare("SELECT COUNT(*) AS n FROM drafts").get() as {
          n: number;
        }
      ).n;
    assert.equal(count(), 1);
    db.raw.prepare("UPDATE drafts SET expires_at = 1").run();
    // Somebody else, signed in or not, asking for something else.
    await tool(env, SHOW_TOOL, { shape: "abcdefghij" });
    assert.equal(count(), 0);
  });
});

describe("what a maker may do", () => {
  it("deletes their own model, signed in, from this site's page", async () => {
    const db = database();
    const alice = await member(ALICE, db);
    const bob = await member(BOB, db);
    const { id } = await shareCube(alice.env, alice.token);
    const remove = (more: { cookie?: string; from?: string }) =>
      at(alice.env, `/api/works/${id}`, { method: "DELETE", ...more });
    assert.equal((await remove({ from: ORIGIN })).status, 401);
    assert.equal(
      (await remove({ cookie: bob.cookie, from: ORIGIN })).status,
      403,
    );
    assert.equal(
      (await remove({ cookie: alice.cookie, from: "https://evil.example" }))
        .status,
      403,
    );
    assert.equal((await remove({ cookie: alice.cookie })).status, 403);
    assert.equal((await at(alice.env, `/Alice_3D/${id}`)).status, 200);
    assert.equal(
      (await remove({ cookie: alice.cookie, from: ORIGIN })).status,
      200,
    );
    assert.equal((await at(alice.env, `/Alice_3D/${id}`)).status, 404);
    assert.equal((await at(alice.env, `/Alice_3D/${id}/card.png`)).status, 404);
  });
});

describe("whoever runs the site", () => {
  it("reads what was reported, with their token alone", async () => {
    const { env, token } = await member();
    const { id } = await shareCube(env, token);
    const report = (from?: string) =>
      at(env, `/api/works/${id}/report`, {
        method: "POST",
        ...(from ? { from } : {}),
        body: JSON.stringify({ reason: "not a cube" }),
      });
    assert.equal((await report()).status, 403);
    assert.equal((await report(ORIGIN)).status, 201);
    const reports = (with_?: string) =>
      at(env, "/api/admin/reports", {
        ...(with_ ? { headers: { authorization: `Bearer ${with_}` } } : {}),
      });
    assert.equal((await reports()).status, 401);
    assert.equal((await reports("a-wrong-token-long-enough-0000")).status, 401);
    const read = (await (await reports(ADMIN)).json()) as {
      reports: { work: string; kind: string; reason: string }[];
    };
    assert.deepEqual(
      read.reports.map((one) => [one.work, one.reason]),
      [[id, "not a cube"]],
    );
  });

  it("is nobody where no token was set", async () => {
    const { env } = world();
    const open = await at({ ...env, adminToken: "" }, "/api/admin/reports", {
      headers: { authorization: "Bearer " },
    });
    assert.equal(open.status, 401);
  });

  it("takes a model down, and puts it back", async () => {
    const { env, token } = await member();
    const { id } = await shareCube(env, token);
    const set = (hidden: boolean) =>
      at(env, `/api/admin/works/${id}`, {
        method: "POST",
        headers: { authorization: `Bearer ${ADMIN}` },
        body: JSON.stringify({ hidden }),
      });
    assert.equal((await set(true)).status, 200);
    assert.equal((await at(env, `/Alice_3D/${id}`)).status, 404);
    assert.equal((await tool(env, SHOW_TOOL, { shape: id })).isError, true);
    assert.equal((await set(false)).status, 200);
    assert.equal((await at(env, `/Alice_3D/${id}`)).status, 200);
  });

  it("sets an account aside: nothing of theirs shows, and they share no more", async () => {
    const { env, token } = await member();
    const { id } = await shareCube(env, token);
    const blocked = await at(env, "/api/admin/users/alice_3d", {
      method: "POST",
      headers: { authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ blocked: true }),
    });
    assert.equal(blocked.status, 200);
    assert.equal((await at(env, `/Alice_3D/${id}`)).status, 404);
    assert.equal((await at(env, "/Alice_3D")).status, 404);
    const more = await tool(
      env,
      SHARE_TOOL,
      { title: "Another", script: CUBE, acceptLicense: true },
      token,
    );
    assert.equal(more.isError, true);
    assert.match(wordsOf(more), /cannot share/);
  });
});

it("uploads once, resolves the private id for its owner, and publishes independent pixels", async () => {
  const { env, token, db } = await member();
  const png = await encodePng(new Uint8Array(16 * 8 * 3).fill(123), 16, 8);
  const texture_id = "1".repeat(32);
  const url =
    "https://share.mulmocast.com/api/textures/" +
    texture_id +
    "?token=" +
    "2".repeat(32);
  let saved: string | undefined;
  let downloads = 0;
  env.fetch = async () => {
    downloads++;
    return new Response(png);
  };
  env.textureStore = {
    ...memoryStore(),
    origin: new URL(url).origin,
    allow: async () => true,
    convert: async () => {
      throw Error("unexpected conversion");
    },
    async save(owner, bytes) {
      assert.deepEqual(bytes, png);
      saved = owner;
      return texture_id;
    },
    async read(owner, id) {
      return owner === saved && id === texture_id ? { url, png } : null;
    },
  };
  const list = await (
    await mcp(env, { jsonrpc: "2.0", id: 1, method: "tools/list" })
  ).json();
  const tools = list.result.tools;
  assert.deepEqual(
    tools.find((t: { name: string }) => t.name === "upload_texture")._meta[
      "openai/fileParams"
    ],
    ["image"],
  );
  for (const name of [PRESENT_TOOL, SHARE_TOOL, "check_shapescript"])
    assert.ok(
      tools.find((t: { name: string }) => t.name === name).inputSchema
        .properties.texture_id,
    );
  const image = {
    download_url: "https://files.oaiusercontent.com/secret",
    file_id: "file-secret",
  };
  assert.ok((await tool(env, "upload_texture", { image })).isError);
  assert.ok(
    (await tool(env, "upload_texture", { image, base64: "abc" }, token))
      .isError,
  );
  assert.ok(
    (
      await tool(
        env,
        "upload_texture",
        { image: { download_url: "https://example.org/a" } },
        token,
      )
    ).isError,
  );
  const upload = await tool(env, "upload_texture", { image }, token);
  assert.equal(upload.isError, undefined, wordsOf(upload));
  assert.deepEqual(upload.structuredContent, {
    texture_id,
    width: 16,
    height: 8,
    expires_in_seconds: 86400,
  });
  assert.doesNotMatch(JSON.stringify(upload), /secret|token=/);
  const args = {
    title: "Earth",
    script: 'sphere { texture "texture.png" }',
    texture_id,
  };
  const bob = await member(BOB, db);
  bob.env.textureStore = env.textureStore;
  assert.ok((await tool(bob.env, PRESENT_TOOL, args, bob.token)).isError);
  assert.ok(
    (await tool(env, PRESENT_TOOL, { ...args, textureImage: image }, token))
      .isError,
  );
  assert.equal(
    (await tool(env, "check_shapescript", args, token)).isError,
    undefined,
  );
  const shown = await tool(env, PRESENT_TOOL, args, token);
  assert.equal(shown.isError, undefined, wordsOf(shown));
  const shape = shown._meta?.shape as { mapAsset: MapAsset };
  assert.equal(shape.mapAsset.url, url);
  const publish = (
    shown._meta?.shape as { publish: { draft: string; textureId: string } }
  ).publish;
  assert.equal(publish.draft, shown.structuredContent?.draft);
  assert.equal(publish.textureId, texture_id);
  assert.doesNotMatch(JSON.stringify(shown.content), /secret|token=/);
  assert.doesNotMatch(
    JSON.stringify(shape),
    /mapInput|mapFile|"textures"|secret/,
  );
  const fetchMap = async () =>
    new Response(png, {
      headers: {
        "content-type": "image/png",
        "content-length": String(png.length),
      },
    });
  assert.equal((await loadMapAsset(shape.mapAsset, fetchMap)).data[0], 123);
  await assert.rejects(
    loadMapAsset({ ...shape.mapAsset, checksum: 0 }, fetchMap),
    /match/,
  );
  const draft = (shown.structuredContent as { draft: string }).draft;
  const shared = await tool(
    env,
    SHARE_TOOL,
    { draft, texture_id, title: "Public Earth", acceptLicense: true },
    token,
  );
  assert.equal(shared.isError, undefined, wordsOf(shared));
  assert.equal(shared.structuredContent?.title, "Public Earth");
  assert.equal(
    (shared._meta?.shape as { publish?: unknown }).publish,
    undefined,
  );
  saved = undefined;
  assert.ok((await tool(env, PRESENT_TOOL, args, token)).isError);
  const html = await (
    await at(
      env,
      new URL((shared.structuredContent as { url: string }).url).pathname,
    )
  ).text();
  const page = JSON.parse(
    html.split('id="shared">')[1]?.split("</script>")[0] ?? "",
  );
  const ref = (shared._meta?.shape as { mapAsset: MapAsset }).mapAsset;
  assert.match(
    ref.url,
    /^https:\/\/[a-z0-9.-]+\/api\/textures\/[a-f0-9]{32}\?token=[a-f0-9]{32}$/,
  );
  assert.notEqual(ref.url, url);
  assert.ok(
    page.asset.textureKey.startsWith(
      "permanent/" + new URL(ref.url).searchParams.get("token") + "-",
    ),
  );
  const bytes = await env.textureStore.shared(page.asset.textureKey);
  assert.ok(bytes);
  assert.equal(
    (
      await loadMapAsset(
        ref,
        async () =>
          new Response(bytes.slice(), {
            headers: { "Content-Type": "image/png" },
          }),
      )
    ).data[0],
    123,
  );
  const reopened = await tool(env, SHOW_TOOL, { shape: page.id });
  assert.deepEqual(reopened._meta?.shape, shared._meta?.shape);
  assert.equal(db.raw.prepare("SELECT * FROM work_assets").all().length, 0);
  assert.doesNotMatch(JSON.stringify(page), /token=|secret/);
  assert.equal(downloads, 1);
  assert.equal(
    (
      await tool(
        env,
        "upload_texture",
        { base64: Buffer.from(png).toString("base64") },
        token,
      )
    ).isError,
    undefined,
  );
});

it("keeps private GLB bytes out of the bridge and publishes an independent copy", async () => {
  const { env, token } = await member();
  const { shapeScriptToGlb } = await import("@gui-chat-plugin/shapescript");
  const bytes = await shapeScriptToGlb("cube { color 1 0 0 }");
  const model_id = "4".repeat(32);
  const url = ORIGIN + "/api/textures/" + model_id + "?token=" + "3".repeat(32);
  let owner = "";
  env.textureStore = {
    ...memoryStore(),
    async save(user, data, kind) {
      assert.equal(kind, "glb");
      assert.deepEqual(data, bytes);
      owner = user;
      return model_id;
    },
    async read(user, id) {
      return user === owner && id === model_id ? { url, png: bytes } : null;
    },
  };
  const base64 = Buffer.from(bytes).toString("base64");
  assert.ok((await tool(env, "upload_model", { base64 })).isError);
  const fromText = await tool(env, "upload_model", { base64 }, token);
  assert.equal(
    fromText.structuredContent?.model_id,
    model_id,
    wordsOf(fromText),
  );
  env.fetch = async () =>
    new Response(bytes.slice(), {
      headers: { "content-type": "model/gltf-binary" },
    });
  const file = {
    file_id: "file-glb",
    download_url: "https://files.oaiusercontent.com/secret-model",
    file_name: "cart.glb",
  };
  const upload = await tool(env, "upload_model", { file }, token);
  assert.doesNotMatch(JSON.stringify(upload), /secret-model|token=/);
  assert.equal(upload.structuredContent?.model_id, model_id, wordsOf(upload));
  const args = {
    title: "GLB",
    script: 'model "model.glb" { size 2 }',
    model_id,
  };
  const mapped = await tool(
    env,
    PRESENT_TOOL,
    {
      ...args,
      script:
        'grass {\n type green\n count 2\n surface { model "model.glb" }\n}',
    },
    token,
  );
  assert.equal(mapped.isError, undefined, wordsOf(mapped));
  assert.equal((mapped._meta?.shape as { modelUrl: string }).modelUrl, url);
  const shown = await tool(env, PRESENT_TOOL, args, token);
  assert.equal(shown.isError, undefined, wordsOf(shown));
  assert.equal((shown._meta?.shape as { modelUrl: string }).modelUrl, url);
  assert.ok(!JSON.stringify(shown).includes(base64));
  assert.ok(
    (await tool(env, PRESENT_TOOL, { ...args, script: "cube" }, token)).isError,
  );
  const shared = await tool(
    env,
    SHARE_TOOL,
    { draft: shown.structuredContent?.draft, model_id, acceptLicense: true },
    token,
  );
  assert.equal(shared.isError, undefined, wordsOf(shared));
  owner = "";
  const opened = await tool(env, SHOW_TOOL, {
    shape: shared.structuredContent?.id,
  });
  assert.equal(opened.isError, undefined, wordsOf(opened));
  const publicUrl = (opened._meta?.shape as { modelUrl: string }).modelUrl;
  assert.match(publicUrl, /permanent\/[a-f0-9]{32}\.glb$/);
  assert.equal(
    publicUrl,
    (shared._meta?.shape as { modelUrl: string }).modelUrl,
  );
  assert.deepEqual(
    await env.textureStore.shared(
      publicUrl.slice(publicUrl.indexOf("permanent/")),
    ),
    bytes,
  );
});

it("part publication, discovery, pinned reuse and visibility", async () => {
  const { env, token, db } = await member();
  const script = `export define GolfCart {
 option bodyColor #ffffff
 cube {
 size 2 0.6 1
 color bodyColor
 }
 for i in 0 to 1 {
 for j in 0 to 1 {
 sphere {
 position (i*1.4-0.7) -0.3 (j*0.9-0.45)
 size 0.4
 }
 }
 }
}
GolfCart
light { color 0.5 }`;
  const part = { name: "GolfCart", category: "Vehicles", tags: ["golf"] };
  const shown = await tool(env, PRESENT_TOOL, { title: "Cart", script }, token);
  assert.equal(shown.isError, undefined, wordsOf(shown));
  assert.deepEqual(
    (shown._meta?.shape as { publish: { parts: string[] } }).publish.parts,
    ["GolfCart"],
  );
  const draft = shown.structuredContent?.draft;
  assert.ok(draft);
  const published = await tool(
    env,
    SHARE_TOOL,
    { draft, part, acceptLicense: true },
    token,
  );
  assert.equal(published.isError, undefined, wordsOf(published));
  const ref = "Alice_3D/golf-cart@1.0",
    id = published.structuredContent?.id;
  assert.equal(published.structuredContent?.partRef, ref);
  const list = await tool(env, "search_parts", {
    query: "golf",
    category: "vehicles",
  });
  assert.match(wordsOf(list), /golf-cart@1.0/);
  // A shape's record has no `shader`, as every record from before: a shape.
  const [cart] = list.structuredContent?.parts as Record<string, unknown>[];
  assert.equal(cart?.kind, "shape");
  assert.ok(cart && !("shader" in cart));
  assert.equal(
    db.raw.prepare("SELECT json_extract(part,'$.shader') AS s FROM works").get()
      ?.s,
    null,
  );
  assert.deepEqual(
    [
      (await tool(env, "search_parts", { kind: "shape" })).structuredContent
        ?.parts,
      (await tool(env, "search_parts", { kind: "shader" })).structuredContent
        ?.parts,
    ],
    [list.structuredContent?.parts, []],
  );
  assert.equal(
    "shaderParts" in (shown._meta?.shape as { publish: object }).publish,
    false,
  );
  const inspected = await tool(env, "get_part", { ref });
  assert.match(wordsOf(inspected), /bodyColor/);
  // A shape: its size and options in words, no picture, and no source.
  assert.deepEqual(imagesOf(inspected), []);
  assert.ok(wordsOf(inspected).includes('"size":'));
  assert.match(String(inspected.structuredContent?.preview), UNSEEN);
  assert.equal("definition" in (inspected.structuredContent ?? {}), false);
  const consumer =
    'import "' +
    ref +
    '" as Cart\nCart {\n bodyColor #ff0000\n position 2 0 0\n}\nCart {\n bodyColor #0000ff\n position -2 0 0\n}';
  const placed = await tool(
    env,
    PRESENT_TOOL,
    { script: consumer, title: "Course" },
    token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
  const saved = await tool(
    env,
    SHARE_TOOL,
    { draft: placed.structuredContent?.draft, acceptLicense: true },
    token,
  );
  assert.equal(saved.isError, undefined, wordsOf(saved));
  const changed = await tool(
    env,
    SHARE_TOOL,
    {
      update: id,
      title: "Cart",
      script: script.replace("2 0.6", "3 0.6"),
      part,
      acceptLicense: true,
    },
    token,
  );
  assert.equal(
    changed.structuredContent?.partRef,
    ref.replace("1.0", "2.0"),
    wordsOf(changed),
  );
  assert.deepEqual(
    (await tool(env, "get_part", { ref })).structuredContent?.size,
    inspected.structuredContent?.size,
  );
  db.raw.prepare("UPDATE works SET hidden=1 WHERE id=?").run(id as string);
  assert.equal((await tool(env, "get_part", { ref })).isError, true);
  assert.deepEqual(
    (await tool(env, "search_parts", {})).structuredContent?.parts,
    [],
  );
  const reopened = await tool(env, SHOW_TOOL, {
    shape: saved.structuredContent?.id,
  });
  assert.equal(reopened.isError, undefined, wordsOf(reopened));
  const pageHtml = await (
    await at(env, new URL(String(saved.structuredContent?.url)).pathname)
  ).text();
  const pageData = JSON.parse(
    pageHtml.split('id="shared">')[1]?.split("</script>")[0] ?? "",
  );
  assert.equal(pageData.source, consumer);
  assert.match(pageData.script, /part define Cart/);
  assert.ok(wordsOf(reopened).includes(consumer));
  assert.doesNotMatch(wordsOf(reopened), /part define Cart/);
  for (const response of [placed, saved, reopened]) {
    const view = response._meta?.shape as { source: string; script: string };
    assert.equal(view.source, consumer);
    assert.match(view.script, /part define Cart/);
    assert.doesNotMatch(view.script, /light \{ color 0.5/);
  }
  assert.doesNotMatch(wordsOf(reopened), /light \{ color 0.5/);
  db.raw.prepare("DELETE FROM works WHERE id=?").run(id as string);
  const recreated = await tool(
    env,
    SHARE_TOOL,
    { title: "Another cart", script, part, acceptLicense: true },
    token,
  );
  assert.equal(
    recreated.structuredContent?.partRef,
    ref.replace("1.0", "3.0"),
    wordsOf(recreated),
  );
  assert.equal((await tool(env, "get_part", { ref })).isError, true);
});

it("part publication is opt-in and requires an independent, licensed definition", async () => {
  const { env, token } = await member();
  const script = "export define TestCart { cube }\nTestCart";
  const args = { title: "Cart", script, part: { name: "TestCart" } };
  const publish = (extra: Record<string, unknown>) =>
    tool(env, SHARE_TOOL, { ...args, ...extra }, token);
  assert.equal((await publish({})).isError, true);
  assert.equal(
    (await publish({ acceptLicense: true, part: { name: "Other" } })).isError,
    true,
  );
  assert.equal(
    (
      await publish({
        acceptLicense: true,
        script: "export define TestCart { light { color 1 } }\ncube",
      })
    ).isError,
    true,
  );
  const ordinary = await publish({ acceptLicense: true, part: undefined });
  assert.equal(ordinary.isError, undefined, wordsOf(ordinary));
  assert.deepEqual(
    (await tool(env, "search_parts", {})).structuredContent?.parts,
    [],
  );
  assert.equal(
    (
      await tool(env, PRESENT_TOOL, {
        title: "test",
        script: 'import "Alice_3D/cart" as Cart\nCart',
      })
    ).isError,
    true,
  );
});

/** What a shared work's page was given: the source written and the script built. */
async function pageOf(env: McpEnv, shared: ToolResult) {
  const html = await (
    await at(env, new URL(String(shared.structuredContent?.url)).pathname)
  ).text();
  return JSON.parse(
    html.split('id="shared">')[1]?.split("</script>")[0] ?? "",
  ) as { source?: string; script: string };
}
const partsIn = async (env: McpEnv, args: Record<string, unknown> = {}) =>
  (await tool(env, "search_parts", args)).structuredContent?.parts as Record<
    string,
    unknown
  >[];

/** A renderer that records what it is asked, and answers one frame. */
const swatchHost = () => {
  const jobs: unknown[] = [];
  const animation: AnimationHost = async (job) => {
    jobs.push(job);
    return {
      kind: "frames",
      png: new TextEncoder().encode("swatch"),
      frames: [{ requested: 0, time: 0 }],
      duration: 0,
    };
  };
  return { jobs, animation };
};
it("publishes a generator, finds it by kind with its inputs and imports the pinned version in a loop", async () => {
  const { env, token, db } = await member();
  const bob = await member(BOB, db);
  const tower = `{
 option floors 3
 option footprint 8 6
 option paint .8 .7 .6
 for i in 1 to floors {
  cube {
   position 0 (i * 3 - 1.5) 0
   size footprint.x 3 footprint.y
   color paint
  }
 }
}`;
  const scene = (block: string) => `export define Tower generator ${block}
export define Lamp {
 sphere {
 size .5
 }
}
Tower {
 floors 2
}
Lamp {
 position 9 0 0
}`;
  const part = { name: "Tower", category: "City", tags: ["building"] };
  const shown = await tool(
    env,
    PRESENT_TOOL,
    { title: "Tower", script: scene(tower) },
    token,
  );
  assert.equal(shown.isError, undefined, wordsOf(shown));
  // (A part among the parts: not a shader.)
  const offered = (
    shown._meta?.shape as {
      publish: { parts: string[]; shaderParts?: string[] };
    }
  ).publish;
  assert.deepEqual(offered.parts, ["Tower", "Lamp"]);
  assert.equal(offered.shaderParts, undefined);
  const published = await tool(
    env,
    SHARE_TOOL,
    { draft: shown.structuredContent?.draft, part, acceptLicense: true },
    token,
  );
  assert.equal(published.isError, undefined, wordsOf(published));
  const ref = "Alice_3D/tower@1.0";
  assert.equal(published.structuredContent?.partRef, ref);
  assert.match(wordsOf(published), /Reusable generator Alice_3D\/tower@1\.0/);
  const inputs = [
    { name: "floors", type: "number", default: 3 },
    { name: "footprint", type: "vector", default: [8, 6] },
    { name: "paint", type: "vector", default: [0.8, 0.7, 0.6] },
  ];
  const usage = `import "${ref}" as Tower\nTower {\n floors 3\n footprint 8 6\n paint 0.8 0.7 0.6\n}`;
  // Its record: a shape's block (braces alone) and what it is made from.
  const kept = JSON.parse(
    (
      db.raw.prepare("SELECT part FROM works WHERE part IS NOT NULL").get() as {
        part: string;
      }
    ).part,
  );
  assert.equal(kept.block, tower);
  assert.deepEqual(kept.inputs, inputs);
  assert.equal("shader" in kept, false);

  const found = await partsIn(env, { kind: "generator" });
  assert.equal(found.length, 1);
  assert.deepEqual(
    {
      ref: found[0]?.ref,
      kind: found[0]?.kind,
      usage: found[0]?.usage,
      category: found[0]?.category,
      inputs: found[0]?.inputs,
    },
    { ref, kind: "generator", usage, category: "City", inputs },
  );
  assert.equal("shader" in (found[0] ?? {}), false);
  assert.deepEqual(await partsIn(env, { kind: "shape" }), []);
  assert.deepEqual(await partsIn(env, { kind: "shader" }), []);
  assert.equal((await partsIn(env)).length, 1);
  assert.equal((await partsIn(env, { query: "generator" })).length, 1);
  const wrongKind = await tool(env, "search_parts", { kind: "unknown" });
  assert.equal(wrongKind.isError, true);
  assert.match(
    wordsOf(wrongKind),
    /"shape", "shader", "material", "generator", "scatter", "motion", "behavior" or "sound"/,
  );

  const inspected = await tool(env, "get_part", { ref });
  assert.equal(inspected.isError, undefined, wordsOf(inspected));
  assert.equal(inspected.structuredContent?.kind, "generator");
  assert.deepEqual(inspected.structuredContent?.inputs, inputs);
  assert.equal(inspected.structuredContent?.usage, usage);
  assert.equal(
    (inspected.structuredContent?.options as unknown[]).length,
    inputs.length,
  );
  // Measured at its defaults when it was published: three floors of 8 x 3 x 6.
  assert.deepEqual(inspected.structuredContent?.size, [8, 9, 6]);
  assert.equal("definition" in (inspected.structuredContent ?? {}), false);
  assert.match(String(inspected.structuredContent?.preview), UNSEEN);

  // Somebody else pins it and calls it in a loop: it is linked as a
  // generator, under the alias.
  const consumer = `import "${ref}" as High
for lot in 0 to 2 {
 High {
  position (lot * 12) 0 0
  floors (lot + 1)
 }
}`;
  const placed = await tool(
    bob.env,
    PRESENT_TOOL,
    { title: "Street", script: consumer },
    bob.token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
  const view = placed._meta?.shape as { source: string; script: string };
  assert.equal(view.source, consumer);
  assert.equal(
    view.script,
    consumer.replace(
      `import "${ref}" as High`,
      `// @part ${ref} (CC BY 4.0)\npart define High generator ${tower}`,
    ),
  );
  // What was linked is a script of its own, and says the same again.
  const relinked = await tool(
    bob.env,
    "check_shapescript",
    { script: view.script },
    bob.token,
  );
  assert.equal(relinked.isError, undefined, wordsOf(relinked));
  // So a call's value is of the input's type, as where it was defined: under
  // the alias, in the import and in what it was linked to.
  for (const [line, said] of [
    ['floors "three"', /`floors` of `High` takes a number, and text is given/],
    [
      "footprint 8 6 2",
      /`footprint` of `High` takes a vector of 2 numbers, and a vector of 3 numbers is given/,
    ],
  ] as const) {
    const wrong = consumer.replace("floors (lot + 1)", line);
    for (const script of [
      wrong,
      view.script.replace("floors (lot + 1)", line),
    ]) {
      const refused = await tool(
        bob.env,
        "check_shapescript",
        { script },
        bob.token,
      );
      assert.equal(refused.structuredContent?.ok, false, script);
      assert.match(wordsOf(refused), said);
    }
  }

  // A new version: 1.0 stays what it was.
  const taller = tower.replace("option floors 3", "option floors 5");
  const again = await tool(
    env,
    SHARE_TOOL,
    {
      title: "Tower",
      script: scene(taller),
      part,
      update: published.structuredContent?.id,
      acceptLicense: true,
    },
    token,
  );
  assert.equal(again.isError, undefined, wordsOf(again));
  assert.equal(again.structuredContent?.partRef, "Alice_3D/tower@2.0");
  const first = await tool(env, "get_part", { ref });
  assert.deepEqual(first.structuredContent?.inputs, inputs);
  const second = await tool(env, "get_part", { ref: "Alice_3D/tower@2.0" });
  assert.deepEqual(
    (second.structuredContent?.inputs as { default: unknown }[])[0]?.default,
    5,
  );
  assert.deepEqual(second.structuredContent?.size, [8, 15, 6]);
});

it("refuses a generator whose inputs are not typed constants, and leaves a plain part a shape", async () => {
  const { env, token, db } = await member();
  const share = (script: string, name = "Tower") =>
    tool(
      env,
      SHARE_TOOL,
      { title: "Tower", script, part: { name }, acceptLicense: true },
      token,
    );
  const refused = async (script: string, why: RegExp) => {
    const result = await share(script);
    assert.equal(result.isError, true, script);
    assert.match(wordsOf(result), why, script);
  };
  // No input (the engine's own reading), and a default it cannot say.
  await refused(
    "export define Tower generator {\n cube\n}\nTower",
    /needs at least one `option`/,
  );
  await refused(
    "define storey 3\nexport define Tower generator {\n option floors 2\n option height sphere\n cube {\n size 1 floors 1\n }\n}\nTower",
    /default of `height` in `Tower` must be/,
  );
  // Nothing of a scene inside it, as in any part.
  await refused(
    "export define Tower generator {\n option floors 2\n light {\n color 1\n }\n cube\n}\nTower",
    /self-contained geometry/,
  );
  assert.equal(
    (db.raw.prepare("SELECT count(*) AS n FROM works").get() as { n: number })
      .n,
    0,
  );
  // The same block without the word is a shape, as it always was.
  const plain = await share(
    "export define Tower {\n option floors 2\n cube {\n size 1 floors 1\n }\n}\nTower",
  );
  assert.equal(plain.isError, undefined, wordsOf(plain));
  assert.match(wordsOf(plain), /Reusable part Alice_3D\/tower@1\.0/);
  const [found] = await partsIn(env, { kind: "shape" });
  assert.equal(found?.kind, "shape");
  assert.equal("inputs" in (found ?? {}), false);
  assert.equal(found?.usage, 'import "Alice_3D/tower@1.0" as Tower\nTower');
  assert.deepEqual(await partsIn(env, { kind: "generator" }), []);
});

it("publishes a material shader, finds it by kind and imports the pinned version on several shapes", async () => {
  const { env, token, db } = await member();
  const bob = await member(BOB, db);
  const frost = `shader {
 color .8 .9 1
 roughness .35
 glow .05 .1 .2
 noise color #ffffff bump .4 scale 2 seed 3
}`;
  const scene = (block: string) => `export define Frost ${block}
export define Lamp {
 sphere {
 size .5
 }
}
sphere {
 material Frost
}
cube {
 position 2 0 0
 material Frost
}
Lamp {
 position -2 0 0
}`;
  const part = { name: "Frost", category: "Ice", tags: ["winter"] };
  const shown = await tool(
    env,
    PRESENT_TOOL,
    { title: "Frost", script: scene(frost) },
    token,
  );
  assert.equal(shown.isError, undefined, wordsOf(shown));
  // (Every export is in `parts`; the shaders among them are named again.)
  const offered = (
    shown._meta?.shape as {
      publish: { parts: string[]; shaderParts?: string[] };
    }
  ).publish;
  assert.deepEqual(offered.parts, ["Frost", "Lamp"]);
  assert.deepEqual(offered.shaderParts, ["Frost"]);
  const published = await tool(
    env,
    SHARE_TOOL,
    { draft: shown.structuredContent?.draft, part, acceptLicense: true },
    token,
  );
  assert.equal(published.isError, undefined, wordsOf(published));
  const ref = "Alice_3D/frost@1.0",
    id = published.structuredContent?.id;
  assert.equal(published.structuredContent?.partRef, ref);
  assert.match(wordsOf(published), /Reusable shader Alice_3D\/frost@1\.0/);
  const usage = `import "${ref}" as Frost\nsphere {\n material Frost\n}`;
  const found = await partsIn(env, { kind: "shader" });
  assert.equal(found.length, 1);
  assert.deepEqual(
    {
      ref: found[0]?.ref,
      kind: found[0]?.kind,
      shader: found[0]?.shader,
      usage: found[0]?.usage,
      category: found[0]?.category,
    },
    { ref, kind: "shader", shader: "material", usage, category: "Ice" },
  );
  assert.deepEqual(await partsIn(env, { kind: "shape" }), []);
  assert.equal((await partsIn(env)).length, 1);
  assert.equal((await partsIn(env, { query: "material" })).length, 1);
  assert.equal(
    (await tool(env, "search_parts", { kind: "aurora" })).isError,
    true,
  );
  const inspected = await tool(env, "get_part", { ref });
  assert.equal(inspected.isError, undefined, wordsOf(inspected));
  assert.equal(inspected.structuredContent?.kind, "shader");
  assert.equal(inspected.structuredContent?.shader, "material");
  assert.equal(inspected.structuredContent?.usage, usage);
  assert.deepEqual(inspected.structuredContent?.options, []);
  assert.ok(inspected.structuredContent?.size);
  // No picture: the shader in its maker's words, and that it was not seen.
  assert.equal(inspected.structuredContent?.definition, frost);
  assert.match(String(inspected.structuredContent?.preview), UNSEEN);
  assert.equal("previewType" in (inspected.structuredContent ?? {}), false);
  assert.deepEqual(imagesOf(inspected), []);
  assert.deepEqual(
    JSON.parse(wordsOf(inspected)),
    inspected.structuredContent,
    "the words are the same answer",
  );
  // A deployment with a renderer answers the same, and asks it for nothing.
  const host = swatchHost();
  const drawn = await tool({ ...env, animation: host.animation }, "get_part", {
    ref,
  });
  assert.deepEqual(drawn, inspected);
  assert.deepEqual(host.jobs, []);

  // Somebody else pins it, on two shapes, under a name of their own.
  const consumer = `import "${ref}" as Ice
sphere {
 material Ice
}
cube {
 position 2 0 0
 material Ice
}`;
  const linked = (block: string, from = ref) =>
    consumer
      .replace(ref, from)
      .replace(
        `import "${from}" as Ice`,
        `// @part ${from} (CC BY 4.0)\npart define Ice ${block}`,
      );
  const placed = await tool(
    bob.env,
    PRESENT_TOOL,
    { title: "Icy", script: consumer },
    bob.token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
  const saved = await tool(
    bob.env,
    SHARE_TOOL,
    { draft: placed.structuredContent?.draft, acceptLicense: true },
    bob.token,
  );
  assert.equal(saved.isError, undefined, wordsOf(saved));
  for (const response of [placed, saved]) {
    const view = response._meta?.shape as { source: string; script: string };
    assert.equal(view.source, consumer);
    assert.equal(view.script, linked(frost));
  }
  const page = await pageOf(bob.env, saved);
  assert.equal(page.source, consumer);
  assert.equal(page.script, linked(frost));

  // A new version, written with the synonym: 1.0 stays what it was.
  const softer = frost
    .replace("shader {", "material {")
    .replace("roughness .35", "roughness .6");
  const changed = await tool(
    env,
    SHARE_TOOL,
    {
      update: id,
      title: "Frost",
      script: scene(softer),
      part,
      acceptLicense: true,
    },
    token,
  );
  assert.equal(
    changed.structuredContent?.partRef,
    "Alice_3D/frost@2.0",
    wordsOf(changed),
  );
  assert.deepEqual(
    (await partsIn(env)).map((one) => [one.ref, one.shader]),
    [["Alice_3D/frost@2.0", "material"]],
  );
  const again = async (script: string) => {
    const result = await tool(
      bob.env,
      PRESENT_TOOL,
      { title: "Icy again", script },
      bob.token,
    );
    assert.equal(result.isError, undefined, wordsOf(result));
    return (result._meta?.shape as { script: string }).script;
  };
  assert.equal(await again(consumer), linked(frost));
  assert.equal(
    await again(consumer.replace(ref, "Alice_3D/frost@2.0")),
    linked(softer, "Alice_3D/frost@2.0"),
  );

  // Updated without `part`, it leaves the catalog: nothing new imports it,
  // and what was saved with it still has it whole.
  const withdrawn = await tool(
    env,
    SHARE_TOOL,
    { update: id, title: "Frost", script: scene(softer), acceptLicense: true },
    token,
  );
  assert.equal(withdrawn.isError, undefined, wordsOf(withdrawn));
  assert.equal(withdrawn.structuredContent?.partRef, undefined);
  assert.deepEqual(await partsIn(env), []);
  assert.equal((await tool(env, "get_part", { ref })).isError, true);
  assert.equal(
    (
      await tool(
        bob.env,
        PRESENT_TOOL,
        { title: "Icy", script: consumer },
        bob.token,
      )
    ).isError,
    true,
  );
  const reopened = await tool(bob.env, SHOW_TOOL, {
    shape: saved.structuredContent?.id,
  });
  assert.equal(reopened.isError, undefined, wordsOf(reopened));
  assert.equal(
    (reopened._meta?.shape as { script: string }).script,
    linked(frost),
  );
  // Its name is still its first work's, whatever kind the next one is.
  const taken = await tool(
    env,
    SHARE_TOOL,
    {
      title: "A shape called Frost",
      script: "export define Frost {\n cube\n}\nFrost",
      part: { name: "Frost" },
      acceptLicense: true,
    },
    token,
  );
  assert.equal(taken.isError, true);
  assert.match(wordsOf(taken), /Part name in use/);
});

it("publishes an aurora and imports it into a sky", async () => {
  const { env, token, db } = await member();
  const aurora = `aurora {
 intensity .8
 curtains 3
 azimuth .5
 seed 43
}`;
  const ground = "cube {\n position 0 -.05 0\n size 4 .1 4\n}";
  const script = `export define Borealis ${aurora}
sky {
 aurora Borealis
 duration 12
}
${ground}`;
  const shown = await tool(
    env,
    PRESENT_TOOL,
    { title: "Night", script },
    token,
  );
  assert.equal(shown.isError, undefined, wordsOf(shown));
  assert.deepEqual(
    (shown._meta?.shape as { publish: Record<string, unknown> }).publish
      .shaderParts,
    ["Borealis"],
  );
  const published = await tool(
    env,
    SHARE_TOOL,
    {
      draft: shown.structuredContent?.draft,
      part: { name: "Borealis", tags: ["night"] },
      acceptLicense: true,
    },
    token,
  );
  assert.equal(published.isError, undefined, wordsOf(published));
  const ref = "Alice_3D/borealis@1.0";
  assert.equal(published.structuredContent?.partRef, ref);
  const inspected = await tool(env, "get_part", { ref });
  assert.equal(inspected.isError, undefined, wordsOf(inspected));
  assert.equal(inspected.structuredContent?.kind, "shader");
  assert.equal(inspected.structuredContent?.shader, "aurora");
  assert.equal(
    inspected.structuredContent?.usage,
    `import "${ref}" as Borealis\nsky {\n aurora Borealis\n}`,
  );
  // No picture, of the sky or of a ground alone: the aurora in its maker's
  // words (its azimuth among them), with or without a renderer.
  assert.ok(inspected.structuredContent?.size);
  assert.equal(inspected.structuredContent?.definition, aurora);
  assert.match(String(inspected.structuredContent?.preview), UNSEEN);
  assert.deepEqual(imagesOf(inspected), []);
  assert.doesNotMatch(wordsOf(inspected), /four views|swatch/i);
  const host = swatchHost();
  const drawn = await tool({ ...env, animation: host.animation }, "get_part", {
    ref,
  });
  assert.deepEqual(drawn, inspected);
  assert.deepEqual(host.jobs, []);
  assert.deepEqual(
    (await partsIn(env, { query: "aurora", kind: "shader" })).map(
      (one) => one.ref,
    ),
    [ref],
  );
  const consumer = `import "${ref}" as Lights
sky {
 aurora Lights
 duration 12
}
${ground}`;
  const placed = await tool(
    env,
    PRESENT_TOOL,
    { title: "North", script: consumer },
    token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
  const saved = await tool(
    env,
    SHARE_TOOL,
    { draft: placed.structuredContent?.draft, acceptLicense: true },
    token,
  );
  assert.equal(saved.isError, undefined, wordsOf(saved));
  const linked = consumer.replace(
    `import "${ref}" as Lights`,
    `// @part ${ref} (CC BY 4.0)\npart define Lights ${aurora}`,
  );
  const page = await pageOf(env, saved);
  assert.equal(page.source, consumer);
  assert.equal(page.script, linked);
  assert.equal((placed._meta?.shape as { script: string }).script, linked);
  // Taken off its maker's page, or hidden, it supplies no new import.
  const id = String(published.structuredContent?.id);
  db.raw.prepare("UPDATE works SET listed=0 WHERE id=?").run(id);
  assert.equal((await tool(env, "get_part", { ref })).isError, true);
  assert.deepEqual(await partsIn(env), []);
  db.raw.prepare("UPDATE works SET listed=1, hidden=1 WHERE id=?").run(id);
  assert.equal(
    (await tool(env, PRESENT_TOOL, { title: "North", script: consumer }, token))
      .isError,
    true,
  );
  const reopened = await tool(env, SHOW_TOOL, {
    shape: saved.structuredContent?.id,
  });
  assert.equal(reopened.isError, undefined, wordsOf(reopened));
  assert.equal((reopened._meta?.shape as { script: string }).script, linked);
});

it("answers an aurora's own lines, however the block writes them, and draws no swatch", async () => {
  const { env, token } = await member();
  const host = swatchHost();
  /** Shares one aurora and asks for it: what is answered of its block. */
  const definitionOf = async (name: string, block: string): Promise<void> => {
    const shown = await tool(
      env,
      PRESENT_TOOL,
      {
        title: name,
        script: `export define ${name} ${block}\nsky {\n aurora ${name}\n}\ncube`,
      },
      token,
    );
    assert.equal(shown.isError, undefined, wordsOf(shown));
    const published = await tool(
      env,
      SHARE_TOOL,
      {
        draft: shown.structuredContent?.draft,
        part: { name },
        acceptLicense: true,
      },
      token,
    );
    assert.equal(published.isError, undefined, wordsOf(published));
    const answered = await tool(
      { ...env, animation: host.animation },
      "get_part",
      { ref: published.structuredContent?.partRef },
    );
    assert.equal(answered.isError, undefined, wordsOf(answered));
    assert.equal(answered.structuredContent?.definition, block);
    assert.match(String(answered.structuredContent?.preview), UNSEEN);
    assert.deepEqual(imagesOf(answered), []);
    // (Where the engine put it was for a swatch's camera: in no answer.)
    assert.doesNotMatch(JSON.stringify(answered), /auroraAzimuth/);
  };
  // The whole block on one line.
  await definitionOf("Inline", "aurora { azimuth 1 }");
  // An expression, among comments that name other angles.
  await definitionOf(
    "Sum",
    "aurora {\n // azimuth 0\n azimuth (.25 + .25) // azimuth 1\n}",
  );
  await definitionOf("Minus", "aurora {\n intensity 1\n azimuth -1 / 2\n}");
  // None written.
  await definitionOf("Plain", "aurora {\n curtains 2\n}");
  // The renderer was asked for none of them.
  assert.deepEqual(host.jobs, []);
});

it("refuses a shader that is not a plain, top-level, opted-in definition", async () => {
  const { env, token } = await member();
  const refused = async (script: string, name = "Bad") => {
    const result = await tool(
      env,
      SHARE_TOOL,
      { title: "Bad", script, part: { name }, acceptLicense: true },
      token,
    );
    assert.equal(result.isError, true, script);
  };
  const ball = "\nsphere {\n material Bad\n}";
  // No code of the author's own in a shader.
  await refused(
    'export define Bad shader {\n fragment "void main(){}"\n}' + ball,
  );
  await refused(
    'export define Bad aurora {\n script "alert(1)"\n}\nsky {\n aurora Bad\n}\ncube',
  );
  // No scene settings, and nothing but the one published file.
  await refused(
    "export define Bad shader {\n color 1 0 0\n light {\n color 1\n }\n}" +
      ball,
  );
  await refused('export define Bad shader {\n texture "other.png"\n}' + ball);
  // At the top level, and the name asked for.
  await refused("cube {\n export define Bad shader {\n color 1 0 0\n }\n}");
  await refused("export define Good shader {\n color 1 0 0\n}\ncube");
  // A shader is published as a part only when asked.
  const plain = "export define Good shader {\n color 1 0 0\n}";
  const ordinary = await tool(
    env,
    SHARE_TOOL,
    {
      title: "Red",
      script: plain + "\nsphere {\n material Good\n}",
      acceptLicense: true,
    },
    token,
  );
  assert.equal(ordinary.isError, undefined, wordsOf(ordinary));
  assert.deepEqual(await partsIn(env), []);
  // One kind is not used as another, and an import names its version.
  const good = await tool(
    env,
    SHARE_TOOL,
    {
      title: "Red again",
      script: plain + "\nsphere {\n material Good\n}",
      part: { name: "Good" },
      fresh: true,
      acceptLicense: true,
    },
    token,
  );
  assert.equal(good.isError, undefined, wordsOf(good));
  const ref = good.structuredContent?.partRef;
  // (What a name is used as is read where the model is built: by the check.)
  const wrong = await tool(
    env,
    CHECK_TOOL,
    { script: `import "${ref}" as Red\nsky {\n aurora Red\n}\ncube` },
    token,
  );
  assert.equal(wrong.structuredContent?.ok, false, wordsOf(wrong));
  for (const script of [
    'import "Alice_3D/good" as Red\nsphere {\n material Red\n}',
    'import "Alice_3D/good@9.0" as Red\nsphere {\n material Red\n}',
  ])
    assert.equal(
      (await tool(env, PRESENT_TOOL, { title: "Wrong", script }, token))
        .isError,
      true,
      script,
    );
});

// One `glsl` line on a material: a literal string that is exactly one pure
// `vec3 shade(vec3 p, vec3 n, vec3 base)`. It is published in a shader part
// and inside a shape part, pinned and imported as its maker wrote it, and
// validated each time: when shown, when published and when imported.
const SHADE =
  "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }";
it("says what GLSL a part may hold, and no longer that it holds none", () => {
  assert.doesNotMatch(partHelp, /No GLSL/);
  assert.ok(partHelp.includes(`glsl "${SHADE}"`));
  assert.match(partHelp, /glsl none/);
  assert.match(partHelp, /object-space position/);
  assert.match(partHelp, /normalized object-space normal/);
  assert.match(partHelp, /linear diffuse RGB/);
  assert.match(partHelp, /an invalid one is refused/);
  // Still no program of the author's own, and no script.
  assert.match(partHelp, /No other GLSL \(never a whole program/);
  assert.match(partHelp, /no JavaScript/);
  // What was said of shaders before is still said.
  assert.match(partHelp, /export define Frost shader \{ \.\.\. \}/);
  assert.match(partHelp, /material is a synonym for shader/);
});

it("publishes a shader part with a glsl function and imports the pinned version", async () => {
  const { env, token, db } = await member();
  const bob = await member(BOB, db);
  // (Written over several lines, as a string may be.)
  const stripes = `shader {
 color .9 .5 .2
 roughness .5
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base) {
  float v = sin(p.x * 6.0);
  return base * (0.5 + 0.5 * v);
 }"
}`;
  const script = `export define Stripes ${stripes}
sphere {
 material Stripes
}`;
  const shown = await tool(
    env,
    PRESENT_TOOL,
    { title: "Stripes", script },
    token,
  );
  assert.equal(shown.isError, undefined, wordsOf(shown));
  assert.deepEqual(
    (shown._meta?.shape as { publish: Record<string, unknown> }).publish
      .shaderParts,
    ["Stripes"],
  );
  const published = await tool(
    env,
    SHARE_TOOL,
    {
      draft: shown.structuredContent?.draft,
      part: { name: "Stripes", category: "Patterns", tags: ["glsl"] },
      acceptLicense: true,
    },
    token,
  );
  assert.equal(published.isError, undefined, wordsOf(published));
  const ref = "Alice_3D/stripes@1.0";
  assert.equal(published.structuredContent?.partRef, ref);
  assert.match(wordsOf(published), /Reusable shader Alice_3D\/stripes@1\.0/);
  assert.deepEqual(
    (await partsIn(env, { query: "glsl", kind: "shader" })).map((one) => [
      one.ref,
      one.shader,
    ]),
    [[ref, "material"]],
  );
  // The function is read where the shader is: in its maker's words.
  const inspected = await tool(env, "get_part", { ref });
  assert.equal(inspected.isError, undefined, wordsOf(inspected));
  assert.equal(inspected.structuredContent?.shader, "material");
  assert.equal(inspected.structuredContent?.definition, stripes);
  // A colour alone asks nothing newer of its reader.
  assert.equal(inspected.structuredContent?.requires, undefined);
  assert.equal(
    inspected.structuredContent?.usage,
    `import "${ref}" as Stripes\nsphere {\n material Stripes\n}`,
  );
  assert.ok(inspected.structuredContent?.size);
  assert.match(String(inspected.structuredContent?.preview), UNSEEN);

  // Somebody else pins it, on two shapes: checked, shown and shared.
  const consumer = `import "${ref}" as Tiger
sphere {
 material Tiger
}
cube {
 position 2 0 0
 material Tiger
}`;
  const linked = consumer.replace(
    `import "${ref}" as Tiger`,
    `// @part ${ref} (CC BY 4.0)\npart define Tiger ${stripes}`,
  );
  const checked = await tool(
    bob.env,
    CHECK_TOOL,
    { script: consumer },
    bob.token,
  );
  assert.equal(checked.structuredContent?.ok, true, wordsOf(checked));
  const placed = await tool(
    bob.env,
    PRESENT_TOOL,
    { title: "Tiger", script: consumer },
    bob.token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
  const saved = await tool(
    bob.env,
    SHARE_TOOL,
    { draft: placed.structuredContent?.draft, acceptLicense: true },
    bob.token,
  );
  assert.equal(saved.isError, undefined, wordsOf(saved));
  for (const response of [placed, saved]) {
    const view = response._meta?.shape as { source: string; script: string };
    assert.equal(view.source, consumer);
    assert.equal(view.script, linked);
  }
  const page = await pageOf(bob.env, saved);
  assert.equal(page.source, consumer);
  assert.equal(page.script, linked);
  // What is built from the import holds the function.
  assert.match(JSON.stringify(parseShapeScript(linked)), /vec3 shade\(/);

  // A version that is not the one function any more is not imported: what
  // is pinned is validated again where it is used, whoever stored it.
  db.raw
    .prepare("UPDATE part_versions SET data=json_set(data,'$.block',?)")
    .run('shader {\n color 1 0 0\n glsl "void main() { }"\n}');
  for (const name of [CHECK_TOOL, PRESENT_TOOL]) {
    const result = await tool(
      bob.env,
      name,
      name === CHECK_TOOL
        ? { script: consumer }
        : { title: "Tiger", script: consumer },
      bob.token,
    );
    assert.ok(
      result.isError === true || result.structuredContent?.ok === false,
      name + ": " + wordsOf(result),
    );
  }
});

it("publishes a shape part whose shapes hold glsl lines and imports it", async () => {
  const { env, token, db } = await member();
  const bob = await member(BOB, db);
  const bead = `{
 option tint #e6802f
 sphere {
 size .5
 color tint
 glsl "${SHADE}"
 }
 cube {
 position 1 0 0
 size .4
 glsl none
 }
}`;
  const script = `export define Bead ${bead}\nBead`;
  const shown = await tool(env, PRESENT_TOOL, { title: "Bead", script }, token);
  assert.equal(shown.isError, undefined, wordsOf(shown));
  const offered = (
    shown._meta?.shape as {
      publish: { parts: string[]; shaderParts?: string[] };
    }
  ).publish;
  assert.deepEqual(offered.parts, ["Bead"]);
  assert.equal(offered.shaderParts, undefined);
  const published = await tool(
    env,
    SHARE_TOOL,
    {
      draft: shown.structuredContent?.draft,
      part: { name: "Bead", category: "Props" },
      acceptLicense: true,
    },
    token,
  );
  assert.equal(published.isError, undefined, wordsOf(published));
  const ref = "Alice_3D/bead@1.0";
  assert.equal(published.structuredContent?.partRef, ref);
  assert.match(wordsOf(published), /Reusable part Alice_3D\/bead@1\.0/);
  // A shape, whatever its surfaces are drawn with.
  assert.deepEqual(
    (await partsIn(env, { kind: "shape" })).map((one) => [one.ref, one.kind]),
    [[ref, "shape"]],
  );
  assert.deepEqual(await partsIn(env, { kind: "shader" }), []);
  const inspected = await tool(env, "get_part", { ref });
  assert.equal(inspected.isError, undefined, wordsOf(inspected));
  assert.equal(inspected.structuredContent?.kind, "shape");
  assert.equal(
    inspected.structuredContent?.usage,
    `import "${ref}" as Bead\nBead`,
  );
  assert.deepEqual(
    (inspected.structuredContent?.options as { name: string }[]).map(
      (option) => option.name,
    ),
    ["tint"],
  );
  assert.ok(inspected.structuredContent?.size);

  const consumer = `import "${ref}" as Pearl
Pearl {
 tint #3366ff
}
Pearl {
 position 0 2 0
}`;
  const linked = consumer.replace(
    `import "${ref}" as Pearl`,
    `// @part ${ref} (CC BY 4.0)\npart define Pearl ${bead}`,
  );
  const checked = await tool(
    bob.env,
    CHECK_TOOL,
    { script: consumer },
    bob.token,
  );
  assert.equal(checked.structuredContent?.ok, true, wordsOf(checked));
  const placed = await tool(
    bob.env,
    PRESENT_TOOL,
    { title: "Pearls", script: consumer },
    bob.token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
  const saved = await tool(
    bob.env,
    SHARE_TOOL,
    { draft: placed.structuredContent?.draft, acceptLicense: true },
    bob.token,
  );
  assert.equal(saved.isError, undefined, wordsOf(saved));
  for (const response of [placed, saved]) {
    const view = response._meta?.shape as { source: string; script: string };
    assert.equal(view.source, consumer);
    assert.equal(view.script, linked);
  }
  const page = await pageOf(bob.env, saved);
  assert.equal(page.source, consumer);
  assert.equal(page.script, linked);
});

it("refuses glsl that is not the one shade function, in a shader part and in a shape part", async () => {
  const { env, token } = await member();
  const shaderOf = (line: string) =>
    `export define Bad shader {\n color 1 0 0\n ${line}\n}\nsphere {\n material Bad\n}`;
  const shapeOf = (line: string) =>
    `export define Bad {\n sphere {\n ${line}\n }\n}\nBad`;
  const INVALID = [
    // A program of the author's own.
    'glsl "void main() { gl_FragColor = vec4(1.0); }"',
    // Another name, and another signature.
    'glsl "vec3 tint(vec3 p, vec3 n, vec3 base) { return base; }"',
    'glsl "vec3 shade(vec3 p) { return p; }"',
    'glsl "float shade(vec3 p, vec3 n, vec3 base) { return 1.0; }"',
    // More than the one function.
    `glsl "${SHADE} void main() { }"`,
    `glsl "float half(float x) { return x * 0.5; } ${SHADE}"`,
    // Nothing, and words that are not GLSL.
    'glsl ""',
    'glsl "stripes, please"',
  ];
  for (const scene of [shaderOf, shapeOf])
    for (const line of INVALID) {
      const script = scene(line);
      const checked = await tool(env, CHECK_TOOL, { script }, token);
      assert.equal(checked.structuredContent?.ok, false, script);
      assert.match(wordsOf(checked), /glsl|shade/i, script);
      const shown = await tool(
        env,
        PRESENT_TOOL,
        { title: "Bad", script },
        token,
      );
      assert.equal(shown.isError, true, script);
      const shared = await tool(
        env,
        SHARE_TOOL,
        { title: "Bad", script, part: { name: "Bad" }, acceptLicense: true },
        token,
      );
      assert.equal(shared.isError, true, script);
      assert.match(wordsOf(shared), /glsl|shade/i, script);
    }
  // A literal only: no function arrives through an option or a variable.
  for (const script of [
    `export define Bad shader {\n option code "${SHADE}"\n glsl code\n}\nsphere {\n material Bad\n}`,
    `export define Bad {\n option code "${SHADE}"\n sphere {\n glsl code\n }\n}\nBad`,
  ]) {
    const shared = await tool(
      env,
      SHARE_TOOL,
      { title: "Bad", script, part: { name: "Bad" }, acceptLicense: true },
      token,
    );
    assert.equal(shared.isError, true, script);
  }
  assert.deepEqual(await partsIn(env), []);
  // The valid function beside what was already refused of a part: still so.
  for (const script of [
    `export define Bad shader {\n glsl "${SHADE}"\n light {\n color 1\n }\n}\nsphere {\n material Bad\n}`,
    `export define Bad shader {\n glsl "${SHADE}"\n texture "other.png"\n}\nsphere {\n material Bad\n}`,
    `export define Bad {\n sphere {\n glsl "${SHADE}"\n }\n light {\n color 1\n }\n}\nBad`,
  ]) {
    const shared = await tool(
      env,
      SHARE_TOOL,
      { title: "Bad", script, part: { name: "Bad" }, acceptLicense: true },
      token,
    );
    assert.equal(shared.isError, true, script);
  }
  assert.deepEqual(await partsIn(env), []);
  // And the same exports with the function alone are published.
  for (const [name, script] of [
    ["GoodShader", shaderOf(`glsl "${SHADE}"`)],
    ["GoodShape", shapeOf(`glsl "${SHADE}"`)],
  ] as const) {
    const shared = await tool(
      env,
      SHARE_TOOL,
      {
        title: name,
        script: script.replaceAll("Bad", name),
        part: { name },
        acceptLicense: true,
      },
      token,
    );
    assert.equal(shared.isError, undefined, wordsOf(shared));
  }
  assert.deepEqual((await partsIn(env)).map((one) => one.ref).sort(), [
    "Alice_3D/good-shader@1.0",
    "Alice_3D/good-shape@1.0",
  ]);
});

// The same function written `vec4 shade(…)`: the colour, and in `w` a signed
// height in the units of `p` that the surface is lit by (no opacity, and
// nothing is moved). No new word of the language: it is published, read back
// and pinned as a `vec3` one is, in a shader part and inside a shape part.
const RIDGES =
  "vec4 shade(vec3 p,vec3 n,vec3 base){ float h=.002*sin(120.0*p.x); return vec4(base,h); }";
const LEATHER = `shader {
 color .42 .13 .046
 roughness .42
 glsl "vec4 shade(vec3 p, vec3 n, vec3 base) {
  vec3 t = vec3(p.x-.46*p.y,p.y-.43*p.x,.57*p.x+.76*p.y);
  vec3 a = sin(21.0*p+sin(31.0*p.zxy+11.0*p.yzx));
  vec3 b = sin(121.0*p+1.4*sin(159.0*p.zxy+27.0*p.yzx)+a);
  vec3 g = fract(t*vec3(27.0,38.0,31.0)+.57*a+.127*b);
  vec3 e = min(g,1.0-g);
  float r = min(min(e.x,e.y),e.z);
  float grain = 1.0-smoothstep(0.0,.14,r);
  float w = p.y-.61*p.x+.032*sin(6.0*p.x+4.0*p.z)+.012*a.x;
  float fold = 1.0-smoothstep(.0,.032,abs(fract(1.57*w+.39)-.5));
  vec3 dye = base*(1.0+.06*a.x-.12*grain-.18*fold);
  float height = -.00085*grain-.0024*fold;
  return vec4(dye,height);
 }"
}`;
it("says that a glsl function may give a height, and what the height is not", () => {
  assert.ok(
    partHelp.includes(
      "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }",
    ),
  );
  assert.match(partHelp, /w is the signed height in the units of p/);
  assert.match(partHelp, /lit by its slope by default \(never opacity\)/);
  assert.equal(
    VEC4_SHADE_NEEDS,
    "vec4 shade requires Mulmo3D 8.28.0+: if it is rejected, update an older CLI or reload the current View.",
  );
  assert.ok(partHelp.includes(VEC4_SHADE_NEEDS));
});

it("publishes vec4 glsl in a shader part and in a shape part, and imports each pinned", async () => {
  const { env, token, db } = await member();
  const bob = await member(BOB, db);
  const band = `{
 option tint #7a3b1e
 sphere {
 size .5
 color tint
 glsl "${RIDGES}"
 }
}`;
  for (const one of [
    {
      name: "FullGrainLeather",
      ref: "Alice_3D/full-grain-leather@1.0",
      block: LEATHER,
      shader: true,
      show: "sphere {\n size 1\n detail 64\n material FullGrainLeather\n}",
      usage: (alias: string) =>
        `sphere {\n material ${alias}\n}\ncube {\n position 2 0 0\n material ${alias}\n}`,
    },
    {
      name: "Band",
      ref: "Alice_3D/band@1.0",
      block: band,
      shader: false,
      show: "Band",
      usage: (alias: string) => `${alias} {\n tint #3366ff\n}`,
    },
  ]) {
    const script = `export define ${one.name} ${one.block}\n${one.show}`;
    const tested = await tool(env, CHECK_TOOL, { script }, token);
    assert.equal(tested.structuredContent?.ok, true, wordsOf(tested));
    const shown = await tool(
      env,
      PRESENT_TOOL,
      { title: one.name, script },
      token,
    );
    assert.equal(shown.isError, undefined, wordsOf(shown));
    const offered = (
      shown._meta?.shape as {
        publish: { parts?: string[]; shaderParts?: string[] };
      }
    ).publish;
    assert.deepEqual(one.shader ? offered.shaderParts : offered.parts, [
      one.name,
    ]);
    const published = await tool(
      env,
      SHARE_TOOL,
      {
        draft: shown.structuredContent?.draft,
        part: { name: one.name, category: "Surfaces", tags: ["relief"] },
        acceptLicense: true,
      },
      token,
    );
    assert.equal(published.isError, undefined, wordsOf(published));
    assert.equal(published.structuredContent?.partRef, one.ref);
    const kind = one.shader ? "shader" : "shape";
    assert.deepEqual(
      (await partsIn(env, { query: "relief", kind })).map((part) => part.ref),
      [one.ref],
    );
    // Read back: a shader in its maker's words, the vec4 and its height with
    // it; a shape by its options, as any shape.
    const inspected = await tool(env, "get_part", { ref: one.ref });
    assert.equal(inspected.isError, undefined, wordsOf(inspected));
    assert.equal(inspected.structuredContent?.kind, kind);
    assert.equal(
      inspected.structuredContent?.usage,
      `import "${one.ref}" as ${one.name}\n${one.shader ? `sphere {\n material ${one.name}\n}` : one.name}`,
    );
    // Either kind says what must read it, as its text does (a part with no
    // height says nothing: see the vec3 parts above).
    assert.equal(inspected.structuredContent?.requires, VEC4_SHADE_NEEDS);
    if (one.shader) {
      assert.equal(inspected.structuredContent?.shader, "material");
      assert.equal(inspected.structuredContent?.definition, one.block);
      assert.match(
        String(inspected.structuredContent?.definition),
        /vec4 shade\(/,
      );
    } else
      assert.deepEqual(
        (inspected.structuredContent?.options as { name: string }[]).map(
          (option) => option.name,
        ),
        ["tint"],
      );

    // Somebody else pins it: checked, shown and shared, the function whole.
    const consumer = `import "${one.ref}" as Hide\n${one.usage("Hide")}`;
    const linked = consumer.replace(
      `import "${one.ref}" as Hide`,
      `// @part ${one.ref} (CC BY 4.0)\npart define Hide ${one.block}`,
    );
    const checked = await tool(
      bob.env,
      CHECK_TOOL,
      { script: consumer },
      bob.token,
    );
    assert.equal(checked.structuredContent?.ok, true, wordsOf(checked));
    const placed = await tool(
      bob.env,
      PRESENT_TOOL,
      { title: "Hide " + one.name, script: consumer },
      bob.token,
    );
    assert.equal(placed.isError, undefined, wordsOf(placed));
    const saved = await tool(
      bob.env,
      SHARE_TOOL,
      { draft: placed.structuredContent?.draft, acceptLicense: true },
      bob.token,
    );
    assert.equal(saved.isError, undefined, wordsOf(saved));
    for (const response of [placed, saved]) {
      const view = response._meta?.shape as { source: string; script: string };
      assert.equal(view.source, consumer);
      assert.equal(view.script, linked);
    }
    // What is built from the import still gives four numbers.
    assert.match(JSON.stringify(parseShapeScript(linked)), /vec4 shade\(/);
    assert.doesNotMatch(
      JSON.stringify(parseShapeScript(linked)),
      /vec3 shade\(/,
    );
  }
});

// Two more arguments, both or neither: the four numbers of a `params` line
// and the scene's time. A shader's `params` are its defaults, and a shape
// that names it gives its own four. Needs ShapeScript 8.29.0.
const RIPPLE = `shader {
 color .065 .24 .32
 roughness .18
 params .28 .004 6 0
 glsl "vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
  float wavelength = max(abs(params.x), .0001);
  float period = max(abs(params.z), .001);
  float k = 6.2831853 / wavelength;
  float phase = 6.2831853 * (time / period + params.w);
  float a = sin(k * p.x - phase);
  float b = sin(k * (.6 * p.x + .8 * p.z) * 1.7 - 2.0 * phase);
  float h = params.y * (.72 * a + .28 * b);
  return vec4(base, h);
 }"
}`;
it("says that a glsl function may take params and time, and what must read one", () => {
  assert.ok(
    partHelp.includes(
      "vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time)",
    ),
  );
  assert.match(partHelp, /always both/);
  assert.match(partHelp, /params \.28 \.004 6 0/);
  assert.match(partHelp, /the part's defaults \(0 0 0 0 with no line\)/);
  assert.match(partHelp, /after material Alias on a shape/);
  assert.match(
    partHelp,
    /time is the scene's seconds, 0 in a scene with no motion/,
  );
  assert.equal(
    PARAMS_TIME_NEEDS,
    "A shade of five arguments (vec4 params, float time) and a params line require Mulmo3D 8.29.0+: if they are rejected, update an older CLI or reload the current View.",
  );
  assert.ok(partHelp.includes(PARAMS_TIME_NEEDS));
  // What was said of the height is still said.
  assert.ok(partHelp.includes(VEC4_SHADE_NEEDS));
});

it("names what a part's own words need of their reader", () => {
  assert.equal(partNeeds(RIPPLE), PARAMS_TIME_NEEDS);
  assert.match(
    partNeeds("volume { type fog localLights 1 }") ?? "",
    /8\.58\.0/,
  );
  assert.match(partNeeds("tree { leafPixels 3 }") ?? "", /8\.58\.0/);
  // A colour alone with five arguments needs the same reader.
  assert.equal(
    partNeeds(
      'shader {\n glsl "vec3 shade(vec3 p,vec3 n,vec3 base,vec4 params,float time){ return base*(.5+.5*cos(time)); }"\n}',
    ),
    PARAMS_TIME_NEEDS,
  );
  assert.equal(partNeeds(LEATHER), VEC4_SHADE_NEEDS);
  assert.equal(partNeeds(`shader {\n glsl "${RIDGES}"\n}`), VEC4_SHADE_NEEDS);
  assert.equal(partNeeds(`shader {\n glsl "${SHADE}"\n}`), undefined);
  // A local of an old function may still be called params or time.
  assert.equal(
    partNeeds(
      'shader {\n glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { float time = p.x; vec4 params = vec4(time); return base * params.x; }"\n}',
    ),
    undefined,
  );
});

it("publishes a glsl function with params and time, and imports it pinned with its own values", async () => {
  const { env, token, db } = await member();
  const bob = await member(BOB, db);
  const still = "key 0 position 0 0 0\n key 6 position 0 0 0";
  const script = `export define RippleWater ${RIPPLE}
animate {
 ${still}
 cube {
  size 2 .02 2
  material RippleWater
 }
}`;
  const ref = "Alice_3D/ripple-water@1.0";
  const tested = await tool(env, CHECK_TOOL, { script }, token);
  assert.equal(tested.structuredContent?.ok, true, wordsOf(tested));
  const shown = await tool(
    env,
    PRESENT_TOOL,
    { title: "RippleWater", script },
    token,
  );
  assert.equal(shown.isError, undefined, wordsOf(shown));
  const published = await tool(
    env,
    SHARE_TOOL,
    {
      draft: shown.structuredContent?.draft,
      part: { name: "RippleWater", category: "Surfaces", tags: ["ripple"] },
      acceptLicense: true,
    },
    token,
  );
  assert.equal(published.isError, undefined, wordsOf(published));
  assert.equal(published.structuredContent?.partRef, ref);
  // Read back in its maker's words: the defaults with the function.
  const inspected = await tool(env, "get_part", { ref });
  assert.equal(inspected.isError, undefined, wordsOf(inspected));
  assert.equal(inspected.structuredContent?.kind, "shader");
  assert.equal(inspected.structuredContent?.definition, RIPPLE);
  assert.equal(inspected.structuredContent?.requires, PARAMS_TIME_NEEDS);

  // Somebody else pins it and gives a shape its own four.
  const consumer = `import "${ref}" as Ripple
animate {
 ${still}
 cube {
  position -1.05 0 0
  size 2 .02 2
  material Ripple
 }
 cube {
  position 1.05 0 0
  size 2 .02 2
  material Ripple
  color .04 .17 .21
  params .16 .007 3 .25
 }
}`;
  const linked = consumer.replace(
    `import "${ref}" as Ripple`,
    `// @part ${ref} (CC BY 4.0)\npart define Ripple ${RIPPLE}`,
  );
  const checked = await tool(
    bob.env,
    CHECK_TOOL,
    { script: consumer },
    bob.token,
  );
  assert.equal(checked.structuredContent?.ok, true, wordsOf(checked));
  const placed = await tool(
    bob.env,
    PRESENT_TOOL,
    { title: "Two waters", script: consumer },
    bob.token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
  const view = placed._meta?.shape as { source: string; script: string };
  assert.equal(view.source, consumer);
  assert.equal(view.script, linked);
  // What is built from the import still takes the five.
  assert.match(
    JSON.stringify(parseShapeScript(linked)),
    /vec4 params, ?float time/,
  );

  // A params line with nothing to take it, or not four numbers, is refused.
  for (const bad of [
    `sphere {\n glsl "${SHADE}"\n params 1 2 3 4\n}`,
    "sphere {\n params 1 2 3 4\n}",
    consumer.replace("params .16 .007 3 .25", "params .16 .007 3"),
    // No form with four arguments.
    'sphere {\n glsl "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params) { return base; }"\n}',
  ]) {
    const refused = await tool(bob.env, CHECK_TOOL, { script: bad }, bob.token);
    assert.equal(refused.structuredContent?.ok, false, bad);
  }
});

it("publishes a part whose glsl reads time with no motion of its own, and refuses it for anything else it skips", async () => {
  const { env, token } = await member();
  const share = (script: string, name: string) =>
    tool(
      env,
      SHARE_TOOL,
      {
        title: name,
        script,
        part: { name, category: "Surfaces", tags: ["ripple"] },
        acceptLicense: true,
        fresh: true,
      },
      token,
    );
  const glsl = RIPPLE.slice(RIPPLE.indexOf(" glsl "), RIPPLE.lastIndexOf("}"));
  const ball = (more = "") =>
    `sphere {\n color .065 .24 .32\n params .28 .004 6 0\n${glsl}${more}}`;
  const scripts = (more = ""): [string, string, string][] => [
    // A shader, a shape and a generator: none has an `animate` of its own.
    [
      "RippleWater",
      "shader",
      `export define RippleWater ${RIPPLE.replace(" roughness .18", ` roughness .18${more}`)}\nsphere {\n material RippleWater\n}`,
    ],
    [
      "RippleBall",
      "part",
      `export define RippleBall {\n ${ball(more)}\n}\nRippleBall`,
    ],
    [
      "RippleMaker",
      "generator",
      `export define RippleMaker generator {\n option wide 1\n ${ball(`${more}\n size wide\n`)}\n}\nRippleMaker`,
    ],
  ];
  for (const [name, kind, script] of scripts()) {
    // A check still says that time does not pass: the sentence compared
    // whole here is the engine's own, so a reworded one fails this test.
    const checked = await tool(env, CHECK_TOOL, { script }, token);
    assert.equal(checked.structuredContent?.ok, true, wordsOf(checked));
    // Once, as a warning: all of the script is drawn.
    const said = wordsOf(checked);
    assert.equal(said.split(TIME_STANDS_STILL).length, 2, `${name}: ${said}`);
    assert.ok(said.includes(`\nWarning: ${TIME_STANDS_STILL}`), name);
    assert.doesNotMatch(said, /Not rendered|was not drawn/, name);
    const published = await share(script, name);
    assert.equal(published.isError, undefined, wordsOf(published));
    assert.match(wordsOf(published), new RegExp(`Reusable ${kind} Alice_3D/`));
  }
  // Nothing else is let through with it: a map nobody sent is still missed.
  for (const [name, kind, script] of scripts('\n texture "texture.png"\n')) {
    const refused = await share(
      script.replaceAll(name, `${name}Map`),
      `${name}Map`,
    );
    assert.equal(refused.isError, true, `${name}: ${wordsOf(refused)}`);
    assert.match(
      wordsOf(refused),
      kind === "shader"
        ? /Shader must draw alone/
        : /Part must draw standalone/,
      name,
    );
  }
});

it("refuses a glsl function whose return is not what its head says", async () => {
  const { env, token } = await member();
  for (const line of [
    // A vec4 promised and a colour alone given, and the other way round.
    'glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { return base; }"',
    'glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { return vec4(base, 0.0); }"',
    // The height is the function's fourth number, not a line of its own.
    'glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { return vec4(base, 0.0); } float height(vec3 p) { return 0.0; }"',
    'glsl "vec2 shade(vec3 p, vec3 n, vec3 base) { return p.xy; }"',
  ])
    for (const script of [
      `export define Bad shader {\n color 1 0 0\n ${line}\n}\nsphere {\n material Bad\n}`,
      `export define Bad {\n sphere {\n ${line}\n }\n}\nBad`,
    ]) {
      const checked = await tool(env, CHECK_TOOL, { script }, token);
      assert.equal(checked.structuredContent?.ok, false, script);
      assert.match(wordsOf(checked), /glsl|shade/i, script);
      const shown = await tool(
        env,
        PRESENT_TOOL,
        { title: "Bad", script },
        token,
      );
      assert.equal(shown.isError, true, script);
      const shared = await tool(
        env,
        SHARE_TOOL,
        { title: "Bad", script, part: { name: "Bad" }, acceptLicense: true },
        token,
      );
      assert.equal(shared.isError, true, script);
    }
  assert.deepEqual(await partsIn(env), []);
});

// Particles, water and volumes as parts: `export define Spray particles glow
// { … }` is published, found and inspected as a shader of its own subtype,
// and drawn by `particles Alias { … }` from a pinned import, where a line of
// the caller's takes the place of the definition's. Each here: its block, how
// get_part uses it, a use with lines of its own, and that use written out.
const FLOOR = "cube {\n position 0 -.05 0\n size 4 .1 4\n}";
const MOVING = " life 2\n motion position sin(time + i) age 0\n";
const EFFECTS = [
  {
    shader: "particles",
    name: "Spray",
    block: `particles glow {\n count 80\n${MOVING}}`,
    usage: "{\n position 0 1 0\n}",
    override: "{\n position 0 2 0\n count 40\n}",
    written: `particles glow {\n${MOVING} position 0 2 0\n count 40\n}`,
  },
  {
    shader: "surface",
    name: "Pool",
    block:
      "surface {\n size 6 5\n reflection .025\n refraction .9\n absorption .6 .12 .04\n drops 1\n}",
    usage: "{\n}",
    override: "{\n position 0 .1 0\n drops 2\n}",
    written:
      "surface {\n size 6 5\n reflection .025\n refraction .9\n absorption .6 .12 .04\n position 0 .1 0\n drops 2\n}",
  },
  {
    shader: "water",
    name: "Surf",
    block: "water {\n size 40 40\n amplitude .04\n speed .6\n}",
    usage: "{\n}",
    override: "{\n position 0 .1 0\n amplitude .02\n}",
    written:
      "water {\n size 40 40\n speed .6\n position 0 .1 0\n amplitude .02\n}",
  },
  {
    shader: "volume",
    name: "Mist",
    block: "volume {\n type cumulus\n size 30 2 20\n}",
    usage: "{\n}",
    override: "{\n position 0 9 0\n type cirrus\n}",
    written: "volume {\n size 30 2 20\n position 0 9 0\n type cirrus\n}",
  },
  {
    shader: "volume",
    name: "Haze",
    block:
      'volume {\n type fog\n glsl "float densityAt(vec3 p, vec4 params, float time) { return params.x; }"\n params .3 0 0 0\n}',
    usage: "{\n}",
    override: "{\n position 0 1 0\n params .7 0 0 0\n}",
    written:
      'volume {\n type fog\n glsl "float densityAt(vec3 p, vec4 params, float time) { return params.x; }"\n position 0 1 0\n params .7 0 0 0\n}',
  },
] as const;
/** A definition and one use of it, over a floor. */
const effectScene = (name: string, block: string, body: string) =>
  `export define ${name} ${block}\n${block.split(" ")[0]} ${name} ${body}\n${FLOOR}`;
/** What a script draws, without where each line was written. */
const drawn = (script: string): unknown =>
  JSON.parse(
    JSON.stringify(
      parseShapeScript(script).filter((node) => node.type !== "define"),
      (key, value: unknown) => (key === "line" ? undefined : value),
    ),
  );
const fine = (result: ToolResult): ToolResult => {
  assert.equal(result.isError, undefined, wordsOf(result));
  return result;
};
const builtOf = (result: ToolResult): string =>
  (result._meta?.shape as { script: string }).script;
/** A member's calls, and one that shares `script`, with `name` as its part. */
const callsAs =
  ({ env, token }: { env: McpEnv; token: string }) =>
  (name: string, args: object) =>
    tool(env, name, args, token);
const sharingAs =
  (call: ReturnType<typeof callsAs>) =>
  (script: string, name?: string, more: object = { fresh: true }) => {
    const part = name ? { part: { name } } : {};
    const said = { title: name ?? "Plain", script, acceptLicense: true };
    return call(SHARE_TOOL, { ...said, ...part, ...more });
  };

it("refuses new clouds in checks, presentations, shares and draft edits", async () => {
  const alice = await member();
  const me = callsAs(alice);
  const share = sharingAs(me);
  const source = "// clouds { }\nvolume { type cumulus }\n" + FLOOR;
  const base = fine(await me(PRESENT_TOOL, { title: "Sky", script: source }));
  const draft = String(base.structuredContent?.draft);
  for (const script of [
    "clouds { type cirrocumulus }\n" + FLOOR,
    "clouds {\n method volumetric\n type supercell\n}\n" + FLOOR,
    effectScene("Veil", "clouds { type cumulus }", "{}"),
  ]) {
    for (const result of [
      await me(CHECK_TOOL, { script }),
      await me(PRESENT_TOOL, { title: "Sky", script }),
      await share(script),
      await me(EDIT_DRAFT_TOOL, {
        draft,
        edits: [{ old: source, new: script }],
      }),
    ]) {
      assert.ok(
        result.isError || result.structuredContent?.ok === false,
        wordsOf(result),
      );
      assert.match(wordsOf(result), /clouds/i);
      assert.match(wordsOf(result), /volume/i);
    }
  }
});

it("replays existing clouds in drafts and saved works", async () => {
  const alice = await member();
  const me = callsAs(alice);
  const base = fine(await me(PRESENT_TOOL, { title: "Sky", script: FLOOR }));
  const draft = String(base.structuredContent?.draft);
  const saved = fine(await sharingAs(me)(FLOOR));
  const id = String(saved.structuredContent?.id);
  const legacy = "clouds { type cirrocumulus }\n" + FLOOR;
  // Restore records written before the authoring restriction.
  alice.db.raw
    .prepare("UPDATE drafts SET script=? WHERE id=?")
    .run(legacy, draft);
  alice.db.raw.prepare("UPDATE works SET script=? WHERE id=?").run(legacy, id);
  assert.equal(builtOf(fine(await me(PRESENT_TOOL, { draft }))), legacy);
  assert.equal(builtOf(fine(await me(SHOW_TOOL, { shape: id }))), legacy);
  assert.equal((await pageOf(alice.env, saved)).script, legacy);
});

it("keeps pinned clouds parts readable but refuses new uses", async () => {
  const alice = await member();
  const me = callsAs(alice);
  const made = fine(
    await sharingAs(me)(
      effectScene("Veil", "volume { type cumulus }", "{}"),
      "Veil",
    ),
  );
  const ref = made.structuredContent?.partRef;
  const block = "clouds { type cumulus }";
  const script = `import "${ref}" as Sky\nclouds Sky {}\n${FLOOR}`;
  alice.db.raw
    .prepare(
      "UPDATE part_versions SET data=json_set(data,'$.shader','clouds','$.block',?)",
    )
    .run(block);
  assert.equal(
    fine(await me("get_part", { ref })).structuredContent?.shader,
    "clouds",
  );
  const rejected = await me(PRESENT_TOOL, { title: "Sky", script });
  assert.equal(rejected.isError, true);
  assert.match(wordsOf(rejected), /clouds/i);
  assert.match(wordsOf(rejected), /volume/i);
});

for (const { shader, name, block, usage, override, written } of EFFECTS)
  it(`publishes ${shader} ${name}, finds it and keeps a pinned import under another name with lines of its own`, async () => {
    const alice = await member();
    const me = callsAs(alice),
      bob = callsAs(await member(BOB, alice.db));
    const script = effectScene(name, block, usage);
    const shown = fine(await me(PRESENT_TOOL, { title: name, script }));
    const offered = shown._meta?.shape as { publish: Record<string, unknown> };
    assert.deepEqual(offered.publish.shaderTypes, { [name]: shader });
    const first = { script: undefined, draft: shown.structuredContent?.draft };
    const made = fine(await sharingAs(me)("", name, first));
    const ref = `Alice_3D/${name.toLowerCase()}@1.0`,
      second = ref.replace("@1.0", "@2.0");
    assert.equal(made.structuredContent?.partRef, ref);
    // Found as a shader and by its subtype, never as a shape; and inspected
    // in words, with no picture.
    const example = `import "${ref}" as ${name}\n${shader} ${name} ${usage}`;
    for (const args of [{}, { query: shader, kind: "shader" }])
      assert.deepEqual(
        (await partsIn(alice.env, args)).map((one) => [one.ref, one.usage]),
        [[ref, example]],
      );
    assert.deepEqual(await partsIn(alice.env, { kind: "shape" }), []);
    const inspected = fine(await me("get_part", { ref }));
    const told = inspected.structuredContent ?? {};
    assert.deepEqual(
      [told.kind, told.shader, told.usage, told.definition],
      ["shader", shader, example, block],
    );
    assert.match(String(told.preview), UNSEEN);
    assert.deepEqual(imagesOf(inspected), []);
    // Somebody else pins it under a name of their own, and overrides lines.
    const use = `${shader} Other ${override}\n${FLOOR}`;
    const consumer = `import "${ref}" as Other\n${use}`;
    const linked = (from: string, body: string) =>
      `// @part ${from} (CC BY 4.0)\npart define Other ${body}\n${use}`;
    const present = async (title: string, from: string) =>
      fine(await bob(PRESENT_TOOL, { title, script: from }));
    const placed = await present("Borrowed", consumer);
    assert.equal(builtOf(placed), linked(ref, block));
    assert.deepEqual(drawn(builtOf(placed)), drawn(`${written}\n${FLOOR}`));
    const again = { script: undefined, draft: placed.structuredContent?.draft };
    const saved = fine(await sharingAs(bob)("", undefined, again));
    const page = await pageOf(alice.env, saved);
    assert.deepEqual([page.source, page.script], [consumer, builtOf(placed)]);
    // A version that is not there, and a name used as what it is not.
    for (const wrong of [
      consumer.replace("@1.0", "@9.0"),
      consumer.replace(shader, shader === "water" ? "volume" : "water"),
      consumer.replace(`${shader} Other ${override}`, "Other"),
    ]) {
      const checked = await bob(CHECK_TOOL, { script: wrong });
      assert.notEqual(checked.structuredContent?.ok, true, wrong);
    }
    // A new version: 1.0 stays what it was for whoever pinned it.
    const next = block.replace(/\n\}$/, "\n seed 3\n}");
    const update = made.structuredContent?.id;
    const changed = await sharingAs(me)(effectScene(name, next, usage), name, {
      update,
    });
    assert.equal(changed.structuredContent?.partRef, second, wordsOf(changed));
    assert.equal(builtOf(await present("Again", consumer)), linked(ref, block));
    const moved = await present("Moved", consumer.replace(ref, second));
    assert.equal(builtOf(moved), linked(second, next));
  });

it("publishes compound effects as shaders and preserves both emitters in a pinned import", async () => {
  const alice = await member();
  const me = callsAs(alice);
  const bob = callsAs(await member(BOB, alice.db));
  const block = `effect {
 particles glow {
  count 40
  life 1
  speed 2
 }
 particles glow {
  count 8
  life 2
  speed .5
 }
}`;
  const script = effectScene("Blast", block, "{}");
  const shown = fine(await me(PRESENT_TOOL, { title: "Blast", script }));
  const offered = shown._meta?.shape as { publish: Record<string, unknown> };
  assert.deepEqual(offered.publish.shaderTypes, { Blast: "effect" });
  const publish = (source: string, update?: string) =>
    me(SHARE_TOOL, {
      title: "Blast",
      script: source,
      acceptLicense: true,
      part: { name: "Blast", kind: "shader" },
      ...(update ? { update } : { fresh: true }),
    });
  const first = fine(await publish(script));
  const ref = "Alice_3D/blast@1.0";
  assert.equal(first.structuredContent?.partRef, ref);
  const matches = await partsIn(alice.env, { kind: "shader", query: "effect" });
  assert.deepEqual(
    matches.map((p) => p.ref),
    [ref],
  );
  const detail = fine(await bob("get_part", { ref })).structuredContent;
  assert.equal(detail?.definition, block);
  assert.equal(detail?.shader, "effect");
  assert.match(String(detail?.requires), /8\.93\.0/);
  const checked = fine(
    await bob(CHECK_TOOL, { script: String(detail?.usage) + "\n" + FLOOR }),
  );
  assert.equal(checked.structuredContent?.ok, true, wordsOf(checked));
  const newer = fine(
    await publish(
      script.replace("count 40", "count 30").replace(
        "effect {",
        `effect {
 sphere { size .2 }
 light {
  position 0 1 0
  falloff 2 3
 }
 volume {
  type smoke
  position 0 1 0
  size 1 2 1
 }`,
      ),
      String(first.structuredContent?.id),
    ),
  );
  assert.equal(newer.structuredContent?.partRef, "Alice_3D/blast@2.0");
  const latest = fine(
    await bob("get_part", { ref: "Alice_3D/blast@2.0" }),
  ).structuredContent;
  assert.match(String(latest?.requires), /8\.94\.0/);
  const mixed = fine(
    await bob(CHECK_TOOL, { script: String(latest?.usage) + "\n" + FLOOR }),
  );
  assert.equal(mixed.structuredContent?.ok, true, wordsOf(mixed));
  const uses = `effect Pop { position 1 2 3 }
effect Pop {
 position -1 1 0
 delay .5
}
${FLOOR}`;
  const source = `import "${ref}" as Pop\n${uses}`;
  const scene = fine(
    await bob(PRESENT_TOOL, { title: "Two bursts", script: source }),
  );
  assert.deepEqual(
    drawn(builtOf(scene)),
    drawn(`export define Pop ${block}\n${uses}`),
  );
  const saved = fine(
    await sharingAs(bob)("", undefined, {
      script: undefined,
      draft: scene.structuredContent?.draft,
    }),
  );
  const page = await pageOf(alice.env, saved);
  assert.deepEqual([page.source, page.script], [source, builtOf(scene)]);
  for (const wrong of [
    source.replace("@1.0", "@9.0"),
    source.replace("effect Pop", "particles Pop"),
  ]) {
    const rejected = await bob(CHECK_TOOL, { script: wrong });
    assert.notEqual(rejected.structuredContent?.ok, true, wrong);
  }
  for (const line of [
    "camera { position 0 0 1 }",
    "define x 2",
    'import "Alice_3D/blast@1.0" as Child',
    "light { color 1 }",
  ]) {
    const rejected = await publish(
      script.replace("effect {", "effect {\n " + line),
      String(first.structuredContent?.id),
    );
    assert.equal(rejected.isError, true, wordsOf(rejected));
  }
});

it("publishes volumetric clouds and rejects unsafe density functions in standalone parts", async () => {
  const alice = await member();
  const me = callsAs(alice);
  const share = sharingAs(me);
  const storm = "volume {\n type supercell\n quality high\n}";
  const made = fine(await share(effectScene("Storm", storm, "{}"), "Storm"));
  const ref = made.structuredContent?.partRef;
  const info = fine(await me("get_part", { ref })).structuredContent;
  assert.equal(info?.definition, storm);
  assert.match(String(info?.requires), /8\.51\.0/);
  const placed = fine(
    await me(PRESENT_TOOL, {
      title: "Storm",
      script: `import "${ref}" as Front\nvolume Front {\n quality low\n}\n${FLOOR}`,
    }),
  );
  assert.deepEqual(
    drawn(builtOf(placed)),
    drawn(storm.replace("high", "low") + "\n" + FLOOR),
  );
  const declaration = "float densityAt(vec3 p, vec4 params, float time)";
  const volume = `volume {\n glsl "${declaration} { return dFdx(p.x); }"\n}`;
  const override = `{\n glsl "${declaration} { return 0.2; }"\n}`;
  const rejected = await share(
    effectScene("Unsafe", volume, override),
    "Unsafe",
  );
  assert.equal(rejected.isError, true);
  assert.match(wordsOf(rejected), /dFdx|GLSL|glsl/);
});

it("preserves a seeded density function across publication and pinned import", async () => {
  const me = callsAs(await member());
  const block = `volume {
 type cumulus
 glsl "float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed) {
   return fbm(uvw * 4.0 + seed);
 }"
 seed 17
}`;
  const made = fine(
    await sharingAs(me)(effectScene("Puffs", block, "{}"), "Puffs"),
  );
  const ref = made.structuredContent?.partRef;
  const info = fine(await me("get_part", { ref })).structuredContent;
  assert.equal(info?.definition, block);
  assert.match(String(info?.requires), /8\.53\.0/);
  const placed = fine(
    await me(PRESENT_TOOL, {
      title: "Puffs",
      script: `import "${ref}" as Bank\nvolume Bank { seed 27 }\n${FLOOR}`,
    }),
  );
  assert.deepEqual(
    drawn(builtOf(placed)),
    drawn(block.replace("seed 17", "seed 27") + "\n" + FLOOR),
  );
});

it("requires 8.53 for either extended density inputs or noise helpers", () => {
  const legacy =
    'volume { glsl "float densityAt(vec3 p, vec4 params, float time) { return params.x; }" }';
  assert.match(partNeeds(legacy) ?? "", /8\.51\.0/);
  for (const helper of [
    "noise3D",
    "worley3D",
    "fbm",
    "ridgeNoise",
    "turbulence",
    "curlNoise",
  ]) {
    const call = helper + "(p)" + (helper === "curlNoise" ? ".x" : "");
    assert.match(partNeeds(legacy.replace("params.x", call)) ?? "", /8\.53\.0/);
  }
  assert.match(
    partNeeds(
      legacy.replace(
        "vec3 p, vec4 params, float time",
        "vec3 p,vec3 uvw,vec3 size,vec4 params,float time,float seed",
      ),
    ) ?? "",
    /8\.53\.0/,
  );
});

it("marks optical planes as 8.52 parts without changing water or nested sampling surfaces", () => {
  assert.match(partNeeds("surface { reflection 1 }") ?? "", /8\.52\.0/);
  assert.equal(partNeeds("water { amplitude .1 }"), undefined);
  assert.equal(partNeeds("scatter { surface { cube } }"), undefined);
});

it("marks volume and opt-in volumetric clouds as 8.51 parts", () => {
  assert.match(partNeeds("volume { type fog }") ?? "", /8\.51\.0/);
  assert.match(
    partNeeds("clouds {\n method volumetric\n type sea\n}") ?? "",
    /8\.51\.0/,
  );
  assert.equal(partNeeds("clouds { type cumulus }"), undefined);
});

it("refuses particles, water or volumes that do not stand alone, whether a use hides it or not", async () => {
  const alice = await member();
  const sharing = sharingAs(callsAs(alice));
  const refused = async (script: string, why = /./) => {
    const result = await sharing(script, "Bad");
    assert.equal(result.isError, true, script);
    assert.match(wordsOf(result), why);
  };
  for (const { shader, name, block, usage, override } of EFFECTS) {
    const bad = (line: string, outer = "") =>
      outer + effectScene("Bad", block.replace(/\}$/, line + "\n}"), override);
    // A position the definition cannot have, under a use that gives its own:
    // the scene is drawn, and the part, which is used as published, is not.
    const masked = bad(" position 0 up 0");
    const checked = await tool(alice.env, CHECK_TOOL, { script: masked });
    assert.equal(checked.structuredContent?.ok, true, wordsOf(checked));
    await refused(masked, /Part cannot build alone: .*variable: up/);
    // The same of a scene's word there, which the server refuses by name.
    const own = new RegExp(`A ${shader} definition must be self-contained`);
    await refused(bad(" position light 0 0"), own);
    // Nothing of a scene, of another file or of another definition inside,
    // and no name from outside it: alone, the block has none.
    const tint = "export define Tint shader {\n color 1 0 0\n}\n";
    await refused(bad(" light {\n color 1\n }"));
    await refused(bad(' texture "other.png"'));
    await refused(bad(' import "Alice_3D/frost@1.0" as In'));
    await refused(bad(" material Tint", tint));
    await refused(bad(" seed n", "define n 8\n"), /variable: n/);
    // (Under another name it is not the export asked for.)
    await refused(effectScene("Other", block, usage), /exactly one export/);
    fine(await sharing(effectScene(name, block, usage), name));
  }
  const kept = (await partsIn(alice.env)).map((one) => one.name).sort();
  assert.deepEqual(kept, ["Haze", "Mist", "Pool", "Spray", "Surf"]);
});

it("keeps shapes, materials, auroras and unnamed effects what they were beside the named ones", async () => {
  const alice = await member();
  const me = sharingAs(callsAs(alice)),
    bob = callsAs(await member(BOB, alice.db));
  type Row = [name: string, shader: string | null, block: string, use: string];
  const all: Row[] = [
    ["Lamp", null, "{\n sphere {\n size .5\n }\n}", "@"],
    ["Frost", "material", "shader {\n color 1\n}", "cube {\n material @\n}"],
    ["Borealis", "aurora", "aurora {\n intensity .8\n}", "sky {\n aurora @\n}"],
    ...EFFECTS.map((e): Row => [
      e.name,
      e.shader,
      e.block,
      e.shader + " @ {\n}",
    ]),
  ];
  let scene = all
      .map(([name, , , use]) => use.replace("@", "My" + name))
      .join("\n"),
    linked = (scene += "\n" + FLOOR);
  for (const [name, , block, use] of all) {
    const script = `export define ${name} ${block}\n${use.replace("@", name)}\n${FLOOR}`;
    const ref = String(fine(await me(script, name)).structuredContent?.partRef);
    scene = `import "${ref}" as My${name}\n` + scene;
    linked = `// @part ${ref} (CC BY 4.0)\npart define My${name} ${block}\n${linked}`;
  }
  // One catalog: a shape has no subtype, as every record from before.
  const listed = async (args = {}) =>
    (await partsIn(alice.env, args)).map((one) => [
      one.name,
      one.shader ?? null,
    ]);
  const told = all.map(([name, shader]) => [name, shader]);
  assert.deepEqual((await listed()).sort(), told.sort());
  assert.deepEqual(await listed({ kind: "shape" }), [["Lamp", null]]);
  // One scene: each import under another name, each used as what it is.
  const placed = await bob(PRESENT_TOOL, { title: "All", script: scene });
  assert.equal(builtOf(fine(placed)), linked);
  // The blocks with no name are shared as ever, and are no part of a shape.
  const plain = EFFECTS.map((one) => one.block).join("\n") + "\n" + FLOOR;
  assert.equal(fine(await me(plain)).structuredContent?.partRef, undefined);
  const fountain = `export define Fountain {\n cube\n ${EFFECTS[0].block}\n}\nFountain`;
  const inside = await me(fountain, "Fountain");
  assert.match(wordsOf(inside), /goes at the root of the script/);
  assert.equal(inside.isError, true);
});

async function assertSharedMaps(
  env: McpEnv,
  shared: ToolResult,
  opened: ToolResult,
  expected: Record<string, number>,
) {
  const url = (shared._meta?.shape as { mapsUrl: string }).mapsUrl;
  assert.match(url, /\.maps$/);
  assert.equal((opened._meta?.shape as { mapsUrl: string }).mapsUrl, url);
  assert.ok(env.textureStore);
  const { maps } = await readSharedMaps(url, env.textureStore);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(maps).map(([name, asset]) => [name, asset.data[0]]),
    ),
    expected,
  );
}

it("keeps named surface PNGs distinct from presentation through sharing and reopening", async () => {
  const { env, token } = await member();
  env.textureStore = memoryStore();
  const expected = { "wall.png": 45, "roof.png": 180 };
  const textures = await Promise.all(
    Object.entries(expected).map(async ([name, n]) => ({
      name,
      surface: true,
      data: Buffer.from(
        await encodePng(new Uint8Array(32).fill(n), 4, 2, 4),
      ).toString("base64"),
    })),
  );
  const scene = {
    title: "Two surfaces",
    script: 'cube { texture "wall.png" }\nsphere { texture "roof.png" }',
    textures,
  };
  const presented = fine(await tool(env, PRESENT_TOOL, scene, token));
  assert.equal(builtOf(presented), scene.script);
  assert.deepEqual(
    Object.keys(
      (presented._meta?.shape as { textures: Record<string, unknown> })
        .textures,
    ).sort(),
    Object.keys(expected).sort(),
  );
  const shared = fine(
    await tool(env, SHARE_TOOL, { ...scene, acceptLicense: true }, token),
  );
  const opened = fine(
    await tool(env, SHOW_TOOL, { shape: shared.structuredContent?.id }),
  );
  assert.equal(builtOf(opened), scene.script);
  await assertSharedMaps(env, shared, opened, expected);
});

it("presents and shares twelve textured imports whose combined definitions exceed 1 MiB", async () => {
  const user = await member();
  const store = memoryStore();
  user.env.textureStore = store;
  const me = callsAs(user);
  const expected: Record<string, number> = {};
  const image = async (n: number) => [
    {
      name: "texture.png",
      data: Buffer.from(
        await encodePng(new Uint8Array(32).fill(n), 4, 2, 4),
      ).toString("base64"),
    },
  ];
  const imports: string[] = [],
    calls: string[] = [];
  for (const suffix of "ABCDEFGHIJKL") {
    const name = "Block" + suffix;
    const source = `export define ${name} {\n// ${"x".repeat(105000)}\n cube { texture "texture.png" }\n}\n${name}`;
    const n = imports.length + 1;
    expected["part-" + n + ".png"] = n;
    const ref = fine(
      await me(SHARE_TOOL, {
        title: name,
        script: source,
        part: { name },
        acceptLicense: true,
        textures: await image(n),
      }),
    ).structuredContent?.partRef;
    imports.push(`import "${ref}" as Tower${suffix}`);
    calls.push("Tower" + suffix);
  }
  expected["texture.png"] = 99;
  calls.push('cube { texture "texture.png" }');
  const scene = {
    textures: await image(99),
    title: "District",
    script: [...imports, ...calls].join("\n"),
  };
  const shown = fine(await me(PRESENT_TOOL, scene));
  assert.equal(builtOf(shown), scene.script);
  assert.ok(Buffer.byteLength(JSON.stringify(shown)) < 32_768);
  const { importPlan } = shown._meta?.shape as {
    importPlan: Parameters<typeof expandViewImports>[1];
  };
  assert.ok(importPlan);
  const fetched = new Set<string>();
  const fetcher: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.pathname, PARTS_API);
    assert.equal(url.searchParams.get("asset"), "source");
    const ref = url.searchParams.get("ref");
    assert.ok(ref);
    fetched.add(ref);
    const response = await partsCatalog(request, {
      db: user.db,
      textureStore: {
        ...store,
        shared: async () => {
          throw Error("Unexpected PNG read");
        },
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    return response;
  };
  const expanded = await expandViewImports(scene.script, importPlan, fetcher);
  assert.equal(fetched.size, imports.length);
  assert.ok(Buffer.byteLength(expanded) > 1_048_576);
  await assert.rejects(
    expandViewImports(scene.script, importPlan, async (input, init) => {
      const response = await fetcher(input, init);
      return new Response((await response.text()).replace("xxxx", "yyyy"), {
        headers: response.headers,
      });
    }),
    /differs from the validated source/,
  );
  const shared = fine(await me(SHARE_TOOL, { ...scene, acceptLicense: true }));
  const opened = fine(
    await me(SHOW_TOOL, { shape: shared.structuredContent?.id }),
  );
  assert.equal(builtOf(shared), expanded);
  assert.equal(builtOf(opened), expanded);
  await assertSharedMaps(user.env, shared, opened, expected);
});

it("publishes, imports and reopens more than 32 MiB of façade pixels through the View", async () => {
  const user = await member();
  const store = memoryStore();
  user.env.textureStore = store;
  const me = callsAs(user);
  // Just over 32 MiB decoded. Each source remains below the single PNG limit.
  const width = 2000,
    height = 1400;
  const imports: string[] = [];
  const expected: Record<string, number> = {};
  for (const suffix of "ABC") {
    const name = "Facade" + suffix;
    const pixel = suffix.charCodeAt(0);
    const png = await encodePng(
      new Uint8Array(width * height * 4).fill(pixel),
      width,
      height,
      4,
    );
    const part = fine(
      await me(SHARE_TOOL, {
        title: name,
        script: `export define ${name} {\n cube { texture "texture.png" }\n}\n${name}`,
        part: { name },
        acceptLicense: true,
        textures: [
          { name: "texture.png", data: Buffer.from(png).toString("base64") },
        ],
      }),
    );
    expected[
      imports.length ? "part-" + (imports.length + 1) + ".png" : "texture.png"
    ] = pixel;
    imports.push(
      `import "${part.structuredContent?.partRef}" as Wall${suffix}\nWall${suffix}`,
    );
  }
  const scene = { title: "Full size", script: imports.join("\n") };
  // The Worker resolves immutable references without touching the image bodies.
  const read = store.shared.bind(store);
  store.shared = async () => {
    throw Error("Unexpected PNG read");
  };
  fine(await me(CHECK_TOOL, { script: scene.script }));
  const shown = fine(await me(PRESENT_TOOL, scene));
  const urls = (shown._meta?.shape as { partMaps: Record<string, string> })
    .partMaps;
  assert.deepEqual(Object.keys(urls).sort(), Object.keys(expected).sort());
  store.shared = read;
  const shared = fine(await me(SHARE_TOOL, { ...scene, acceptLicense: true }));
  const opened = fine(
    await me(SHOW_TOOL, { shape: shared.structuredContent?.id }),
  );
  assert.equal(builtOf(opened), builtOf(shown));
  const url = (opened._meta?.shape as { mapsUrl: string }).mapsUrl;
  assert.equal(url, (shared._meta?.shape as { mapsUrl: string }).mapsUrl);
  const { maps, fetched } = await readSharedMaps(url, store);
  assert.equal(fetched.length, 4);
  assert.deepEqual(Object.keys(maps).sort(), Object.keys(expected).sort());
  for (const [name, map] of Object.entries(maps)) {
    assert.equal(map.width, width);
    assert.equal(map.height, height);
    assert.equal(map.data[0], expected[name]);
    assert.equal(map.data.at(-1), expected[name]);
  }
});

it("pins a decal to a part version and copies its PNG into nested publications", async () => {
  const { env, db, token } = await member();
  env.textureStore = memoryStore();
  const image = async (n: number) => [
    {
      name: "texture.png",
      data: Buffer.from(
        await encodePng(new Uint8Array(32).fill(n), 4, 2, 4),
      ).toString("base64"),
    },
  ];
  const base = await tool(
    env,
    SHARE_TOOL,
    {
      title: "Plain",
      script: "export define Plain { sphere }\nPlain",
      part: { name: "Plain" },
      acceptLicense: true,
    },
    token,
  );
  assert.equal(base.isError, undefined, wordsOf(base));
  const script = `export define Ball {
    import "${base.structuredContent?.partRef}" as Blank
    Blank {
      decal {
        texture "texture.png"
        position 0 0 1
        size 0.6 0.3
      }
    }
  }
  Ball`;
  const publish = async (args: Record<string, unknown>) => {
    const result = await tool(
      env,
      SHARE_TOOL,
      { ...args, acceptLicense: true },
      token,
    );
    assert.equal(result.isError, undefined, wordsOf(result));
    assert.ok(result.structuredContent);
    return result.structuredContent;
  };
  const ball = { script, title: "Logo", part: { name: "Ball" } };
  const one = await publish({ ...ball, textures: await image(80) });
  const ref = one.partRef;
  await publish({ ...ball, update: one.id, textures: await image(160) });
  const mixed = {
    title: "Mixed",
    script: `import "${ref}" as A
import "Alice_3D/ball@2.0" as B
A
B`,
  };
  const shownPair = fine(await tool(env, PRESENT_TOOL, mixed, token));
  const slots = (shownPair._meta?.shape as { partMaps: Record<string, string> })
    .partMaps;
  assert.deepEqual(Object.keys(slots).sort(), ["part-2.png", "texture.png"]);
  assert.notEqual(slots["part-2.png"], slots["texture.png"]);
  assert.match(builtOf(shownPair), /texture "part-2\.png"/);
  const sharedPair = fine(
    await tool(env, SHARE_TOOL, { ...mixed, acceptLicense: true }, token),
  );
  const reopened = fine(
    await tool(env, SHOW_TOOL, { shape: sharedPair.structuredContent?.id }),
  );
  assert.equal(builtOf(reopened), builtOf(shownPair));
  await assertSharedMaps(env, sharedPair, reopened, {
    "texture.png": 80,
    "part-2.png": 160,
  });
  const inspected = await tool(env, "get_part", { ref });
  assert.equal(inspected.structuredContent?.textured, true, wordsOf(inspected));
  const nested = `export define SetBall {
    import "${ref}" as Ball
    Ball
  }
  SetBall`;
  const shown = await tool(
    env,
    PRESENT_TOOL,
    { script: nested, title: "Set" },
    token,
  );
  assert.equal(shown.isError, undefined, wordsOf(shown));
  const shape = shown._meta?.shape as {
    mapAsset: MapAsset;
    publish: { partTexture: boolean };
  };
  assert.equal(shape.publish.partTexture, true);
  assert.equal(shape.mapAsset.width, 4);
  // A caller's own texture.png stays in the default slot, even if the
  // imported part was originally published using exactly the same name.
  const combined = {
    script: `import "${ref}" as Ball\nBall\ncube { texture "texture.png" }`,
    title: "Local and imported",
    textures: await image(42),
  };
  const local = fine(await tool(env, PRESENT_TOOL, combined, token));
  assert.deepEqual(
    Object.keys(
      (local._meta?.shape as { partMaps: Record<string, string> }).partMaps,
    ),
    ["part-1.png"],
  );
  assert.match(builtOf(local), /decal\s*\{\s*texture "part-1\.png"/);
  assert.match(builtOf(local), /cube\s*\{\s*texture "texture\.png"/);
  const joint = fine(
    await tool(env, SHARE_TOOL, { ...combined, acceptLicense: true }, token),
  );
  const again = fine(
    await tool(env, SHOW_TOOL, { shape: joint.structuredContent?.id }),
  );
  await assertSharedMaps(env, joint, again, {
    "texture.png": 42,
    "part-1.png": 80,
  });
  const two = await publish({
    draft: shown.structuredContent?.draft,
    part: { name: "SetBall" },
  });
  db.raw.prepare("DELETE FROM works WHERE id=?").run(String(one.id));
  const reuse = `import "${two.partRef}" as SetBall\nSetBall`;
  const placed = await tool(
    env,
    PRESENT_TOOL,
    { script: reuse, title: "Play" },
    token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
  const copy = (placed._meta?.shape as { mapAsset: MapAsset }).mapAsset;
  assert.notEqual(copy.url, shape.mapAsset.url);
  assert.equal(copy.checksum, shape.mapAsset.checksum);
  const key = db.raw
    .prepare("SELECT asset_key FROM works WHERE id=?")
    .get(String(two.id))?.asset_key;
  const bytes = await env.textureStore.shared(String(key));
  assert.ok(bytes);
  assert.equal((await readMap(bytes)).data[0], 80);
});

it("uses a private survey ZIP and retains the complete archive for a shared scene", async () => {
  const { zipSync } = await import("three/examples/jsm/libs/fflate.module.js");
  const { features } = await import("../src/catalog");
  const { loadModelAsset } = await import("../src/modelAsset");
  const grid = [2, 2, 0.5, 0.5, 0, 0.5, 0, 0.5];
  const files = {
    "terrain.json": new TextEncoder().encode(
      JSON.stringify({ size: [2, 2], height: grid, surface: grid, datum: 0 }),
    ),
    "height.f32": new Uint8Array(new Float32Array([0, 1, 2, 3]).buffer),
    "surface.u8": new Uint8Array([3, 4, 5, 6]),
  };
  const bytes = zipSync(files);
  await assert.rejects(loadModelAsset(bytes.slice(0, -1)), /ZIP/);
  await assert.rejects(
    loadModelAsset(zipSync({ ...files, "extra.txt": files["surface.u8"] })),
    /Unexpected/,
  );
  const damaged = zipSync(files, { level: 0 });
  damaged[30 + "terrain.json".length] = 0;
  await assert.rejects(loadModelAsset(damaged), /Damaged/);
  const { env, token } = await member();
  const model_id = "b".repeat(32);
  const url = ORIGIN + "/api/textures/" + model_id + "?token=" + "3".repeat(32);
  let owner = "";
  env.textureStore = {
    ...memoryStore(),
    async save(user, data, kind) {
      assert.equal(kind, "zip");
      assert.deepEqual(data, bytes);
      owner = user;
      return model_id;
    },
    async read(user, id) {
      return user === owner && id === model_id ? { url, png: bytes } : null;
    },
  };
  env.fetch = async () =>
    new Response(bytes.slice(), {
      headers: { "content-type": "application/zip" },
    });
  const file = {
    file_id: "file-terrain",
    file_name: "course.zip",
    download_url: "https://files.oaiusercontent.com/course",
  };
  const uploaded = await tool(env, "upload_model", { file }, token);
  assert.equal(
    uploaded.structuredContent?.model_id,
    model_id,
    wordsOf(uploaded),
  );
  const terrain = features.find((f) => f.name === "terrain");
  assert.ok(terrain);
  const script = terrain.example;
  const shown = await tool(
    env,
    PRESENT_TOOL,
    { script, title: "Course", model_id },
    token,
  );
  assert.equal(shown.isError, undefined, wordsOf(shown));
  assert.equal((shown._meta?.shape as { modelUrl: string }).modelUrl, url);
  const shared = await tool(
    env,
    SHARE_TOOL,
    { draft: shown.structuredContent?.draft, model_id, acceptLicense: true },
    token,
  );
  assert.equal(shared.isError, undefined, wordsOf(shared));
  owner = "";
  const opened = await tool(env, SHOW_TOOL, {
    shape: shared.structuredContent?.id,
  });
  assert.equal(opened.isError, undefined, wordsOf(opened));
  const link = (opened._meta?.shape as { modelUrl: string }).modelUrl;
  assert.match(link, /permanent\/[a-f0-9]{32}\.zip$/);
  assert.deepEqual(
    await env.textureStore.shared(link.slice(link.indexOf("permanent/"))),
    bytes,
  );
});

/** A terrain ZIP of four heights: another archive for other heights. */
async function surveyZip(heights: number[]): Promise<Uint8Array> {
  const { zipSync } = await import("three/examples/jsm/libs/fflate.module.js");
  const grid = [2, 2, 0.5, 0.5, 0, 0.5, 0, 0.5];
  return zipSync({
    "terrain.json": new TextEncoder().encode(
      JSON.stringify({ size: [2, 2], height: grid, surface: grid, datum: 0 }),
    ),
    "height.f32": new Uint8Array(new Float32Array(heights).buffer),
    "surface.u8": new Uint8Array([3, 4, 5, 6]),
  });
}
/** A store that also keeps each member's private uploads, to them alone. */
function privateStore(): TextureStore {
  const kept = new Map<string, { owner: string; bytes: Uint8Array }>();
  return {
    ...memoryStore(),
    async save(owner, bytes) {
      const id = String(kept.size + 1).padStart(32, "0");
      kept.set(id, { owner, bytes });
      return id;
    },
    async read(owner, id) {
      const file = kept.get(id);
      return file?.owner === owner
        ? {
            png: file.bytes,
            url: `${ORIGIN}/api/textures/${id}?token=${"3".repeat(32)}`,
          }
        : null;
    },
  };
}
const uploadZip = async (
  call: ReturnType<typeof callsAs>,
  bytes: Uint8Array,
): Promise<string> =>
  String(
    fine(
      await call("upload_model", {
        base64: Buffer.from(bytes).toString("base64"),
      }),
    ).structuredContent?.model_id,
  );
const TERRAIN_LINES = ' heightMap "height.f32"\n surfaceMap "surface.u8"';
const terrainKey = (n: string) => `permanent/${n.repeat(32)}.zip`;
const pinnedUrl = (work: unknown, key: string) =>
  `${ORIGIN}/api/textures/${String(work)}/${key}`;

// (What needs nothing of the engine but what it draws today: the records, the
// archive by ref, and what is refused before anything is built.)
it("gives a terrain part's exact archive by ref, and refuses what conflicts with it", async () => {
  const alice = await member();
  const { env, db, token } = alice;
  const store = (env.textureStore = privateStore());
  const me = callsAs(alice);
  const [first, second] = [
    await surveyZip([0, 1, 2, 3]),
    await surveyZip([4, 5, 6, 7]),
  ];
  const work = await shareCube(env, token, "Links");
  const pin = db.raw.prepare("UPDATE works SET part=?,asset_key=? WHERE id=?");
  const record = (version: number, more: object, name = "Links") =>
    JSON.stringify({
      path: "Alice_3D/" + name.toLowerCase(),
      version,
      name,
      category: "Golf",
      tags: [],
      block: "{ cube }",
      options: [],
      ...more,
    });
  const [one, two] = [terrainKey("a"), terrainKey("b")];
  await store.publish(one, first);
  await store.publish(two, second);
  pin.run(record(1, { textureKey: one, terrain: true }), one, work.id);
  const ref = "Alice_3D/links@1.0";
  const found = (await partsIn(env, { query: "links" }))[0] as
    Record<string, unknown> | undefined;
  assert.equal(found?.ref, ref);
  assert.equal(found?.terrain, true);
  assert.equal(found?.textured, undefined);
  assert.deepEqual(await partTerrainZip(db, store, ref), {
    bytes: first,
    key: one,
    workId: work.id,
  });
  // Updated, the work has another archive: each version keeps its own, and
  // the superseded one is in the queue only as long as no version names it.
  pin.run(record(2, { textureKey: two, terrain: true }), two, work.id);
  assert.deepEqual((await partTerrainZip(db, store, ref))?.bytes, first);
  assert.deepEqual(
    (await partTerrainZip(db, store, "Alice_3D/links@2.0"))?.bytes,
    second,
  );
  assert.deepEqual(
    db.raw
      .prepare(
        "SELECT g.asset_key FROM texture_gc g WHERE EXISTS (SELECT 1 FROM part_versions WHERE json_extract(data,'$.textureKey')=g.asset_key)",
      )
      .all()
      .map((row) => row.asset_key),
    [one],
  );
  // Nothing to give: no exact version, no such part, no terrain in it.
  for (const none of [
    undefined,
    "Alice_3D/links",
    "Alice_3D/links@3.0",
    ref + "/x",
  ])
    assert.equal(await partTerrainZip(db, store, none), null);
  const other = await shareCube(env, token, "Others");
  const png = "permanent/" + "c".repeat(32) + "-4-2-1.png";
  // (A flag beside a picture's key, and an archive's key with no flag.)
  pin.run(record(1, { textureKey: png, terrain: true }, "Flag"), png, other.id);
  assert.equal(await partTerrainZip(db, store, "Alice_3D/flag@1.0"), null);
  assert.equal((await partsIn(env, { query: "flag" }))[0]?.textured, true);
  const bare = terrainKey("d");
  pin.run(record(2, { textureKey: bare }, "Flag"), bare, other.id);
  assert.equal(await partTerrainZip(db, store, "Alice_3D/flag@2.0"), null);
  // An archive the store cannot give whole is an error, never other bytes.
  await assert.rejects(partTerrainZip(db, undefined, ref), /unavailable/);
  const lost = terrainKey("e");
  pin.run(record(3, { textureKey: lost, terrain: true }), lost, work.id);
  await assert.rejects(
    partTerrainZip(db, store, "Alice_3D/links@3.0"),
    /Missing published part terrain/,
  );
  await store.publish(lost, first.slice(0, -1));
  await assert.rejects(
    partTerrainZip(db, store, "Alice_3D/links@3.0"),
    /Invalid published part terrain/,
  );
  await store.publish(lost, new Uint8Array([137, 80, 78, 71]));
  await assert.rejects(
    partTerrainZip(db, store, "Alice_3D/links@3.0"),
    /Invalid published part terrain/,
  );
  // One model file a scene: no private upload beside the part's archive.
  const placed = `import "${ref}" as Links\nLinks`;
  const mixed = await me(PRESENT_TOOL, {
    title: "Mixed",
    script: placed,
    model_id: await uploadZip(me, second),
  });
  assert.equal(mixed.isError, true);
  assert.match(
    wordsOf(mixed),
    /already provides the terrain ZIP\. Omit model_id/,
  );
  // One terrain a scene: not two archives.
  const twice = await me(PRESENT_TOOL, {
    title: "Two",
    script: `import "${ref}" as A\nimport "Alice_3D/links@2.0" as B\nA\nB`,
  });
  assert.match(wordsOf(twice), /Only one terrain part/);
  assert.equal(twice.isError, true);
  // Offered as the part is: not off its maker's page, hidden or deleted.
  for (const [off, on] of [
    ["listed=0", "listed=1"],
    ["hidden=1", "hidden=0"],
  ]) {
    db.raw.exec("UPDATE works SET " + off);
    assert.equal(await partTerrainZip(db, store, ref), null);
    db.raw.exec("UPDATE works SET " + on);
    assert.ok(await partTerrainZip(db, store, ref));
  }
  db.raw.prepare("DELETE FROM works WHERE id=?").run(work.id);
  assert.equal(await partTerrainZip(db, store, ref), null);
  // A part beside a private terrain is no terrain part: the archive is the
  // scene's alone, and no version is pinned to it.
  const beside = fine(
    await me(SHARE_TOOL, {
      title: "Pin",
      script: `export define Pin { cube }\nPin\nterrain {\n${TERRAIN_LINES}\n}`,
      model_id: await uploadZip(me, first),
      part: { name: "Pin" },
      acceptLicense: true,
    }),
  );
  const pinned = (await partsIn(env, { query: "pin" }))[0] as
    Record<string, unknown> | undefined;
  assert.equal(pinned?.ref, beside.structuredContent?.partRef);
  assert.equal(pinned?.terrain, undefined);
  assert.equal(
    await partTerrainZip(db, store, beside.structuredContent?.partRef),
    null,
  );
});

// (From here on the engine must draw `terrain` and `grass` inside a
// definition, as it does at the root.)
it("publishes a terrain part pinned to its archive, and gives it to whoever imports it", async () => {
  const alice = await member();
  const { db } = alice;
  const bob = await member(BOB, db);
  const store =
    (alice.env.textureStore =
    bob.env.textureStore =
      privateStore());
  const [me, them] = [callsAs(alice), callsAs(bob)];
  const [first, second] = [
    await surveyZip([0, 1, 2, 3]),
    await surveyZip([4, 5, 6, 7]),
  ];
  const script = `export define Links {\n terrain {\n${TERRAIN_LINES}\n }\n}\nLinks`;
  const links = {
    title: "Links",
    script,
    part: { name: "Links" },
    acceptLicense: true,
  };
  const keyOf = (id: unknown) =>
    String(
      db.raw.prepare("SELECT asset_key FROM works WHERE id=?").get(String(id))
        ?.asset_key,
    );
  const modelUrlOf = (result: ToolResult) =>
    (fine(result)._meta?.shape as { modelUrl?: string }).modelUrl;
  const one = fine(
    await me(SHARE_TOOL, { ...links, model_id: await uploadZip(me, first) }),
  ).structuredContent;
  const ref = String(one?.partRef);
  assert.equal(ref, "Alice_3D/links@1.0");
  const key = keyOf(one?.id);
  assert.match(key, /^permanent\/[a-f0-9]{32}\.zip$/);
  // Said where parts are found and inspected, with what was measured of it.
  assert.equal((await partsIn(bob.env, { query: "links" }))[0]?.terrain, true);
  const inspected = fine(await them("get_part", { ref })).structuredContent;
  assert.equal(inspected?.terrain, true);
  assert.equal(inspected?.textured, undefined);
  assert.ok(inspected?.size);
  // An import is given the archive: nothing is uploaded, and none is taken.
  const placed = `import "${ref}" as Course\nCourse`;
  const shown = await them(PRESENT_TOOL, { title: "Round", script: placed });
  assert.equal(modelUrlOf(shown), pinnedUrl(one?.id, key));
  assert.match(wordsOf(shown), /part's published terrain/);
  assert.match(wordsOf(shown), /omit model_id/);
  // The dialog is told the whole archive is published, with no id to send.
  const publishOf = (result: ToolResult) =>
    (
      result._meta?.shape as {
        publish?: { modelId?: string; partTerrain?: boolean };
      }
    ).publish;
  const dialog = publishOf(shown);
  assert.equal(dialog?.modelId, undefined);
  assert.equal(dialog?.partTerrain, true);
  assert.ok(dialog && !("modelId" in dialog));
  const draft = shown.structuredContent?.draft;
  assert.ok(draft);
  assert.equal(
    fine(await them(CHECK_TOOL, { script: placed })).isError,
    undefined,
  );
  const mixed = await them(PRESENT_TOOL, {
    draft,
    model_id: await uploadZip(them, second),
  });
  assert.equal(mixed.isError, true);
  assert.match(wordsOf(mixed), /Omit model_id/);
  // Updated with another archive, the first version is what it was.
  const two = fine(
    await me(SHARE_TOOL, {
      ...links,
      update: one?.id,
      model_id: await uploadZip(me, second),
    }),
  ).structuredContent;
  assert.equal(two?.partRef, "Alice_3D/links@2.0");
  assert.notEqual(keyOf(one?.id), key);
  assert.deepEqual((await partTerrainZip(db, store, ref))?.bytes, first);
  assert.deepEqual(
    (await partTerrainZip(db, store, two?.partRef))?.bytes,
    second,
  );
  const reopened = await them(PRESENT_TOOL, { draft });
  assert.equal(modelUrlOf(reopened), pinnedUrl(one?.id, key));
  // The draft's own page, opened by its bare link, is told where that
  // archive is: nothing else there names it.
  const saved = db.raw
    .prepare("SELECT script,source FROM drafts WHERE id=?")
    .get(String(draft));
  const { draftPartMaps } = await import("../src/parts");
  assert.deepEqual(
    await draftPartMaps(
      db,
      ORIGIN,
      String(saved?.source),
      String(saved?.script),
    ),
    { modelUrl: pinnedUrl(one?.id, key) },
  );
  assert.deepEqual(
    [publishOf(reopened)?.partTerrain, publishOf(reopened)?.modelId],
    [true, undefined],
  );
  // An archive of the user's own is theirs to send, and said to be a ZIP; an
  // ordinary scene says nothing of either.
  const own = await uploadZip(them, second);
  const mine = publishOf(
    fine(
      await them(PRESENT_TOOL, {
        title: "Mine",
        script: `terrain {\n${TERRAIN_LINES}\n}`,
        model_id: own,
      }),
    ),
  );
  assert.deepEqual([mine?.partTerrain, mine?.modelId], [false, own]);
  const plain = publishOf(
    fine(await them(PRESENT_TOOL, { title: "Box", script: "cube" })),
  );
  assert.ok(plain && !("partTerrain" in plain) && !("modelId" in plain));
  // Shared, the scene has the definition inline and a copy of the archive.
  const refused = await them(SHARE_TOOL, {
    draft,
    acceptLicense: true,
    textures: [
      {
        name: "texture.png",
        data: Buffer.from(
          await encodePng(new Uint8Array(32).fill(9), 4, 2, 4),
        ).toString("base64"),
      },
    ],
  });
  assert.equal(refused.isError, true);
  const round = fine(
    await them(SHARE_TOOL, { draft, acceptLicense: true }),
  ).structuredContent;
  const copy = keyOf(round?.id);
  assert.notEqual(copy, key);
  assert.deepEqual(await store.shared(copy), first);
  // A part made of the part is pinned to an archive of its own.
  const resort = fine(
    await them(SHARE_TOOL, {
      title: "Resort",
      script: `export define Resort {\n import "${ref}" as Links\n Links\n}\nResort`,
      part: { name: "Resort" },
      acceptLicense: true,
    }),
  ).structuredContent;
  const nested = await partTerrainZip(db, store, resort?.partRef);
  assert.deepEqual(nested?.bytes, first);
  assert.equal(nested?.key, keyOf(resort?.id));
  // Its maker's work deleted, what was shared from it stands by itself.
  db.raw.prepare("DELETE FROM works WHERE id=?").run(String(one?.id));
  assert.equal(await partTerrainZip(db, store, ref), null);
  assert.equal((await them(PRESENT_TOOL, { draft })).isError, true);
  const opened = await tool(bob.env, SHOW_TOOL, { shape: round?.id });
  assert.equal(modelUrlOf(opened), pinnedUrl(round?.id, copy));
  assert.match(builtOf(opened), /part define Course/);
  const again = `import "${String(resort?.partRef)}" as Resort\nResort`;
  assert.equal(
    modelUrlOf(await me(PRESENT_TOOL, { title: "Stay", script: again })),
    pinnedUrl(resort?.id, nested?.key ?? ""),
  );
});

it("shows and shares a terrain part beside a textured part from their pinned files, with no copy", async () => {
  const alice = await member();
  const { db } = alice;
  const bob = await member(BOB, db);
  const store =
    (alice.env.textureStore =
    bob.env.textureStore =
      privateStore());
  const [me, them] = [callsAs(alice), callsAs(bob)];
  const zip = await surveyZip([0, 1, 2, 3]);
  const links = fine(
    await me(SHARE_TOOL, {
      title: "Links",
      script: `export define Links {\n terrain {\n${TERRAIN_LINES}\n }\n}\nLinks`,
      part: { name: "Links" },
      acceptLicense: true,
      model_id: await uploadZip(me, zip),
    }),
  ).structuredContent;
  const png = Buffer.from(
    await encodePng(new Uint8Array(32).fill(9), 4, 2, 4),
  ).toString("base64");
  const ball = fine(
    await me(SHARE_TOOL, {
      title: "Ball",
      script: `export define Ball {\n sphere { texture "texture.png" }\n}\nBall`,
      part: { name: "Ball" },
      acceptLicense: true,
      textures: [{ name: "texture.png", data: png }],
    }),
  ).structuredContent;
  const keyOf = (id: unknown) =>
    db.raw.prepare("SELECT asset_key FROM works WHERE id=?").get(String(id))
      ?.asset_key;
  type Files = { modelUrl?: string; partMaps?: Record<string, string> };
  const filesOf = (result: ToolResult): Files => {
    const { modelUrl, partMaps } = fine(result)._meta?.shape as Files;
    return {
      ...(modelUrl ? { modelUrl } : {}),
      ...(partMaps ? { partMaps } : {}),
    };
  };
  const placed = `import "${String(links?.partRef)}" as Course\nimport "${String(ball?.partRef)}" as Ball\nCourse\nBall`;
  fine(await them(CHECK_TOOL, { script: placed }));
  // Shown, the View is given the archive and the one map, each by address.
  const shown = fine(
    await them(PRESENT_TOOL, { title: "Round", script: placed }),
  );
  const seen = shown._meta?.shape as {
    modelUrl?: string;
    mapAsset?: { url: string };
  };
  const files = {
    modelUrl: pinnedUrl(links?.id, String(keyOf(links?.id))),
    partMaps: { "texture.png": String(seen.mapAsset?.url) },
  };
  assert.equal(seen.modelUrl, files.modelUrl);
  assert.ok(seen.mapAsset?.url);
  // The draft's own page is told of both.
  const draft = shown.structuredContent?.draft;
  const saved = db.raw
    .prepare("SELECT script,source FROM drafts WHERE id=?")
    .get(String(draft));
  const { draftPartMaps } = await import("../src/parts");
  assert.deepEqual(
    await draftPartMaps(
      db,
      ORIGIN,
      String(saved?.source),
      String(saved?.script),
    ),
    files,
  );
  assert.match(wordsOf(shown), /Sharing keeps no copy of them/);
  // With a texture of the caller's own beside the archive, it is said not to
  // be shared; and no part is offered of a scene that keeps no file.
  const logo = await them(PRESENT_TOOL, {
    title: "Logo",
    script: `import "${String(links?.partRef)}" as Course\nCourse\ncube { texture "texture.png" }`,
    textures: [{ name: "texture.png", data: png }],
  });
  assert.match(wordsOf(fine(logo)), /cannot be shared as it is/);
  assert.doesNotMatch(wordsOf(logo), /Sharing keeps no copy/);
  assert.equal((logo._meta?.shape as { publish?: unknown }).publish, undefined);
  assert.equal(
    (logo._meta?.shape as { draft?: unknown }).draft,
    logo.structuredContent?.draft,
  );
  assert.ok(logo.structuredContent?.draft);
  // (A call with no surface map of its own is shared from the pins still.)
  const bare = fine(
    await them(PRESENT_TOOL, { title: "Bare", script: placed, textures: [] }),
  );
  assert.match(wordsOf(bare), /Sharing keeps no copy of them/);
  assert.equal(
    (bare._meta?.shape as { publish?: { pinnedFiles?: boolean } }).publish
      ?.pinnedFiles,
    true,
  );
  const offered = (result: ToolResult) =>
    (fine(result)._meta?.shape as { publish?: { parts?: string[] } }).publish
      ?.parts;
  const exporting = `export define Tee { cube }\nTee\n`;
  assert.deepEqual(
    offered(
      await them(PRESENT_TOOL, {
        title: "Tee",
        script: `${exporting}import "${String(ball?.partRef)}" as Ball\nBall`,
      }),
    ),
    ["Tee"],
  );
  assert.equal(
    offered(
      await them(PRESENT_TOOL, { title: "Tee", script: exporting + placed }),
    ),
    undefined,
  );
  // A renderer asked for frames of the draft is handed the archive too.
  const host = swatchHost();
  const rendering = callsAs({
    ...bob,
    env: { ...bob.env, animation: host.animation },
  });
  fine(await rendering("render_frames", { draft, times: [0] }));
  assert.equal(
    (host.jobs[0] as { glb?: string }).glb,
    Buffer.from(zip).toString("base64"),
  );
  // Something of the caller's own beside them is still one file too many.
  const own = await them(SHARE_TOOL, {
    title: "Round",
    script: `${placed}\ncube { texture "logo.png" }`,
    acceptLicense: true,
    textures: [{ name: "logo.png", data: png, surface: true }],
  });
  assert.equal(own.isError, true);
  // Shared, it keeps no file: the page and whoever opens it are told where
  // the pinned versions keep theirs.
  const written = store.publish.bind(store);
  let published = 0;
  store.publish = async (...args) => {
    published++;
    return written(...args);
  };
  const round = await them(SHARE_TOOL, { draft, acceptLicense: true });
  assert.deepEqual(filesOf(round), files);
  assert.equal(published, 0);
  assert.match(wordsOf(round), /stops drawing if one of them is withdrawn/);
  // (With a renderer the map is read as pixels: still not sent as pixels.)
  const drawn = fine(
    await rendering(SHARE_TOOL, {
      draft,
      acceptLicense: true,
      update: round.structuredContent?.id,
    }),
  );
  assert.deepEqual(filesOf(drawn), files);
  assert.equal(
    (drawn._meta?.shape as { textures?: unknown }).textures,
    undefined,
  );
  const id = round.structuredContent?.id;
  assert.equal(keyOf(id), null);
  const html = await (
    await at(bob.env, new URL(String(round.structuredContent?.url)).pathname)
  ).text();
  const page = JSON.parse(
    html.split('id="shared">')[1]?.split("</script>")[0] ?? "",
  );
  assert.equal(page.id, id);
  assert.equal(page.source, placed);
  assert.match(page.script, /part define Course/);
  assert.deepEqual({ modelUrl: page.modelUrl, partMaps: page.partMaps }, files);
  const opened = await tool(alice.env, SHOW_TOOL, { shape: id });
  assert.deepEqual(filesOf(opened), files);
  assert.equal(builtOf(opened), builtOf(shown));
  // Shared as a script too, and never as a part: it has no file of its own.
  assert.deepEqual(
    filesOf(
      await them(SHARE_TOOL, {
        title: "Round",
        script: placed,
        acceptLicense: true,
        update: id,
      }),
    ),
    files,
  );
  // A first line of its maker's that reads as the server's own note of
  // reserved names does not move the map from the name the script draws.
  const noted = fine(
    await them(SHARE_TOOL, {
      title: "Noted",
      script: `// @reserved-maps texture.png\n// not "part-1.png"\n${placed}`,
      acceptLicense: true,
    }),
  );
  assert.deepEqual(filesOf(noted), files);
  const notedPage = JSON.parse(
    (
      await (
        await at(
          bob.env,
          new URL(String(noted.structuredContent?.url)).pathname,
        )
      ).text()
    )
      .split('id="shared">')[1]
      ?.split("</script>")[0] ?? "",
  );
  assert.deepEqual(notedPage.partMaps, files.partMaps);
  // (Shown, its draft's page and its draft shared agree on that name.)
  const notedShown = fine(
    await them(PRESENT_TOOL, {
      title: "Noted",
      script: `// @reserved-maps texture.png\n// not "part-1.png"\n${placed}`,
    }),
  );
  const notedDraft = db.raw
    .prepare("SELECT script,source FROM drafts WHERE id=?")
    .get(String(notedShown.structuredContent?.draft));
  assert.deepEqual(
    await draftPartMaps(
      db,
      ORIGIN,
      String(notedDraft?.source),
      String(notedDraft?.script),
    ),
    files,
  );
  // (Rewritten since it was linked, as for speech or a pinned avatar, it is
  // read the same: by where that line stands, not by what the script draws.)
  assert.deepEqual(
    await draftPartMaps(
      db,
      ORIGIN,
      String(notedDraft?.source),
      String(notedDraft?.script) + "\n// rewritten",
    ),
    files,
  );
  assert.deepEqual(
    await draftPartMaps(
      db,
      ORIGIN,
      String(notedDraft?.source),
      String(notedDraft?.script).replace(
        'texture "texture.png"',
        'Texture"texture.png"',
      ) + "\n// rewritten",
    ),
    files,
  );
  // (Two such lines of its maker's are still no note of the server's.)
  const twice = `// @reserved-maps texture.png\n// @reserved-maps texture.png\n${placed}`;
  const twiceShown = fine(
    await them(PRESENT_TOOL, { title: "Twice", script: twice }),
  );
  const twiceDraft = db.raw
    .prepare("SELECT script,source FROM drafts WHERE id=?")
    .get(String(twiceShown.structuredContent?.draft));
  assert.deepEqual(
    await draftPartMaps(
      db,
      ORIGIN,
      String(twiceDraft?.source),
      String(twiceDraft?.script),
    ),
    files,
  );
  // (With a map of the caller's own reserved, the server's note stands
  // before that line, and is the one read: the part's map has its own name.)
  const both = fine(
    await them(PRESENT_TOOL, {
      title: "Both",
      script: `// @reserved-maps texture.png\n${placed}\ncube { texture "texture.png" }`,
      textures: [{ name: "texture.png", data: png }],
    }),
  );
  const bothDraft = db.raw
    .prepare("SELECT script,source FROM drafts WHERE id=?")
    .get(String(both.structuredContent?.draft));
  assert.match(
    String(bothDraft?.script),
    /^\/\/ @reserved-maps texture\.png\n\/\/ @reserved-maps texture\.png\n/,
  );
  const bothFiles = await draftPartMaps(
    db,
    ORIGIN,
    String(bothDraft?.source),
    String(bothDraft?.script),
  );
  assert.deepEqual(
    Object.keys((bothFiles as { partMaps?: object }).partMaps ?? {}),
    ["part-1.png"],
  );
  assert.deepEqual(
    filesOf(
      await them(SHARE_TOOL, {
        draft: notedShown.structuredContent?.draft,
        acceptLicense: true,
        update: noted.structuredContent?.id,
      }),
    ),
    files,
  );
  assert.deepEqual(
    filesOf(
      await tool(alice.env, SHOW_TOOL, { shape: noted.structuredContent?.id }),
    ),
    files,
  );
  // Frames of a scene whose second map is past what the renderer takes say
  // that it is left out: they are not the model as the View draws it.
  const [wide, tall] = [2048, 1024];
  const flag = fine(
    await me(SHARE_TOOL, {
      title: "Flag",
      script: `export define Flag {\n cube { texture "texture.png" }\n}\nFlag`,
      part: { name: "Flag" },
      acceptLicense: true,
      textures: [
        {
          name: "texture.png",
          data: Buffer.from(
            await encodePng(
              new Uint8Array(wide * tall * 4).fill(7),
              wide,
              tall,
              4,
            ),
          ).toString("base64"),
        },
      ],
    }),
  ).structuredContent;
  const three = `${placed}\nimport "${String(flag?.partRef)}" as Flag\nFlag`;
  const shownThree = fine(
    await them(PRESENT_TOOL, { title: "Three", script: three }),
  );
  for (const asked of [
    { draft: shownThree.structuredContent?.draft },
    { script: three },
  ]) {
    const before = host.jobs.length;
    const frames = fine(
      await rendering("render_frames", { ...asked, times: [0] }),
    );
    assert.deepEqual(frames.structuredContent?.texturesLeftOut, ["part-2.png"]);
    assert.match(wordsOf(frames), /NOT in these frames: "part-2\.png"/);
    const job = host.jobs[before] as {
      glb?: string;
      textures?: Record<string, unknown>;
    };
    assert.ok(job.glb);
    assert.equal(job.textures?.["part-2.png"], null);
    assert.ok(job.textures?.["texture.png"]);
  }
  assert.equal(
    fine(await rendering("render_frames", { draft, times: [0] }))
      .structuredContent?.texturesLeftOut,
    undefined,
  );
  // Never over the work of a part it is drawn from: that would withdraw it.
  // (Nor of a part that gives it no file: the scene is resolved only while
  // every part it imports is offered.)
  const tee = fine(
    await me(SHARE_TOOL, {
      title: "Tee",
      script: "export define Tee { cube }\nTee",
      part: { name: "Tee" },
      acceptLicense: true,
    }),
  ).structuredContent;
  for (const work of [links?.id, ball?.id, tee?.id]) {
    const over = await me(SHARE_TOOL, {
      title: "Round",
      script: `${placed}\nimport "${String(tee?.partRef)}" as Tee\nTee`,
      acceptLicense: true,
      update: work,
    });
    assert.equal(over.isError, true);
    assert.match(wordsOf(over), /would withdraw the part/);
  }
  assert.ok(await partTerrainZip(db, store, links?.partRef));
  const part = await them(SHARE_TOOL, {
    title: "Resort",
    script: `export define Resort {\n import "${String(links?.partRef)}" as Course\n import "${String(ball?.partRef)}" as Ball\n Course\n Ball\n}\nResort`,
    part: { name: "Resort" },
    acceptLicense: true,
  });
  assert.equal(part.isError, true);
  // A part of it taken down, the page is the script alone, with no address.
  db.raw.prepare("UPDATE works SET listed=0 WHERE id=?").run(String(ball?.id));
  const after = await (
    await at(bob.env, new URL(String(round.structuredContent?.url)).pathname)
  ).text();
  const left = JSON.parse(
    after.split('id="shared">')[1]?.split("</script>")[0] ?? "",
  );
  assert.equal(left.id, id);
  assert.deepEqual([left.modelUrl, left.partMaps], [undefined, undefined]);
});

// (Needs an engine whose `partDirectives().sceneOnly` reads `surface 9 water`
// in a terrain as the surface's style, not as the scene's `water { … }`.)
it("publishes a terrain part that styles surface 9 as water, and still refuses a water scene in the export", async () => {
  const alice = await member();
  const { db } = alice;
  const bob = await member(BOB, db);
  const store =
    (alice.env.textureStore =
    bob.env.textureStore =
      privateStore());
  const [me, them] = [callsAs(alice), callsAs(bob)];
  const { zipSync } = await import("three/examples/jsm/libs/fflate.module.js");
  const grid = [2, 2, 0.5, 0.5, 0, 0.5, 0, 0.5];
  // A valid archive whose surface map has water (9) among its cells.
  const archive = zipSync({
    "terrain.json": new TextEncoder().encode(
      JSON.stringify({ size: [2, 2], height: grid, surface: grid, datum: 0 }),
    ),
    "height.f32": new Uint8Array(new Float32Array([0, 1, 2, 3]).buffer),
    "surface.u8": new Uint8Array([3, 9, 9, 4]),
  });
  const terrain = ` terrain {\n${TERRAIN_LINES}\n  surface 9 water\n }`;
  const shared = await me(SHARE_TOOL, {
    title: "Pond",
    script: `export define Pond {\n${terrain}\n}\nPond`,
    part: { name: "Pond" },
    acceptLicense: true,
    model_id: await uploadZip(me, archive),
  });
  assert.doesNotMatch(wordsOf(shared), /self-contained geometry/);
  const pond = fine(shared).structuredContent;
  const ref = String(pond?.partRef);
  assert.equal(ref, "Alice_3D/pond@1.0");
  const key = String(
    db.raw
      .prepare("SELECT asset_key FROM works WHERE id=?")
      .get(String(pond?.id))?.asset_key,
  );
  assert.match(key, /^permanent\/[a-f0-9]{32}\.zip$/);
  assert.deepEqual((await partTerrainZip(db, store, ref))?.bytes, archive);
  const inspected = fine(await them("get_part", { ref })).structuredContent;
  assert.equal(inspected?.terrain, true);
  // Imported by another member, the pinned archive comes with no model_id,
  // and the draft reopened is given the same one.
  const modelUrlOf = (result: ToolResult) =>
    (fine(result)._meta?.shape as { modelUrl?: string }).modelUrl;
  const placed = `import "${ref}" as Pond\nPond`;
  assert.equal(
    fine(await them(CHECK_TOOL, { script: placed })).isError,
    undefined,
  );
  const shown = await them(PRESENT_TOOL, { title: "Lake", script: placed });
  assert.equal(modelUrlOf(shown), pinnedUrl(pond?.id, key));
  assert.match(builtOf(shown), /surface 9 water/);
  const draft = shown.structuredContent?.draft;
  assert.ok(draft);
  assert.equal(
    modelUrlOf(await them(PRESENT_TOOL, { draft })),
    pinnedUrl(pond?.id, key),
  );
  // The scene's water is still no part of an export, with or without the
  // terrain beside it: the build refuses it before the part is looked at.
  const sea = async (inside: string) => {
    const refused = await me(SHARE_TOOL, {
      title: "Sea",
      script: `export define Sea {\n${inside}\n}\nSea`,
      part: { name: "Sea" },
      acceptLicense: true,
      ...(inside.includes("terrain")
        ? { model_id: await uploadZip(me, archive) }
        : {}),
    });
    assert.equal(refused.isError, true);
    assert.equal(refused.structuredContent?.partRef, undefined);
    return wordsOf(refused);
  };
  for (const inside of [
    `${terrain}\n water {\n  size 4 4\n }`,
    " cube\n water {\n  size 4 4\n }",
  ])
    assert.match(
      await sea(inside),
      /water \(line \d+\) use up to 16 natural effects at the root|Parts must be self-contained geometry\./,
    );
  // A scene setting that does build is refused as before, now saying what an
  // export may hold and where the rest belongs.
  const said = await sea(" cube\n camera {\n  position 0 1 5\n }");
  assert.match(said, /Parts must be self-contained geometry\./);
  assert.match(said, /one terrain \{ … \} whose ZIP is sent as model_id/);
  assert.match(said, /a water \{ … \} block/);
  assert.match(said, /outside the export/);
  assert.equal((await partsIn(alice.env, { query: "sea" })).length, 0);
});

/** A store that counts what is read of its public files. */
function countingStore(inner: TextureStore) {
  const counted = {
    reads: 0,
    store: {
      ...inner,
      shared: async (key: string) => {
        counted.reads++;
        return inner.shared(key);
      },
    } as TextureStore,
  };
  return counted;
}

it("answers get_part with the size kept in its version, reading no file", async () => {
  const alice = await member();
  const { db } = alice;
  const bob = await member(BOB, db);
  const counted = countingStore(privateStore());
  const store = (alice.env.textureStore = bob.env.textureStore = counted.store);
  const [me, them] = [callsAs(alice), callsAs(bob)];
  const [first, second] = [
    await surveyZip([0, 1, 2, 3]),
    await surveyZip([0, 10, 20, 30]),
  ];
  const kept = (ref: unknown) => {
    const [path, version] = String(ref).split("@");
    const row = db.raw
      .prepare("SELECT data FROM part_versions WHERE path=? AND version=?")
      .get(String(path), parseInt(String(version)));
    return JSON.parse(String(row?.data)) as Record<string, unknown>;
  };
  const keep = (ref: unknown, data: Record<string, unknown>) => {
    const [path, version] = String(ref).split("@");
    db.raw
      .prepare("UPDATE part_versions SET data=? WHERE path=? AND version=?")
      .run(JSON.stringify(data), String(path), parseInt(String(version)));
  };
  const without = (data: Record<string, unknown>) => {
    const { size: _size, ...rest } = data;
    return rest;
  };
  /** `get_part` as anybody asks it, and how many public files it read. */
  const inspect = async (ref: unknown) => {
    const before = counted.reads;
    const result = await them("get_part", { ref });
    return { result, reads: counted.reads - before };
  };
  const script = `export define Links {\n terrain {\n${TERRAIN_LINES}\n }\n}\nLinks`;
  // A size the caller sends is not the part's: the schema has no such field,
  // and what is kept is what this server measured.
  const claimed = [9, 9, 9];
  const links = {
    title: "Links",
    script,
    part: { name: "Links", size: claimed },
    acceptLicense: true,
  };
  const one = fine(
    await me(SHARE_TOOL, { ...links, model_id: await uploadZip(me, first) }),
  ).structuredContent;
  const ref = String(one?.partRef);
  const record = kept(ref);
  assert.equal(record.terrain, true);
  const size = record.size as number[];
  assert.equal(size.length, 3);
  assert.ok(size.every((n) => Number.isFinite(n) && n >= 0));
  assert.notDeepEqual(size, claimed);
  assert.deepEqual(
    (
      JSON.parse(
        String(
          db.raw
            .prepare("SELECT part FROM works WHERE id=?")
            .get(String(one?.id))?.part,
        ),
      ) as { size: unknown }
    ).size,
    size,
  );

  // New metadata: the answer, with no file read.
  const fast = await inspect(ref);
  assert.equal(fast.reads, 0);
  const answer = fine(fast.result).structuredContent;
  assert.deepEqual(answer?.size, size);
  assert.equal(answer?.terrain, true);
  assert.deepEqual(Object.keys(answer ?? {}), [
    "ref",
    "terrain",
    "name",
    "kind",
    "category",
    "tags",
    "author",
    "license",
    "workId",
    "usage",
    "options",
    "size",
    "preview",
  ]);
  assert.match(String(answer?.preview), UNSEEN);
  // No size where parts are found, nor a key anywhere.
  const [listed] = await partsIn(bob.env, { query: "links" });
  assert.ok(listed && !("size" in listed));
  assert.doesNotMatch(wordsOf(fast.result), /permanent\//);

  // A version from before has none: built with its archive as it was, and
  // answered the same, field for field.
  keep(ref, without(record));
  const legacy = await inspect(ref);
  assert.ok(legacy.reads > 0);
  assert.deepEqual(fine(legacy.result).structuredContent, answer);
  assert.equal(wordsOf(legacy.result), wordsOf(fast.result));
  // So is one whose size is not a size.
  for (const bad of [
    "2 3 2",
    null,
    [1, 2],
    [1, 2, 3, 4],
    [1, -2, 3],
    [1, null, 3],
    [1, "2", 3],
    { 0: 1, 1: 2, 2: 3, length: 3 },
  ]) {
    keep(ref, { ...record, size: bad });
    const again = await inspect(ref);
    assert.ok(again.reads > 0, JSON.stringify(bad));
    assert.deepEqual(fine(again.result).structuredContent, answer);
  }
  keep(ref, record);

  // Each version answers its own: an update measures another archive.
  const two = fine(
    await me(SHARE_TOOL, {
      ...links,
      update: one?.id,
      model_id: await uploadZip(me, second),
    }),
  ).structuredContent;
  assert.equal(two?.partRef, "Alice_3D/links@2.0");
  const later = await inspect(two?.partRef);
  assert.equal(later.reads, 0);
  const taller = fine(later.result).structuredContent?.size as number[];
  assert.notDeepEqual(taller, size);
  assert.deepEqual(taller, kept(two?.partRef).size);
  keep(two?.partRef, without(kept(two?.partRef)));
  assert.deepEqual(
    fine((await inspect(two?.partRef)).result).structuredContent?.size,
    taller,
  );
  const pinned = await inspect(ref);
  assert.equal(pinned.reads, 0);
  assert.deepEqual(fine(pinned.result).structuredContent, answer);

  // The archive itself is read and validated whenever it is asked for: a
  // kept size is no word for its bytes.
  const key = String(record.textureKey);
  const placed = `import "${ref}" as Course\nCourse`;
  fine(await them(CHECK_TOOL, { script: placed }));
  assert.deepEqual((await partTerrainZip(db, store, ref))?.bytes, first);
  await store.publish(key, first.slice(0, -1));
  assert.deepEqual(
    fine((await inspect(ref)).result).structuredContent?.size,
    answer?.size,
  );
  await assert.rejects(
    partTerrainZip(db, store, ref),
    /Invalid published part terrain/,
  );
  const broken = await them(CHECK_TOOL, { script: placed });
  assert.equal(broken.isError, true);
  assert.match(wordsOf(broken), /Invalid published part terrain/);
  const raw = await partsCatalog(
    new Request(
      `${ORIGIN}${PARTS_API}?ref=${encodeURIComponent(ref)}&asset=terrain`,
    ),
    { db, textureStore: store },
  );
  assert.equal(raw.status, 404);
  await store.publish(key, first);

  // Offered as the part is, with a size or without: not off its maker's
  // page, hidden, its maker blocked or its work deleted. Nothing is read.
  for (const [off, on] of [
    ["works SET listed=0", "works SET listed=1"],
    ["works SET hidden=1", "works SET hidden=0"],
    ["users SET blocked=1", "users SET blocked=0"],
  ]) {
    db.raw.exec("UPDATE " + off);
    const gone = await inspect(ref);
    assert.equal(gone.result.isError, true, off);
    assert.equal(gone.result.structuredContent, undefined);
    assert.doesNotMatch(wordsOf(gone.result), /"size"/);
    assert.equal(gone.reads, 0);
    db.raw.exec("UPDATE " + on);
    assert.equal((await inspect(ref)).reads, 0);
  }
  for (const none of [
    "Alice_3D/links",
    "Alice_3D/links@3.0",
    "Alice_3D/nine@1.0",
  ])
    assert.equal((await inspect(none)).result.isError, true);
  db.raw.prepare("DELETE FROM works WHERE id=?").run(String(one?.id));
  const deleted = await inspect(ref);
  assert.equal(deleted.result.isError, true);
  assert.equal(deleted.reads, 0);
});

it("keeps a measured size for a shape, a textured part and every shader", async () => {
  const alice = await member();
  const { env, db } = alice;
  const counted = countingStore(memoryStore());
  env.textureStore = counted.store;
  const me = callsAs(alice);
  const share = sharingAs(me);
  const textures = [
    {
      name: "texture.png",
      data: Buffer.from(
        await encodePng(new Uint8Array(32).fill(80), 4, 2, 4),
      ).toString("base64"),
    },
  ];
  const refs = [
    fine(
      await share(
        "export define Crate { cube {\n size 2 1 3\n} }\nCrate",
        "Crate",
      ),
    ),
    fine(
      await share(
        'export define Flag { cube {\n size 2 1 3\n texture "texture.png"\n} }\nFlag',
        "Flag",
        { fresh: true, textures },
      ),
    ),
    fine(
      await share(
        "export define Frost shader {\n color .8 .9 1\n}\nsphere {\n material Frost\n}",
        "Frost",
      ),
    ),
    fine(
      await share(
        `export define Borealis aurora {\n intensity .8\n}\nsky {\n aurora Borealis\n}\n${FLOOR}`,
        "Borealis",
      ),
    ),
    ...(await Promise.all(
      EFFECTS.map(async ({ name, block, usage }) =>
        fine(await share(effectScene(name, block, usage), name)),
      ),
    )),
  ].map((result) => String(result.structuredContent?.partRef));
  assert.equal(refs.length, 4 + EFFECTS.length);
  const rows = db.raw.prepare("SELECT path,data FROM part_versions").all();
  assert.equal(rows.length, refs.length);
  const stored = new Map(
    rows.map((row) => [
      String(row.path) + "@1.0",
      JSON.parse(String(row.data)) as { size?: number[]; textureKey?: string },
    ]),
  );
  assert.deepEqual(stored.get(refs[0] ?? "")?.size, [2, 1, 3]);
  assert.deepEqual(stored.get(refs[1] ?? "")?.size, [2, 1, 3]);
  assert.match(String(stored.get(refs[1] ?? "")?.textureKey), /\.png$/);
  for (const ref of refs) {
    const record = stored.get(ref);
    assert.equal(record?.size?.length, 3, ref);
    const before = counted.reads;
    const answer = fine(await me("get_part", { ref })).structuredContent;
    assert.equal(counted.reads, before, ref);
    assert.deepEqual(answer?.size, record?.size, ref);
    // Measured again as a version from before is, it is the same answer.
    db.raw
      .prepare(
        "UPDATE part_versions SET data=json_remove(data,'$.size') WHERE path||'@1.0'=?",
      )
      .run(ref);
    const legacy = fine(await me("get_part", { ref }));
    assert.deepEqual(legacy.structuredContent, answer, ref);
    // Even for older versions the pinned key supplies dimensions without a PNG read.
    assert.equal(counted.reads, before, ref);
    db.raw
      .prepare("UPDATE part_versions SET data=? WHERE path||'@1.0'=?")
      .run(JSON.stringify(record), ref);
  }
});

it("publishes grass over a mesh surface as a part", async () => {
  const alice = await member();
  const bob = await member(BOB, alice.db);
  const turf =
    "grass {\n  type rough\n  count 1\n  surface {\n   mesh { polygon {\n    point 0 0 0\n    point 4 1 0\n    point 0 0 4\n   } }\n  }\n }";
  const shared = fine(
    await callsAs(alice)(SHARE_TOOL, {
      title: "Rough",
      script: `export define Rough {\n ${turf}\n}\nRough`,
      part: { name: "Rough" },
      acceptLicense: true,
    }),
  ).structuredContent;
  const ref = String(shared?.partRef);
  assert.equal(ref, "Alice_3D/rough@1.0");
  const part = fine(await callsAs(bob)("get_part", { ref })).structuredContent;
  assert.equal(part?.kind, "shape");
  assert.equal(part?.terrain, undefined);
  assert.equal(part?.textured, undefined);
  assert.ok(part?.size);
  const placed = await callsAs(bob)(PRESENT_TOOL, {
    title: "Hole",
    script: `import "${ref}" as Rough\nRough`,
  });
  assert.match(builtOf(fine(placed)), /part define Rough \{\n grass \{/);
  assert.equal(
    (placed._meta?.shape as { modelUrl?: string }).modelUrl,
    undefined,
  );
});

it("publishes an imported shader's named variant with pinned credit and standalone defaults", async () => {
  const alice = await member();
  const { env, token, db } = alice;
  const bob = await member(BOB, db);
  const share = async (who: typeof bob, name: string, script: string) => {
    const shown = await tool(
      who.env,
      PRESENT_TOOL,
      { title: name, script },
      who.token,
    );
    assert.equal(shown.isError, undefined, wordsOf(shown));
    const result = await tool(
      who.env,
      SHARE_TOOL,
      {
        draft: shown.structuredContent?.draft,
        part: { name },
        acceptLicense: true,
      },
      who.token,
    );
    assert.equal(result.isError, undefined, wordsOf(result));
    return String(result.structuredContent?.partRef);
  };
  const surface = RIPPLE.replace("vec4 shade", "Surface shade").replace(
    "vec4(base, h)",
    "Surface(base, h, vec3(0.0), .2, .8, 1.0)",
  );
  const named = await share(
    alice,
    "NamedWater",
    `export define NamedWater ${RIPPLE.replace("params .28 .004 6 0", "params {\n wavelength .28\n amplitude .004\n period 6\n phase 0\n }")}\ncube { material NamedWater }`,
  );
  const fine = await share(
    bob,
    "NamedFine",
    `import "${named}" as Water
export define NamedFine shader {
 material Water
 params { wavelength .14 }
}
cube { material NamedFine }`,
  );
  const fetched = await tool(env, "get_part", { ref: fine });
  assert.match(String(fetched.structuredContent?.requires), /8\.64\.0/);
  assert.match(String(fetched.structuredContent?.definition), /wavelength .14/);
  const namedCheck = await tool(
    env,
    CHECK_TOOL,
    {
      script: `import "${fine}" as Water\ncube {\n material Water\n params { phase .5 }\n}`,
    },
    token,
  );
  assert.equal(namedCheck.structuredContent?.ok, true, wordsOf(namedCheck));
  const alloy = await share(
    alice,
    "Alloy",
    `export define Alloy ${surface}\nsphere { material Alloy }`,
  );
  const retrieved = await tool(env, "get_part", { ref: alloy });
  const definition = String(retrieved.structuredContent?.definition);
  assert.match(definition, /Surface shade/);
  assert.match(partNeeds(definition) ?? "", /8\.34\.0/);
  const imported = await tool(
    env,
    CHECK_TOOL,
    { script: `import "${alloy}" as Metal\ncube { material Metal }` },
    token,
  );
  assert.equal(imported.structuredContent?.ok, true, wordsOf(imported));
  const mist = surface
    .replace("shader {", "shader {\n coverageMode blend")
    .replace(".8, 1.0)", ".8, .5 + .5 * sin(p.x))");
  const holes = mist.replace("coverageMode blend", "coverageMode cutout");
  const screen = await share(
    alice,
    "Screen",
    `export define Screen ${holes}\ncube { material Screen }`,
  );
  const panel = await tool(env, "get_part", { ref: screen });
  assert.match(String(panel.structuredContent?.requires), /8\.36\.0/);
  const linked = await tool(
    env,
    CHECK_TOOL,
    { script: `import "${screen}" as ScreenMat\ncube { material ScreenMat }` },
    token,
  );
  assert.equal(linked.structuredContent?.ok, true, wordsOf(linked));
  const pile = await share(
    alice,
    "Pile",
    `export define Pile shader {
 shells 8
 thickness .02
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) { return Surface(base,0.0,vec3(0.0),.7,0.0,1.0-layer*.4); }"
}
sphere { material Pile }`,
  );
  const pileInfo = await tool(env, "get_part", { ref: pile });
  assert.match(String(pileInfo.structuredContent?.requires), /8\.37\.0/);
  const pileCheck = await tool(
    env,
    CHECK_TOOL,
    { script: `import "${pile}" as Fur\nsphere { material Fur }` },
    token,
  );
  assert.equal(pileCheck.structuredContent?.ok, true, wordsOf(pileCheck));
  const tufts = await share(
    alice,
    "Tufts",
    `export define Tufts shader {
 color .13 .36 .04
 params 60 .39 0 0
 shells 10
 thickness .05
 strands gridXZ
 maxWidth .006
 lod 2 8
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) {
  vec2 cell=fract(p.xz*params.x)-.5;
  float mask=1.0-step(params.y*(1.0-.8*layer),length(cell))*step(.001,layer);
  return Surface(base*(.5+.75*layer),0.0,vec3(0.0),.85,0.0,mask);
 }"
}
cube {
 material Tufts
 surfaceMask up
 size 1 .04 1
}`,
  );
  const tuftInfo = await tool(env, "get_part", { ref: tufts });
  assert.match(String(tuftInfo.structuredContent?.requires), /8\.40\.0/);
  assert.match(
    String(tuftInfo.structuredContent?.definition),
    /strands gridXZ/,
  );
  assert.match(String(tuftInfo.structuredContent?.usage), /surfaceMask up/);
  const tuftCheck = await tool(
    env,
    CHECK_TOOL,
    {
      script: `import "${tufts}" as Lawn
cube {
 material Lawn
 surfaceMask up
 params 32 .4 0 0
}`,
    },
    token,
  );
  assert.equal(tuftCheck.structuredContent?.ok, true, wordsOf(tuftCheck));
  const mistRef = await share(
    alice,
    "Mist",
    `export define Mist ${mist}\nsphere { material Mist }`,
  );
  const thin = await share(
    bob,
    "ThinMist",
    `import "${mistRef}" as Veil
export define ThinMist shader {
 material Veil
 params .17 .002 3 .25
}
cube { material ThinMist }`,
  );
  const variant = await tool(env, "get_part", { ref: thin });
  const saved = String(variant.structuredContent?.definition);
  assert.match(saved, /coverageMode blend/);
  assert.match(partNeeds(saved) ?? "", /8\.35\.0/);
  const restored = await tool(
    env,
    CHECK_TOOL,
    { script: `import "${thin}" as FogMat\ncube { material FogMat }` },
    token,
  );
  assert.equal(restored.structuredContent?.ok, true, wordsOf(restored));
  const parent = await share(
    alice,
    "WaterBase",
    `export define WaterBase ${RIPPLE}\ncube { material WaterBase }`,
  );
  const ref = await share(
    bob,
    "Ripples",
    `import "${parent}" as Water
export define Ripples shader {
 material Water
 params .125 .005 3 .25
}
cube { material Ripples }`,
  );
  const read = await tool(env, "get_part", { ref });
  const block = String(read.structuredContent?.definition);
  assert.ok(block.includes("// @part " + parent + " (CC BY 4.0)"), block);
  assert.ok(block.includes("params .125 .005 3 .25"));
  assert.ok(block.includes("vec4 shade"));
  assert.doesNotMatch(block, /material Water|params .28 .004/);
  const checked = await tool(
    env,
    CHECK_TOOL,
    { script: `import "${ref}" as Stream\nsphere { material Stream }` },
    token,
  );
  assert.equal(checked.structuredContent?.ok, true, wordsOf(checked));
});

async function readSharedMaps(
  url: string,
  store: NonNullable<McpEnv["textureStore"]>,
) {
  const fetched: string[] = [];
  const maps = await loadMapsBundle(url, async (input) => {
    const key = new URL(String(input)).pathname.split("/permanent/")[1];
    assert.ok(key);
    const bytes = await store.shared("permanent/" + key);
    assert.ok(bytes);
    fetched.push(key);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": key.endsWith(".png")
          ? "image/png"
          : "application/octet-stream",
      },
    });
  });
  return { maps, fetched };
}

it("publishes a bundled M3D1 façade, its atlas and LOD, then links a pinned copy", async () => {
  const { encodeGeometry, geometryLiteral } =
    await import("@gui-chat-plugin/shapescript");
  const data = geometryLiteral(
    encodeGeometry(
      [
        [0, 0, 0, 0, 0],
        [2, 0, 0, 1, 0],
        [0, 3, 0, 0, 1],
      ],
      [[0, 1, 2]],
    ),
  );
  const script = `export define Facade {
 lod {
  near 50 {
   mesh {
    texture "texture.png"
    geometry "${data}"
   }
  }
  medium 100 { cube { size 2 3 .05 } }
  far {}
 }
}
Facade`;
  const user = await member();
  user.env.textureStore = memoryStore();
  const me = callsAs(user);
  const textures = [
    {
      name: "texture.png",
      data: Buffer.from(
        await encodePng(new Uint8Array(32).fill(255), 4, 2, 4),
      ).toString("base64"),
    },
  ];
  const result = fine(await sharingAs(me)(script, "Facade", { textures }));
  const ref = result.structuredContent?.partRef;
  assert.equal(ref, "Alice_3D/facade@1.0");
  const part = fine(await me("get_part", { ref }));
  assert.equal(part.structuredContent?.kind, "shape");
  const response = await partsCatalog(
    new Request(
      `${ORIGIN}${PARTS_API}?asset=source&ref=${encodeURIComponent(ref)}`,
    ),
    user.env,
  );
  assert.ok(
    ((await response.json()) as { block: string }).block.includes(data),
  );
  const shown = fine(
    await me(PRESENT_TOOL, {
      title: "Street",
      script: `import "${ref}" as Wall\nWall`,
    }),
  );
  assert.equal(shown.structuredContent?.streamedParts, 1);
  assert.ok(!JSON.stringify(shown).includes(data));
  const { stream } = shown._meta?.shape as {
    stream: import("../src/parts").StreamPlan;
  };
  const near = stream.tiles[0]?.levels[0];
  assert.ok(near);
  assert.equal(near.textureLink?.width, 4);
  const selected = await partsCatalog(
    new Request(new URL(near.script, stream.origin)),
    user.env,
  );
  assert.ok((await selected.text()).includes(data));
  const replay = fine(
    await me(PRESENT_TOOL, { draft: shown.structuredContent?.draft }),
  );
  assert.equal(replay.structuredContent?.streamedParts, 1);

  const slab = `export define Slab {
 mesh {
  texture "texture.png"
  geometry "${data}"
 }
}
Slab`;
  const fixed = fine(await sharingAs(me)(slab, "Slab", { textures }))
    .structuredContent?.partRef;
  const mixed = fine(
    await me(PRESENT_TOOL, {
      title: "Mixed",
      script: `import "${fixed}" as Ground
import "${ref}" as Wall
Ground
Wall`,
    }),
  );
  assert.equal(mixed.structuredContent?.streamedParts, 2);
  const floor = (
    mixed._meta?.shape as { stream: import("../src/parts").StreamPlan }
  ).stream.tiles[0];
  assert.deepEqual(floor?.bounds, [0, 0, 0, 2, 3, 0]);
  assert.equal(floor?.levels.length, 1);
  const floorResponse = await partsCatalog(
    new Request(new URL(floor?.levels[0]?.script ?? "", ORIGIN)),
    user.env,
  );
  assert.ok((await floorResponse.text()).includes(data));

  // Simulate a city with 127 distinct pins, in reverse database order.
  const copy = user.db.raw.prepare(
    "INSERT INTO part_versions SELECT path,?,work_id,json_set(data,'$.version',?) FROM part_versions WHERE version=1 AND path='Alice_3D/facade'",
  );
  for (let i = 2; i <= 127; i++) copy.run(i, i);
  const pins = Array.from({ length: 127 }, (_, i) => 127 - i);
  const city = [
    ...pins.map((i) => 'import "alice_3d/facade@' + i + '.0" as Wall' + i),
    ...pins.map((i) => "Wall" + i),
  ].join("\n");
  const district = fine(
    await me(PRESENT_TOOL, { title: "City", script: city }),
  );
  assert.equal(district.structuredContent?.streamedParts, 127);
  const draft = String(district.structuredContent?.draft);
  const row = user.db.raw
    .prepare("SELECT script,source FROM drafts WHERE id=?")
    .get(draft);
  assert.equal(row?.script, city);
  assert.equal(row?.source, city);
  const { draftPartMaps } = await import("../src/parts");
  const browser = await draftPartMaps(user.db, ORIGIN, city, city);
  assert.ok(browser && "stream" in browser);
  assert.deepEqual(
    browser.stream.tiles.map((t) => t.id),
    pins.map((i) => "alice_3d/facade@" + i + ".0"),
  );
  assert.equal(
    fine(await me(PRESENT_TOOL, { draft })).structuredContent?.streamedParts,
    127,
  );
  user.db.raw.prepare("UPDATE works SET listed=0").run();
  assert.equal((await me(PRESENT_TOOL, { draft })).isError, true);
  await assert.rejects(
    draftPartMaps(user.db, ORIGIN, city, city),
    /No available part/,
  );
});

it("streams 163 pins with shared local meshes without loading their combined maps", async () => {
  const user = await member();
  const counted = countingStore(memoryStore());
  user.env.textureStore = counted.store;
  const me = callsAs(user);
  const names = ["high.png", "low.png"];
  const textures = await Promise.all(
    names.map(async (name) => ({
      name,
      surface: true,
      data: Buffer.from(
        await encodePng(new Uint8Array(512 * 512 * 4).fill(255), 512, 512, 4),
      ).toString("base64"),
    })),
  );
  const mesh = `mesh {
 vertices {
 0 0 0 0 0
 1 0 0 1 0
 0 2 0 0 1
 }
 faces {
 0 1 2
 }
}`;
  const script = `export define Towers {
 // } shared declarations {
 define BodyA { ${mesh} }
 define BodyB { ${mesh} }
 lod {
 near 50 {
 texture "high.png"
 BodyA
 BodyB
 }
 far {
 texture "low.png"
 BodyA
 BodyB
 }
 }
}
Towers`;
  fine(await sharingAs(me)(script, "Towers", { textures }));
  // Distinct keys ensure 163 × 2 MiB exceeds the eager decode budget,
  // even though all fixtures reuse the same geometry and map dimensions.
  const copy = user.db.raw.prepare(
    "INSERT INTO part_versions SELECT path,?,work_id,json_set(data,'$.version',?,'$.textureKey',printf('permanent/%032x.maps',?)) FROM part_versions WHERE version=1 AND path='Alice_3D/towers'",
  );
  for (let i = 2; i <= 163; i++) copy.run(i, i, i);
  const pins = Array.from({ length: 163 }, (_, i) => i + 1);
  const city = [
    ...pins.map((i) => 'import "alice_3d/towers@' + i + '.0" as T' + i),
    ...pins.map((i) => "T" + i),
  ].join("\n");
  const shown = fine(
    await me(PRESENT_TOOL, { title: "District", script: city }),
  );
  assert.equal(shown.structuredContent?.streamedParts, 163);
  const { stream } = shown._meta?.shape as {
    stream: import("../src/parts").StreamPlan;
  };
  const tile = stream.tiles[0];
  assert.ok(tile);
  assert.equal(tile.levels.length, 2);
  assert.deepEqual(tile.bounds, [0, 0, 0, 1, 2, 0]);
  for (const [i, level] of tile.levels.entries()) {
    assert.deepEqual(Object.keys(level.textureLinks ?? {}), [names[i]]);
    const response = await partsCatalog(
      new Request(new URL(level.script, stream.origin)),
      user.env,
    );
    const source = await response.text();
    assert.ok(
      source.includes("define BodyA") && source.includes("define BodyB"),
    );
    assert.deepEqual(
      names.filter((name) => source.includes(name)),
      [names[i]],
    );
  }
  assert.equal(
    fine(await me(PRESENT_TOOL, { draft: shown.structuredContent?.draft }))
      .structuredContent?.streamedParts,
    163,
  );
  // A streamed scene stores only its pins. Re-resolve the same plan for
  // the immediate response, anonymous page and subsequent MCP opens.
  const draft = shown.structuredContent?.draft;
  const direct = { title: "District", script: city, acceptLicense: true };
  const shared = fine(await me(SHARE_TOOL, direct));
  const id = String(shared.structuredContent?.id);
  const update = { draft, update: id, acceptLicense: true };
  const updated = fine(await me(SHARE_TOOL, update));
  assert.equal(updated.structuredContent?.id, id);
  assert.equal(updated.structuredContent?.updated, true);
  const row = user.db.raw
    .prepare("SELECT script, source, asset_key FROM works WHERE id=?")
    .get(id);
  assert.equal(row?.script, city);
  assert.equal(row?.source, city);
  assert.equal(row?.asset_key, null);
  const reopened = fine(await tool(user.env, SHOW_TOOL, { shape: id }));
  for (const shape of [
    shared._meta?.shape,
    updated._meta?.shape,
    reopened._meta?.shape,
    await pageOf(user.env, shared),
  ]) {
    const view = shape as {
      source: string;
      script: string;
      stream: typeof stream;
    };
    assert.equal(view.source, city);
    assert.equal(view.script, stream.script);
    assert.deepEqual(view.stream, stream);
  }
  // Withdrawing the imported model must also disable previously saved links.
  user.db.raw.prepare("UPDATE works SET listed=0 WHERE part IS NOT NULL").run();
  assert.equal((await me(SHARE_TOOL, update)).isError, true);
  assert.equal(
    (await me(SHARE_TOOL, { ...direct, fresh: true })).isError,
    true,
  );
  assert.equal((await tool(user.env, SHOW_TOOL, { shape: id })).isError, true);
  assert.equal((await at(user.env, `/Alice_3D/${id}`)).status, 404);
  assert.equal(counted.reads, 0);
});

it("pins separate LOD images and priority through updates, imports and draft replay", async () => {
  const user = await member();
  const store = memoryStore();
  user.env.textureStore = store;
  const me = callsAs(user);
  const names = ["near.png", "mid.png", "far.png"];
  const textures = await Promise.all(
    names.map(async (name, i) => ({
      name,
      surface: true,
      data: Buffer.from(
        await encodePng(new Uint8Array((4 - i) * 8).fill(255 - i), 4 - i, 2, 4),
      ).toString("base64"),
    })),
  );
  const script = `export define District {
 lod {
  near 12 { cube { texture "near.png" } }
  medium 40 { cube { texture "mid.png" } }
  far { cube { texture "far.png" } }
 }
}
District`;
  const publish = (priority: number, extra: object = {}) =>
    sharingAs(me)(script, "District", {
      textures,
      part: { name: "District", priority },
      ...extra,
    });
  for (const priority of [-1, 101, 1.2])
    assert.equal((await publish(priority)).isError, true);
  assert.equal(
    (await publish(80, { textures: textures.slice(1) })).isError,
    true,
  );
  assert.equal(
    (
      await publish(80, {
        textures: [...textures, { ...textures[0], name: "unused.png" }],
      })
    ).isError,
    true,
  );
  const one = fine(await publish(80)).structuredContent;
  assert.ok(one?.id);
  const ref = String(one?.partRef);
  assert.equal(ref, "Alice_3D/district@1.0");
  const info = fine(await me("get_part", { ref })).structuredContent;
  assert.equal(info?.priority, 80);
  assert.deepEqual(info?.textureNames, names);
  const present = (ref: string) =>
    me(PRESENT_TOOL, { title: "Street", script: `import "${ref}" as D\nD` });
  const shown = fine(await present(ref));
  const streamed = (r: ToolResult) =>
    (r._meta?.shape as { stream: import("../src/parts").StreamPlan }).stream
      .tiles[0];
  const t = streamed(shown);
  assert.equal(t?.priority, 80);
  assert.deepEqual(
    t?.levels.map((l) => Object.keys(l.textureLinks ?? {})),
    names.map((n) => [n]),
  );
  assert.deepEqual(
    t?.levels.map((l, i) => l.textureLinks?.[names[i] ?? ""]?.width),
    [4, 3, 2],
  );
  const partResponse = await partsCatalog(
    new Request(ORIGIN + PARTS_API + "?ref=" + ref),
    user.env,
  );
  const response = (await partResponse.json()) as {
    textureLinks: Record<string, MapAsset>;
  };
  assert.deepEqual(Object.keys(response.textureLinks), names);
  const two = fine(
    await publish(10, { update: one?.id, textures: [...textures].reverse() }),
  ).structuredContent;
  assert.equal(two?.id, one?.id);
  assert.equal(two?.partRef, "Alice_3D/district@2.0");
  const t2 = streamed(fine(await present(String(two?.partRef))));
  assert.equal(t2?.priority, 10);
  assert.notEqual(
    t?.levels[0]?.textureLinks?.["near.png"]?.url,
    t2?.levels[0]?.textureLinks?.["near.png"]?.url,
  );
  assert.deepEqual(
    streamed(
      fine(await me(PRESENT_TOOL, { draft: shown.structuredContent?.draft })),
    ),
    t,
  );
  // Run the View loader against the local catalog, including the old pinned
  // generation after update. A far camera must never request near/mid PNGs.
  const { streamParts } = await import("../src/view/stream");
  const { Group, PerspectiveCamera } = await import("three");
  const requested: string[] = [];
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === PARTS_API)
      return partsCatalog(new Request(url), user.env);
    requested.push(url.pathname);
    const key = url.pathname.slice(url.pathname.indexOf("permanent/"));
    const bytes = await store.shared(key);
    assert.ok(bytes);
    return new Response(new Uint8Array(bytes), {
      headers: { "content-type": "image/png" },
    });
  };
  const plan = (
    shown._meta?.shape as { stream: import("../src/parts").StreamPlan }
  ).stream;
  const errors: string[] = [];
  const viewer = streamParts(
    { plan, status: () => {}, error: (s) => errors.push(s) },
    () => {},
    new Group(),
  );
  try {
    const camera = new PerspectiveCamera(60, 1, 0.1, 200);
    for (const [index, z] of [90, 25, 4].entries()) {
      camera.position.z = z;
      camera.updateMatrixWorld();
      viewer.update(camera);
      await viewer.waitForVisible();
      assert.deepEqual(errors, []);
      const expected =
        plan.tiles[0]?.levels[2 - index]?.textureLinks?.[
          names[2 - index] ?? ""
        ];
      assert.ok(expected);
      assert.equal(requested.length, index + 1);
      assert.equal(requested[index], expected.url);
    }
    assert.equal(requested.length, 3);
  } finally {
    globalThis.fetch = fetchBefore;
    viewer.dispose();
  }
  const combined = fine(
    await me(PRESENT_TOOL, {
      title: "Combined",
      script: `import "${ref}" as D
import "${two?.partRef}" as E
group {
 D
 E
}`,
    }),
  );
  const maps = (combined._meta?.shape as { partMaps: Record<string, string> })
    .partMaps;
  assert.equal(new Set(Object.values(maps)).size, 6);
});

it("publishes separate base and displacement materials, validates kind and pins both for another user", async () => {
  const { env, db, token } = await member();
  env.textureStore = memoryStore();
  const bob = await member(BOB, db);
  bob.env.textureStore = env.textureStore;
  const publish = async (
    name: string,
    body: string,
    extra: Record<string, unknown> = {},
  ) => {
    const result = await tool(
      env,
      SHARE_TOOL,
      {
        title: name,
        script: `export define ${name} material {
 ${body}
}
sphere { material ${name} }`,
        part: { name, kind: "material" },
        acceptLicense: true,
        ...extra,
      },
      token,
    );
    assert.equal(result.isError, undefined, wordsOf(result));
    return String(result.structuredContent?.partRef);
  };
  const bad = await tool(
    env,
    SHARE_TOOL,
    {
      title: "Plain",
      script: "export define Plain { sphere }\nPlain",
      part: { name: "Plain", kind: "material" },
      acceptLicense: true,
    },
    token,
  );
  assert.equal(bad.isError, true);
  assert.match(wordsOf(bad), /part.kind/);
  const stone = await publish(
    "WetStone",
    'roughness .19\n texture "texture.png"',
    {
      textures: [
        {
          name: "texture.png",
          data: Buffer.from(
            await encodePng(new Uint8Array(24).fill(75), 4, 2),
          ).toString("base64"),
        },
      ],
    },
  );
  const shell = await publish(
    "Shell",
    "displacement .01\n coverageMode mask\n" +
      'glsl "Surface shade(vec3 p,vec3 n,vec3 base,vec4 params,float time){return Surface(vec3(.7),.003,vec3(0.0),.73,0.0,smoothstep(.1,.2,p.x));}"',
  );
  assert.equal(shell, "Alice_3D/shell@1.0");
  assert.deepEqual(
    (await partsIn(env, { kind: "material" })).map((p) => p.ref).sort(),
    [shell, stone],
  );
  const one = await tool(bob.env, "get_part", { ref: shell });
  assert.equal(one.structuredContent?.kind, "material");
  assert.equal(one.structuredContent?.shader, "material");
  assert.match(String(one.structuredContent?.definition), /displacement \.01/);
  assert.match(String(one.structuredContent?.requires), /8\.47\.0/);
  const script = `import "${stone}" as Rock
import "${shell}" as Crust
sphere {
 material Rock
 overlay Crust
}`;
  const placed = await tool(
    bob.env,
    PRESENT_TOOL,
    { title: "Coast", script },
    bob.token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
});

it("publishes a material scatter and imports its fixed version with density and wind overrides", async () => {
  const { env, db, token } = await member();
  const bob = await member(BOB, db);
  const script = `export define Grove material {
 color .2 .3 .1
 params .1 1 .2 42
 scatter {
  density params.x
  seed params.w
  minSpacing params.y
  size 1 - params.z 1 + params.z
  turn 1
  cone {
   position 0 1 0
   size 1 2 1
  }
 }
}
cube {
 size 10 .02 10
 material Grove
}`;
  const published = await tool(
    env,
    SHARE_TOOL,
    {
      title: "Grove",
      script,
      part: { name: "Grove", kind: "material" },
      acceptLicense: true,
    },
    token,
  );
  assert.equal(published.isError, undefined, wordsOf(published));
  const ref = "Alice_3D/grove@1.0";
  assert.equal(published.structuredContent?.partRef, ref);
  const part = (await tool(bob.env, "get_part", { ref })).structuredContent;
  assert.equal(part?.kind, "material");
  assert.match(String(part?.definition), /density params\.x/);
  assert.match(String(part?.definition), /params \.1 1 \.2 42/);
  assert.match(String(part?.requires), /8\.48\.0/);
  assert.match(String(part?.usage), /cube \{/);
  const imported = `import "${ref}" as Forest
cube {
 size 10 .02 10
 material Forest
 params .2 0 .2 43
 wind {
  direction 1 0 .3
  amplitude .6
  period 8
  wavelength 15
  stiffness 2.5
 }
}`;
  const placed = await tool(
    bob.env,
    PRESENT_TOOL,
    { title: "Dense", script: imported },
    bob.token,
  );
  assert.equal(placed.isError, undefined, wordsOf(placed));
  // Rebuild from the exact catalog response, with no minimum spacing so
  // the top face yields twenty instances plus the support itself.
  const source = linkParts(
    imported,
    new Map([[ref, String(part?.definition)]]),
  );
  const model = astToThreeJS(parseShapeScript(source));
  try {
    assert.equal(animationOf(model)?.duration, 8);
    assert.doesNotMatch(String(part?.definition), /wind/);
    let meshes = 0;
    model.traverse((o) => {
      if (o.type === "Mesh") meshes++;
    });
    assert.equal(meshes, 21);
  } finally {
    disposeObject3D(model);
  }
});

it("publishes a vertex material and preserves its bounded deformation across a pinned import", async () => {
  const { env, db, token } = await member();
  const bob = await member(BOB, db);
  const script = `export define Ripple material {
 color .1 .4 .8
 vertex {
  glsl "vec3 deform(vec3 p, vec3 root, vec3 n, vec4 params, float time, float seed) {
   return n * (params.x * sin(time + p.y));
  }"
  maxOffset .2
  duration 7
  params .1 0 0 0
 }
}
sphere { material Ripple }`;
  const published = fine(
    await tool(
      env,
      SHARE_TOOL,
      {
        title: "Ripple",
        script,
        part: { name: "Ripple", kind: "material" },
        acceptLicense: true,
      },
      token,
    ),
  );
  const ref = "Alice_3D/ripple@1.0";
  assert.equal(published.structuredContent?.partRef, ref);
  const part = fine(await tool(bob.env, "get_part", { ref })).structuredContent;
  assert.equal(part?.kind, "material");
  assert.match(String(part?.requires), /8\.49\.0/);
  const definition = String(part?.definition);
  assert.match(definition, /vec3 deform\(/);
  assert.match(definition, /maxOffset \.2/);
  assert.match(definition, /params \.1 0 0 0/);
  const imported = `import "${ref}" as Lake
sphere { material Lake }`;
  fine(
    await tool(
      bob.env,
      PRESENT_TOOL,
      { title: "Waves", script: imported },
      bob.token,
    ),
  );
  const model = astToThreeJS(
    parseShapeScript(linkParts(imported, new Map([[ref, definition]]))),
  );
  try {
    assert.equal(animationOf(model)?.duration, 7);
  } finally {
    disposeObject3D(model);
  }
});

it("pins stock and response materials and keeps per-shape events local to the imported scene", async () => {
  const alice = await member();
  const publish = callsAs(alice);
  const use = callsAs(await member(BOB, alice.db));
  const wood = `material {
 stock .1 .2 .3 11
 displacement .01
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, vec4 stock) {
  float r = sin(length(p.xy+stock.xy)+stock.w);
  return Surface(base,.01*r,vec3(.0),.8,.0,1.0);
 }"
}`;
  const soil = `material {
 response .05 .6 .2 4
 displacement .06
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
  return Surface(base,.0,vec3(.0),.75,.0,1.0);
 }"
}`;
  const events = `imprints {
  stamp .5 0 0 .2 1
  wet 1 .1 .1 .2 .8
 }`;
  for (const [name, block, override] of [
    ["Timber", wood, "stock 0 1 0 42"],
    ["Soil", soil, events],
  ] as const) {
    const result = fine(
      await publish(SHARE_TOOL, {
        title: name,
        script: `export define ${name} ${block}\ncube { material ${name} }`,
        part: { name, kind: "material" },
        acceptLicense: true,
      }),
    );
    const ref = "Alice_3D/" + name.toLowerCase() + "@1.0";
    assert.equal(result.structuredContent?.partRef, ref);
    const info = fine(await use("get_part", { ref })).structuredContent;
    assert.equal(info?.definition, block);
    assert.match(String(info?.requires), /8\.54\.0/);
    const scene = `import "${ref}" as Imported\ncube {\n material Imported\n ${override}\n}`;
    const placed = fine(
      await use(PRESENT_TOOL, { title: name, script: scene }),
    );
    const fromSource = linkParts(scene, new Map([[ref, block]]));
    assert.deepEqual(drawn(builtOf(placed)), drawn(fromSource));
    const model = astToThreeJS(parseShapeScript(fromSource), {
      drawTextures: "mapped",
    });
    try {
      if (name === "Soil") assert.equal(animationOf(model)?.duration, 5);
      const mesh = model.getObjectByProperty("isMesh", true);
      assert.ok(mesh && "material" in mesh && "geometry" in mesh);
      const material = mesh.material as { userData: Record<string, unknown> };
      if (name === "Timber")
        assert.deepEqual(material.userData.glslStock, [0, 1, 0, 42]);
      const geometry = mesh.geometry as {
        attributes: { position: { count: number } };
      };
      assert.ok(
        geometry.attributes.position.count <= 36,
        "server analysis must not subdivide the cube",
      );
    } finally {
      disposeObject3D(model);
    }
  }
  assert.match(
    partNeeds(wood.replace(" stock .1 .2 .3 11", "")) ?? "",
    /8\.54\.0/,
  );
  assert.match(partNeeds(`cube { ${events} }`) ?? "", /8\.54\.0/);
});

for (const [label, mode, style, replacement] of [
  ["Lagoon", "waves", "ink", "neon"],
  ["Dunes", "tracks", "sand", "grass"],
] as const) {
  it(
    "shares a pinned simulated surface and binds local contacts: " + label,
    async () => {
      const alice = await member(),
        me = callsAs(alice);
      const block = `surface {
 simulation ${mode}
 style ${style}
 size 3 3
 duration 2
 stamp .3 0 0 .2 1
}`;
      const made = fine(
        await sharingAs(me)(effectScene(label, block, "{}"), label),
      );
      const ref = made.structuredContent?.partRef;
      const got = fine(await me("get_part", { ref }));
      assert.match(partNeeds(block) ?? "", /8\.56\.0/);
      assert.equal(got.structuredContent?.shader, "surface");
      const script = `import "${ref}" as Field
surface Field {
 style ${replacement}
 interact "slider"
}
animate {
 name "slider"
 key 0 position -1 0 0
 key 2 position 1 0 0
 sphere { size .3 }
}`;
      fine(await me(PRESENT_TOOL, { title: "Contact", script }));
      fine(await me(CHECK_TOOL, { script }));
    },
  );
}

it("reports the contact field engine requirement inside model parts", () => {
  for (const kind of ["terrain", "grass", "snowfield", "surface"]) {
    assert.match(
      partNeeds(`{\n ${kind} {\n simulation tracks\n }\n}`) ?? "",
      /8\.56\.0/,
    );
  }
  assert.equal(partNeeds("{ grass { type green } }"), undefined);
});

it("shares and imports a pinned impostor prototype without a server bake", async () => {
  const me = callsAs(await member());
  const script = `export define PineStand {
 impostor {
  pixels 85
  resolution 64
  views 5
  tree {
   type pine
   height 4
   seed 33
  }
 }
}
PineStand {}`;
  const made = fine(await sharingAs(me)(script, "PineStand"));
  const ref = made.structuredContent?.partRef;
  assert.ok(ref);
  const got = fine(await me("get_part", { ref }));
  assert.match(JSON.stringify(got.structuredContent), /impostor/i);
  assert.match(partNeeds(script) ?? "", /8\.57\.0/);
  fine(await me(CHECK_TOOL, { script: `import "${ref}" as Plant\nPlant {}` }));
});

it("retains a client-baked atlas across public sharing and pinned imports", async () => {
  const user = await member();
  const me = callsAs(user);
  const plain = `export define SmallPine {
 impostor {
  pixels 85
  resolution 24
  views 3
  tree {
   type pine
   seed 7
  }
 }
}
SmallPine {}`;
  const atlas = deflateRawSync(
    bakeImpostorBundle(astToThreeJS(parseShapeScript(plain))),
  ).toString("base64");
  const source = plain.replace(
    "impostor {",
    'impostor {\n atlas "' + atlas + '"',
  );
  const made = fine(await sharingAs(me)(source, "SmallPine"));
  const ref = made.structuredContent?.partRef;
  assert.ok(ref);
  const got = fine(await me("get_part", { ref }));
  assert.ok(!JSON.stringify(got.structuredContent).includes(atlas));
  assert.equal(typeof ref, "string");
  const response = await partsCatalog(
    new Request(
      ORIGIN +
        PARTS_API +
        "?asset=source&ref=" +
        encodeURIComponent(String(ref)),
    ),
    user.env,
  );
  const { block } = (await response.json()) as { block: string };
  assert.ok(block.includes(atlas));
  const linked = linkParts(
    `import "${ref}" as Grove\nGrove {}`,
    new Map([[String(ref), block]]),
  );
  const tree = astToThreeJS(parseShapeScript(linked));
  try {
    assert.equal(
      deflateRawSync(bakeImpostorBundle(tree)).toString("base64"),
      atlas,
    );
  } finally {
    disposeObject3D(tree);
  }
  assert.match(partNeeds(source) ?? "", /8\.85\.0/);
  fine(await me(CHECK_TOOL, { script: `import "${ref}" as Grove\nGrove {}` }));
});

it("keeps a private baked take out of MCP text and reopens its public copy", async () => {
  const { env, token } = await member();
  const model_id = "7".repeat(32);
  const url = ORIGIN + "/api/textures/" + model_id + "?token=" + "3".repeat(32);
  const script =
    "physics {\n duration 1\n ball {\n radius .2\n position 0 2 0\n }\n}";
  const scene = {
    duration: 1,
    gravity: [0, -9.8, 0],
    boxes: [],
    balls: [
      {
        position: [0, 2, 0],
        quaternion: [0, 0, 0, 1],
        velocity: [0, 0, 0],
        angularVelocity: [0, 0, 0],
        radius: 0.2,
        restitution: 0.5,
        friction: 0.5,
      },
    ],
  };
  const take = {
    version: 1,
    scene,
    fps: 1,
    paths: [
      {
        times: [0, 1],
        positions: [0, 2, 0, 1, 3, 0],
        quaternions: [0, 0, 0, 1, 0, 0, 0, 1],
      },
    ],
  };
  const bytes = new TextEncoder().encode(JSON.stringify(take));
  let owner = "";
  env.textureStore = {
    ...memoryStore(),
    async save(user, data, kind) {
      assert.equal(kind, "physics");
      assert.deepEqual(data, bytes);
      owner = user;
      return model_id;
    },
    async read(user, id) {
      return user === owner && id === model_id ? { url, png: bytes } : null;
    },
  };
  const upload = (value: unknown) =>
    tool(
      env,
      "upload_model",
      { base64: Buffer.from(JSON.stringify(value)).toString("base64") },
      token,
    );
  assert.ok((await upload({ ...take, paths: [] })).isError);
  const uploaded = await upload(take);
  assert.equal(
    uploaded.structuredContent?.model_id,
    model_id,
    wordsOf(uploaded),
  );
  const args = { title: "Flight", script, model_id };
  const stale = await tool(
    env,
    PRESENT_TOOL,
    { ...args, script: script.replace(".2", ".4") },
    token,
  );
  assert.ok(stale.isError);
  assert.match(wordsOf(stale), /scene does not match/);
  const shown = await tool(env, PRESENT_TOOL, args, token);
  assert.equal(shown.isError, undefined, wordsOf(shown));
  assert.equal((shown._meta?.shape as { modelUrl: string }).modelUrl, url);
  assert.doesNotMatch(JSON.stringify(shown), /quaternions/);
  const shared = await tool(
    env,
    SHARE_TOOL,
    { draft: shown.structuredContent?.draft, model_id, acceptLicense: true },
    token,
  );
  assert.equal(shared.isError, undefined, wordsOf(shared));
  owner = "";
  const opened = await tool(env, SHOW_TOOL, {
    shape: shared.structuredContent?.id,
  });
  assert.equal(opened.isError, undefined, wordsOf(opened));
  const publicUrl = (opened._meta?.shape as { modelUrl: string }).modelUrl;
  assert.match(publicUrl, /permanent\/[a-f0-9]{32}\.physics$/);
  assert.deepEqual(
    await env.textureStore.shared(
      publicUrl.slice(publicUrl.indexOf("permanent/")),
    ),
    bytes,
  );
});

for (const [kind, name, block, call] of [
  [
    "scatter",
    "Grove",
    "scatter { count 8\n seed 42\n spacing .1 }",
    "scatter { pattern Grove\n surface { cube {} }\n sphere { size .05 } }",
  ],
  [
    "motion",
    "Rise",
    "motion { key 0 position 0 0 0\n key 1 position 0 1 0 }",
    "animate { motion Rise\n cube {} }",
  ],
  [
    "sound",
    "Tap",
    String.raw`sound { score "{\"format\":\"jinglescript/1\",\"tempo\":60,\"length\":{\"seconds\":0.25},\"master\":{\"reverb\":\"none\"},\"instruments\":{\"tap\":{\"kind\":\"sfx\",\"blocks\":[{\"noise\":\"pink\",\"decay\":0.1}]}},\"tracks\":[{\"instrument\":\"tap\",\"notes\":[{\"at\":0}]}]}" }`,
    "sound Tap { time 0 }\ncube {}",
  ],
  [
    "behavior",
    "Flock",
    "behavior { cohesion .9\n alignment 1.3 }",
    "define Dart { cube { size .05 } }\nswarm Flight { model Dart\n behavior Flock }",
  ],
] as const) {
  it(`publishes and links an independent ${kind} rule with a pinned usage example`, async () => {
    const { env, db, token } = await member();
    const bob = await member(BOB, db);
    const script = `export define ${name} ${block}\n${call}`;
    const args = { title: name, script, acceptLicense: true };
    const bad = await tool(
      env,
      SHARE_TOOL,
      { ...args, part: { name, kind: "shape" } },
      token,
    );
    assert.equal(bad.isError, true);
    assert.match(wordsOf(bad), /part.kind/);
    const shared = await tool(
      env,
      SHARE_TOOL,
      { ...args, part: { name, kind } },
      token,
    );
    assert.equal(shared.isError, undefined, wordsOf(shared));
    const ref = shared.structuredContent?.partRef;
    assert.equal(ref, `Alice_3D/${name.toLowerCase()}@1.0`);
    const rows = await partsIn(env, { kind, query: kind });
    assert.deepEqual(
      rows.map((r) => [r.ref, r.kind]),
      [[ref, kind]],
    );
    assert.deepEqual(await partsIn(env, { kind: "shape" }), []);
    const get = await tool(bob.env, "get_part", { ref });
    assert.equal(get.isError, undefined, wordsOf(get));
    assert.equal(get.structuredContent?.kind, kind);
    assert.equal(get.structuredContent?.definition, block);
    assert.match(
      String(get.structuredContent?.requires),
      kind === "sound" ? /8\.106\.0/ : /8\.89\.0/,
    );
    const usage = String(get.structuredContent?.usage);
    assert.equal(rows[0]?.usage, usage);
    assert.ok(usage.startsWith(`import "${ref}" as ${name}\n`));
    const response = await partsCatalog(
      new Request(
        ORIGIN +
          PARTS_API +
          "?asset=source&ref=" +
          encodeURIComponent(String(ref)),
      ),
      bob.env,
    );
    assert.deepEqual(await response.json(), { block, kind });
    // Updating without an explicit kind must infer the same rule type,
    // while imports of the first release still resolve to the original block.
    const revised = block
      .replace("seed 42", "seed 29")
      .replace("key 1 position", "key 2 position")
      .replace("cohesion .9", "cohesion .4")
      .replace("0.25", "0.35");
    assert.notEqual(revised, block);
    const updated = await tool(
      env,
      SHARE_TOOL,
      {
        ...args,
        script: script.replace(block, revised),
        update: shared.structuredContent?.id,
        part: { name },
      },
      token,
    );
    assert.equal(updated.isError, undefined, wordsOf(updated));
    const current = updated.structuredContent?.partRef;
    assert.equal(current, `Alice_3D/${name.toLowerCase()}@2.0`);
    assert.deepEqual(
      (await partsIn(env, { kind })).map((r) => r.ref),
      [current],
    );
    assert.equal(
      (await tool(bob.env, "get_part", { ref: current })).structuredContent
        ?.definition,
      revised,
    );
    const consumer = usage.replaceAll(name, "DemoRule");
    const shown = await tool(
      bob.env,
      PRESENT_TOOL,
      { title: "Pinned", script: consumer },
      bob.token,
    );
    assert.equal(shown.isError, undefined, wordsOf(shown));
    const linked = (shown._meta?.shape as { script: string }).script;
    assert.ok(linked.includes("part define DemoRule " + block));
    disposeObject3D(astToThreeJS(parseShapeScript(linked)));
  });
}
