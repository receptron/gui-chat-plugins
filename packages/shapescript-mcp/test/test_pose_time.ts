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
    const result = await callTool(PRESENT_TOOL, { title: "T", script: SLIDE });
    assert.match(wordsOf(result), /Size 3 x 1 x 1 units/);
    assert.doesNotMatch(wordsOf(result), /Posed|paused/);
    assert.deepEqual(result._meta, { shape: { title: "T", script: SLIDE } });
    assert.equal("pose" in (result.structuredContent ?? {}), false);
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
    // The picture is of that pose: another one than the first.
    assert.ok(pictureOf(plain));
    assert.notEqual(pictureOf(posed), pictureOf(plain));
    // And time 0 is the model as built.
    assert.equal(
      pictureOf(await callTool(CHECK_TOOL, { script: SLIDE, time: 0 })),
      pictureOf(plain),
    );
  });

  it("opens the view at the time, where the model has one to stand at", async () => {
    const result = await callTool(PRESENT_TOOL, {
      title: "T",
      script: SLIDE,
      time: 30,
    });
    assert.match(wordsOf(result), /opens paused at the time asked for/);
    assert.match(wordsOf(result), /past the end/);
    assert.deepEqual(result._meta, {
      shape: { title: "T", script: SLIDE, time: 2 },
    });
    const still = await callTool(PRESENT_TOOL, {
      title: "T",
      script: "cube",
      time: 1,
    });
    assert.match(wordsOf(still), /does not move/);
    assert.deepEqual(still._meta, { shape: { title: "T", script: "cube" } });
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
      /format\.make\(shape\.script, \{ models, time, textures \}\)/,
    );
    // The model's pictures go in each conversion's own options (a still one
    // too), and nothing global is set, so none reaches another model's file.
    assert.match(
      click,
      /format\.make\(shape\.script, \{ models, textures \}\)/,
    );
    assert.doesNotMatch(view, /setTextureAssets/);
    // The whole motion is written only by an item that says so, which a
    // model that stands still is not offered.
    assert.match(
      click,
      /"animated" in format\s+\? format\.make\(shape\.script, \{\s+models,\s+time,\s+animation: true,\s+textures,?\s+\}\)/,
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
