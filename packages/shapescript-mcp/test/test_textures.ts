// A deployment's textures (`McpEnv.textures`): what a script's
// `texture "name"` may draw. The server checks the name against them, says
// what it has none for, and sends the ones a shown model draws to the view,
// as the view reads them, while they fit.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TEST_PATTERN_TEXTURE,
  astToThreeJS,
  disposeObject3D,
  parseShapeScript,
  sceneInfoOf,
  testPatternTexture,
  textureAssetFromJson,
  textureAssetToJson,
  type TextureAsset,
} from "@gui-chat-plugin/shapescript";
import { texturesIn } from "../src/textures";
import { sameDrawing, type Shape } from "../src/view/shape";
import {
  CHECK_TOOL,
  MOST_VIEW_TEXTURE_BYTES,
  PRESENT_TOOL,
  serve,
  type McpEnv,
  type ToolResult,
} from "../src/index";

const view = async () => "<!doctype html><title>view</title>";
const earth = testPatternTexture(64);
const env: McpEnv = { view, textures: { "Earth.png": earth } };

async function callTool(
  name: string,
  script: string,
  given: McpEnv = env,
): Promise<ToolResult> {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: { title: "T", script } },
      }),
    }),
    given,
  );
  return ((await response.json()) as { result: ToolResult }).result;
}
const wordsOf = (result: ToolResult): string =>
  result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
const sent = (result: ToolResult): Record<string, unknown> | undefined =>
  (result._meta?.shape as { textures?: Record<string, unknown> } | undefined)
    ?.textures;

