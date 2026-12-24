// A site that is not of 3D models, asked as a browser and an assistant's
// host ask it: signing in with X (a stand-in answers for X), an assistant
// signed in for somebody, and the way in to its MCP server. What is the
// site's own — its name, its scope, the letters in its cookies and tokens,
// what its asking says — comes from `Site`, and nothing else is.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  auth,
  bearer,
  challengeOf,
  counted,
  countOf,
  keeper,
  oauth,
  schemesOf,
  serveRpc,
  signInMeta,
  signsIn,
  userOf,
  type Member,
  type Rpc,
  type Site,
  type SiteEnv,
} from "../src/index";
import { database, fakeX } from "../src/testing";

const ORIGIN = "https://jingles.example";
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const ALICE = { id: "1001", username: "Alice", name: "Alice A" };

const JINGLES: Site = {
  name: "Jingles",
  scope: "jingles:share",
  key: "jg",
  about: "Jingles made by talking with an assistant.",
  servers: [{ path: "/mcp", name: "Jingles", about: "Jingles, as text." }],
  kinds: [],
  consent: {
    en: {
      ask: (client, handle) => `Let ${client} share jingles as ${handle}?`,
      what: "It will be able to publish the jingles you ask it to.",
      blocked: "This account cannot share jingles here.",
    },
  },
};
/** Another site: its cookies' names and its tokens' beginnings are its own.
 *  (It has a database of its own too, which is what keeps the two apart.) */
const OTHER: Site = { ...JINGLES, name: "Other", key: "ot" };

const world = (db = database(SCHEMA)): { env: SiteEnv; db: typeof db } => ({
  db,
  env: {
    db,
    xClientId: "x-app",
    adminToken: "an-admin-token-long-enough-000",
    outside: fakeX(ALICE),
  },
});

/** The site, as a worker would route it. */
async function at(
  env: SiteEnv,
  path: string,
  init: RequestInit & { cookie?: string; from?: string } = {},
  site = JINGLES,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  if (init.from) headers.set("origin", init.from);
  const request = new Request(`${ORIGIN}${path}`, { ...init, headers });
  const signing = await oauth(request, env, site);
  if (signing) return signing;
  const parts = new URL(request.url).pathname.split("/").filter(Boolean);
  return auth(request, env, site, parts.slice(2));
}

const cookiesOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((one) => one.split(";")[0])
    .filter((one) => !one?.endsWith("="))
    .join("; ");

async function signIn(env: SiteEnv, site = JINGLES): Promise<string> {
  const started = await at(env, "/api/auth/x/start", {}, site);
  const state = new URL(started.headers.get("location") ?? "").searchParams.get(
    "state",
  );
  const back = await at(
    env,
    `/api/auth/x/callback?code=c&state=${state}`,
    { cookie: cookiesOf(started) },
    site,
  );
  assert.equal(back.status, 302);
  return cookiesOf(back);
}

/** The whole of OAuth, as a host does it. Says the consent page and the token. */
async function connect(
  env: SiteEnv,
  cookie: string,
  language?: string,
  state?: string,
): Promise<{
  token: string;
  asking: string;
  scope: string;
  state: string | null;
}> {
  const redirect = "https://host.example/cb";
  const client = (
    (await (
      await at(env, "/oauth/register", {
        method: "POST",
        body: JSON.stringify({
          redirect_uris: [redirect],
          client_name: "Host",
        }),
      })
    ).json()) as { client_id: string }
  ).client_id;
  const verifier = "v".repeat(64);
  const begun = await at(
    env,
    `/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: client,
      redirect_uri: redirect,
      code_challenge: await challengeOf(verifier),
      code_challenge_method: "S256",
      scope: JINGLES.scope,
      ...(state === undefined ? {} : { state }),
    })}`,
  );
  const waiting = new URL(begun.headers.get("location") ?? "");
  const consent = await at(env, `${waiting.pathname}${waiting.search}`, {
    cookie,
    ...(language ? { headers: { "accept-language": language } } : {}),
  });
  const asking = await consent.text();
  const fields = Object.fromEntries(
    [...asking.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((found) => [
      found[1],
      found[2],
    ]),
  );
  const yes = await at(env, "/oauth/authorize", {
    method: "POST",
    cookie,
    from: ORIGIN,
    body: new URLSearchParams({ ...fields, answer: "yes" }).toString(),
  });
  const traded = (await (
    await at(env, "/oauth/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code:
          new URL(yes.headers.get("location") ?? "").searchParams.get("code") ??
          "",
        code_verifier: verifier,
        client_id: client,
        redirect_uri: redirect,
      }).toString(),
    })
  ).json()) as { access_token: string; scope: string };
  return {
    token: traded.access_token,
    asking,
    scope: traded.scope,
    state: new URL(yes.headers.get("location") ?? "").searchParams.get("state"),
  };
}

