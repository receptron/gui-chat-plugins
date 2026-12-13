// A site with more than one MCP server: each is a resource of its own in
// OAuth's words, a host is told which it is connected to, and a token got
// for one is no token at another.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  auth,
  bearer,
  challengeOf,
  oauth,
  type Member,
  type Site,
  type SiteEnv,
} from "../src/index";
import { database, fakeX } from "../src/testing";

const ORIGIN = "https://share.example";
const SCHEMA = readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
const REDIRECT = "https://host.example/cb";

const SITE: Site = {
  name: "Share",
  about: "Things made with an assistant.",
  scope: "works:share",
  formerScopes: ["shapes:share"],
  key: "sh",
  servers: [
    { path: "/mcp/shapes", name: "Shapes", about: "3D models." },
    { path: "/mcp/jingles", name: "Jingles", about: "Jingles." },
  ],
  kinds: [],
  consent: {
    en: {
      ask: (client, handle) => `Let ${client} share as ${handle}?`,
      what: "It will be able to publish what you ask it to.",
      blocked: "This account cannot share here.",
    },
  },
};

const world = (): SiteEnv => ({
  db: database(SCHEMA),
  xClientId: "x-app",
  outside: fakeX({ id: "1001", username: "Alice", name: "Alice A" }),
});

async function at(
  env: SiteEnv,
  path: string,
  init: RequestInit & { cookie?: string; from?: string } = {},
  site = SITE,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  if (init.from) headers.set("origin", init.from);
  const request = new Request(`${ORIGIN}${path}`, { ...init, headers });
  const signing = await oauth(request, env, site);
  if (signing) return signing;
  const parts = new URL(request.url).pathname.split("/").filter(Boolean);
  if (parts[0] === "api" && parts[1] === "auth")
    return auth(request, env, site, parts.slice(2));
  return new Response("not found", { status: 404 });
}
const cookiesOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((one) => one.split(";")[0])
    .filter((one) => !one?.endsWith("="))
    .join("; ");
