// Camera shots and the movie timeline over MCP: the library listed, searched
// and written out as a `camera` block that builds, and a JSON movie compiled
// to whole frames with its storyboard.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CAMERA_SHOT_NAMES,
  cameraShot,
  compileMovie,
  getCameraShot,
  sampleMovieStoryboard,
  type MovieSpec,
} from "@gui-chat-plugin/shapescript";
import {
  CHECK_TOOL,
  GET_SHOT_TOOL,
  LIST_SHOTS_TOOL,
  MOST_PANELS_PER_SHOT,
  MOST_TIMELINE_SHOTS,
  SEARCH_SHOTS_TOOL,
  TIMELINE_TOOL,
  serve,
  type McpEnv,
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

const MOVIE: MovieSpec = {
  name: "Reel",
  fps: 24,
  scenes: [
    { name: "garden", source: "garden.shape" },
    { name: "impacts", source: "impacts.shape", duration: 4 },
  ],
  shots: [
    { name: "establish", scene: "garden", frames: 72 },
    {
      name: "swing",
      scene: "impacts",
      in: 0.5,
      out: 3.5,
      transition: { kind: "dissolve", frames: 12 },
    },
    {
      name: "close",
      scene: "garden",
      in: 2,
      frames: 48,
      speed: 0.5,
      transition: { kind: "fadeBlack", frames: 24, ease: "smooth" },
    },
  ],
};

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
  type Compiled = {
    timeline: ReturnType<typeof compileMovie>;
    storyboard: ReturnType<typeof sampleMovieStoryboard>;
  };

  it("compiles a movie to whole frames, with a panel for each shot", async () => {
    const { timeline, storyboard } = await answered<Compiled>(TIMELINE_TOOL, {
      movie: MOVIE,
    });
    const expected = compileMovie(MOVIE);
    assert.deepEqual(timeline, JSON.parse(JSON.stringify(expected)));
    assert.deepEqual(storyboard, sampleMovieStoryboard(expected));
    // The numbers themselves: 72 frames, then 72 that share 12 with them,
    // then 48 that share 24.
    assert.equal(timeline.fps, 24);
    assert.equal(timeline.frames, 72 + 72 - 12 + 48 - 24);
    assert.deepEqual(
      timeline.shots.map(({ name, start, end }) => [name, start, end]),
      [
        ["establish", 0, 72],
        ["swing", 60, 132],
        ["close", 108, 156],
      ],
    );
    assert.deepEqual(
      timeline.transitions.map(({ kind, start, end }) => [kind, start, end]),
      [
        ["dissolve", 60, 72],
        ["fadeBlack", 108, 132],
      ],
    );
    assert.deepEqual(
      storyboard.map((panel) => panel.name),
      ["establish", "swing", "close"],
    );
    for (const panel of storyboard) {
      const shot = timeline.shots[panel.shot];
      assert.ok(shot && panel.frame >= shot.start && panel.frame < shot.end);
    }
  });

  it("gives as many panels per shot as asked for", async () => {
    const { storyboard } = await answered<Compiled>(TIMELINE_TOOL, {
      movie: MOVIE,
      perShot: 3,
    });
    assert.equal(storyboard.length, MOVIE.shots.length * 3);
    assert.deepEqual(
      storyboard.map((panel) => panel.panel),
      storyboard.map((_, index) => index),
    );
  });

  it("checks shots against the durations a host measured", async () => {
    const { words, data } = await refused(TIMELINE_TOOL, {
      movie: MOVIE,
      durations: { impacts: 2 },
    });
    assert.match(words, /No timeline was compiled/);
    const issues = data?.issues as { path: string; message: string }[];
    assert.ok(issues.some((issue) => issue.path.startsWith("shots[1]")));
  });

  it("returns every mistake with its path and compiles nothing", async () => {
    const { words, data } = await refused(TIMELINE_TOOL, {
      movie: {
        ...MOVIE,
        title: "Reel",
        shots: [{ scene: "nowhere", frames: 10, frame: 1 }],
      },
    });
    const paths = (data?.issues as { path: string }[]).map(({ path }) => path);
    for (const path of ["title", "shots[0].frame", "shots[0].scene"]) {
      assert.ok(paths.includes(path), words);
      assert.ok(words.includes(`- ${path}: `), words);
    }
    assert.equal("timeline" in (data ?? {}), false);
  });

  it("refuses what is not a movie, and more than it compiles", async () => {
    const shot = { scene: "garden", frames: 1 };
    for (const args of [
      {},
      { movie: "{}" },
      { movie: [MOVIE] },
      { movie: MOVIE, durations: [4] },
      { movie: MOVIE, perShot: 0 },
      { movie: MOVIE, perShot: 1.5 },
      { movie: MOVIE, perShot: MOST_PANELS_PER_SHOT + 1 },
      {
        movie: {
          ...MOVIE,
          shots: Array.from({ length: MOST_TIMELINE_SHOTS + 1 }, () => shot),
        },
      },
    ]) {
      const { words } = await refused(TIMELINE_TOOL, args);
      assert.match(words, /^No timeline was compiled/, JSON.stringify(args));
    }
    const most = await answered<Compiled>(TIMELINE_TOOL, {
      movie: {
        ...MOVIE,
        shots: Array.from({ length: MOST_TIMELINE_SHOTS }, () => shot),
      },
    });
    assert.equal(most.timeline.frames, MOST_TIMELINE_SHOTS);
  });
});
