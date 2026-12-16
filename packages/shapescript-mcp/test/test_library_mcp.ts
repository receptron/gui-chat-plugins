// Shared avatars over MCP: finding them, building with a pinned ref, and what
// may be published.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ANI_BASE,
  ANI_COMMIT,
  ANI_FILES,
  AVATAR_VERSIONS_TOOL,
  CHECK_TOOL,
  GUIDE_TOOL,
  PRESENT_TOOL,
  SEARCH_AVATARS_TOOL,
  SHARE_TOOL,
  VIEW_URI,
  isAvatarRef,
  serve,
  shapeKind,
  type McpEnv,
  type ToolResult,
} from "../src/index";
import { ANI_ORIGIN } from "../src/ani";
import { challengeOf, site, type Site } from "@gui-chat-plugin/mcp-site";
import { database, fakeX } from "../scripts/sqlite";

const ID = "0123456789abcdef";
const SHA = "a".repeat(64);
const REF = `avatars/${ID}/1.2.3/${SHA}.vrm`;
const SCRIPT = `vrm "${REF}" {\n    motion "Walk.vrma"\n}`;
const ITEMS = {
  items: [
    {
      id: ID,
      owner: "alice",
      name: "Robo",
      version: "1.2.3",
      license: "CC-BY-4.0",
      ref: REF,
      bytes: 10,
      sha256: SHA,
    },
  ],
};
const base: McpEnv = { view: async () => "<title>view</title>" };
const ORIGIN = "https://shapes.example";

async function ask<T>(
  env: McpEnv,
  method: string,
  params: unknown = {},
  token?: string,
): Promise<T> {
  const response = await serve(
    new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
  );
  return ((await response.json()) as { result: T }).result;
}

const call = (env: McpEnv, name: string, args: unknown, token?: string) =>
  ask<ToolResult>(env, "tools/call", { name, arguments: args }, token);
const wordsOf = (result: ToolResult): string =>
  result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
type Listed = { name: string; annotations: { readOnlyHint: boolean } };
const toolsOf = async (env: McpEnv): Promise<Listed[]> =>
  (await ask<{ tools: Listed[] }>(env, "tools/list")).tools;

describe("the avatar library", () => {
  const asked: unknown[][] = [];
  const env: McpEnv = {
    ...base,
    searchAvatars: async (...args) => {
      asked.push(args);
      return ITEMS;
    },
  };

  it("is offered only where the host searches it, and only reads", async () => {
    const without = (await toolsOf(base)).map((tool) => tool.name);
    const tools = await toolsOf(env);
    for (const name of [SEARCH_AVATARS_TOOL, AVATAR_VERSIONS_TOOL]) {
      assert.ok(!without.includes(name));
      assert.equal(
        tools.find((tool) => tool.name === name)?.annotations.readOnlyHint,
        true,
      );
    }
  });

  it("answers what the host answers, for a search and for versions", async () => {
    asked.length = 0;
    for (const [name, args] of [
      [SEARCH_AVATARS_TOOL, {}],
      [SEARCH_AVATARS_TOOL, { query: "robo" }],
      [AVATAR_VERSIONS_TOOL, { id: ID }],
    ] as const)
      assert.deepEqual(JSON.parse(wordsOf(await call(env, name, args))), ITEMS);
    assert.deepEqual(asked, [[""], ["robo"], ["", ID]]);
  });

  it("asks the host nothing for a malformed id or query", async () => {
    asked.length = 0;
    for (const args of [{}, { id: ID.toUpperCase() }, { id: "abc" }])
      assert.equal(
        (await call(env, AVATAR_VERSIONS_TOOL, args)).isError,
        true,
      );
    assert.equal(
      (await call(env, SEARCH_AVATARS_TOOL, { query: 1 })).isError,
      true,
    );
    assert.deepEqual(asked, []);
  });

  it("says how to upload and how a ref is written", async () => {
    const words = wordsOf(await call(base, GUIDE_TOOL, {}));
    assert.ok(words.includes("https://share.mulmocast.com/avatars"));
    assert.ok(words.includes("avatars/<id>/<version>/<sha256>.vrm"));
  });
});