async function signIn(env: SiteEnv): Promise<string> {
  const started = await at(env, "/api/auth/x/start");
  const state = new URL(started.headers.get("location") ?? "").searchParams.get(
    "state",
  );
  return cookiesOf(
    await at(env, `/api/auth/x/callback?code=c&state=${state}`, {
      cookie: cookiesOf(started),
    }),
  );
}
/** A host begins: where it is sent — to the asking, or back with an error. */
async function begun(
  env: SiteEnv,
  more: Record<string, string>,
  site = SITE,
): Promise<{ to: URL; client: string }> {
  const client = (
    (await (
      await at(
        env,
        "/oauth/register",
        { method: "POST", body: JSON.stringify({ redirect_uris: [REDIRECT] }) },
        site,
      )
    ).json()) as { client_id: string }
  ).client_id;
  const sent = await at(
    env,
    `/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: client,
      redirect_uri: REDIRECT,
      code_challenge: await challengeOf("v".repeat(64)),
      code_challenge_method: "S256",
      ...more,
    })}`,
    {},
    site,
  );
  return { to: new URL(sent.headers.get("location") ?? ""), client };
}
/** The whole of it, for one resource: what the token endpoint answers. */
async function traded(
  env: SiteEnv,
  cookie: string,
  resource: string | undefined,
  atToken: Record<string, string> = {},
  site = SITE,
): Promise<{ status: number; token?: string; error?: string }> {
  const { to, client } = await begun(env, resource ? { resource } : {}, site);
  const asking = await (
    await at(env, `${to.pathname}${to.search}`, { cookie }, site)
  ).text();
  const fields = Object.fromEntries(
    [...asking.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((found) => [
      found[1],
      found[2],
    ]),
  );
  const yes = await at(
    env,
    "/oauth/authorize",
    {
      method: "POST",
      cookie,
      from: ORIGIN,
      body: new URLSearchParams({ ...fields, answer: "yes" }).toString(),
    },
    site,
  );
  const answered = await at(
    env,
    "/oauth/token",
    {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code:
          new URL(yes.headers.get("location") ?? "").searchParams.get("code") ??
          "",
        code_verifier: "v".repeat(64),
        client_id: client,
        redirect_uri: REDIRECT,
        ...atToken,
      }).toString(),
    },
    site,
  );
  const said = (await answered.json()) as {
    access_token?: string;
    error?: string;
  };
  return {
    status: answered.status,
    ...(said.access_token ? { token: said.access_token } : {}),
    ...(said.error ? { error: said.error } : {}),
  };
}
const call = (path: string, token: string): Request =>
  new Request(`${ORIGIN}${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });

describe("a site with two MCP servers", () => {
  it("tells a host which server it is connected to, at that server's own path", async () => {
    const env = world();
    const said = async (path: string) => {
      const answered = await at(env, path);
      return answered.status === 200
        ? ((await answered.json()) as {
            resource: string;
            resource_name: string;
          })
        : answered.status;
    };
    assert.deepEqual(
      await said("/.well-known/oauth-protected-resource/mcp/jingles"),
      {
        resource: `${ORIGIN}/mcp/jingles`,
        authorization_servers: [ORIGIN],
        scopes_supported: ["works:share"],
        bearer_methods_supported: ["header"],
        resource_name: "Jingles",
      },
    );
    // Asked of no server, or of one there is not, it names none.
    assert.equal(await said("/.well-known/oauth-protected-resource"), 404);
    assert.equal(await said("/.well-known/oauth-protected-resource/mcp"), 404);
    // A site with one says it at the root too.
    const one = { ...SITE, servers: SITE.servers.slice(0, 1) };
    assert.equal(
      (
        (await (
          await at(env, "/.well-known/oauth-protected-resource", {}, one)
        ).json()) as { resource: string }
      ).resource,
      `${ORIGIN}/mcp/shapes`,
    );
  });

  it("gives a token for the server asked, which is no token at the other", async () => {
    const env = world();
    const cookie = await signIn(env);
    const { token } = await traded(env, cookie, `${ORIGIN}/mcp/jingles`);
    assert.ok(token);
    assert.equal(
      ((await bearer(call("/mcp/jingles", token), env, SITE)) as Member).handle,
      "Alice",
    );
    assert.equal(
      ((await bearer(call("/mcp/jingles/", token), env, SITE)) as Member)
        .handle,
      "Alice",
    );
    assert.equal(
      await bearer(call("/mcp/shapes", token), env, SITE),
      "refused",
    );
  });

  it("asks which server, of a host that does not say or names one there is not", async () => {
    const env = world();
    for (const more of [
      {},
      { resource: ORIGIN },
      { resource: `${ORIGIN}/mcp` },
      { resource: "https://elsewhere.example/mcp/shapes" },
    ] as Record<string, string>[]) {
      const { to } = await begun(env, more);
      assert.equal(to.origin + to.pathname, REDIRECT);
      assert.equal(to.searchParams.get("error"), "invalid_target");
      assert.match(
        to.searchParams.get("error_description") ?? "",
        /mcp\/shapes or https:\/\/share\.example\/mcp\/jingles/,
      );
    }
    // A site with one server is that one, said or not.
    const one = { ...SITE, servers: SITE.servers.slice(0, 1) };
    const { to } = await begun(env, {}, one);
    assert.equal(to.pathname, "/oauth/authorize");
  });

  it("takes a host that names none to mean the server the site says: the one it had when it had one", async () => {
    const env = world();
    const began: Site = {
      ...SITE,
      servers: [
        ...SITE.servers,
        { path: "/mcp", name: "Shapes", unnamed: true },
      ],
    };
    assert.equal(
      (
        (await (
          await at(env, "/.well-known/oauth-protected-resource", {}, began)
        ).json()) as { resource: string }
      ).resource,
      `${ORIGIN}/mcp`,
    );
    const cookie = await signIn(env);
    for (const resource of [undefined, ORIGIN, `${ORIGIN}/`]) {
      const got = await traded(env, cookie, resource, {}, began);
      assert.ok(got.token, String(resource));
      assert.equal(
        ((await bearer(call("/mcp", got.token), env, began)) as Member).handle,
        "Alice",
      );
      assert.equal(
        await bearer(call("/mcp/shapes", got.token), env, began),
        "refused",
      );
    }
    // Named again at the token endpoint as the site itself, it is that one.
    const again = await traded(
      env,
      cookie,
      undefined,
      { resource: ORIGIN },
      began,
    );
    assert.ok(again.token);
  });

  it("gives no token for a server other than the one the yes was for", async () => {
    const env = world();
    const cookie = await signIn(env);
    const wrong = await traded(env, cookie, `${ORIGIN}/mcp/jingles`, {
      resource: `${ORIGIN}/mcp/shapes`,
    });
    assert.deepEqual(
      [wrong.status, wrong.error, wrong.token],
      [400, "invalid_target", undefined],
    );
    const right = await traded(env, cookie, `${ORIGIN}/mcp/jingles`, {
      resource: `${ORIGIN}/mcp/jingles/`,
    });
    assert.ok(right.token);
  });

  it("takes the scope's former name for the scope there is, and no other", async () => {
    const env = world();
    const resource = `${ORIGIN}/mcp/shapes`;
    for (const [scope, error] of [
      ["works:share", null],
      ["shapes:share", null],
      ["jingles:share", "invalid_scope"],
    ] as const) {
      const { to } = await begun(env, { resource, scope });
      assert.equal(to.searchParams.get("error"), error, scope);
    }
  });
});
