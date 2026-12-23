// render_frames' own warnings: what is read from the frames a renderer
// answered (its metrics, and the sheet as the page lays it out), what is and
// is not called the same picture, and that the answer keeps what it had.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  encodePng,
  frameAdvice,
  FRAMES_TOOL,
  serve,
  type AnimationHost,
  type McpEnv,
  type ToolResult,
} from "../src/index";

const WIDTH = 64;
const HEIGHT = 64;
const LABEL = 20;

type Paint = (x: number, y: number) => [number, number, number];
const flat =
  (grey: number): Paint =>
  () => [grey, grey, grey];
/** A mid-grey frame with a lighter square at `left`: something that moves. */
const square =
  (left: number): Paint =>
  (x, y) =>
    x >= left && x < left + 10 && y >= 20 && y < 30
      ? [200, 180, 160]
      : [110, 120, 130];

/** The sheet as view/animation.ts draws it: white, a dark label above each
 *  tile, a dark 1-pixel border over each tile's edge. */
async function sheet(paints: Paint[]): Promise<Uint8Array> {
  const count = paints.length;
  const columns = count === 4 ? 2 : Math.min(count, 3);
  const width = columns * WIDTH;
  const height = Math.ceil(count / columns) * (HEIGHT + LABEL);
  const pixels = new Uint8Array(width * height * 4).fill(255);
  const put = (x: number, y: number, [r, g, b]: [number, number, number]) =>
    pixels.set([r, g, b, 255], (y * width + x) * 4);
  paints.forEach((paint, index) => {
    const left = (index % columns) * WIDTH;
    const top = Math.floor(index / columns) * (HEIGHT + LABEL);
    for (let y = 0; y < HEIGHT + LABEL; y++)
      for (let x = 0; x < WIDTH; x++) {
        const edge =
          x === 0 || x === WIDTH - 1 || y === 0 || y === HEIGHT + LABEL - 1;
        put(
          left + x,
          top + y,
          edge || y < LABEL ? [28, 32, 39] : paint(x, y - LABEL),
        );
      }
  });
  return encodePng(pixels, width, height, 4);
}

const size = { width: WIDTH, height: HEIGHT };
const at = (...times: number[]) =>
  times.map((time) => ({ requested: time, time }));
const kinds = (advice: Awaited<ReturnType<typeof frameAdvice>>) =>
  advice.warnings.map(({ kind }) => kind);

describe("frameAdvice", () => {
  it("says nothing of frames that are lit and differ", async () => {
    const advice = await frameAdvice(
      {
        png: await sheet([square(5), square(25), square(45)]),
        frames: at(0, 1, 2),
      },
      size,
    );
    assert.deepEqual(advice, {
      checked: ["exposure", "identical"],
      warnings: [],
    });
  });

  it("names dark, white and clipped frames with their times", async () => {
    const half: Paint = (x) => (x < 28 ? [255, 255, 255] : [110, 120, 130]);
    const night: Paint = (x) => (x < 44 ? [0, 0, 0] : [110, 120, 130]);
    const advice = await frameAdvice(
      {
        png: await sheet([flat(0), flat(8), flat(255), half, night, square(5)]),
        frames: at(0, 0.5, 1, 1.5, 2, 2.5),
      },
      size,
    );
    assert.deepEqual(
      advice.warnings.map(({ kind, frames, times }) => [kind, frames, times]),
      [
        ["dark", [1], [0]],
        // (Dim rather than black: by its mean, though no pixel is near black.)
        ["dark", [2], [0.5]],
        ["white", [3], [1]],
        ["clipped", [4], [1.5]],
        ["clipped", [5], [2]],
      ],
    );
    assert.match(advice.warnings[0]?.message ?? "", /^t = 0\.00 s \(frame 1\)/);
    assert.match(advice.warnings[3]?.message ?? "", /highlights/);
    assert.match(advice.warnings[4]?.message ?? "", /shadows/);
  });

  it("takes the renderer's own metrics where the sheet cannot be read", async () => {
    const advice = await frameAdvice(
      {
        png: new Uint8Array([137, 80, 78, 71]),
        frames: [
          {
            requested: 0,
            time: 0,
            metrics: "near-black 97.5%, near-white 0.0%",
          },
          {
            requested: 1,
            time: 1,
            metrics: "near-black 2.1%, near-white 31.0%",
          },
          {
            requested: 2,
            time: 2,
            metrics: "near-black 2.1%, near-white 3.0%",
          },
        ],
      },
      size,
    );
    assert.deepEqual(advice.checked, ["exposure"]);
    assert.deepEqual(kinds(advice), ["dark", "clipped"]);
    assert.match(advice.warnings[0]?.message ?? "", /near-black 97\.5%/);
    // Neither metrics nor a sheet: nothing was checked, and nothing is said.
    assert.deepEqual(
      await frameAdvice(
        { png: new Uint8Array([137, 80, 78, 71]), frames: at(0, 1) },
        size,
      ),
      { checked: [], warnings: [] },
    );
  });

  it("prefers the renderer's metrics to its own count", async () => {
    const advice = await frameAdvice(
      {
        png: await sheet([flat(0)]),
        frames: [{ requested: 0, time: 0, metrics: "near-black 95.0%" }],
      },
      size,
    );
    assert.match(advice.warnings[0]?.message ?? "", /near-black 95\.0%/);
  });

  it("warns of one picture at different times, as advice", async () => {
    const advice = await frameAdvice(
      {
        png: await sheet([square(5), square(25), square(25), square(25)]),
        frames: at(0, 1, 2, 3),
      },
      size,
    );
    assert.deepEqual(advice.warnings, [
      {
        kind: "identical",
        frames: [2, 3, 4],
        times: [1, 2, 3],
        message: advice.warnings[0]?.message,
      },
    ]);
    assert.match(
      advice.warnings[0]?.message ?? "",
      /^frames 2, 3, 4 \(t = 1\.00, 2\.00, 3\.00 s\).*Not proof of a freeze/,
    );
  });

  it("does not count a time drawn twice, or a pixel that differs", async () => {
    // Two times past the end are both the last pose: one time, one picture.
    const repeated = await frameAdvice(
      {
        png: await sheet([square(5), square(25), square(25)]),
        frames: [
          { requested: 0, time: 0 },
          { requested: 2, time: 2 },
          { requested: 5, time: 2 },
        ],
      },
      size,
    );
    assert.deepEqual(repeated.warnings, []);
    // ...but a repeat beside another time with the same picture still warns,
    // of the two times.
    const mixed = await frameAdvice(
      {
        png: await sheet([square(25), square(25), square(25)]),
        frames: at(1, 2, 2),
      },
      size,
    );
    assert.deepEqual(
      mixed.warnings.map(({ frames, times }) => [frames, times]),
      [
        [
          [1, 2],
          [1, 2],
        ],
      ],
    );
    const nudged: Paint = (x, y) =>
      x === 40 && y === 40 ? [111, 120, 130] : square(25)(x, y);
    const differs = await frameAdvice(
      { png: await sheet([square(25), nudged]), frames: at(1, 2) },
      size,
    );
    assert.deepEqual(differs.warnings, []);
  });

  it("reads no pixels of a sheet laid out another way", async () => {
    const advice = await frameAdvice(
      { png: await sheet([flat(0), flat(0)]), frames: at(0, 1) },
      { width: 128, height: 64 },
    );
    assert.deepEqual(advice, { checked: [], warnings: [] });
  });
});

