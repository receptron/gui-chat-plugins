// render_frames with `compareWith`: the frames beside a reference PNG the
// call carries. What is added to the answer and what stays as it was, what is
// refused before a renderer is asked, and that a comparison that cannot be
// made costs the frames nothing. The comparison itself is the engine's
// (its COMPARE.md and test_compare.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readComparisonPicture } from "@gui-chat-plugin/shapescript";
import {
  encodePng,
  FRAMES_TOOL,
  serve,
  type AnimationHost,
  type AnimationJob,
  type McpEnv,
  type ToolResult,
} from "../src/index";
import { MOST_COMPARISON_PNG_BYTES } from "../src/mcp";

const WIDTH = 64;
const HEIGHT = 64;
const LABEL = 20;
const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];

const solid = (width: number, height: number, colour: number[]) => {
  const pixels = new Uint8Array(width * height * 4);
  for (let k = 0; k < width * height; k++) pixels.set(colour, k * 4);
  return encodePng(pixels, width, height, 4);
};
const base64 = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("base64");

/** A renderer that keeps what it was asked and answers `png` for a sheet. */
const renderer = (png: Uint8Array) => {
  const jobs: AnimationJob[] = [];
  const host: AnimationHost = async (job) => {
    jobs.push(job);
    return {
      kind: "frames",
      png,
      duration: 0,
      frames: [{ requested: 0, time: 0 }],
    };
  };
  return { host, jobs };
};

async function rpc(env: McpEnv, method: string, params: unknown) {
  const answered = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
  );
  return ((await answered.json()) as { result: unknown }).result;
}
const envOf = (host: AnimationHost): McpEnv => ({
  view: async () => "<!doctype html>",
  animation: host,
});
const call = (host: AnimationHost, more: Record<string, unknown>) =>
  rpc(envOf(host), "tools/call", {
    name: FRAMES_TOOL,
    arguments: {
      script: "cube",
      times: [0],
      width: WIDTH,
      height: HEIGHT,
      ...more,
    },
  }) as Promise<ToolResult>;
const words = (result: ToolResult): string =>
  result.content.map((part) => ("text" in part ? part.text : "")).join("\n");
const images = (result: ToolResult): string[] =>
  result.content.flatMap((part) => (part.type === "image" ? [part.data] : []));

