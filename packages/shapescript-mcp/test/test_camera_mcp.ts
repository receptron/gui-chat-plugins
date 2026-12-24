// Camera shots and a script's camera timeline over MCP: the library listed,
// searched and written out as a `camera` block that builds, and the key
// times, cuts and duration of ONE script read off it as it is built.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CAMERA_SHOT_NAMES,
  cameraShot,
  getCameraShot,
} from "@gui-chat-plugin/shapescript";
import {
  CHECK_TOOL,
  GET_SHOT_TOOL,
  LIST_SHOTS_TOOL,
  MOST_SCRIPT_BYTES,
  SEARCH_SHOTS_TOOL,
  TIMELINE_TOOL,
  serve,
  type McpEnv,
  type ScriptTimeline,
  type ToolResult,
} from "../src/index";

const env: McpEnv = { view: async () => "<title>view</title>" };

async function ask<T>(method: string, params: unknown = {}): Promise<T> {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
  );
  assert.equal(response.status, 200);
  const answered = (await response.json()) as { result?: T; error?: unknown };
  assert.equal(answered.error, undefined, JSON.stringify(answered.error));
  return answered.result as T;
}

const callTool = (name: string, args: unknown = {}) =>
  ask<ToolResult>("tools/call", { name, arguments: args });
const wordsOf = (result: ToolResult): string =>
  result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");

/** What a call that worked answers: its JSON, which its text also says. */
async function answered<T>(name: string, args: unknown = {}): Promise<T> {
  const result = await callTool(name, args);
  assert.ok(!result.isError, wordsOf(result));
  assert.deepEqual(JSON.parse(wordsOf(result)), result.structuredContent);
  return result.structuredContent as T;
}

/** What a call that was refused says, and the data it says it with. */
async function refused(
  name: string,
  args: unknown,
): Promise<{ words: string; data: Record<string, unknown> | undefined }> {
  const result = await callTool(name, args);
  assert.equal(result.isError, true, wordsOf(result));
  return { words: wordsOf(result), data: result.structuredContent };
}

type Summary = { name: string; aliases: string[]; params?: unknown };
type Shots = { shots: Summary[] };
type Shot = {
  shot: { name: string; params: { name: string }[] };
  generated: {
    script: string;
    ease: string;
    unit: string;
    start: number;
    end: number;
    keys: unknown[];
  } | null;
  issues?: string[];
};

/** A cube that slides for `seconds`, named "lead". */
const lead = (seconds: number): string => `animate {
    name "lead"
    key 0 position 0 0 0
    key ${seconds} position 2 0 0
    cube {
        size 1
    }
}`;

describe("the camera tools", () => {
  it("are listed for every deployment, read-only and without a view", async () => {
    const { tools } = await ask<{
      tools: {
        name: string;
        annotations: { readOnlyHint: boolean };
        inputSchema: { additionalProperties: boolean };
        _meta?: unknown;
      }[];
    }>("tools/list");
    for (const name of [
      LIST_SHOTS_TOOL,
      SEARCH_SHOTS_TOOL,
      GET_SHOT_TOOL,
      TIMELINE_TOOL,
    ]) {
      const tool = tools.find((one) => one.name === name);
      assert.ok(tool, name);
      assert.equal(tool.annotations.readOnlyHint, true, name);
      assert.equal(tool.inputSchema.additionalProperties, false, name);
      assert.equal(tool._meta, undefined, name);
    }
  });
});

describe("list_shots and search_shots", () => {
  it("lists every shot of the library, without its options", async () => {
    const { shots } = await answered<Shots>(LIST_SHOTS_TOOL);
    assert.deepEqual(
      shots.map((shot) => shot.name),
      [...CAMERA_SHOT_NAMES],
    );
    for (const shot of shots) assert.equal(shot.params, undefined, shot.name);
  });

  it("finds a shot by an alias, the best match first", async () => {
    const { shots } = await answered<Shots>(SEARCH_SHOTS_TOOL, {
      query: "vertigo",
    });
    assert.equal(shots[0]?.name, "dolly-zoom");
  });

  it("answers an empty list where nothing matches", async () => {
    assert.deepEqual(
      await answered<Shots>(SEARCH_SHOTS_TOOL, { query: "zzzz" }),
      { shots: [] },
    );
  });

  it("refuses a query that is not words", async () => {
    for (const query of [undefined, "", "   ", 3, "x".repeat(101)]) {
      const { words } = await refused(SEARCH_SHOTS_TOOL, { query });
      assert.match(words, /No search was made/);
    }
  });
});

