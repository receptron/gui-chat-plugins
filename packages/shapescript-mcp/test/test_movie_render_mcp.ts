// The movie tools over MCP with a fake host: offered only where the
// deployment gives `McpEnv.movie`, a job is data with no path of the caller's
// in it, and an answer is an opaque id, a duration, a report and a PNG.

import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MOST_MOVIE_SCENES,
  MOST_SCENE_BYTES,
  RENDER_MOVIE_TOOL,
  RENDER_PREVIEW_TOOL,
  RENDER_SHOT_TOOL,
  REVIEW_MOVIE_TOOL,
  STORYBOARD_TOOL,
  serve,
  type McpEnv,
  type MovieJob,
  type MovieResult,
  type ToolResult,
} from "../src/index";

const MOVIE_TOOLS = [
  STORYBOARD_TOOL,
  RENDER_MOVIE_TOOL,
  RENDER_PREVIEW_TOOL,
  RENDER_SHOT_TOOL,
  REVIEW_MOVIE_TOOL,
];
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const ARTIFACT = "mv_0123456789abcdef";

const jobs: MovieJob[] = [];
let answer: (job: MovieJob) => MovieResult;
const bare: McpEnv = { view: async () => "<title>view</title>" };
const env: McpEnv = {
  ...bare,
  movie: async (job) => {
    jobs.push(job);
    return answer(job);
  },
};
beforeEach(() => {
  jobs.length = 0;
  answer = (job) =>
    job.kind === "storyboard"
      ? { kind: "storyboard", png: PNG }
      : job.kind === "movie"
        ? { kind: "movie", artifact: ARTIFACT, bytes: 1234 }
        : { kind: "review", report: { ok: true, issues: [] }, sheet: PNG };
});

type Rpc<T> = { result?: T; error?: { message: string } };
async function rpc<T>(
  method: string,
  params: unknown,
  to: McpEnv = env,
): Promise<Rpc<T>> {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    to,
  );
  return (await response.json()) as Rpc<T>;
}
const call = async (name: string, args: unknown): Promise<ToolResult> => {
  const { result, error } = await rpc<ToolResult>("tools/call", {
    name,
    arguments: args,
  });
  assert.ok(result, JSON.stringify(error));
  return result;
};
const wordsOf = (result: ToolResult): string =>
  result.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n");
async function made(name: string, args: unknown) {
  const result = await call(name, args);
  assert.ok(!result.isError, wordsOf(result));
  assert.deepEqual(JSON.parse(wordsOf(result)), result.structuredContent);
  return result;
}
/** A call that is refused before the host hears of it. */
async function refused(name: string, args: unknown): Promise<string> {
  const result = await call(name, args);
  assert.equal(result.isError, true, wordsOf(result));
  assert.deepEqual(jobs, [], wordsOf(result));
  assert.match(wordsOf(result), /^No (movie|storyboard|review) was /);
  return wordsOf(result);
}
const namesOf = async (to: McpEnv): Promise<string[]> =>
  (
    (await rpc<{ tools: { name: string }[] }>("tools/list", {}, to)).result
      ?.tools ?? []
  ).map((tool) => tool.name);

const movie = () => ({
  fps: 24,
  scenes: [
    { name: "room", duration: 4 },
    { name: "street", source: "street.shape", duration: 4 },
  ],
  shots: [
    { name: "open", scene: "room", out: 2 },
    { scene: "street", in: 1, out: 2 },
  ],
});
const scenes = () => ({ room: "cube", street: 'text "1/2 way: go"\nsphere' });
const input = (more: Record<string, unknown> = {}) => ({
  movie: movie(),
  scenes: scenes(),
  ...more,
});