describe("a site's own name, scope and letters", () => {
  it("are in its cookies, and another site's are not its", async () => {
    const { env } = world();
    const started = await at(env, "/api/auth/x/start");
    assert.match(
      started.headers.getSetCookie()[0] ?? "",
      /^__Host-jg_oauth=.*HttpOnly; Secure/,
    );
    const cookie = await signIn(env);
    assert.match(cookie, /^__Host-jg_session=/);
    const request = (as: string) =>
      new Request(`${ORIGIN}/`, { headers: { cookie: as } });
    assert.equal(
      (await userOf(request(cookie), env, JINGLES))?.handle,
      "Alice",
    );
    // The same browser at another site is nobody there: that site reads
    // the cookie of its own name, and this one is not it.
    assert.equal(await userOf(request(cookie), world().env, OTHER), null);
  });

  it("are in what a host reads, in the asking, and in the token", async () => {
    const { env } = world();
    const resource = (await (
      await at(env, "/.well-known/oauth-protected-resource")
    ).json()) as {
      resource: string;
      scopes_supported: string[];
      resource_name: string;
    };
    assert.deepEqual(
      [resource.resource, resource.scopes_supported, resource.resource_name],
      [`${ORIGIN}/mcp`, ["jingles:share"], "Jingles"],
    );
    const cookie = await signIn(env);
    const { token, asking, scope } = await connect(env, cookie);
    assert.match(asking, /<h1>Connect to Jingles<\/h1>/);
    assert.match(asking, /Let “Host” share jingles as @Alice\?/);
    assert.match(asking, /publish the jingles you ask it to/);
    assert.match(token, /^jgo_[A-Za-z0-9]{48}$/);
    assert.equal(scope, "jingles:share");

    const call = (with_: string) =>
      new Request(`${ORIGIN}/mcp`, {
        headers: { authorization: `Bearer ${with_}` },
      });
    assert.equal(
      ((await bearer(call(token), env, JINGLES)) as Member).handle,
      "Alice",
    );
    // A token is this site's by how it begins: at another it is no token.
    assert.equal(await bearer(call(token), world().env, OTHER), "refused");
    assert.equal(
      await bearer(call(token.replace("jgo_", "oto_")), env, OTHER),
      "refused",
    );
  });

  it("asks in English where the site wrote no other language", async () => {
    const { env } = world();
    const cookie = await signIn(env);
    const { asking } = await connect(env, cookie, "ja,en;q=0.8");
    assert.match(asking, /Connect to Jingles/);
    assert.match(asking, />Allow</);
  });

  it("asks in Japanese where the site wrote it", async () => {
    const { env } = world();
    const site: Site = {
      ...JINGLES,
      consent: {
        ...JINGLES.consent,
        ja: {
          ask: (client, handle) => `${client} が ${handle} として公開しますか?`,
          what: "頼んだジングルを公開できます。",
          blocked: "公開できません。",
        },
      },
    };
    const cookie = await signIn(env, site);
    const begun = await at(
      env,
      `/oauth/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: (
          (await (
            await at(env, "/oauth/register", {
              method: "POST",
              body: JSON.stringify({
                redirect_uris: ["https://host.example/cb"],
              }),
            })
          ).json()) as { client_id: string }
        ).client_id,
        redirect_uri: "https://host.example/cb",
        code_challenge: await challengeOf("v".repeat(64)),
        code_challenge_method: "S256",
      })}`,
      {},
      site,
    );
    const waiting = new URL(begun.headers.get("location") ?? "");
    const asking = await (
      await at(
        env,
        `${waiting.pathname}${waiting.search}`,
        { cookie, headers: { "accept-language": "ja" } },
        site,
      )
    ).text();
    assert.match(asking, /Jingles に接続/);
    assert.match(asking, /頼んだジングルを公開できます。/);
    assert.match(asking, />許可する</);
  });

  it("gives no scope but its own", async () => {
    const { env } = world();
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
        scope: "shapes:share",
      })}`,
    );
    assert.equal(
      new URL(begun.headers.get("location") ?? "").searchParams.get("error"),
      "invalid_scope",
    );
  });

  it("gives a long state back as it was sent, and refuses one too long", async () => {
    const { env } = world();
    const cookie = await signIn(env);
    // As long as is taken (4096), opaque, and with what a URL must escape.
    const special = `a&b=c+d%20e#f?g/h\\i "j'k<l>m;n,o~p{q}|r^s\`t 日本語 é`;
    const long = special + "s".repeat(4096 - special.length);
    assert.equal(long.length, 4096);
    const { token, state } = await connect(env, cookie, undefined, long);
    assert.equal(state, long);
    assert.match(token, /^jgo_[A-Za-z0-9]{48}$/);

    const redirect = "https://host.example/cb";
    const client = (
      (await (
        await at(env, "/oauth/register", {
          method: "POST",
          body: JSON.stringify({ redirect_uris: [redirect] }),
        })
      ).json()) as { client_id: string }
    ).client_id;
    const begun = await at(
      env,
      `/oauth/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: client,
        redirect_uri: redirect,
        code_challenge: await challengeOf("v".repeat(64)),
        code_challenge_method: "S256",
        scope: JINGLES.scope,
        state: `${long}s`,
      })}`,
    );
    const refused = new URL(begun.headers.get("location") ?? "");
    assert.equal(refused.origin + refused.pathname, redirect);
    assert.equal(refused.searchParams.get("error"), "invalid_request");
    assert.equal(refused.searchParams.get("code"), null);
  });

  it("registers Gemini's six callbacks, and no seventh or bad one", async () => {
    const { env } = world();
    const app = "synthetic-app-0123456789";
    const six = ["", "-sandbox", "-test"].flatMap((host) =>
      ["r", "a"].map(
        (path) =>
          `https://oauth-redirect${host}.googleusercontent.com/${path}/${app}`,
      ),
    );
    const register = (redirect_uris: string[]) =>
      at(env, "/oauth/register", {
        method: "POST",
        body: JSON.stringify({ redirect_uris, client_name: "Gemini" }),
      });
    const registered = await register(six);
    assert.equal(registered.status, 201);
    const client = (await registered.json()) as {
      client_id: string;
      redirect_uris: string[];
    };
    assert.deepEqual(client.redirect_uris, six);

    const authorize = async (redirect_uri: string) =>
      at(
        env,
        `/oauth/authorize?${new URLSearchParams({
          response_type: "code",
          client_id: client.client_id,
          redirect_uri,
          code_challenge: await challengeOf("v".repeat(64)),
          code_challenge_method: "S256",
          scope: JINGLES.scope,
        })}`,
      );
    const begun = await authorize(six[5] ?? "");
    assert.match(
      begun.headers.get("location") ?? "",
      /\/oauth\/authorize\?request=/,
    );
    // One that was not registered gets a page, and is never sent an answer.
    const stray = await authorize(
      `https://oauth-redirect.googleusercontent.com/r/another-app`,
    );
    assert.equal(stray.status, 400);
    assert.equal(stray.headers.get("location"), null);

    // The sixth is checked as the others are, and six is the most.
    for (const refused of [
      [...six.slice(0, 5), six[5]?.replace("https:", "http:") ?? ""],
      [...six.slice(0, 5), `${six[5]}#fragment`],
      [...six, "https://oauth-redirect.googleusercontent.com/r/seventh"],
    ]) {
      const answer = await register(refused);
      assert.notEqual(answer.status, 201);
      assert.equal(
        ((await answer.json()) as { error: string }).error,
        "invalid_redirect_uri",
      );
    }
  });
});

