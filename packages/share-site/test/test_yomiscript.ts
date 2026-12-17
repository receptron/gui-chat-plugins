import { it } from "node:test";
import assert from "node:assert/strict";
import { answer, siteOf, YOMISCRIPT } from "../src/site";

const path = "https://share.mulmocast.com" + YOMISCRIPT;
const base = { shapescriptView: async () => "" };
const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
const request = () =>
  new Request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: "session=private",
      Authorization: "Bearer other",
      "X-Yomi-Service-Key": "forged",
    },
    body,
  });
it("advertises the read-only tool only when configured", async () => {
  assert.equal((await answer(request(), base)).status, 404);
  assert.equal(
    siteOf([]).servers.some((s) => s.path === YOMISCRIPT),
    false,
  );
  assert(
    siteOf([], undefined, true).servers.some((s) => s.path === YOMISCRIPT),
  );
});
it("routes MCP but not cookies, client keys, or site authorization", async () => {
  let sent: Request | undefined;
  const send = async (r: Request) => {
    sent = r;
    return Response.json({ id: 1 }, { headers: { "Set-Cookie": "ignored" } });
  };
  const response = await answer(request(), {
    ...base,
    yomiscript: { origin: "https://voice.example.org", key: "internal", send },
  });
  assert.equal(response.status, 200);
  assert(sent);
  assert.equal(sent.redirect, "manual");
  assert.equal(sent.url, "https://voice.example.org/mcp");
  assert.equal(await sent.text(), body);
  assert.equal(sent.headers.get("X-Yomi-Service-Key"), "internal");
  assert(!sent.headers.has("Cookie"));
  assert(!sent.headers.has("Authorization"));
  assert(!response.headers.has("Set-Cookie"));
});
it("rejects cross-origin requests, oversized messages and insecure targets", async () => {
  const env = {
    ...base,
    yomiscript: { origin: "http://voice.example.org", key: "internal" },
  };
  const foreign = request();
  foreign.headers.set("Origin", "https://other.example.org");
  assert.equal((await answer(foreign, env)).status, 403);
  const big = request();
  big.headers.set("Content-Length", "9999999");
  assert.equal((await answer(big, env)).status, 413);
  assert.equal((await answer(request(), env)).status, 503);
  assert.equal((await answer(new Request(path), env)).status, 405);
});
it("never follows or returns an inference redirect", async () => {
  const send = async (r: Request) => {
    assert.equal(r.redirect, "manual");
    return Response.redirect("https://other.example.org/");
  };
  const response = await answer(request(), {
    ...base,
    yomiscript: { origin: "https://voice.example.org", key: "internal", send },
  });
  assert.equal(response.status, 502);
  assert(!response.headers.has("Location"));
});
