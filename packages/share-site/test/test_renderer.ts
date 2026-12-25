// The site's speech endpoint (`YOMI` "on"): `/yomi` at an HTTPS address named
// by two secrets, and nothing else there. (`YOMI` "view" is in test_yomi.ts.)

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { yomiOf } from "../src/renderer";

const ADDRESS = "https://renderer.example/";
const TOKEN = "0123456789abcdefghijklmnopqrstuv";
const PAIR = { ANIMATION_URL: ADDRESS, ANIMATION_TOKEN: TOKEN };

describe("the site's speech", () => {
  const ON = { ...PAIR, YOMI: "on" };
  const lines = [{ words: [{ text: "あ", reading: "あ" }] }];

  it("is off unless asked for, with the HTTPS secrets safely set", () => {
    for (const bindings of [
      PAIR,
      { ...PAIR, YOMI: "off" },
      { YOMI: "on" },
      { YOMI: "on", ANIMATION_URL: ADDRESS },
      { YOMI: "on", ANIMATION_TOKEN: TOKEN },
      { ...ON, ANIMATION_TOKEN: "short" },
      { ...ON, ANIMATION_URL: "http://renderer.example/" },
      { ...ON, ANIMATION_URL: "https://a:b@renderer.example/" },
      { ...ON, ANIMATION_URL: "nonsense" },
      // Each mode has its own pair, and neither falls back to the other's.
      { ...PAIR, YOMI: "view" },
      {
        YOMI: "on",
        YOMI_ORIGIN: "https://speech.example",
        YOMI_SERVICE_KEY: "service-key",
      },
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

  it("asks nothing but /yomi, wherever the address ends", async () => {
    for (const [ANIMATION_URL, asked] of [
      ["https://renderer.example", "https://renderer.example/yomi"],
      ["https://renderer.example/base//", "https://renderer.example/base/yomi"],
    ] as const) {
      const sent: string[] = [];
      const host = yomiOf({ ...ON, ANIMATION_URL }, async (address) => {
        sent.push(address);
        return Response.json({ audio: ["AAAA"] });
      });
      assert.ok(host);
      await host(lines);
      assert.deepEqual(sent, [asked]);
    }
  });
});
