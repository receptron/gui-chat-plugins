// Which renderer the site has: the service binding, an HTTPS one named by two
// secrets, or none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { animationOf } from "../src/renderer";

const ADDRESS = "https://renderer.example/";
const TOKEN = "0123456789abcdefghijklmnopqrstuv";
const PAIR = { ANIMATION_URL: ADDRESS, ANIMATION_TOKEN: TOKEN };
const JOB = {
  kind: "frames" as const,
  script: "cube",
  times: [0],
  width: 64,
  height: 64,
};
const drawn = () =>
  Response.json({ kind: "frames", png: btoa("a"), frames: [], duration: 0 });

describe("the site's renderer", () => {
  it("is absent unless wholly and safely configured", () => {
    for (const bindings of [
      {},
      { ANIMATION_URL: ADDRESS },
      { ANIMATION_TOKEN: TOKEN },
      { ...PAIR, ANIMATION_TOKEN: "short" },
      { ...PAIR, ANIMATION_URL: "http://renderer.example/" },
      { ...PAIR, ANIMATION_URL: "https://a:b@renderer.example/" },
      { ...PAIR, ANIMATION_URL: "nonsense" },
    ])
      assert.equal(animationOf(bindings), undefined, JSON.stringify(bindings));
  });

  it("sends the job with its token and follows no redirect", async () => {
    const sent: [string, RequestInit][] = [];
    const host = animationOf(PAIR, async (address, init) => {
      sent.push([address, init]);
      return drawn();
    });
    assert.ok(host);
    await host(JOB);
    const [address, init] = sent[0] ?? [];
    assert.equal(address, ADDRESS);
    assert.equal(init?.redirect, "manual");
    assert.equal(
      new Headers(init?.headers).get("authorization"),
      `Bearer ${TOKEN}`,
    );
    assert.deepEqual(JSON.parse(String(init?.body)), JOB);
  });

  it("refuses a redirect", async () => {
    const host = animationOf(PAIR, async () =>
      Response.redirect("https://elsewhere.example/", 307),
    );
    assert.ok(host);
    await assert.rejects(host(JOB), /redirect/);
  });

  it("is the service binding where there is one", async () => {
    let asked = 0;
    const ANIMATION = {
      fetch: async () => {
        asked++;
        return drawn();
      },
    };
    const host = animationOf({ ANIMATION, ...PAIR }, async () =>
      assert.fail("the address was asked"),
    );
    assert.ok(host);
    await host(JOB);
    assert.equal(asked, 1);
  });
});