describe("get_shot", () => {
  it("answers a shot's options and its camera block from the defaults", async () => {
    const { shot, generated } = await answered<Shot>(GET_SHOT_TOOL, {
      name: "orbit",
    });
    assert.deepEqual(shot, getCameraShot("orbit"));
    const made = cameraShot("orbit");
    assert.equal(generated?.script, made.script);
    assert.deepEqual(generated?.keys, made.keys);
    assert.equal(generated?.end, made.end);
  });

  it("takes an alias and options, and writes them into the source", async () => {
    const options = { distance: 9, toDistance: 3, duration: 2, start: 1 };
    const { shot, generated } = await answered<Shot>(GET_SHOT_TOOL, {
      name: "Push In",
      options,
    });
    assert.equal(shot.name, "dolly-in");
    assert.equal(generated?.script, cameraShot("dolly-in", options).script);
    assert.equal(generated?.start, 1);
    assert.equal(generated?.end, 3);
  });

  it("generates source that builds as it is", async () => {
    const { generated } = await answered<Shot>(GET_SHOT_TOOL, {
      name: "path",
      options: {
        points: [
          [0, 2, 8],
          [6, 3, 0],
          [0, 2, -8],
        ],
        target: "lead",
      },
    });
    assert.ok(generated);
    const built = await callTool(CHECK_TOOL, {
      script: `cube {\n    name "lead"\n    size 1\n}\n${generated.script}`,
    });
    assert.ok(!built.isError, wordsOf(built));
  });

  it("answers the options of a shot that defaults alone cannot write", async () => {
    const { shot, generated, issues } = await answered<Shot>(GET_SHOT_TOOL, {
      name: "path",
    });
    assert.ok(shot.params.some((param) => param.name === "points"));
    assert.equal(generated, null);
    assert.match(issues?.join("\n") ?? "", /points/);
  });

  it("names everything wrong with the options at once and writes nothing", async () => {
    const { words, data } = await refused(GET_SHOT_TOOL, {
      name: "orbit",
      options: { radius: -1, sweeep: 2 },
    });
    assert.match(words, /No camera was written/);
    assert.match(words, /radius/);
    assert.match(words, /sweeep/);
    assert.equal((data?.issues as string[]).length, 2);
    assert.equal("generated" in (data ?? {}), false);
  });

  it("refuses a name it does not have, and says the ones it has", async () => {
    const { words } = await refused(GET_SHOT_TOOL, { name: "barrel-roll" });
    for (const name of CAMERA_SHOT_NAMES) assert.ok(words.includes(name), name);
    for (const args of [{}, { name: 7 }, { name: "orbit", options: [1] }])
      assert.match((await refused(GET_SHOT_TOOL, args)).words, /^No /);
  });
});