describe("render_frames with compareWith", () => {
  it("is off unless given: one picture, and nothing said of a comparison", async () => {
    const { host } = renderer(await solid(WIDTH, HEIGHT + LABEL, RED));
    const result = await call(host, {});
    assert.notEqual(result.isError, true);
    assert.equal(images(result).length, 1);
    assert.doesNotMatch(words(result), /compar|REFERENCE/i);
    assert.deepEqual(Object.keys(result.structuredContent ?? {}), [
      "duration",
      "frames",
      "warnings",
      "warningsChecked",
    ]);
    // (As a null is: a host that fills every key it knows.)
    const nulled = await call(host, { compareWith: null });
    assert.equal(images(nulled).length, 1);
    assert.equal(words(nulled), words(result));
  });

  it("adds a second picture: the reference on the left, the frames on the right", async () => {
    const sheet = await solid(WIDTH, HEIGHT + LABEL, RED);
    const { host, jobs } = renderer(sheet);
    const result = await call(host, {
      compareWith: base64(await solid(32, 32, BLUE)),
    });
    assert.notEqual(result.isError, true);
    assert.equal(jobs.length, 1);
    // The renderer is asked what it always was: the reference is not sent on.
    assert.equal("compareWith" in (jobs[0] as object), false);
    const said = words(result);
    assert.match(said, /^One picture follows with 1 frame\(s\)/);
    assert.match(
      said,
      /A second picture follows, 156×97: the reference on the left \(labelled REFERENCE\) beside the picture of the frames on the right \(labelled RENDER\)/,
    );
    assert.match(said, /used for this call only and is not saved/);
    const [first, second] = images(result);
    assert.equal(images(result).length, 2);
    // The frames as they were, then the comparison.
    assert.equal(first, base64(sheet));
    const compared = Buffer.from(second ?? "", "base64");
    assert.ok(compared.length <= MOST_COMPARISON_PNG_BYTES);
    const drawn = await readComparisonPicture(compared);
    // The sheet's height (84), the reference brought to it (84 wide), a gap
    // of 8 and the sheet (64), under a band of 13.
    assert.equal(drawn.width, 84 + 8 + 64);
    assert.equal(drawn.height, 13 + 84);
    const at = (x: number, y: number) => {
      const start = (y * drawn.width + x) * 4;
      return Array.from(drawn.data.subarray(start, start + 4));
    };
    assert.deepEqual(at(40, 50), BLUE);
    assert.deepEqual(at(84 + 8 + 30, 50), RED);
    const structured = result.structuredContent as {
      duration: number;
      frames: unknown[];
      comparison: {
        made: boolean;
        width: number;
        height: number;
        order: string[];
        panels: { label: string; left: number; width: number }[];
      };
    };
    assert.equal(structured.frames.length, 1);
    assert.equal(structured.comparison.made, true);
    assert.deepEqual(structured.comparison.order, ["REFERENCE", "RENDER"]);
    assert.deepEqual(
      structured.comparison.panels.map(({ label, left, width }) => [
        label,
        left,
        width,
      ]),
      [
        ["REFERENCE", 0, 84],
        ["RENDER", 92, 64],
      ],
    );
    // A data address of a PNG is read as the PNG.
    const addressed = await call(host, {
      compareWith: `data:image/png;base64,${base64(await solid(32, 32, BLUE))}`,
    });
    assert.equal(images(addressed).length, 2);
  });

  it("refuses a reference that cannot be read before a renderer is asked", async () => {
    const { host, jobs } = renderer(await solid(WIDTH, HEIGHT + LABEL, RED));
    const png = await solid(32, 32, BLUE);
    const cut = png.slice(0, png.length - 20);
    const damaged = png.slice();
    const last = png.length - 12 - 4 - 1;
    damaged[last] = (damaged[last] as number) ^ 0xff;
    const prose = base64(Buffer.from("hello, this is not a picture at all"));
    const refusals: [unknown, RegExp][] = [
      [prose, /not a PNG/],
      ["!!!! not base64 !!!!", /not valid base64/],
      ["data:image/jpeg;base64,/9j/4AAQ", /not a PNG/],
      [base64(cut), /cut short/],
      [base64(damaged), /damaged/],
      [base64(await solid(8, 8, BLUE)), /the least is 16 on a side/],
      [base64(await solid(400, 16, BLUE)), /at most 8 times the other/],
      ["https://example.com/reference.png", /none is fetched or read/],
      ["/tmp/reference.png", /none is fetched or read/],
      ["A".repeat(2_100_000), /longer than 1500000 bytes/],
      ["", /the reference PNG itself, as base64 text/],
      [7, /the reference PNG itself, as base64 text/],
      [
        { url: "https://example.com/reference.png" },
        /no address, file id or path is fetched/,
      ],
      [{ name: "r.png", data: base64(png) }, /as base64 text/],
    ];
    for (const [compareWith, pattern] of refusals) {
      const result = await call(host, { compareWith });
      assert.equal(result.isError, true, String(pattern));
      assert.match(
        words(result),
        /^No frames were drawn: `compareWith` /,
        String(pattern),
      );
      assert.match(words(result), pattern);
      assert.equal(images(result).length, 0);
    }
    assert.equal(jobs.length, 0);
  });

  it("refuses a reference past a picture's size", async () => {
    const { host, jobs } = renderer(await solid(WIDTH, HEIGHT + LABEL, RED));
    const result = await call(host, {
      compareWith: base64(await solid(2100, 300, BLUE)),
    });
    assert.equal(result.isError, true);
    assert.match(
      words(result),
      /`compareWith` is 2100 × 300 pixels, and the most is 2048 on a side/,
    );
    assert.equal(jobs.length, 0);
  });

  it("answers the frames where the comparison cannot be made, and says so", async () => {
    // A renderer's sheet that is not a PNG that can be read.
    const { host } = renderer(new Uint8Array([137, 80, 78, 71]));
    const result = await call(host, {
      compareWith: base64(await solid(32, 32, BLUE)),
    });
    assert.notEqual(result.isError, true);
    assert.equal(images(result).length, 1);
    assert.match(
      words(result),
      /The comparison with `compareWith` was NOT made \(the rendered picture is not a PNG file[^)]*\(the signature is wrong\)\): only the frames follow\./,
    );
    const structured = result.structuredContent as {
      comparison: { made: boolean; reason: string };
    };
    assert.equal(structured.comparison.made, false);
    assert.match(structured.comparison.reason, /the rendered picture/);
  });

  it("is said in the tool's schema, as text and not a file", async () => {
    const { host } = renderer(new Uint8Array(0));
    const { tools } = (await rpc(envOf(host), "tools/list", {})) as {
      tools: {
        name: string;
        inputSchema: { properties: Record<string, { type?: string }> };
        _meta?: Record<string, unknown>;
      }[];
    };
    const tool = tools.find((one) => one.name === FRAMES_TOOL);
    assert.equal(tool?.inputSchema.properties.compareWith?.type, "string");
    assert.equal(
      (tool?._meta?.["openai/fileParams"] as string[]).includes("compareWith"),
      false,
    );
  });
});
