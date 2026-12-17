// `yomi`: what present_shapescript takes and writes with a fake synthesizer,
// the renderer's `/yomi`, and its host with a fake server and sound.

import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { encodeLineAudio } from "@gui-chat-plugin/shapescript";
import { renderService } from "../scripts/renderService";
import { puppeteerYomiHost, YOMI_SERVER } from "../scripts/yomiHost";
import { PRESENT_TOOL, serve, type ToolResult } from "../src/index";
import {
  serviceYomiHost,
  withoutRecordings,
  type YomiHost,
  type YomiSpoken,
} from "../src/yomi";

const tone = (samples: number): number[] =>
  Array.from({ length: samples }, (_, at) => Math.sin(at / 5) / 2);
const AUDIO = encodeLineAudio(tone(1600));
const WORDS = [
  { text: "今日は", reading: "きょうは" },
  { text: "。", reading: "" },
];
const LINE = { speaker: "host", at: 0.5, words: WORDS };
const SCRIPT = "cube";

const env = { view: async () => "<!doctype html>" };

async function ask(
  method: string,
  params: unknown,
  yomi?: YomiHost,
): Promise<unknown> {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    { ...env, ...(yomi ? { yomi } : {}) },
  );
  return ((await response.json()) as { result: unknown }).result;
}

const present = (args: object, yomi?: YomiHost): Promise<ToolResult> =>
  ask(
    "tools/call",
    {
      name: PRESENT_TOOL,
      arguments: { title: "A", script: SCRIPT, ...args },
    },
    yomi,
  ) as Promise<ToolResult>;

describe("present_shapescript's yomi", () => {
  it("is offered only where speech is configured", async () => {
    const offering = async (yomi?: YomiHost): Promise<string[]> => {
      const { tools } = (await ask("tools/list", {}, yomi)) as {
        tools: { name: string; inputSchema: { properties?: object } }[];
      };
      return tools
        .filter((tool) => "yomi" in (tool.inputSchema.properties ?? {}))
        .map((tool) => tool.name);
    };
    assert.deepEqual(await offering(), []);
    assert.deepEqual(await offering(async () => []), [PRESENT_TOOL]);
    const refused = await present({ yomi: [LINE] });
    assert.equal(refused.isError, true);
  });

  it("writes the lines and their recording, for the view alone", async () => {
    const asked: YomiSpoken[][] = [];
    const result = await present({ yomi: [LINE] }, async (lines) => {
      asked.push(lines);
      return [AUDIO];
    });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    assert.deepEqual(asked, [[{ words: WORDS }]]);
    const { script } = result._meta?.shape as { script: string };
    assert.equal(
      script,
      `dialogue {\n    line "host" at 0.500 "今日は。" reading "きょうは。" audio "${AUDIO}"\n}\n${SCRIPT}`,
    );
    const told = JSON.stringify([result.content, result.structuredContent]);
    assert.ok(!told.includes(AUDIO));
    assert.match(told, /sound button/);
  });

  it("refuses before anything is said", async () => {
    let requests = 0;
    const never: YomiHost = async () => {
      requests++;
      return [];
    };
    const word = (text: string, reading: string) => [
      { ...LINE, words: [{ text, reading }] },
    ];
    for (const args of [
      { yomi: [] },
      { yomi: word("あ".repeat(49), "あ") },
      { yomi: word("あ", "あ".repeat(65)) },
      { yomi: [LINE, LINE, LINE, LINE] },
      { yomi: [{ ...LINE, at: -1 }] },
      { yomi: [{ ...LINE, url: "https://elsewhere.example/" }] },
      { yomi: [{ ...LINE, speaker: 'a" audio "AAAA' }] },
      { yomi: word('a"\n}', "あ") },
      { yomi: word("a\\", "あ") },
      { yomi: word("今日", "kyou") },
      { yomi: word("今日", "") },
      { yomi: word("あ".repeat(81), "あ") },
      { yomi: [LINE], script: "nonsense" },
      {
        yomi: [LINE],
        script: 'dialogue {\n    line "host" at 0 "a"\n}\ncube',
      },
    ]) {
      const result = await present(args, never);
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.equal(requests, 0);
    }
  });

  it("shows nothing when the speech fails or is not a recording", async () => {
    const hosts: YomiHost[] = [
      async () => {
        throw new Error("down");
      },
      async () => [],
      async () => ['AAAA" \n}'],
      async () => [encodeLineAudio(tone(100_000)).repeat(2)],
      // Within a line's most, and past what a model may be.
      async () => [encodeLineAudio(tone(180_000))],
    ];
    for (const host of hosts) {
      const result = await present({ yomi: [LINE] }, host);
      assert.equal(result.isError, true);
      assert.equal(result._meta, undefined);
    }
  });

  it("leaves long recordings out of a source the assistant reads", () => {
    const script = `line "a" at 0 "b" audio "${"A".repeat(2000)}"`;
    assert.equal(
      withoutRecordings(script),
      'line "a" at 0 "b" /* recording omitted */',
    );
  });
});