describe("get_timeline", () => {
  const timelineOf = (script: string) =>
    answered<ScriptTimeline>(TIMELINE_TOOL, { script });

  it("takes one script and nothing else", async () => {
    const { tools } = await ask<{
      tools: { name: string; inputSchema: Record<string, unknown> }[];
    }>("tools/list");
    const tool = tools.find((one) => one.name === TIMELINE_TOOL);
    assert.deepEqual(tool?.inputSchema, {
      type: "object",
      properties: {
        script: {
          type: "string",
          minLength: 1,
          description: "The Mulmo3DScript source: one script, whole.",
        },
      },
      required: ["script"],
      additionalProperties: false,
    });
  });

  it("reads the camera's key times and cuts, and the model's duration", async () => {
    const read = await timelineOf(`${lead(6)}
camera {
    position 0 2 8
    target "lead"
    key 1 position 0 2 8
    key 3 position 4 2 6 fov 0.2
    key 3 cut position -4 2 6
    key 5 position 0 3 9
}`);
    assert.deepEqual(read, {
      duration: 6,
      camera: {
        ease: "linear",
        // (The block's own `position` and `target` lines are where it opens,
        // not keys.)
        keys: [
          { time: 1, cut: false, sets: ["position"] },
          { time: 3, cut: false, sets: ["position", "fov"] },
          { time: 3, cut: true, sets: ["position"] },
          { time: 5, cut: false, sets: ["position"] },
        ],
        cuts: [3],
        end: 5,
        follows: ["lead"],
      },
      warnings: [],
    });
  });

  it("tells the block's own lines from its keys, whatever a key gave", async () => {
    const keysOf = async (...lines: string[]) =>
      (
        await timelineOf(
          `${lead(4)}\ncamera {\n${lines.map((line) => `    ${line}`).join("\n")}\n}`,
        )
      ).camera?.keys;
    // A key that named nothing in the model gave nothing: the opening is
    // still no key.
    assert.deepEqual(
      await keysOf(
        "position 0 2 8",
        'key 1 target "nobody"',
        "key 2 position 0 2 4",
      ),
      [{ time: 2, cut: false, sets: ["position"] }],
    );
    // A key at 0 s beside an own line of something else: the key gives what
    // it wrote, and no more.
    assert.deepEqual(
      await keysOf("position 0 2 8", "key 0 fov 0.2", "key 2 position 0 2 4"),
      [
        { time: 0, cut: false, sets: ["fov"] },
        { time: 2, cut: false, sets: ["position"] },
      ],
    );
    // A key at 0 s of what the block's own line also gives is the key.
    assert.deepEqual(
      await keysOf("position 0 2 8", "key 0 position 0 2 6", "key 2 fov 0.2"),
      [
        { time: 0, cut: false, sets: ["position"] },
        { time: 2, cut: false, sets: ["fov"] },
      ],
    );
  });

  it("reads the keys of a shot that get_shot wrote", async () => {
    const { generated } = await answered<Shot>(GET_SHOT_TOOL, {
      name: "dolly-in",
      options: { start: 1, duration: 2 },
    });
    assert.ok(generated);
    const { duration, camera } = await timelineOf(
      `${lead(4)}\n${generated.script}`,
    );
    assert.equal(duration, 4);
    assert.equal(camera?.keys[0]?.time, generated.start);
    assert.equal(camera?.keys.at(-1)?.time, generated.end);
    assert.equal(camera?.end, generated.end);
    assert.equal(camera?.keys.length, generated.keys.length);
  });

  it("gives a key written in beats its seconds", async () => {
    const { camera } = await timelineOf(`${lead(8)}
jingle {
    tempo 120
    musicbox "C5 E5 G5:2"
}
camera {
    key 0 position 0 2 8
    key beat 4 position 0 2 4
}`);
    // (At 120 beats a minute a beat is half a second, from where the
    // jingle starts.)
    const [first, second] = camera?.keys ?? [];
    assert.equal(first?.time, 0);
    assert.ok(second && second.time >= 2 && second.time < 4);
    assert.equal(camera?.end, second.time);
  });

  it("answers no camera for a script without one, or with a still one", async () => {
    for (const camera of ["", "\ncamera {\n    position 0 2 8\n}"])
      assert.deepEqual(await timelineOf(`${lead(2.5)}${camera}`), {
        duration: 2.5,
        camera: null,
        warnings: [],
      });
    assert.equal((await timelineOf("cube {\n    size 1\n}")).duration, 0);
  });

  it("says what the engine says of the camera, and of nothing else", async () => {
    const late = await timelineOf(`${lead(2)}
camera {
    key 0 position 0 2 8
    key 3 position 0 2 4
}`);
    assert.equal(late.duration, 2);
    assert.equal(late.camera?.end, 3);
    assert.equal(late.warnings.length, 1);
    assert.match(late.warnings[0] ?? "", /^`camera`.*after the motion ends/);

    const lost = await timelineOf(`${lead(2)}
camera {
    key 0 position 0 2 8 target "nobody"
    key 2 position 0 2 4
}`);
    assert.match(lost.warnings.join("\n"), /"nobody"` is not in the model/);
    assert.deepEqual(lost.camera?.follows, []);
  });

  it("refuses a script that does not build, with where", async () => {
    const { words, data } = await refused(TIMELINE_TOOL, {
      script: "cube {\n    size 1\n",
    });
    assert.match(words, /^No timeline was read: the script does not build/);
    const error = data?.error as { code: string; line?: number };
    assert.equal(error.code, "PARSE_ERROR");
    assert.equal(typeof error.line, "number");
    assert.equal("camera" in (data ?? {}), false);
  });

  it("refuses what is not one script, within the limit of the others", async () => {
    for (const [args, code] of [
      [{}, "INVALID_ARGUMENT"],
      [{ script: "  " }, "INVALID_ARGUMENT"],
      [{ script: [lead(1)] }, "INVALID_ARGUMENT"],
      // (What it took before it read a script: a movie of several.)
      [{ movie: { fps: 24, scenes: [], shots: [] } }, "INVALID_ARGUMENT"],
      [{ script: `//${" ".repeat(MOST_SCRIPT_BYTES)}` }, "LIMIT_EXCEEDED"],
    ] as const) {
      const { words, data } = await refused(TIMELINE_TOOL, args);
      assert.match(words, /^No timeline was read/, JSON.stringify(args));
      assert.equal((data?.error as { code: string }).code, code);
    }
  });
});