describe("a model with a shared avatar", () => {
  it("has what names the files exported to a site", () => {
    assert.ok(isAvatarRef(REF));
    assert.ok(!isAvatarRef(`${ANI_ORIGIN}/${REF}`));
    assert.ok(ANI_BASE.includes(ANI_COMMIT));
    assert.ok(ANI_FILES.includes("Ani.vrm"));
  });

  it("is checked with a stand-in that names the ref", async () => {
    const result = await call(base, CHECK_TOOL, { script: SCRIPT });
    assert.deepEqual(result.structuredContent?.standIn, {
      motions: ["Walk"],
      avatars: [REF],
    });
    assert.ok(wordsOf(result).includes(`Not loaded here: ${REF}.`));
    assert.equal(result.content.length, 1, "no picture of the stand-in");
  });

  it("leaves Ani's answer as it was", async () => {
    const result = await call(base, CHECK_TOOL, { script: 'vrm "Ani.vrm"' });
    assert.deepEqual(result.structuredContent?.standIn, { motions: [] });
    assert.match(wordsOf(result), /Ani\.vrm is not loaded here/);
  });

  it("is refused by URL, saying what is taken", async () => {
    const result = await call(base, PRESENT_TOOL, {
      title: "x",
      script: `vrm "${ANI_ORIGIN}/${REF}"`,
    });
    assert.equal(result.isError, true);
    assert.match(wordsOf(result), /A URL is not accepted/);
  });

  it("names the files' origin once in the view's policy", async () => {
    const read = await ask<{
      contents: { _meta: { ui: { csp: { connectDomains: string[] } } } }[];
    }>({ ...base, viewDomains: [ANI_ORIGIN] }, "resources/read", {
      uri: VIEW_URI,
    });
    assert.deepEqual(read.contents[0]?._meta.ui.csp.connectDomains, [
      ANI_ORIGIN,
      "blob:",
    ]);
  });
});

const SITE: Site = {
  name: "ShapeScript",
  about: "3D models.",
  scope: "shapes:share",
  key: "ss",
  servers: [{ path: "/mcp", name: "ShapeScript", about: "3D models." }],
  kinds: [shapeKind(base.view)],
  consent: {
    en: {
      ask: (client, handle) => `Let ${client} share as ${handle}?`,
      what: "It will publish models.",
      blocked: "This account cannot share models here.",
    },
  },
};

const cookiesOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((one) => one.split(";")[0])
    .filter((one) => !one?.endsWith("="))
    .join("; ");

/** A site that shares, and the token of somebody signed in to it through an
 *  assistant's host. */
async function signedIn(more: Partial<McpEnv>) {
  const env: McpEnv = {
    ...base,
    site: SITE,
    db: database(),
    xClientId: "x-app",
    xClientSecret: "x-secret",
    outside: fakeX({ id: "1001", username: "alice", name: "Alice" }),
    ...more,
  };
  const at = async (path: string, init: RequestInit = {}) =>
    (await site(new Request(`${ORIGIN}${path}`, init), env, SITE)) as Response;
  const started = await at("/api/auth/x/start?next=/");
  const state = new URL(started.headers.get("location") ?? "").searchParams.get(
    "state",
  );
  const cookie = cookiesOf(
    await at(`/api/auth/x/callback?code=c&state=${state}`, {
      headers: { cookie: cookiesOf(started) },
    }),
  );
  const callback = "https://chat.example/callback";
  const json = { "content-type": "application/json" };
  const { client_id } = (await (
    await at("/oauth/register", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ redirect_uris: [callback], client_name: "Chat" }),
    })
  ).json()) as { client_id: string };
  const verifier = "v".repeat(64);
  const me = (await (
    await at("/api/auth/me", { headers: { cookie } })
  ).json()) as { user: { id: string } };
  const asked = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: callback,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: "S256",
    resource: `${ORIGIN}/mcp`,
  });
  const begun = await at(`/oauth/authorize?${asked}`);
  const request = new URL(
    begun.headers.get("location") ?? "",
  ).searchParams.get("request");
  const agreed = await at("/oauth/authorize", {
    method: "POST",
    headers: {
      cookie,
      origin: ORIGIN,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      request: request ?? "",
      as: me.user.id,
      answer: "yes",
    }),
  });
  const redirect = agreed.headers.get("location") ?? "";
  const { access_token } = (await (
    await at("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id,
        redirect_uri: callback,
        code: new URL(redirect).searchParams.get("code") ?? "",
        code_verifier: verifier,
      }),
    })
  ).json()) as { access_token: string };
  return { env, token: access_token };
}

describe("sharing a model with a shared avatar", () => {
  const args = { title: "Walker", script: SCRIPT, acceptLicense: true };

  for (const [what, checkAvatar] of [
    ["one the host refuses", async () => false],
    [
      "one the host cannot check",
      async () => {
        throw new Error("down");
      },
    ],
  ] as const)
    it(`is refused for ${what}`, async () => {
      const { env, token } = await signedIn({ checkAvatar });
      const result = await call(env, SHARE_TOOL, args, token);
      assert.equal(result.isError, true);
      assert.ok(wordsOf(result).includes(`the avatar "${REF}" cannot be used`));
    });

  it("publishes one the host allows, asking about its ref alone", async () => {
    const checked: string[] = [];
    const { env, token } = await signedIn({
      checkAvatar: async (ref) => {
        checked.push(ref);
        return true;
      },
    });
    const script = `${SCRIPT}\nvrm "Ani.vrm"`;
    const result = await call(env, SHARE_TOOL, { ...args, script }, token);
    assert.equal(result.structuredContent?.shared, true, wordsOf(result));
    assert.deepEqual(checked, [REF]);
  });
});