describe("a site with no database or no X app", () => {
  it("signs nobody in, and reads no token", async () => {
    const env: SiteEnv = {};
    assert.equal(signsIn(env), false);
    assert.equal((await at(env, "/api/auth/x/start")).status, 503);
    assert.equal(
      (await at(env, "/.well-known/oauth-authorization-server")).status,
      404,
    );
    assert.deepEqual(await (await at(env, "/api/auth/me")).json(), {
      user: null,
      signIn: false,
    });
    const call = new Request(`${ORIGIN}/mcp`, {
      headers: { authorization: "Bearer anything" },
    });
    assert.equal(await bearer(call, env, JINGLES), null);
  });
});

describe("the way in to an MCP server", () => {
  const options = (env: SiteEnv, more: Record<string, unknown> = {}) => ({
    env,
    site: JINGLES,
    mostRequestBytes: 1000,
    mostBatch: 3,
    heavy: ["tools/call"],
    answer: async (message: Rpc, user: Member | null): Promise<unknown> => {
      if (message.method === "who") return { handle: user?.handle ?? null };
      if (message.method === "bad") throw new RangeError("asked wrongly");
      if (message.method === "broken") throw new Error("a secret of ours");
      if (message.method === "tools/call") return { called: true };
      throw new TypeError(`method not found: ${String(message.method)}`);
    },
    ...more,
  });
  const post = (
    env: SiteEnv,
    body: unknown,
    headers: Record<string, string> = {},
    more: Record<string, unknown> = {},
  ) =>
    serveRpc(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers,
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      options(env, more),
    );
  const rpc = (method: string, id: number | null = 1) => ({
    jsonrpc: "2.0",
    ...(id === null ? {} : { id }),
    method,
  });

  it("answers a question, and nothing to a notification", async () => {
    const { env } = world();
    const answered = await post(env, rpc("who"));
    assert.deepEqual(await answered.json(), {
      jsonrpc: "2.0",
      id: 1,
      result: { handle: null },
    });
    assert.equal(answered.headers.get("access-control-allow-origin"), "*");
    assert.equal((await post(env, rpc("who", null))).status, 202);
  });

  it("tells a method's own mistakes apart, and no more of a failure than that it was one", async () => {
    const { env } = world();
    const code = async (method: string) =>
      (
        (await (await post(env, rpc(method))).json()) as {
          error: { code: number; message: string };
        }
      ).error;
    assert.deepEqual(await code("nothing"), {
      code: -32601,
      message: "method not found: nothing",
    });
    assert.deepEqual(await code("bad"), {
      code: -32602,
      message: "asked wrongly",
    });
    assert.deepEqual(await code("broken"), {
      code: -32603,
      message: "internal error",
    });
  });

  it("knows whose a call is by the token, and tells a host a token is not known", async () => {
    const { env } = world();
    const { token } = await connect(env, await signIn(env));
    const mine = await post(env, rpc("who"), {
      authorization: `Bearer ${token}`,
    });
    assert.deepEqual(((await mine.json()) as { result: unknown }).result, {
      handle: "Alice",
    });
    const refused = await post(env, rpc("who"), {
      authorization: "Bearer not-ours",
    });
    assert.equal(refused.status, 401);
    assert.match(
      refused.headers.get("www-authenticate") ?? "",
      /resource_metadata="https:\/\/jingles\.example\/\.well-known\/oauth-protected-resource\/mcp", scope="jingles:share", error="invalid_token"/,
    );
    assert.match(
      refused.headers.get("access-control-expose-headers") ?? "",
      /www-authenticate/,
    );
    // The token is checked before the method and the body: a bad token is
    // 401 even for a GET or a body that is not JSON.
    const bad = { authorization: "Bearer not-ours" };
    assert.equal((await post(env, "{", bad)).status, 401);
    assert.equal(
      (
        await serveRpc(
          new Request(`${ORIGIN}/mcp`, { headers: bad }),
          options(env),
        )
      ).status,
      401,
    );
    // No token is still allowed here: the method and the body are judged.
    assert.equal((await post(env, "{")).status, 400);
  });

  it("reads a request to a limit, and a batch to its most", async () => {
    const { env } = world();
    assert.equal((await post(env, "x".repeat(1001))).status, 413);
    assert.equal((await post(env, "not json")).status, 400);
    assert.equal((await post(env, { method: "who" })).status, 400);
    assert.equal((await post(env, [])).status, 400);
    const four = await post(
      env,
      [1, 2, 3, 4].map((id) => rpc("who", id)),
    );
    assert.equal(four.status, 400);
    const heavy = await post(env, [rpc("tools/call", 1), rpc("tools/call", 2)]);
    assert.match(
      ((await heavy.json()) as { error: { message: string } }).error.message,
      /at most 3 messages, and at most one tools\/call/,
    );
    const three = await post(env, [
      rpc("who", 1),
      rpc("who", null),
      rpc("tools/call", 3),
    ]);
    assert.deepEqual(
      ((await three.json()) as { id: number }[]).map((one) => one.id),
      [1, 3],
    );
  });

  it("takes a page's call only from the origins it was told", async () => {
    const { env } = world();
    const own = { allowedOrigins: ["https://ours.example"] };
    assert.equal(
      (await post(env, rpc("who"), { origin: "https://evil.example" }, own))
        .status,
      403,
    );
    assert.equal(
      (await post(env, rpc("who"), { origin: "https://ours.example" }, own))
        .status,
      200,
    );
    assert.equal((await post(env, rpc("who"), {}, own)).status, 200);
    const get = await serveRpc(new Request(`${ORIGIN}/mcp`), options(env));
    assert.equal(get.status, 405);
  });

  it("answers nobody where a host must sign somebody in first, before reading what they ask", async () => {
    const { env } = world();
    const must = { mustSignIn: true };
    const ASKING =
      'Bearer resource_metadata="https://jingles.example/.well-known/oauth-protected-resource/mcp", scope="jingles:share"';
    // No token: 401 with no `error`, whatever the body is.
    for (const body of [rpc("who"), "{", "x".repeat(2000)]) {
      const nobody = await post(env, body, {}, must);
      assert.equal(nobody.status, 401);
      assert.equal(nobody.headers.get("www-authenticate"), ASKING);
      assert.equal(nobody.headers.get("access-control-allow-origin"), "*");
      assert.match(
        nobody.headers.get("access-control-expose-headers") ?? "",
        /www-authenticate/,
      );
    }
    const get = await serveRpc(
      new Request(`${ORIGIN}/mcp`),
      options(env, must),
    );
    assert.equal(get.status, 401);
    // An unknown token: 401 with `invalid_token`.
    const unknown = await post(
      env,
      "{",
      { authorization: `Bearer jgo_${"x".repeat(48)}` },
      must,
    );
    assert.equal(unknown.status, 401);
    assert.equal(
      unknown.headers.get("www-authenticate"),
      `${ASKING}, error="invalid_token", error_description="The access token is not known here or has expired"`,
    );
    // OPTIONS and the origin check come before the token check.
    const asking = await serveRpc(
      new Request(`${ORIGIN}/mcp`, { method: "OPTIONS" }),
      options(env, must),
    );
    assert.equal(asking.status, 204);
    assert.equal(asking.headers.get("www-authenticate"), null);
    assert.equal(
      (
        await post(
          env,
          rpc("who"),
          { origin: "https://evil.example" },
          { ...must, allowedOrigins: ["https://ours.example"] },
        )
      ).status,
      403,
    );
    // A valid token is answered as that user.
    const { token } = await connect(env, await signIn(env));
    const signed = { authorization: `Bearer ${token}` };
    const somebody = await post(env, rpc("who"), signed, must);
    assert.equal(somebody.status, 200);
    assert.notEqual(
      ((await somebody.json()) as { result: { handle: string | null } }).result
        .handle,
      null,
    );
    assert.equal(
      (
        await serveRpc(
          new Request(`${ORIGIN}/mcp`, { headers: signed }),
          options(env, must),
        )
      ).status,
      405,
    );
    // Without `mustSignIn`, no token is still allowed.
    assert.equal((await post(env, rpc("who"))).status, 200);
  });

  it("says who a tool is for, and what to tell a host for nobody", () => {
    assert.deepEqual(schemesOf(JINGLES, "nobody"), [{ type: "noauth" }]);
    assert.deepEqual(schemesOf(JINGLES, "somebody"), [
      { type: "oauth2", scopes: ["jingles:share"] },
    ]);
    assert.deepEqual(
      schemesOf(JINGLES, "either").map((one) => one.type),
      ["noauth", "oauth2"],
    );
    const meta = signInMeta(
      new Request(`${ORIGIN}/mcp`),
      JINGLES,
      "Sign in to share this jingle",
    );
    assert.match(
      String((meta["mcp/www_authenticate"] as string[])[0]),
      /scope="jingles:share", error="insufficient_scope", error_description="Sign in to share this jingle"/,
    );
  });
});