describe("render_frames with warnings", () => {
  const call = async (
    host: AnimationHost,
    times: number[],
  ): Promise<ToolResult> => {
    const env: McpEnv = {
      view: async () => "<!doctype html>",
      animation: host,
    };
    const answered = await serve(
      new Request("https://shapes.example/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: FRAMES_TOOL,
            arguments: { script: "cube", times, ...size },
          },
        }),
      }),
      env,
    );
    return ((await answered.json()) as { result: ToolResult }).result;
  };
  const words = (result: ToolResult): string =>
    result.content.map((part) => ("text" in part ? part.text : "")).join("\n");

  it("adds them after the text it had, and beside the frames it had", async () => {
    const frames = [
      { requested: 0, time: 0, metrics: "near-black 99.0%, near-white 0.0%" },
      { requested: 1, time: 1, metrics: "near-black 1.0%, near-white 0.0%" },
      { requested: 2, time: 2, metrics: "near-black 1.0%, near-white 0.0%" },
    ];
    const png = await sheet([flat(0), square(25), square(25)]);
    const result = await call(
      async () => ({ kind: "frames", png, duration: 2, frames }),
      [0, 1, 2],
    );
    assert.notEqual(result.isError, true);
    const said = words(result);
    assert.match(said, /^One picture follows with 3 frame\(s\)/);
    assert.match(
      said,
      /1\) t = 0\.00 s \(near-black 99\.0%, near-white 0\.0%\)/,
    );
    assert.match(said, /The motion lasts 2\.00 s\./);
    assert.match(
      said,
      /\nAutomatic warnings \(advisory.*t = 0\.00 s \(frame 1\) is almost all dark.*frames 2, 3 \(t = 1\.00, 2\.00 s\) are the same picture/,
    );
    assert.equal(
      result.content.filter((part) => part.type === "image").length,
      1,
    );
    const structured = result.structuredContent as {
      duration: number;
      frames: unknown;
      warnings: { kind: string; times: number[] }[];
      warningsChecked: string[];
    };
    assert.equal(structured.duration, 2);
    assert.deepEqual(structured.frames, frames);
    assert.deepEqual(
      structured.warnings.map(({ kind, times }) => [kind, times]),
      [
        ["dark", [0]],
        ["identical", [1, 2]],
      ],
    );
    assert.deepEqual(structured.warningsChecked, ["exposure", "identical"]);
  });

  it("says nothing more where there is nothing to warn of", async () => {
    const png = await sheet([square(5), square(25)]);
    const result = await call(
      async (job) => ({
        kind: "frames",
        png,
        duration: 2,
        frames: job.kind === "frames" ? at(...job.times) : [],
      }),
      [0, 1],
    );
    assert.doesNotMatch(words(result), /Automatic warnings/);
    assert.deepEqual(result.structuredContent, {
      duration: 2,
      frames: at(0, 1),
      warnings: [],
      warningsChecked: ["exposure", "identical"],
    });
  });
});
