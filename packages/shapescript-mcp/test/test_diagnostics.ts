// What a check says of a large script (the engine's DIAGNOSTICS.md): a
// warning said of many blocks is one sentence with a count and where, a
// warning of another kind is still said, and a mistake is placed in the
// source with a line and a column.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CHECK_TOOL, serve, type McpEnv, type ToolResult } from "../src/index";

const env: McpEnv = { view: async () => "<!doctype html><title>view</title>" };

async function check(script: string): Promise<ToolResult> {
  const response = await serve(
    new Request("https://shapes.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: CHECK_TOOL, arguments: { script } },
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

/** A quarter circle read in two steps: off its formula, and says so. Six
 *  lines each. */
const OFF = `animate {
duration 1
steps 2
motion position cos(pi * time / 2) sin(pi * time / 2) 0
cube
}`;
const MANY = 60;

describe("a check of a large script", () => {
  it("says a warning of many blocks once, and keeps the others", async () => {
    const result = await check(
      `${Array.from({ length: MANY }, () => OFF).join("\n")}\ntexture "nowhere.png"\ncube`,
    );
    assert.equal((result.structuredContent as { ok: boolean }).ok, true);
    const line =
      wordsOf(result)
        .split("\n")
        .find((each) => each.startsWith("Not rendered: ")) ?? "";
    // How a motion was read is not something left undrawn: it is said on its
    // own line, and neither kept nor counted among the skipped.
    assert.doesNotMatch(line, /goes evenly between|like this/);
    assert.match(line, /texture "nowhere\.png" was not supplied by the host/);
    assert.match(wordsOf(result), /tell the user what is missing/);
    assert.match(wordsOf(result), /^Motion feedback: /m);
  });

  it("places a mistake that names no line", async () => {
    const result = await check("cube\ncube { size missing }");
    const structured = result.structuredContent as {
      ok: boolean;
      error: { code: string; line?: number; column?: number };
    };
    assert.equal(structured.ok, false);
    assert.equal(structured.error.code, "EVALUATION_ERROR");
    assert.equal(structured.error.line, 2);
    assert.equal(structured.error.column, 13);
    assert.match(
      wordsOf(result),
      /does not build \(line 2, column 13\): .*Undefined variable: missing/,
    );
  });
});
