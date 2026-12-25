// present_shapescript for a script that reaches past itself: an avatar, a
// texture, pictures, a model, or speech asked of this server. It is built
// here before anything is sent (to the view, or to be said), as a check
// builds it. A script that only says such a name, in a comment or a string,
// stands alone: it is read for its syntax and handed to the view.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { testPatternTexture } from "@gui-chat-plugin/shapescript";
import {
  PRESENT_TOOL,
  serve,
  type McpEnv,
  type ToolResult,
} from "../src/index";
import { HATENA_REF } from "../src/ani";
import type { YomiHost } from "../src/yomi";

const view = async () => "<title>view</title>";
const base: McpEnv = { view };
const mapped: McpEnv = {
  view,
  textures: { "Earth.png": testPatternTexture(64) },
};

async function present(args: object, env = base): Promise<ToolResult> {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: PRESENT_TOOL, arguments: { title: "T", ...args } },
      }),
    }),
    env,
  );
  return ((await response.json()) as { result: ToolResult }).result;
}
const wordsOf = (result: ToolResult): string =>
  result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
const shapeOf = (result: ToolResult) =>
  result._meta?.shape as { script: string; textures?: object };

/** Parses, and does not build: `missing` is no variable. A script it ends
 *  that is shown all the same was not built. */
const UNBUILDABLE = "cube {\n    size missing\n}";
const LINE = {
  speaker: "host",
  at: 0.5,
  words: [{ text: "今日は", reading: "きょうは" }],
};

describe("a script with an avatar", () => {
  it("is built with a stand-in, and answers with its report", async () => {
    const result = await present({ script: 'vrm "Ani.vrm"' });
    assert.equal(result.isError, undefined, wordsOf(result));
    assert.deepEqual(result.structuredContent?.standIn, { motions: [] });
    assert.ok(result.structuredContent?.report);
    assert.equal(result.structuredContent?.built, undefined);
    assert.match(wordsOf(result), /stand-in/);
    // One the view loads by its ref is pinned in what is built, too.
    const teacher = await present({ script: 'vrm "HatenaSensei.vrm"' });
    assert.equal(shapeOf(teacher).script, `vrm ${JSON.stringify(HATENA_REF)}`);
    assert.ok(teacher.structuredContent?.standIn);
  });

  it("is refused for a file that is not here, and for a mistake past syntax", async () => {
    const other = await present({ script: 'vrm "other.vrm"' });
    assert.equal(other.isError, true);
    assert.equal(other._meta, undefined);
    assert.match(wordsOf(other), /The only VRMs here are the bundled/);
    const broken = await present({ script: `vrm "Ani.vrm"\n${UNBUILDABLE}` });
    assert.equal(broken.isError, true);
    assert.equal(broken._meta, undefined);
    assert.match(wordsOf(broken), /\(line 3.*Undefined variable: missing/);
  });
});

describe("a script that names a texture, pictures or a model", () => {
  it("is built: a texture is sent with it, or said not to be drawn", async () => {
    const drawn = await present(
      { script: 'texture "Earth.png"\nsphere' },
      mapped,
    );
    assert.equal(drawn.isError, undefined, wordsOf(drawn));
    assert.deepEqual(Object.keys(shapeOf(drawn).textures ?? {}), ["Earth.png"]);
    for (const env of [base, mapped]) {
      const missing = await present(
        { script: 'texture "https://example.com/wood.png"\nsphere' },
        env,
      );
      assert.match(
        wordsOf(missing),
        /Not rendered: texture .* was not supplied/,
      );
      assert.ok(missing.structuredContent?.report);
    }
    // Wherever it is nested, and with a mistake past syntax beside it.
    const nested = await present({
      script: `for i in 1 to 2 {\n    sphere {\n        texture "wood.png"\n    }\n}\n${UNBUILDABLE}`,
    });
    assert.equal(nested.isError, true);
    assert.match(wordsOf(nested), /Undefined variable: missing/);
  });

  it("is built for a head's pictures, a model and a terrain that were not sent", async () => {
    const head = await present({
      script:
        'rig anime {\n  animeHead {\n    front "front.png" eyes 0.38 0.4 0.62 0.4 mouth 0.5 0.7\n  }\n}',
    });
    assert.equal(head.structuredContent?.built, undefined, wordsOf(head));
    assert.ok(head.structuredContent?.report, wordsOf(head));
    for (const [script, said] of [
      ['model "model.glb" { size 2 }', /No GLB supplied for model\.glb/],
      [
        'terrain {\n heightMap "height.f32"\n surfaceMap "surface.u8"\n}',
        /Supply the terrain ZIP/,
      ],
    ] as const) {
      const result = await present({ script });
      assert.equal(result.isError, true, script);
      assert.equal(result._meta, undefined, script);
      assert.match(wordsOf(result), said);
    }
  });
});

describe("a script with speech asked of it", () => {
  it("is built before anything is sent to be said", async () => {
    let requests = 0;
    const yomi: YomiHost = async () => {
      requests++;
      return [];
    };
    for (const args of [
      { script: UNBUILDABLE, yomi: [LINE] },
      { script: `// @yomi ${JSON.stringify([LINE])}\n${UNBUILDABLE}` },
    ]) {
      const result = await present(args, { ...base, yomi });
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.equal(result._meta, undefined);
      assert.match(wordsOf(result), /Undefined variable: missing/);
    }
    assert.equal(requests, 0);
  });
});

describe("a script that only says a file's name", () => {
  it("stands alone: it is not built, whatever the deployment has", async () => {
    for (const script of [
      // In comments, and in a string that is no file's.
      `// texture "Earth.png", vrm "Ani.vrm", model "model.glb"\n/* texture.png */\n${UNBUILDABLE}`,
      `cube {\n    name "Earth.png"\n}\n${UNBUILDABLE}`,
      // Its own shapes, however many, and a figure with no picture.
      `for i in 1 to 100000 {\n    sphere {\n        position i 0 0\n    }\n}\n${UNBUILDABLE}`,
      `rig anime {\n  animeHead {\n    eyes x 0.172 y 0.373\n  }\n}\n${UNBUILDABLE}`,
      // (Not the first line: no speech is asked.)
      `cube // @yomi [1]\n${UNBUILDABLE}`,
    ]) {
      const result = await present({ script }, mapped);
      assert.equal(result.isError, undefined, wordsOf(result));
      assert.deepEqual(result.structuredContent, { title: "T", built: false });
      assert.deepEqual(result._meta, { shape: { title: "T", script } });
    }
  });
});