describe("a deployment's textures", () => {
  it("go to the view with the model that draws them, as the pixels they are", async () => {
    const result = await callTool(PRESENT_TOOL, 'texture "Earth.png"\nsphere');
    assert.notEqual(result.isError, true);
    const words = wordsOf(result);
    assert.doesNotMatch(words, /Not rendered/);
    // The picture an assistant looks at shows the colour: said.
    assert.match(words, /Textures: "Earth.png" — drawn in the view/);
    assert.deepEqual(Object.keys(sent(result) ?? {}), ["Earth.png"]);
    assert.deepEqual(textureAssetFromJson(sent(result)?.["Earth.png"]), earth);
    // A check shows nothing, and sends nothing.
    const checked = await callTool(CHECK_TOOL, 'texture "Earth.png"\nsphere');
    assert.equal(checked._meta, undefined);
    assert.match(wordsOf(checked), /Textures: "Earth.png"/);
  });

  it("are not sent to a model that draws none of them", async () => {
    for (const script of [
      "sphere",
      // A colour took its place before any shape.
      'texture "Earth.png"\ncolor 1 0 0\ncube',
      // The generated pattern is the view's own.
      `texture "${TEST_PATTERN_TEXTURE}"\nsphere`,
    ])
      assert.equal(sent(await callTool(PRESENT_TOOL, script)), undefined);
  });

  it("go with a model that draws them on a shape that is not a sphere, projected", async () => {
    for (const script of [
      'texture "Earth.png"\ncube',
      'texture "Earth.png"\ndifference {\n cube\n sphere { size 1.2 }\n}',
    ]) {
      const result = await callTool(PRESENT_TOOL, script);
      assert.doesNotMatch(wordsOf(result), /Not rendered/);
      assert.deepEqual(Object.keys(sent(result) ?? {}), ["Earth.png"], script);
    }
  });

  it("are all a script reaches: any other name is reported, with or without them", async () => {
    for (const given of [env, { view }]) {
      const result = await callTool(
        PRESENT_TOOL,
        'texture "https://example.com/wood.png"\nsphere',
        given,
      );
      assert.match(
        wordsOf(result),
        /Not rendered: texture "https:\/\/example.com\/wood.png" was not supplied by the host/,
      );
      assert.match(wordsOf(result), /tell the user what is missing/);
      assert.equal(sent(result), undefined);
    }
  });

  it("stay behind past what one answer carries, and that is said", async () => {
    const big = {
      width: 1024,
      height: MOST_VIEW_TEXTURE_BYTES / (1024 * 4),
      data: new Uint8Array(MOST_VIEW_TEXTURE_BYTES),
    };
    const result = await callTool(
      PRESENT_TOOL,
      'texture "big"\nsphere\ntexture "Earth.png"\nsphere { position 2 }',
      { view, textures: { big, "Earth.png": earth } },
    );
    // The first fills the answer; the second does not fit, and goes as none.
    assert.deepEqual(Object.keys(sent(result) ?? {}), ["big", "Earth.png"]);
    assert.equal(sent(result)?.["Earth.png"], null);
    assert.match(
      wordsOf(result),
      /Not rendered: texture "Earth.png" is too large to send to the view/,
    );
    assert.match(wordsOf(result), /tell the user what is missing/);
    // Only what the view does draw is said to be drawn there.
    assert.match(wordsOf(result), /Textures: "big" — drawn in the view/);
    assert.doesNotMatch(wordsOf(result), /Textures:[^\n]*Earth\.png/);
  });

  it("are not said to be drawn in the view when none of them is", async () => {
    const big = {
      width: 2048,
      height: 1024,
      data: new Uint8Array(2048 * 1024 * 4),
    };
    const result = await callTool(PRESENT_TOOL, 'texture "big"\nsphere', {
      view,
      textures: { big },
    });
    assert.match(wordsOf(result), /texture "big" is too large to send/);
    assert.doesNotMatch(wordsOf(result), /Textures:/);
    assert.deepEqual(sent(result), { big: null });
    // With the view's own pattern beside it, that one is.
    const both = await callTool(
      PRESENT_TOOL,
      `texture "big"\nsphere\ntexture "${TEST_PATTERN_TEXTURE}"\nsphere { position 2 }`,
      { view, textures: { big } },
    );
    assert.match(wordsOf(both), /Textures: "test-pattern" — drawn in the view/);
  });

  it("take the generated pattern's name wherever the deployment has its own, sent or not", async () => {
    const script = `texture "${TEST_PATTERN_TEXTURE}"\nsphere`;
    const drawnIn = (result: ToolResult): boolean => {
      const group = astToThreeJS(parseShapeScript(script), {
        textures: texturesIn(sent(result)) ?? {},
      });
      let drawn = false;
      group.traverse((object) => {
        drawn ||= Boolean(
          (object as { material?: { map?: unknown } }).material?.map,
        );
      });
      disposeObject3D(group);
      return drawn;
    };
    // One that fits is sent and drawn.
    const fits = await callTool(PRESENT_TOOL, script, {
      view,
      textures: { [TEST_PATTERN_TEXTURE]: earth },
    });
    assert.deepEqual(
      textureAssetFromJson(sent(fits)?.[TEST_PATTERN_TEXTURE]),
      earth,
    );
    assert.equal(drawnIn(fits), true);
    for (const [why, asset] of [
      // Too large for one answer.
      [
        /is too large to send to the view/,
        { width: 2048, height: 1024, data: new Uint8Array(2048 * 1024 * 4) },
      ],
      // Too large for the engine.
      [
        /cannot be drawn: it is 4096 × 1 pixels/,
        { width: 4096, height: 1, data: new Uint8Array(4096 * 4) },
      ],
      // Not pixels.
      [/cannot be drawn/, { width: 2, height: 2, data: new Uint8Array(3) }],
    ] as const) {
      const result = await callTool(PRESENT_TOOL, script, {
        view,
        textures: { [TEST_PATTERN_TEXTURE]: asset },
      });
      assert.match(wordsOf(result), why);
      assert.doesNotMatch(wordsOf(result), /Textures:/);
      // Said to be in its colour, and the view draws it so: not the
      // generated pattern, which is what it would find under the name.
      assert.deepEqual(sent(result), { [TEST_PATTERN_TEXTURE]: null });
      assert.equal(drawnIn(result), false, String(why));
    }
    // With nothing sent, the name is the generated pattern's.
    assert.equal(drawnIn(await callTool(PRESENT_TOOL, script, { view })), true);
  });

  it("go under any name, one an object has of its own or not", async () => {
    const textures = Object.create(null) as Record<string, typeof earth>;
    for (const name of ["__proto__", "constructor"]) textures[name] = earth;
    const result = await callTool(
      PRESENT_TOOL,
      'texture "__proto__"\nsphere\ntexture "constructor"\nsphere { position 2 }\ntexture "toString"\nsphere { position 4 }',
      { view, textures },
    );
    assert.match(wordsOf(result), /texture "toString" was not supplied/);
    assert.match(
      wordsOf(result),
      /Textures: "__proto__", "constructor" — drawn in the view/,
    );
    // As the view reads the answer: out of JSON.
    const came = JSON.parse(JSON.stringify(sent(result))) as unknown;
    const read = texturesIn(came);
    assert.deepEqual(Object.keys(read ?? {}), ["__proto__", "constructor"]);
    assert.equal(Object.getPrototypeOf(read), null);
    for (const name of ["__proto__", "constructor"])
      assert.deepEqual(
        Object.getOwnPropertyDescriptor(read, name)?.value,
        earth,
      );
  });
});

