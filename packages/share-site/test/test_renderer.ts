// Which renderer the site has: the service binding, an HTTPS one named by two
// secrets, or none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { animationOf, yomiOf } from "../src/renderer";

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

  it("keeps a full renderer's Retry-After, and a platform's bare 429", async () => {
    // As deployed: the worker, the HTTPS address, the renderer behind it.
    const answers = [
      new Response('{"error":"busy","retryAfter":8}', {
        status: 503,
        headers: { "retry-after": "8" },
      }),
      new Response("Rate exceeded.", { status: 429 }),
    ];
    const host = animationOf(PAIR, async () => answers.shift() as Response);
    assert.ok(host);
    const waits: unknown[] = [];
    for (let asked = 0; asked < 2; asked++)
      await assert.rejects(host(JOB), (cause) => {
        assert.equal((cause as Error).name, "RendererBusyError");
        waits.push((cause as { retryAfter?: number }).retryAfter);
        return true;
      });
    assert.deepEqual(waits, [8, 15]);
    // (Asked once each: a busy renderer is not asked again by the worker.)
    assert.equal(answers.length, 0);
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

describe("the site's speech", () => {
  const ON = { ...PAIR, YOMI: "on" };
  const lines = [{ words: [{ text: "あ", reading: "あ" }] }];

  it("is off unless asked for, with the HTTPS secrets", () => {
    for (const bindings of [
      PAIR,
      { ...PAIR, YOMI: "off" },
      { YOMI: "on" },
      { ...ON, ANIMATION_URL: "http://renderer.example/" },
      { YOMI: "on", ANIMATION: { fetch: async () => drawn() } },
    ])
      assert.equal(yomiOf(bindings), undefined, JSON.stringify(bindings));
  });

  it("asks /yomi with its token and follows no redirect", async () => {
    const sent: [string, RequestInit][] = [];
    const host = yomiOf(ON, async (address, init) => {
      sent.push([address, init]);
      return Response.json({ audio: ["AAAA"] });
    });
    assert.ok(host);
    assert.deepEqual(await host(lines), ["AAAA"]);
    const [address, init] = sent[0] ?? [];
    assert.equal(address, `${ADDRESS}yomi`);
    assert.equal(init?.redirect, "manual");
    assert.equal(
      new Headers(init?.headers).get("authorization"),
      `Bearer ${TOKEN}`,
    );
    const away = yomiOf(ON, async () =>
      Response.redirect("https://elsewhere.example/", 307),
    );
    assert.ok(away);
    await assert.rejects(away(lines), /redirect/);
  });
});
