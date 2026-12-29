// An optional `time` on the two tools that build a model for an assistant to
// look at: the report and the picture are of that pose, by the engine's one
// evaluator, and the view opens there. Without it a call is what it was.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHECK_TOOL, PRESENT_TOOL, serve, type ToolResult } from "../src/index";
import { sameDrawing, type Shape } from "../src/view/shape";

const env = { view: async () => "<!doctype html><title>view</title>" };

async function ask<T>(method: string, params: unknown = {}): Promise<T> {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
  );
  const answered = (await response.json()) as { result?: T; error?: unknown };
  assert.equal(answered.error, undefined, JSON.stringify(answered.error));
  return answered.result as T;
}
const callTool = (name: string, args: unknown) =>
  ask<ToolResult>("tools/call", { name, arguments: args });
const wordsOf = (result: ToolResult): string =>
  result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
const pictureOf = (result: ToolResult): string | undefined =>
  result.content.flatMap((part) =>
    part.type === "image" ? [part.data] : [],
  )[0];

/** A box that stands, and one that slides from x = 2 to x = 6 in 2 seconds:
 *  3 wide at the start, 5 at 1 s. */
const SLIDE = `cube {
    size 1
}
animate {
    key 0 position 2 0 0
    key 2 position 6 0 0
    cube {
        size 1
    }
}`;

describe("a time on the tools", () => {
  it("is offered by the two that build a model to look at, and required by neither", async () => {
    const { tools } = await ask<{
      tools: {
        name: string;
        inputSchema: {
          properties: Record<string, { type: string }>;
          required?: string[];
        };
      }[];
    }>("tools/list");
    for (const name of [CHECK_TOOL, PRESENT_TOOL]) {
      const schema = tools.find((tool) => tool.name === name)?.inputSchema;
      assert.equal(schema?.properties.time?.type, "number", name);
      assert.equal(schema?.required?.includes("time"), false, name);
    }
  });

  it("leaves a call without one as it was", async () => {
    // A script that stands alone is sent as written: the view builds it, and
    // there is no report of it here.
    const result = await callTool(PRESENT_TOOL, { title: "T", script: SLIDE });
    assert.doesNotMatch(wordsOf(result), /Size|Posed|paused/);
    assert.deepEqual(result._meta, { shape: { title: "T", script: SLIDE } });
    assert.deepEqual(result.structuredContent, { title: "T", built: false });
    // The report is the check's, of the model as built.
    const checked = await callTool(CHECK_TOOL, { script: SLIDE });
    assert.match(wordsOf(checked), /Size 3 x 1 x 1 units/);
    assert.doesNotMatch(wordsOf(checked), /Posed|paused/);
  });

  it("reports and draws the pose asked for", async () => {
    const plain = await callTool(CHECK_TOOL, { script: SLIDE });
    const posed = await callTool(CHECK_TOOL, { script: SLIDE, time: 1 });
    assert.match(wordsOf(posed), /Posed at 1 s of 2 s\.\nSize 5 x 1 x 1 units/);
    assert.deepEqual((posed.structuredContent as { pose?: unknown }).pose, {
      asked: 1,
      time: 1,
      duration: 2,
    });
    // The report is of that pose, another one than the first, and it is all
    // there is: no picture of either.
    const sizeOf = (result: ToolResult) =>
      (result.structuredContent as { report: { size: number[] } }).report.size;
    assert.deepEqual(
      [sizeOf(plain), sizeOf(posed)],
      [
        [3, 1, 1],
        [5, 1, 1],
      ],
    );
    assert.equal("pose" in (plain.structuredContent ?? {}), false);
    assert.deepEqual(
      [pictureOf(plain), pictureOf(posed)],
      [undefined, undefined],
    );
    // And time 0 is the model as built.
    assert.deepEqual(
      sizeOf(await callTool(CHECK_TOOL, { script: SLIDE, time: 0 })),
      sizeOf(plain),
    );
  });

  it("hands the view the time as asked, and keeps it within the motion only where the model is built", async () => {
    // Nothing is built for a script that stands alone, so its length is not
    // known here: the time goes as it came, past the end too, and the view
    // keeps it within the motion.
    const result = await callTool(PRESENT_TOOL, {
      title: "T",
      script: SLIDE,
      time: 30,
    });
    assert.match(wordsOf(result), /opens paused at the time asked for/);
    assert.doesNotMatch(wordsOf(result), /Posed|past the end/);
    assert.deepEqual(result._meta, {
      shape: { title: "T", script: SLIDE, time: 30 },
    });
    assert.deepEqual(result.structuredContent, { title: "T", built: false });
    // Nor whether it moves at all.
    const still = await callTool(PRESENT_TOOL, {
      title: "T",
      script: "cube",
      time: 1,
    });
    assert.match(wordsOf(still), /If it moves, the view opens paused/);
    assert.doesNotMatch(wordsOf(still), /does not move/);
    assert.deepEqual(still._meta, {
      shape: { title: "T", script: "cube", time: 1 },
    });
    // The check builds the model, and says where it stood it.
    const past = await callTool(CHECK_TOOL, { script: SLIDE, time: 30 });
    assert.match(
      wordsOf(past),
      /Posed at 2 s of 2 s \(`time` 30 is past the end, so this is the last pose\)\.\nSize 7 x 1 x 1 units/,
    );
    assert.deepEqual((past.structuredContent as { pose?: unknown }).pose, {
      asked: 30,
      time: 2,
      duration: 2,
    });
    const stands = await callTool(CHECK_TOOL, { script: "cube", time: 1 });
    assert.match(wordsOf(stands), /does not move/);
    assert.deepEqual((stands.structuredContent as { pose?: unknown }).pose, {
      asked: 1,
      time: 0,
      duration: 0,
    });
  });

  it("refuses what is not a time, and shows nothing", async () => {
    const checked = await callTool(CHECK_TOOL, { script: SLIDE, time: -1 });
    assert.match(wordsOf(checked), /`time` must be a number of seconds/);
    assert.deepEqual(
      (checked.structuredContent as { error?: { code: string } }).error?.code,
      "INVALID_ARGUMENT",
    );
    const shown = await callTool(PRESENT_TOOL, {
      title: "T",
      script: SLIDE,
      time: "1",
    });
    assert.equal(shown.isError, true);
    assert.equal(shown._meta, undefined);
  });
});