describe("the textures the view reads", () => {
  const json = (asset: TextureAsset) => textureAssetToJson(asset);
  const filled = (width: number, height: number, value: number) => ({
    width,
    height,
    data: new Uint8Array(width * height * 4).fill(value),
  });

  it("keeps every map pixel and rejects clipped transfers", async () => {
    const map = testPatternTexture(1774);
    const result = await callTool(
      PRESENT_TOOL,
      'sphere { texture "texture.png" }',
      { view, textures: { "texture.png": map } },
    );
    const wire = JSON.parse(JSON.stringify(sent(result)));
    const picture = wire["texture.png"];
    assert.equal(picture.rgba, undefined);
    assert.ok(picture.pages.flat().every((p: string) => p.length <= 4096));
    assert.deepEqual(texturesIn(wire)?.["texture.png"], map);
    picture.rgba = "AAAAAA==";
    picture.width = picture.height = 1;
    const errors: string[] = [];
    picture.pages[0][0] = "cut";
    texturesIn(wire, (reason) => errors.push(reason));
    assert.deepEqual(errors, ["chunk-length"]);
    assert.equal(texturesIn(wire)?.["texture.png"]?.data.length, 0);
  });

  it("are none for what is no dictionary of them", () => {
    for (const none of [undefined, null, "x", 3, [], {}])
      assert.equal(texturesIn(none), undefined);
  });

  it("are held to what one answer carries, all together, before any is decoded", () => {
    const decode = globalThis.atob;
    const decoded: number[] = [];
    globalThis.atob = (text) => {
      decoded.push(text.length);
      return decode(text);
    };
    try {
      const half = filled(512, MOST_VIEW_TEXTURE_BYTES / 2 / (512 * 4), 1);
      const read = texturesIn({
        a: json(half),
        b: json(half),
        // Past the total: its size says so, and it is not decoded.
        c: json(filled(1, 1, 2)),
        // Past it alone, with text far longer than its size says.
        d: { width: 2048, height: 2048, rgba: "A".repeat(100) },
        e: { width: 1, height: 1, rgba: "A".repeat(5_000_000) },
        f: null,
      });
      assert.equal(decoded.length, 2);
      assert.deepEqual(Object.keys(read ?? {}), ["a", "b", "c", "d", "e", "f"]);
      assert.deepEqual(read?.a, half);
      assert.deepEqual(read?.b, half);
      let held = 0;
      for (const asset of Object.values(read ?? {})) held += asset.data.length;
      assert.equal(held, MOST_VIEW_TEXTURE_BYTES);
      // What did not come is no picture: the engine draws the colour for it.
      for (const name of ["c", "d", "e", "f"]) {
        const group = astToThreeJS(
          parseShapeScript(`texture "${name}"\nsphere`),
          { textures: read ?? {} },
        );
        assert.match(
          String(sceneInfoOf(group).warnings[0]),
          new RegExp(`^texture "${name}" cannot be drawn`),
        );
        disposeObject3D(group);
      }
    } finally {
      globalThis.atob = decode;
    }
  });
});

