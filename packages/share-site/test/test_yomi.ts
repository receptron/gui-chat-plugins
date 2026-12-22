// Speech made in the view: the files it is made with, the plans asked for it,
// and the script that seeds the files.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { AvatarBucket } from "../src/avatars";
import { yomiOf } from "../src/renderer";
import { CHIBI_FILES, YOMI_FILES, yomiAsset } from "../src/yomiAssets";
import { viewYomiHost, type Send } from "../src/yomiPlans";

const SITE = "https://share.mulmocast.com";

const bucketOf = (asked: string[]): AvatarBucket => ({
  put: async () => assert.fail("written"),
  delete: async () => assert.fail("deleted"),
  get: async (key) => {
    asked.push(key);
    return { body: new Blob(["bytes"]).stream() };
  },
});

describe("the speech files", () => {
  const ask = (path: string, method = "GET", asked: string[] = []) =>
    yomiAsset(new Request(`${SITE}${path}`, { method }), bucketOf(asked), SITE);

  it("serves only the pinned Chibi modules and license on their own prefix", async () => {
    for (const [file, type] of CHIBI_FILES) {
      const path = "/yomi/chibi-0.2.0/" + file;
      const keys: string[] = [];
      const res = await ask(path, "GET", keys);
      assert.deepEqual(keys, [path.slice(1)]);
      assert.equal(res?.headers.get("content-type"), type);
      assert.match(res?.headers.get("link") ?? "", /CHIBI-LICENSE/);
      assert.equal((await ask("/yomi/v2/" + file))?.status, 404);
    }
    assert.equal((await ask("/yomi/chibi-0.2.0/lib/core.mjs"))?.status, 404);
  });

  it("reads v2 from its own bucket prefix", async () => {
    const asked: string[] = [];
    assert.equal(
      (await ask("/yomi/v2/lib/core.mjs", "GET", asked))?.status,
      200,
    );
    assert.deepEqual(asked, ["yomi/v2/lib/core.mjs"]);
  });

  it("serves each with its type, for any page, for good", async () => {
    assert.equal(YOMI_FILES.size, 16);
    assert.equal(YOMI_FILES.get("NOTICE.txt"), "text/plain; charset=utf-8");
    for (const [file, type] of YOMI_FILES) {
      const asked: string[] = [];
      const answered = await ask(`/yomi/v1/${file}`, "GET", asked);
      assert.ok(answered);
      assert.equal(answered.status, 200, file);
      assert.deepEqual(asked, [`yomi/v1/${file}`]);
      assert.equal(await answered.text(), "bytes");
      assert.equal(answered.headers.get("content-type"), type);
      assert.equal(answered.headers.get("access-control-allow-origin"), "*");
      assert.equal(
        answered.headers.get("access-control-allow-credentials"),
        null,
      );
      assert.equal(
        answered.headers.get("cache-control"),
        "public, max-age=31536000, immutable",
      );
      assert.equal(answered.headers.get("x-content-type-options"), "nosniff");
      assert.equal(
        answered.headers.get("link"),
        '</yomi/v1/NOTICE.txt>; rel="license"',
      );
    }
    assert.equal(
      YOMI_FILES.get("ort/ort-wasm-simd-threaded.wasm"),
      "application/wasm",
    );
  });

  it("answers HEAD with no body", async () => {
    const answered = await ask("/yomi/v1/word_gain.mjs", "HEAD");
    assert.ok(answered);
    assert.equal(answered.status, 200);
    assert.equal(answered.body, null);
  });

  it("reads nothing it does not name", async () => {
    const asked: string[] = [];
    for (const path of [
      "/yomi/v1/",
      "/yomi/v1/other.mjs",
      "/yomi/v1/lib%2Fcore.mjs",
      "/yomi/v1/word_gain.mjs/",
    ])
      assert.equal((await ask(path, "GET", asked))?.status, 404, path);
    assert.deepEqual(asked, []);
  });

  it("leaves everything else to the site", async () => {
    const file = "/yomi/v1/word_gain.mjs";
    assert.equal(await ask(file, "POST"), null);
    assert.equal(await ask("/yomi/v3/word_gain.mjs"), null);
    assert.equal(
      await yomiAsset(
        new Request(`https://shapescript.mulmocast.com${file}`),
        bucketOf([]),
        SITE,
      ),
      null,
    );
  });

  it("is a 404 where there is no bucket", async () => {
    const request = new Request(`${SITE}/yomi/v1/word_gain.mjs`);
    assert.equal((await yomiAsset(request, undefined))?.status, 404);
  });
});

