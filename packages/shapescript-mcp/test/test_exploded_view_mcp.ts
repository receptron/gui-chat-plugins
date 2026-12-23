// `get_exploded_view` over MCP: parts written out as `animate` blocks by the
// library's `explodedView`, source that builds as it is, and everything that
// is refused, with what is wrong as data.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { explodedView } from "@gui-chat-plugin/shapescript";
import {
  CHECK_TOOL,
  EXPLODED_VIEW_TOOL,
  MOST_EXPLODED_PARTS,
  MOST_EXPLODED_STEPS,
  MOST_SCRIPT_BYTES,
  TIMELINE_TOOL,
  serve,
  type McpEnv,
  type ScriptTimeline,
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

type Made = {
  script: string;
  parts: { name: string; offset: number[]; explodeAt?: number }[];
  origin: number[];
  apartAt: number;
  end: number;
};

async function made(args: unknown): Promise<Made> {
  const result = await callTool(EXPLODED_VIEW_TOOL, args);
  assert.ok(!result.isError, wordsOf(result));
  assert.deepEqual(JSON.parse(wordsOf(result)), result.structuredContent);
  return result.structuredContent as Made;
}

/** The issues of a call that was refused, which its words also list. */
async function issuesOf(args: unknown): Promise<string[]> {
  const result = await callTool(EXPLODED_VIEW_TOOL, args);
  assert.equal(result.isError, true, wordsOf(result));
  assert.match(wordsOf(result), /^No exploded view was written: \d+ problem/);
  assert.deepEqual(Object.keys(result.structuredContent ?? {}), ["issues"]);
  const { issues } = result.structuredContent as { issues: string[] };
  for (const issue of issues) assert.ok(wordsOf(result).includes(issue));
  return issues;
}

const cube = (y: number): string => `cube {\n    position 0 ${y} 0\n}`;
const PARTS = [
  { name: "base", body: cube(0), center: [0, 0, 0] },
  {
    name: "body",
    body: cube(1),
    bounds: { min: [-0.5, 0.5, -0.5], max: [0.5, 1.5, 0.5] },
  },
  { name: "lid", body: cube(2), center: [0, 2, 0] },
];

describe("get_exploded_view", () => {
  it("is listed read-only, without a view, with closed and bounded options", async () => {
    const { tools } = await ask<{
      tools: {
        name: string;
        annotations: { readOnlyHint: boolean };
        inputSchema: {
          required: string[];
          additionalProperties: boolean;
          properties: Record<
            string,
            {
              maxItems?: number;
              maximum?: number;
              enum?: string[];
              items?: { additionalProperties?: boolean };
            }
          >;
        };
        _meta?: unknown;
      }[];
    }>("tools/list");
    const tool = tools.find((one) => one.name === EXPLODED_VIEW_TOOL);
    assert.ok(tool);
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool._meta, undefined);
    const { properties, required, additionalProperties } = tool.inputSchema;
    assert.deepEqual(required, ["parts"]);
    assert.equal(additionalProperties, false);
    assert.equal(properties.parts?.maxItems, MOST_EXPLODED_PARTS);
    assert.equal(properties.parts?.items?.additionalProperties, false);
    assert.equal(properties.steps?.maximum, MOST_EXPLODED_STEPS);
    assert.deepEqual(properties.ease?.enum, [
      "linear",
      "smooth",
      "in",
      "out",
      "back",
    ]);
  });

  it("answers what the library writes, and when each part moves", async () => {
    const options = { parts: PARTS, origin: [0, 0, 0], axis: [0, 1, 0] };
    const answer = await made(options);
    assert.deepEqual(answer, { ...explodedView(options as never) });
    assert.deepEqual(
      answer.parts.map((part) => [part.name, part.offset, part.explodeAt]),
      [
        ["base", [0, 0, 0], 0],
        ["body", [0, 1, 0], 0.15],
        ["lid", [0, 2, 0], 0.3],
      ],
    );
    assert.equal(answer.apartAt, 1.8);
    assert.equal(answer.end, 4.6);
  });

  it("writes source that builds as it is and plays to its end", async () => {
    const { script, end } = await made({
      parts: PARTS,
      prelude: "define tall 1",
      ease: "back",
      steps: 6,
      mode: "explode",
      order: "far",
    });
    assert.match(script, /^define tall 1\nanimate \{\n {4}name "base"/);
    const built = await callTool(CHECK_TOOL, { script });
    assert.ok(!built.isError, wordsOf(built));
    const read = await callTool(TIMELINE_TOOL, {
      script: `${script}\ncamera {\n    position 0 2 8\n    target "lid"\n}`,
    });
    const timeline = read.structuredContent as ScriptTimeline;
    assert.equal(timeline.duration, end);
    assert.deepEqual(timeline.camera?.follows, ["lid"]);
  });

  it("names every wrong option at once and writes nothing", async () => {
    const issues = await issuesOf({
      parts: [
        { name: "a", body: "cube", center: [0, 0, 0], path: "/etc/passwd" },
        { name: "b", body: "cube", bounds: null },
        "cube",
      ],
      ease: "bounce",
      mode: "apart",
      steps: MOST_EXPLODED_STEPS + 1,
      duration: 61,
      hold: -1,
      url: "https://example.com/parts.shape",
    });
    for (const word of [
      /^`url` is not an option/,
      /^parts\[0\]: `path` is not an option/,
      /^parts\[1\]: bounds/,
      /^parts\[2\] is an object/,
      /^ease is .*not "bounce"/,
      /^mode is /,
      /^steps is a whole number from 2 to 24/,
      /^duration is from 0.01 to 60 seconds/,
      /^hold is from 0 to 600 seconds/,
    ])
      assert.ok(
        issues.some((issue) => word.test(issue)),
        `${word}: ${issues.join(" | ")}`,
      );
    assert.equal(issues.length, 9);
  });

  it("says what the library says of the parts", async () => {
    const issues = await issuesOf({
      parts: [
        { name: 'a"b', body: "cube", center: [0, 0, 0] },
        { name: "open", body: "cube {", center: [0, 1, 0] },
        { name: "named", body: 'name "x"\ncube', center: [0, 2, 0] },
        { name: "nowhere", body: "cube" },
        { name: "far", body: "cube", center: [0, 1e9, 0] },
      ],
      spread: "wide",
    });
    assert.deepEqual(issues, [
      "spread is a number",
      "a part's name is text without quotes or line breaks",
      '"open": body leaves a block open',
      '"named": body has a `name` line of its own',
      '"nowhere": give a center, bounds or an offset',
      '"far": center is three numbers',
    ]);
    assert.match(
      (await issuesOf({ parts: [PARTS[0]] })).join(),
      /nothing moves/,
    );
  });

  it("refuses what is not a list of parts, or too many", async () => {
    const part = { name: "p", body: "cube", center: [0, 1, 0] };
    for (const parts of [
      undefined,
      [],
      "cube",
      Array.from({ length: MOST_EXPLODED_PARTS + 1 }, (_, index) => ({
        ...part,
        name: `p${index}`,
      })),
    ])
      assert.match(
        (await issuesOf({ parts })).join(),
        /^parts is a list of 1 to 64 parts/,
      );
    assert.match(
      (await issuesOf({ parts: [{ ...part, name: "n".repeat(65) }] })).join(),
      /name is at most 64 characters/,
    );
  });

  it("writes no more than a script the other tools take", async () => {
    const long = (await issuesOf({
      parts: [
        {
          name: "long",
          body: `// ${"x".repeat(MOST_SCRIPT_BYTES)}\ncube`,
          center: [0, 1, 0],
        },
      ],
    })) as string[];
    assert.match(long.join(), /at most 200000 are written/);
    // (Short bodies, but every part's keys written out.)
    const keyed = await issuesOf({
      parts: Array.from({ length: MOST_EXPLODED_PARTS }, (_, index) => ({
        name: `part ${index}`,
        body: `// ${"x".repeat(2500)}\ncube`,
        center: [index + 1.2345, index + 2.3456, index + 3.4567],
      })),
      origin: [0, 0, 0],
      ease: "out",
      steps: MOST_EXPLODED_STEPS,
    });
    assert.match(keyed.join(), /the script would be \d+ bytes/);
  });
});