describe("a model the view is told of again", () => {
  const camera = {
    position: { x: 5, y: 5, z: 10 },
    target: { x: 0, y: 0, z: 0 },
  };
  const picture = (value: number) => ({
    width: 2,
    height: 2,
    data: new Uint8Array(16).fill(value),
  });
  const shape = (more: Partial<Shape> = {}): Shape => ({
    title: "T",
    script: 'texture "t"\nsphere',
    ...more,
  });

  it("is the same drawing only with the same pixels under the same names", () => {
    const one = shape({ textures: { t: picture(1) } });
    assert.equal(
      sameDrawing(one, shape({ textures: { t: picture(1) } })),
      true,
    );
    // The same name and the same size, and another picture.
    assert.equal(
      sameDrawing(one, shape({ textures: { t: picture(2) } })),
      false,
    );
    const lastPixel = picture(1);
    lastPixel.data[15] = 0;
    assert.equal(
      sameDrawing(one, shape({ textures: { t: lastPixel } })),
      false,
    );
    for (const other of [
      shape(),
      shape({ textures: { u: picture(1) } }),
      shape({ textures: { t: picture(1), u: picture(1) } }),
      shape({
        textures: { t: { width: 4, height: 1, data: picture(1).data } },
      }),
    ]) {
      assert.equal(sameDrawing(one, other), false);
      assert.equal(sameDrawing(other, one), false);
    }
    assert.equal(sameDrawing(shape(), shape()), true);
    // Where it is shared is not part of the drawing.
    assert.equal(
      sameDrawing(one, { ...one, url: "https://x.example/a" }),
      true,
    );
  });

  it("is the same drawing only from the same place", () => {
    const one = shape({ camera });
    assert.equal(
      sameDrawing(one, shape({ camera: structuredClone(camera) })),
      true,
    );
    assert.equal(sameDrawing(one, shape()), false);
    assert.equal(sameDrawing(shape(), one), false);
    for (const moved of [
      { ...camera, position: { ...camera.position, z: 11 } },
      { ...camera, target: { ...camera.target, y: 1 } },
    ])
      assert.equal(sameDrawing(one, shape({ camera: moved })), false);
  });

  it("is what the view asks before it builds one again", () => {
    const source = readFileSync(
      join(import.meta.dirname, "../src/view/view.ts"),
      "utf8",
    );
    // (But for a model whose files could not be fetched, which is tried again.)
    assert.match(
      source,
      /if \(!unfetched && shown && sameDrawing\(shown, shape\)\) \{/,
    );
    assert.match(
      source,
      /const textures = texturesIn\(shape\.textures, onMapError\);/,
    );
  });

  it("goes into a download as it is, not decoded a second time", () => {
    const source = readFileSync(
      join(import.meta.dirname, "../src/view/view.ts"),
      "utf8",
    );
    // Each of pageIn and shapeIn decodes once. Downloads use decoded pictures.
    assert.equal(source.match(/texturesIn\(/g)?.length, 2);
    assert.match(source, /const textures = shape\.textures \?\? \{\};/);
    // Decoding what is already decoded withholds every picture: the bug.
    const decoded = texturesIn({
      face: textureAssetToJson({
        width: 1,
        height: 1,
        data: new Uint8Array([1, 2, 3, 255]),
      }),
    });
    assert.equal(decoded?.face?.data.length, 4);
    const again = texturesIn(decoded);
    assert.equal(again?.face?.data.length, 0);
  });
});