describe("the movie tools", () => {
  it("are not there without McpEnv.movie", async () => {
    const without = await namesOf(bare);
    assert.deepEqual(
      without.filter((name) => MOVIE_TOOLS.includes(name)),
      [],
    );
    for (const name of MOVIE_TOOLS) {
      const { result, error } = await rpc<ToolResult>(
        "tools/call",
        { name, arguments: input({ artifact: ARTIFACT }) },
        bare,
      );
      assert.equal(result, undefined, name);
      assert.match(error?.message ?? "", /no tool/, name);
    }
    // Nor with something there that is not a function.
    const odd = { ...bare, movie: {} } as unknown as McpEnv;
    assert.deepEqual(await namesOf(odd), without);
  });

  it("are offered with it, beside the camera tools as they were", async () => {
    const names = await namesOf(env);
    assert.deepEqual(
      names.filter((name) => MOVIE_TOOLS.includes(name)),
      MOVIE_TOOLS,
    );
    assert.deepEqual(
      names.filter((name) => !MOVIE_TOOLS.includes(name)),
      await namesOf(bare),
    );
    for (const name of ["list_shots", "search_shots", "get_shot"])
      assert.ok(names.includes(name), name);
    assert.ok(names.includes("get_timeline"));
  });

  it("draw a storyboard as a PNG, from a job with no name of the caller's", async () => {
    const result = await made(STORYBOARD_TOOL, input());
    assert.deepEqual(result.content[1], {
      type: "image",
      data: Buffer.from(PNG).toString("base64"),
      mimeType: "image/png",
    });
    assert.deepEqual(result.structuredContent, {
      duration: 3,
      frames: 72,
      fps: 24,
      shots: [
        { name: "open", scene: "room", start: 0, end: 48 },
        { name: "shot-2", scene: "street", start: 48, end: 72 },
      ],
    });
    assert.deepEqual(jobs, [
      {
        kind: "storyboard",
        movie: {
          ...movie(),
          scenes: [
            { name: "room", duration: 4, source: "scene-1.shape" },
            { name: "street", duration: 4, source: "scene-2.shape" },
          ],
        },
        scenes: scenes(),
        width: 640,
        height: 360,
      },
    ]);
  });

  it("render a movie, a draft and a shot, and answer the host's id", async () => {
    const whole = await made(RENDER_MOVIE_TOOL, input({ audio: "tone 440" }));
    assert.deepEqual(whole.structuredContent, {
      artifact: ARTIFACT,
      kind: "movie",
      duration: 3,
      frames: 72,
      fps: 24,
      width: 640,
      height: 360,
      draft: false,
      bytes: 1234,
    });
    assert.equal(whole.content.length, 1);
    const draft = await made(
      RENDER_PREVIEW_TOOL,
      input({ width: 320, height: 180 }),
    );
    assert.equal(draft.structuredContent?.draft, true);
    const shot = await made(RENDER_SHOT_TOOL, input({ shot: "shot-2" }));
    assert.deepEqual(
      [shot.structuredContent?.duration, shot.structuredContent?.shot],
      [1, "shot-2"],
    );
    assert.deepEqual(
      jobs.map((job) =>
        job.kind === "movie"
          ? [job.draft, job.shot, job.audio, job.width, job.height]
          : job.kind,
      ),
      [
        [false, undefined, "tone 440", 640, 360],
        [true, undefined, undefined, 320, 180],
        [false, "shot-2", undefined, 640, 360],
      ],
    );
  });

  it("take a scene's and a shot's name in Japanese", async () => {
    // (ガ is a letter with a combining mark, １ a digit of another script.)
    const [room, open, cut] = [
      "場面 1_部屋",
      "オープニング-カ\u3099",
      "１.カット",
    ];
    const japanese = input({
      movie: {
        fps: 24,
        scenes: [{ name: room, duration: 4 }],
        shots: [
          { name: open, scene: room, out: 2 },
          { name: cut, scene: room, in: 1, out: 2 },
        ],
      },
      scenes: { [room]: "cube" },
    });
    const board = await made(STORYBOARD_TOOL, japanese);
    assert.deepEqual(board.structuredContent?.shots, [
      { name: open, scene: room, start: 0, end: 48 },
      { name: cut, scene: room, start: 48, end: 72 },
    ]);
    const shot = await made(RENDER_SHOT_TOOL, { ...japanese, shot: cut });
    assert.equal(shot.structuredContent?.shot, cut);
    assert.equal(shot.structuredContent?.artifact, ARTIFACT);
    // The host is given the names whole, and a file name of the server's.
    const job = jobs[1];
    assert.ok(job?.kind === "movie");
    assert.equal(job.shot, cut);
    assert.deepEqual(job.scenes, { [room]: "cube" });
    assert.deepEqual(job.movie.scenes, [
      { name: room, duration: 4, source: "scene-1.shape" },
    ]);
    // An artifact is still only what it was.
    answer = () => ({ kind: "movie", artifact: "動画-0123456789" });
    const kept = await call(RENDER_MOVIE_TOOL, japanese);
    assert.equal(kept.isError, true);
    assert.match(wordsOf(kept), /^No movie was rendered/);
    jobs.length = 0;
    assert.match(
      await refused(REVIEW_MOVIE_TOOL, { artifact: "動画-0123456789" }),
      /`artifact` is the id a render answered/,
    );
  });

  it("review a movie by its id, with the report and a sheet", async () => {
    const result = await made(REVIEW_MOVIE_TOOL, { artifact: ARTIFACT });
    assert.deepEqual(result.structuredContent, {
      artifact: ARTIFACT,
      report: { ok: true, issues: [] },
    });
    assert.equal(result.content[1]?.type, "image");
    assert.deepEqual(jobs, [{ kind: "review", artifact: ARTIFACT }]);
  });

  it("read no path, address or command", async () => {
    const withSource = (source: unknown) => ({
      ...input(),
      movie: {
        ...movie(),
        scenes: [{ name: "room", source }, movie().scenes[1]],
      },
    });
    for (const source of [
      "/etc/passwd.shape",
      "../room.shape",
      "sub/room.shape",
      "C:\\room.shape",
      "https://example.com/room.shape",
      "file:///tmp/room.shape",
      "-o.shape",
      7,
    ])
      assert.match(
        await refused(RENDER_MOVIE_TOOL, withSource(source)),
        /a path or an address is not read/,
        String(source),
      );
    for (const quoted of [
      "/etc/passwd",
      "~/secret.png",
      "../../secret.png",
      "a/../../b.png",
      "C:\\\\secret.png",
      "https://example.com/a.png",
      "file:///etc/passwd",
      "data:image/png;base64,AAAA",
    ]) {
      const text = `cube { texture "${quoted}" }`;
      assert.match(
        await refused(
          STORYBOARD_TOOL,
          input({ scenes: { ...scenes(), room: text } }),
        ),
        /names no file by a path or an address/,
        quoted,
      );
      assert.match(
        await refused(RENDER_MOVIE_TOOL, input({ audio: text })),
        /`audio` quotes/,
        quoted,
      );
    }
    for (const extra of ["output", "command", "path", "url", "shot", "draft"])
      assert.match(
        await refused(
          RENDER_MOVIE_TOOL,
          input({ [extra]: "/tmp/x.mp4; rm -rf ~" }),
        ),
        /is not an argument of this tool/,
        extra,
      );
    for (const artifact of ["../../movie.mp4", "/tmp/movie.mp4", "short", 7])
      await refused(REVIEW_MOVIE_TOOL, { artifact });
    await refused(REVIEW_MOVIE_TOOL, {
      artifact: ARTIFACT,
      path: "/tmp/a.mp4",
    });
  });

  it("refuse what is out of bounds or does not fit the movie", async () => {
    const check = async (
      args: unknown,
      why: RegExp,
      name = RENDER_MOVIE_TOOL,
    ) => assert.match(await refused(name, args), why);
    await check({ scenes: scenes() }, /`movie` is an object/);
    await check({ movie: movie() }, /`scenes` is an object/);
    await check(
      input({ scenes: { room: "cube" } }),
      /no text for the scene "street"/,
    );
    await check(
      input({ scenes: { ...scenes(), attic: "cube" } }),
      /"attic", which is not a scene/,
    );
    await check(
      input({
        scenes: { ...scenes(), room: "x".repeat(MOST_SCENE_BYTES + 1) },
      }),
      /at most 200000 are read/,
    );
    await check(input({ scenes: { ...scenes(), room: 7 } }), /is the text of/);
    for (const size of [
      { width: 641 },
      { height: 32 },
      { width: 4000 },
      { height: "360" },
    ])
      await check(input(size), /is an even whole number from 64 to/);
    const many = Array.from({ length: MOST_MOVIE_SCENES + 1 }, (_, i) => ({
      name: `s${i}`,
    }));
    await check(
      input({ movie: { ...movie(), scenes: many } }),
      /at most 16 are rendered/,
    );
    await check(
      input({ movie: { ...movie(), scenes: [{ name: "../room" }] } }),
      /starting with a letter or a digit/,
    );
    await check(
      input({
        movie: {
          ...movie(),
          shots: [{ name: "--draft", scene: "room", out: 1 }],
        },
      }),
      /`movie.shots\[0\].name` is/,
    );
    for (const name of [
      "場面\u0000",
      "場面\n1",
      "場面\u007f",
      "場面\u0085",
      "場面\u200b1",
      "場面\u202e1",
      "場面/1",
      "場面\\1",
      "場面／1",
      "場面：1",
      "場面\u30001",
      "。場面",
      "ー".repeat(65),
    ]) {
      await check(
        input({ movie: { ...movie(), scenes: [{ name }] } }),
        /`movie.scenes\[0\].name` is/,
      );
      await check(
        input({
          movie: { ...movie(), shots: [{ name, scene: "room", out: 1 }] },
        }),
        /`movie.shots\[0\].name` is/,
      );
    }
    await check(
      input({ movie: { ...movie(), fps: 120 } }),
      /at most 60 are rendered/,
    );
    await check(
      input({
        movie: {
          ...movie(),
          shots: [{ scene: "room", frames: 24 * 301, speed: 0 }],
        },
      }),
      /at most 300 s are rendered/,
    );
    await check(
      input({ movie: { ...movie(), shots: [{ scene: "attic", out: 1 }] } }),
      /the movie has mistakes/,
    );
    await check(
      input({ movie: { ...movie(), note: "x".repeat(100_000) } }),
      /of JSON/,
    );
    await check(
      input({ shot: "nope" }),
      /`shot` is the name of one of/,
      RENDER_SHOT_TOOL,
    );
    await check(input(), /`shot` is the name of one of/, RENDER_SHOT_TOOL);
    await check(
      input({ shot: "open", draft: "yes" }),
      /`draft` is true or false/,
      RENDER_SHOT_TOOL,
    );
  });

  it("answer nothing of the host's but an id, a size, a report and a PNG", async () => {
    const failing = async (name: string, args: unknown, why: RegExp) => {
      const result = await call(name, args);
      assert.equal(result.isError, true);
      assert.match(wordsOf(result), why);
      assert.equal(result.structuredContent, undefined);
    };
    for (const artifact of [
      "/tmp/ss-movie-1/out.mp4",
      "https://x.example/a.mp4",
      "",
    ]) {
      answer = () => ({ kind: "movie", artifact });
      await failing(RENDER_MOVIE_TOOL, input(), /no movie came back/);
    }
    answer = () => ({ kind: "storyboard", png: new Uint8Array([1, 2, 3]) });
    await failing(STORYBOARD_TOOL, input(), /no picture came back/);
    answer = () => ({ kind: "review", report: "/tmp/report.json" });
    await failing(
      REVIEW_MOVIE_TOOL,
      { artifact: ARTIFACT },
      /no report came back/,
    );
    answer = () => ({ kind: "review", report: {}, sheet: new Uint8Array(4) });
    await failing(REVIEW_MOVIE_TOOL, { artifact: ARTIFACT }, /not a PNG/);
    answer = () => {
      throw new Error("the renderer is busy: try again");
    };
    await failing(
      RENDER_PREVIEW_TOOL,
      input(),
      /the renderer failed \(the renderer is busy/,
    );
    // What is not asked for is left out; a report too long is too.
    answer = () =>
      ({
        kind: "movie",
        artifact: ARTIFACT,
        bytes: -1,
        path: "/tmp/out.mp4",
        report: { notes: "x".repeat(70_000) },
      }) as MovieResult;
    const result = await made(RENDER_MOVIE_TOOL, input());
    assert.deepEqual(Object.keys(result.structuredContent ?? {}), [
      "artifact",
      "kind",
      "duration",
      "frames",
      "fps",
      "width",
      "height",
      "draft",
    ]);
    answer = () => ({ kind: "movie", artifact: ARTIFACT, report: { fps: 24 } });
    const reported = await made(RENDER_MOVIE_TOOL, input());
    assert.deepEqual(reported.structuredContent?.report, { fps: 24 });
  });
});