describe("the view's download of a model that moves", () => {
  // (The page itself is tried in a browser by the plugin's
  // scripts/verify-playback.ts; this holds the two lines that make it so.)
  it("reads the time at the click, before anything is awaited, and never the model on screen", () => {
    const view = readFileSync(
      join(import.meta.dirname, "..", "src", "view", "view.ts"),
      "utf8",
    );
    // (The handler's code, without what its comments say of it.)
    const click = view
      .slice(
        view.indexOf("item.onclick = async"),
        view.indexOf("menu.append(item)"),
      )
      .split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .join("\n");
    const read = click.indexOf("const time = playing?.time;");
    assert.ok(read >= 0 && read < click.indexOf("await"));
    assert.match(
      click,
      /format\.make\(shape\.script, \{ \.\.\.options, time \}\)/,
    );
    // The model's pictures go in each conversion's own options (a still one
    // too), and nothing global is set, so none reaches another model's file.
    assert.match(
      click,
      /const options = \{ models, textures, \.\.\.physicsOptions\(models\) \}/,
    );
    assert.match(click, /format\.make\(shape\.script, options\)/);
    assert.doesNotMatch(view, /setTextureAssets/);
    // The whole motion is written only by an item that says so, which a
    // model that stands still is not offered.
    assert.match(
      click,
      /"animated" in format\s+\? format\.make\(shape\.script, \{\s+\.\.\.options,\s+time,\s+animation: true,?\s+\}\)/,
    );
    assert.match(view, /if \("animated" in format && !playing\) continue;/);
    assert.equal(view.split("animation: true").length - 1, 1);
    // The file is made from the script: the stage and its model are not
    // handed to it, and nothing seeks them.
    assert.doesNotMatch(click, /stage|seek/);
  });
});

describe("the view, told a time", () => {
  it("draws again a model told again at another time", () => {
    const shape = (more: Partial<Shape> = {}): Shape => ({
      title: "T",
      script: SLIDE,
      ...more,
    });
    assert.equal(sameDrawing(shape({ time: 1 }), shape({ time: 1 })), true);
    assert.equal(sameDrawing(shape({ time: 1 }), shape({ time: 2 })), false);
    assert.equal(sameDrawing(shape(), shape({ time: 0 })), false);
  });
});
