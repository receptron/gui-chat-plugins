// A deployment's textures (`McpEnv.textures`): what a script's
// `texture "name"` may draw. The server checks the name against them, says
// what it has none for, and sends the ones a shown model draws to the view,
// as the view reads them, while they fit.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  TEST_PATTERN_TEXTURE,
  testPatternTexture,
  textureAssetFromJson,
} from "@gui-chat-plugin/shapescript";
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
      // On a cube it is not drawn.
      'texture "Earth.png"\ncube',
      // The generated pattern is the view's own.
      `texture "${TEST_PATTERN_TEXTURE}"\nsphere`,
    ])
      assert.equal(sent(await callTool(PRESENT_TOOL, script)), undefined);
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
      width: 512,
      height: 512,
      data: new Uint8Array(MOST_VIEW_TEXTURE_BYTES),
    };
    const result = await callTool(
      PRESENT_TOOL,
      'texture "big"\nsphere\ntexture "Earth.png"\nsphere { position 2 }',
      { view, textures: { big, "Earth.png": earth } },
    );
    // The first fills the answer; the second does not fit.
    assert.deepEqual(Object.keys(sent(result) ?? {}), ["big"]);
    assert.match(
      wordsOf(result),
      /Not rendered: texture "Earth.png" is too large to send to the view/,
    );
    assert.match(wordsOf(result), /tell the user what is missing/);
  });
});
