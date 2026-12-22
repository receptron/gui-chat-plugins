// `yomi`: what present_shapescript takes and writes with a fake synthesizer,
// the renderer's `/yomi`, and its host with a fake server and sound.

import { castVoice } from "../src/characters";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { encodeLineAudio } from "@gui-chat-plugin/shapescript";
import { renderService } from "../scripts/renderService";
import { puppeteerYomiHost, YOMI_SERVER } from "../scripts/yomiHost";
import {
  CHECK_TOOL,
  GUIDE_TOOL,
  PRESENT_TOOL,
  serve,
  type ToolResult,
} from "../src/index";
import {
  MOST_YOMI_AT,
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
      { yomi: [{ ...LINE, voice: "unknown" }] },
      { yomi: word("あ".repeat(49), "あ") },
      { yomi: word("あ", "あ".repeat(65)) },
      { yomi: [{ ...LINE, accent: "今日は:?" }] },
      { yomi: [{ ...LINE, ys: "ja /<a:0>a<t:あ>/" }] },
      { yomi: Array(11).fill(LINE) },
      { yomi: [{ ...LINE, at: -1 }] },
      { yomi: [{ ...LINE, at: MOST_YOMI_AT + 0.001 }] },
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

  it("resolves spoken gestures during preflight and in the voiced script", async () => {
    const script = `vrm "Ani.vrm" {
      name "host"
      idle natural duration 5 intensity 0.4
      gesture present left on "今日" offset -0.15 duration 1
    }`;
    const result = await present({ script, yomi: [LINE] }, async () => [
      { version: 2, ys: "ja /<a:2H>kʲoɯwa<t:今日は。> ↘/" },
    ]);
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    assert.ok(
      (result._meta?.shape as { script: string }).script.includes(
        "gesture present",
      ),
    );
  });

  it("accepts phrase accents or inline ys and stores v2 without token timing", async () => {
    const ys = "ja /<a:2H>kʲoɯwa<t:今日は。> ↘/";
    const plan = {
      version: 2 as const,
      ys,
      text: "今日は。",
      reading: "キョウワ",
    };
    const result = await present(
      {
        yomi: [
          { ...LINE, accent: "今日は:2H" },
          { speaker: "host", at: 2, ys, voice: "eri" },
        ],
      },
      async (lines) => {
        assert.deepEqual(lines, [
          { words: WORDS, accent: "今日は:2H" },
          { ys },
        ]);
        return [plan, plan];
      },
    );
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    const { script } = result._meta?.shape as { script: string };
    assert.ok(
      script.includes(
        'at 2.000 "今日は。" reading "キョウワ" yomi "' + ys + '" voice "eri"',
      ),
    );
    assert.doesNotMatch(script, / ids | steps /);
  });

  it("writes a speech plan compactly, with the words and reading", async () => {
    const plan = {
      version: 1 as const,
      ys: "ja /キョ'ーワ/",
      ids: [0, 57, 0],
      steps: [13, 3, 4],
    };
    const result = await present({ yomi: [LINE] }, async () => [plan]);
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    const { script } = result._meta?.shape as { script: string };
    assert.equal(
      script,
      `dialogue {\n    line "host" at 0.500 "今日は。" reading "きょうは。" yomi "ja /キョ'ーワ/" ids "0 57 0" steps "13 3 4"\n}\n${SCRIPT}`,
    );
  });

  it("shows nothing for a plan that is not safe to write", async () => {
    const plan = { version: 1, ys: "ja /a/", ids: [0], steps: [13] };
    for (const bad of [
      { ...plan, ys: 'ja /a" audio "/' },
      { ...plan, ids: [0, 1] },
      { ...plan, ids: [1.5] },
      { ...plan, steps: [481] },
      { ...plan, version: 2 },
    ]) {
      const host = (async () => [bad]) as unknown as YomiHost;
      const result = await present({ yomi: [LINE] }, host);
      assert.equal(result.isError, true, JSON.stringify(bad));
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

const directive = (lines: unknown = [LINE]): string =>
  `// @yomi ${JSON.stringify(lines)}`;
const INLINE = `\n${directive()}\n${SCRIPT}`;

const tool = (
  name: string,
  args: object,
  yomi?: YomiHost,
): Promise<ToolResult> =>
  ask("tools/call", { name, arguments: args }, yomi) as Promise<ToolResult>;

describe("a script's // @yomi line", () => {
  let requests = 0;
  const counted: YomiHost = async () => {
    requests++;
    return [AUDIO];
  };

  it("says the lines with only a title and a script, keeping line numbers", async () => {
    const asked: YomiSpoken[][] = [];
    const result = await present({ script: INLINE }, async (lines) => {
      asked.push(lines);
      return [AUDIO];
    });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    assert.deepEqual(asked, [[{ words: WORDS }]]);
    const { script } = result._meta?.shape as { script: string };
    assert.equal(
      script,
      `dialogue {\n    line "host" at 0.500 "今日は。" reading "きょうは。" audio "${AUDIO}"\n}\n\n\n${SCRIPT}`,
    );
  });

  it("is validated by a check, which says nothing", async () => {
    requests = 0;
    const result = await tool(CHECK_TOOL, { script: INLINE }, counted);
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    assert.equal(result.structuredContent?.speechPending, true);
    assert.match(JSON.stringify(result.content), /Speech is pending/);
    assert.equal(requests, 0);
  });

  it("is refused, not ignored, by a check and a showing alike", async () => {
    requests = 0;
    const dialogue = 'dialogue {\n    line "host" at 0 "a"\n}';
    for (const script of [
      `${SCRIPT}\n${directive()}`,
      `// a comment\n${directive()}\n${SCRIPT}`,
      `// @yomi\n${SCRIPT}`,
      `// @yomi [\n${SCRIPT}`,
      `${directive([])}\n${SCRIPT}`,
      `${directive()}\n${directive()}\n${SCRIPT}`,
      `${directive()}\n${dialogue}\n${SCRIPT}`,
      `${directive()}\n${SCRIPT}\n//${"a".repeat(200_000)}`,
    ]) {
      for (const name of [CHECK_TOOL, PRESENT_TOOL]) {
        const result = await tool(name, { title: "A", script }, counted);
        assert.ok(
          result.isError || result.structuredContent?.ok === false,
          `${name} ${script.slice(0, 80)}`,
        );
        assert.equal(result._meta, undefined);
      }
    }
    for (const result of [
      await present({ script: INLINE, yomi: [LINE] }, counted),
      await present({ script: INLINE }),
      await tool(CHECK_TOOL, { script: INLINE }),
    ]) {
      assert.equal(result.isError, true);
      assert.equal(result._meta, undefined);
    }
    assert.equal(requests, 0);
  });

  it("takes no other comment as asking for speech", async () => {
    requests = 0;
    for (const script of [
      `// yomi [1]\n${SCRIPT}`,
      `// @yomiko\n${SCRIPT}`,
      `${SCRIPT} // @yomi [1]`,
    ]) {
      const result = await present({ script }, counted);
      assert.equal(result.isError, undefined, JSON.stringify(result.content));
    }
    assert.equal(requests, 0);
  });

  it("is in the guide, runnable, only where speech is configured", async () => {
    const read = async (yomi?: YomiHost): Promise<string> =>
      (
        (await tool(GUIDE_TOOL, { topic: "full" }, yomi)).content[0] as {
          text: string;
        }
      ).text;
    assert.ok(!(await read()).includes("// @yomi"));
    const example = /```\n(\/\/ @yomi [\s\S]*?)\n```/.exec(
      await read(counted),
    )?.[1];
    const result = await present({ script: example }, counted);
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
  });
});

describe("a camera the engine does not use", () => {
  const scene = (camera: string): string =>
    `${camera}vrm "Ani.vrm" {\n    name "ani"\n    motion "Talk.vrma" speed 1.4\n    gaze camera duration 7.8\n    face {\n        key 0 mouth a\n    }\n}`;
  const BAD = scene("camera {\n    position 0 1.4 2.8\n    fov 35\n}\n");

  it("is refused by a check and a showing, before anything is said", async () => {
    let requests = 0;
    const never: YomiHost = async () => {
      requests++;
      return [AUDIO];
    };
    const unplaced = scene("camera {\n    fov 0.2\n}\n");
    const keyed = scene(
      "camera {\n    position 0 1.4 2.8\n    key 0 fov 35\n}\n",
    );
    for (const script of [BAD, keyed, scene(""), unplaced]) {
      for (const [name, args] of [
        [CHECK_TOOL, { script }],
        [CHECK_TOOL, { script: `${directive()}\n${script}` }],
        [PRESENT_TOOL, { script }],
        [PRESENT_TOOL, { script: `${directive()}\n${script}` }],
        [PRESENT_TOOL, { script, yomi: [LINE] }],
      ] as const) {
        const result = await tool(name, { title: "A", ...args }, never);
        const said = JSON.stringify(result.content);
        assert.ok(
          result.isError || result.structuredContent?.ok === false,
          said,
        );
        assert.match(said, /35\/180 = 0\.194444/);
        assert.match(said, /target 0 1\.1 0/);
        assert.equal(result._meta, undefined);
      }
    }
    assert.equal(requests, 0);
  });

  it("still advises on calm speech, and not of silence beside // @yomi", async () => {
    const script = `${directive()}\n${BAD}`;
    const said = JSON.stringify(
      (await tool(CHECK_TOOL, { script }, async () => [AUDIO])).content,
    );
    assert.match(said, /do not use `Talk\.vrma`, even at `speed 1`/);
    assert.doesNotMatch(said, /Mouth keys make no sound/);
  });

  it("leaves other camera warnings, and expressive Talk, alone", async () => {
    const script = scene(
      "camera {\n    position 0 1.4 2.8\n    fov 0.194444\n    width 100\n}\n",
    );
    const result = await present({ script });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    assert.match(JSON.stringify(result.content), /width/);
  });

  it("is not in the guide's quiet examples, which build cleanly", async () => {
    const [said] = (
      await tool(GUIDE_TOOL, { topic: "full" }, async () => [AUDIO])
    ).content;
    const guide = said?.type === "text" ? said.text : "";
    const examples = [...guide.matchAll(/```\n([\s\S]*?)\n```/g)]
      .map((found) => found[1] as string)
      .filter((one) => /^(\/\/ @yomi|dialogue)/.test(one));
    assert.equal(examples.length, 2);
    for (const script of examples) {
      assert.doesNotMatch(script, /motion|Talk/);
      const result = await tool(CHECK_TOOL, { script }, async () => [AUDIO]);
      assert.equal(result.structuredContent?.ok, true);
      assert.doesNotMatch(
        JSON.stringify(result.content),
        /Not rendered|Advice:|Correct each warning/,
      );
    }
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

it("maps speaker aliases to character voices", () => {
  for (const name of [
    "hatena_sensei",
    "はてな先生",
    "ハテナ先生",
    "HatenaSensei",
  ])
    assert.equal(castVoice(name), "elder");
  assert.equal(castVoice("Ani"), "heroine");
  assert.equal(castVoice("guest"), undefined);
});