const LINES = [{ words: [{ text: "あ", reading: "あ" }] }];
const PLAN = { version: 1, ys: "ja a", ids: [0, 1, 0], steps: [3, 3, 3] };
const answering = (result: unknown) => async () =>
  Response.json({ jsonrpc: "2.0", id: 1, result });

const VIEW = {
  YOMI: "view",
  YOMI_ORIGIN: "https://speech.example",
  YOMI_SERVICE_KEY: "service-key",
};
const SERVER = { address: "https://speech.example/mcp", key: "service-key" };

describe("the view's speech plans", () => {
  it("is off without a bare HTTPS origin elsewhere and a key", () => {
    assert.equal(
      yomiOf({ YOMI: "view", YOMI_SERVICE_KEY: VIEW.YOMI_SERVICE_KEY }),
      undefined,
    );
    const origins = [
      "",
      "nonsense",
      "speech.example",
      "http://speech.example",
      "https://a:b@speech.example",
      "https://a@speech.example",
      "https://@speech.example",
      "https://speech.example/mcp",
      "https://speech.example//",
      "https://speech.example/.",
      "https://speech.example?",
      "https://speech.example?a=1",
      "https://speech.example#",
      "https://speech.example#a",
      SITE,
      `${SITE}./`,
      "https://shapescript.mulmocast.com",
    ];
    for (const YOMI_ORIGIN of origins)
      assert.equal(
        yomiOf({ ...VIEW, YOMI_ORIGIN }),
        undefined,
        String(YOMI_ORIGIN),
      );
    assert.equal(
      yomiOf({ YOMI: "view", YOMI_ORIGIN: VIEW.YOMI_ORIGIN }),
      undefined,
    );
    assert.equal(yomiOf({ ...VIEW, YOMI_SERVICE_KEY: "" }), undefined);
  });

  it("takes the origin with its slash", async () => {
    const sent: string[] = [];
    const host = yomiOf(
      { ...VIEW, YOMI_ORIGIN: `${VIEW.YOMI_ORIGIN}/` },
      async (address) => {
        sent.push(address);
        return Response.json({ result: { _meta: { plans: [PLAN] } } });
      },
    );
    assert.ok(host);
    await host(LINES);
    assert.deepEqual(sent, [SERVER.address]);
  });

  it("is what YOMI=view gives, with no renderer", async () => {
    const sent: [string, RequestInit][] = [];
    const host = yomiOf(VIEW, async (address, init) => {
      sent.push([address, init]);
      return Response.json({
        result: { _meta: { plans: [{ ...PLAN, text: "あ", reading: "ア" }] } },
      });
    });
    assert.ok(host);
    const words = LINES.flatMap((line) => line.words);
    const extra = { words, speaker: "Ani", at: 1 };
    assert.deepEqual(await host([extra]), [PLAN]);
    const [address, init] = sent[0] ?? [];
    assert.equal(address, SERVER.address);
    assert.equal(
      new Headers(init?.headers).get("x-yomi-service-key"),
      VIEW.YOMI_SERVICE_KEY,
    );
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "manual");
    assert.ok(init?.signal);
    assert.equal(new Headers(init?.headers).get("authorization"), null);
    assert.equal(new Headers(init?.headers).get("cookie"), null);
    assert.deepEqual(JSON.parse(String(init?.body)), {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "speak_japanese",
        arguments: { lines: [{ ...LINES[0], accent: "あ:0" }] },
      },
    });
  });

  it("keeps the reader's v2 text and reading for inline ys", async () => {
    const ys = "ja /<a:0>a<t:あ>/";
    const plan = { version: 2, ys, text: "あ", reading: "ア" };
    const host = viewYomiHost(SERVER, answering({ _meta: { plans: [plan] } }));
    assert.deepEqual(await host([{ ys }]), [plan]);
  });

  it("refuses what is not a plan for each line", async () => {
    const plans = (...list: unknown[]) => answering({ _meta: { plans: list } });
    const sends: Send[] = [
      answering({}),
      answering({ isError: true, _meta: { plans: [PLAN] } }),
      plans(),
      plans(PLAN, PLAN),
      plans(null),
      plans({ ...PLAN, version: 2 }),
      plans({ ...PLAN, ys: 1 }),
      plans({ ...PLAN, ids: ["0"] }),
      plans({ ...PLAN, steps: undefined }),
      async () => new Response("nonsense"),
      async () => new Response("{}", { status: 500 }),
      async () => new Response("x".repeat(2 * 1024 * 1024 + 1)),
    ];
    for (const send of sends)
      await assert.rejects(viewYomiHost(SERVER, send)(LINES));
  });

  it("refuses a redirect", async () => {
    const host = viewYomiHost(SERVER, async () =>
      Response.redirect("https://elsewhere.example/", 307),
    );
    await assert.rejects(host(LINES), /redirect/);
  });

  it("keeps line order across two speech requests", async () => {
    const counts: number[] = [];
    const host = viewYomiHost(SERVER, async (_, init) => {
      const { lines } = JSON.parse(String(init.body)).params.arguments;
      counts.push(lines.length);
      const plans = lines.map(() => ({ ...PLAN, ys: "ja " + counts.length }));
      return answering({ _meta: { plans } })();
    });
    const result = await host(Array(8).fill(LINES[0]));
    assert.deepEqual(counts, [5, 3]);
    assert.deepEqual(
      result.map((p) => p.ys),
      ["ja 1", "ja 1", "ja 1", "ja 1", "ja 1", "ja 2", "ja 2", "ja 2"],
    );
  });

  it("sends nothing past its bounds", async () => {
    const host = viewYomiHost(SERVER, async () => assert.fail("sent"));
    await assert.rejects(host([]), /1 to 10/);
    await assert.rejects(host(Array(11).fill(LINES[0])));
    const long = { text: "あ".repeat(20_000), reading: "あ" };
    await assert.rejects(host([{ words: [long] }]), /too large/);
  });

  it("gives up in time", async () => {
    // (A timeout signal alone does not keep Node running.)
    const running = setTimeout(() => {}, 5_000);
    const host = viewYomiHost(
      SERVER,
      (_address, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
      5,
    );
    await assert.rejects(host(LINES), /aborted/);
    clearTimeout(running);
  });
});

describe("seeding the speech files", () => {
  const script = fileURLToPath(
    new URL("../scripts/seed-yomi.mjs", import.meta.url),
  );
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

  it("has the files the site serves", () => {
    const text = readFileSync(script, "utf8");
    const named = [
      ...text
        .slice(0, text.indexOf("const CHIBI ="))
        .matchAll(/^ {4}"([\w./-]+\.\w+)",$/gm),
    ].map((found) => found[1]);
    assert.deepEqual(named, [...YOMI_FILES.keys()]);
  });

  it("stops at a file of other bytes, or none", () => {
    const directory = mkdtempSync(join(tmpdir(), "test-yomi-"));
    try {
      assert.notEqual(run(directory).status, 0);
      writeFileSync(join(directory, "prosody_runtime.mjs"), "other");
      const other = run(directory);
      assert.notEqual(other.status, 0);
      assert.match(other.stderr, /prosody_runtime\.mjs: SHA-256/);
      assert.match(run().stderr, /usage/);
      assert.match(run(directory, "--remote").stderr, /usage/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