const TOKEN = "0123456789abcdefghijklmnopqrstuv";

async function served(
  yomi: YomiHost | undefined,
  use: (base: string) => Promise<void>,
): Promise<void> {
  const server = renderService({
    token: TOKEN,
    host: async () => assert.fail("asked to draw"),
    log() {},
    ...(yomi ? { yomi } : {}),
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const post = (base: string, body: unknown, token = TOKEN): Promise<Response> =>
  fetch(`${base}/yomi`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

const JOB = { lines: [{ words: WORDS }] };

describe("the renderer's /yomi", () => {
  it("is not there unless asked for", () =>
    served(undefined, async (base) => {
      assert.equal((await post(base, JOB)).status, 404);
    }));

  it("answers the client, wants its token and a whole job", () =>
    served(
      async () => [AUDIO],
      async (base) => {
        const client = serviceYomiHost({
          fetch: async (request) =>
            post(base, JSON.parse(await request.text())),
        });
        assert.deepEqual(await client(JOB.lines), [AUDIO]);
        assert.equal((await post(base, JOB, "wrong")).status, 401);
        assert.equal((await post(base, { ...JOB, url: "x" })).status, 400);
        assert.equal((await post(base, { lines: [] })).status, 400);
      },
    ));

  it("says one job at a time", async () => {
    let finish = (): void => {};
    let started = (): void => {};
    const running = new Promise<void>((done) => (started = done));
    await served(
      () =>
        new Promise<string[]>((done) => {
          finish = () => done([AUDIO]);
          started();
        }),
      async (base) => {
        const first = post(base, JOB);
        await running;
        assert.equal((await post(base, JOB)).status, 503);
        finish();
        assert.equal((await first).status, 200);
      },
    );
  });
});

describe("the renderer's speech", () => {
  const planned = (plans: unknown): typeof fetch =>
    (async (address, init) => {
      assert.equal(address, YOMI_SERVER);
      assert.equal(init?.redirect, "error");
      return Response.json({ result: { _meta: { plans } } });
    }) as typeof fetch;

  it("sends the words, and encodes each plan's sound", async () => {
    const host = puppeteerYomiHost({
      send: planned([{ plan: 1 }]),
      synthesize: async (plans) => {
        assert.deepEqual(plans, [{ plan: 1 }]);
        return [tone(1600)];
      },
    });
    assert.deepEqual(await host(JOB.lines), [AUDIO]);
  });

  it("refuses a plan or a sound that is not one for each line", async () => {
    for (const [plans, sounds] of [
      [[], [tone(1600)]],
      [["text"], [tone(1600)]],
      [[{}], []],
      [[{}], [tone(10)]],
      [[{}], [tone(200_000)]],
    ] as const) {
      const host = puppeteerYomiHost({
        send: planned(plans),
        synthesize: async () => sounds.map((sound) => [...sound]),
      });
      await assert.rejects(host(JOB.lines));
    }
  });
});