describe("what every site uses", () => {
  it("knows whoever runs the site by a token long enough to be one", async () => {
    const { env } = world();
    const with_ = (token: string) =>
      new Request(ORIGIN, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(
      await keeper(with_("an-admin-token-long-enough-000"), env),
      true,
    );
    assert.equal(
      await keeper(with_("an-admin-token-long-enough-001"), env),
      false,
    );
    assert.equal(await keeper(new Request(ORIGIN), env), false);
    assert.equal(
      await keeper(with_("short"), { ...env, adminToken: "short" }),
      false,
    );
  });

  it("counts by the day, and reads a count without adding to it", async () => {
    const { db } = world();
    const monday = Date.parse("2026-03-02T10:00:00Z");
    assert.equal(await countOf(db, "share", "u1", monday), 0);
    assert.equal(await counted(db, "share", "u1", monday), 1);
    assert.equal(await counted(db, "share", "u1", monday), 2);
    assert.equal(await counted(db, "share", "u2", monday), 1);
    assert.equal(await countOf(db, "share", "u1", monday), 2);
    // The next day begins again, and yesterday's is taken away.
    assert.equal(await counted(db, "share", "u1", monday + 86_400_000), 1);
    assert.equal(
      (
        db.raw.prepare("SELECT COUNT(*) AS n FROM counts").get() as {
          n: number;
        }
      ).n,
      1,
    );
  });
});
