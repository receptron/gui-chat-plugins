// What a check and a presentation say of how a `motion` formula was read at
// its steps (the engine's `motionWarnings`): on a line of its own and in the
// report, never among the commands that were not drawn, within a bound, and
// without demanding a fix of what is only information. A check builds every
// script; a presentation builds one that comes with a file (here a
// deployment's texture), and of one that stands alone reads the syntax only,
// so it has no feedback to give. No answer carries a picture.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isMotionWarning,
  testPatternTexture,
  type MotionWarning,
} from "@gui-chat-plugin/shapescript";
import {
  CHECK_TOOL,
  PRESENT_TOOL,
  serve,
  type McpEnv,
  type ToolResult,
} from "../src/index";
import { MOST_MOTION_WARNINGS, motionFeedback } from "../src/mcp";

const env: McpEnv = { view: async () => "<!doctype html><title>view</title>" };
/** A deployment with a texture, and a shape that draws it, away from the
 *  others and after them (their lines stay): a script with it is built by a
 *  presentation too. */
const withTexture: McpEnv = {
  ...env,
  textures: { "Earth.png": testPatternTexture(64) },
};
const TEXTURED = `texture "Earth.png"\nsphere {\nposition 0 0 20\n}`;

async function call(
  name: string,
  args: Record<string, unknown>,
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
        params: { name, arguments: args },
      }),
    }),
    given,
  );
  return ((await response.json()) as { result: ToolResult }).result;
}
/** Each tool where it builds the script: a check as it is, a presentation
 *  with the textured shape after it. */
const built = (
  tool: string,
  args: Record<string, unknown> & { script: string },
): Promise<ToolResult> =>
  tool === PRESENT_TOOL
    ? call(
        tool,
        { ...args, script: `${args.script}\n${TEXTURED}` },
        withTexture,
      )
    : call(tool, args);
/** An answer's words: all there is of it, and none of a picture that was
 *  drawn or is to be looked at. */
const wordsOf = (result: ToolResult): string => {
  assert.deepEqual(
    result.content.map((part) => part.type),
    ["text"],
  );
  const words = result.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
  assert.doesNotMatch(
    words,
    /four views|Look at the picture|Not in this picture|picture that comes|picture shows|APPROXIMATE PREVIEW/i,
  );
  return words;
};
type Report = {
  warnings: string[];
  motionWarnings?: MotionWarning[];
  motionWarningsOmitted?: number;
};
const reportOf = (result: ToolResult): Report =>
  (result.structuredContent as { report: Report }).report;

/** A quarter circle read in two steps: off its formula. Six lines each. */
const OFF = `animate {
duration 1
steps 2
motion position cos(pi * time / 2) sin(pi * time / 2) 0
cube
}`;

/** A turn that speeds up, read in four steps: off by under 5% of its span,
 *  which the engine calls information. */
const MILD = `animate {
duration 1
steps 4
motion orientation 0 0 0.25 * time * time
cube
}`;

const one = (more: Partial<MotionWarning> = {}): MotionWarning => ({
  line: 4,
  property: "position",
  count: 1,
  steps: 2,
  maxError: 0.1,
  span: 1,
  severity: "warning",
  suggestion: "more `steps`",
  message: "line 4: `position` is 0.1 off its formula; more `steps`",
  ...more,
});
const RAW = "RAW sampling sentence";
const isRaw = (message: string): boolean => message.startsWith("RAW");

describe("motion feedback", () => {
  for (const tool of [CHECK_TOOL, PRESENT_TOOL])
    it(`${tool} says it apart from what was not drawn`, async () => {
      const result = await built(tool, { title: "Arc", script: OFF });
      const words = wordsOf(result);
      const report = reportOf(result);
      assert.ok(report.motionWarnings?.length, "the engine's objects");
      const [first] = report.motionWarnings;
      // (The block's line or its `motion` line: the engine's to say.)
      assert.ok(first && first.line >= 1 && first.line <= 6, "its line");
      assert.equal(first.property, "position");
      for (const { message } of report.motionWarnings) {
        assert.ok(report.warnings.includes(message), message);
        assert.ok(words.includes(message), message);
      }
      assert.equal(first.severity, "warning");
      assert.match(words, /^Motion feedback: \[warning\] /m);
      assert.doesNotMatch(
        words,
        /Not rendered|was not drawn|what is missing|Correct each warning|built with warnings|\[info\]/,
      );
      // A material one is settled first: nothing says to show it or to answer
      // in a line as if all were well. A meant effect can stay.
      assert.match(words, /Settle the motion \[warning\] items/);
      assert.match(words, /An intentional effect can stay/);
      assert.doesNotMatch(
        words,
        /^Show it|if it is the model you meant, show|answer in a line|drawn as written/im,
      );
    });

  for (const tool of [CHECK_TOOL, PRESENT_TOOL])
    it(`${tool} asks nothing of what is only information`, async () => {
      const result = await built(tool, { title: "Mild", script: MILD });
      const words = wordsOf(result);
      const motion = reportOf(result).motionWarnings ?? [];
      assert.ok(motion.length, "the engine's objects");
      assert.ok(motion.every((each) => each.severity === "info"));
      assert.match(words, /^Motion feedback: \[info\] /m);
      assert.match(words, /^Motion feedback is \[info\] only: no fix/m);
      assert.doesNotMatch(
        words,
        /\[warning\]|Settle the motion|Correct each warning|built with warnings|drawn as written|An intentional effect/,
      );
      // The answer goes on as for a model with nothing to say.
      assert.match(
        words,
        tool === CHECK_TOOL ? /show it with/i : /answer in a line/i,
      );
    });

  it("names each severity of a mixed report, and scopes the other warnings", async () => {
    // (Kept apart from each other, so that no overlap is advised of.)
    const script = `${MILD.replace("cube", "cube { position 0 0 9 }")}\n${OFF}\ndifference {\ncube { position 0 9 0 }\nsphere { position 5 0 0 }\n}`;
    for (const tool of [CHECK_TOOL, PRESENT_TOOL]) {
      const words = wordsOf(await built(tool, { title: "Mixed", script }));
      const line =
        words.split("\n").find((each) => /^Motion feedback: \[/.test(each)) ??
        "";
      // The material one first, each said with what it is.
      assert.match(line, /^Motion feedback: \[warning\] .*; \[info\] /, tool);
      assert.match(words, /\[info\] items need no fix/, tool);
      assert.match(words, /An intentional effect can stay/, tool);
      // The report's own warning is asked for, not the motion's information.
      assert.match(
        words,
        /Correct each warning in the report \(the `Motion feedback` line is separate/,
        tool,
      );
      assert.doesNotMatch(
        words,
        /Correct each warning[.,]|Correct each one|then show|answer in a line|drawn as written/i,
        tool,
      );
    }
  });

  it("keeps what really was skipped, and the report's own warnings", async () => {
    const script = `${OFF}\ntexture "nowhere.png"\ndifference {\ncube\nsphere { position 5 0 0 }\n}`;
    const result = await call(CHECK_TOOL, { script });
    const words = wordsOf(result);
    const skipped =
      words.split("\n").find((each) => each.startsWith("Not rendered: ")) ?? "";
    assert.match(skipped, /texture "nowhere\.png" was not supplied/);
    assert.ok(!skipped.split("; ").some(isMotionWarning), skipped);
    assert.match(words, /tell the user what is missing/);
    assert.match(words, /Correct each warning in the report/);
    assert.ok(
      reportOf(result).warnings.some((each) => /removed nothing/.test(each)),
    );
    assert.match(words, /^Motion feedback: /m);
  });

  it("is bounded for a script with many", async () => {
    const script = Array.from({ length: 60 }, () => OFF).join("\n");
    const result = await call(CHECK_TOOL, { script });
    const report = reportOf(result);
    assert.ok((report.motionWarnings?.length ?? 0) <= MOST_MOTION_WARNINGS);
    assert.ok(report.warnings.length <= MOST_MOTION_WARNINGS);
    assert.doesNotMatch(wordsOf(result), /Not rendered/);
  });

  it("says a model's overlap as before, with the feedback beside it", async () => {
    // (Two tiles that fall into each other: test_mcp's overlap advice.)
    const tile = (x: number, t: number) => `animate {
 ease linear
 key 0 position ${x} 0.33 0 orientation 0
 key ${t} orientation 0
 key ${t + 0.25} orientation 0.105
 key ${t + 0.43} orientation 0.42
 cube {
 position 0 0.18 0
 size 0.036 0.36 0.21
 }
 }`;
    const script = [tile(-1, 29), tile(-0.852, 29.25), OFF].join("\n");
    for (const tool of [CHECK_TOOL, PRESENT_TOOL]) {
      const words = wordsOf(
        await built(tool, { title: "Tiles", script, time: 30 }),
      );
      assert.match(words, /Overlap warning: cube .*rigid-body physics/, tool);
      assert.match(words, /^Motion feedback: /m, tool);
      assert.match(words, /An intentional effect can stay|\[info\] only/, tool);
    }
  });

  it(`${PRESENT_TOOL} has none for a script that stands alone: it is not built`, async () => {
    for (const script of [OFF, MILD]) {
      const result = await call(PRESENT_TOOL, { title: "Arc", script });
      assert.equal(result.isError, undefined, script);
      // The view is handed the source as written, and builds it.
      assert.deepEqual(result._meta, { shape: { title: "Arc", script } });
      assert.deepEqual(result.structuredContent, {
        title: "Arc",
        built: false,
      });
      const words = wordsOf(result);
      assert.match(words, /Only its syntax was read here\. It was not built/);
      assert.ok(words.includes(CHECK_TOOL), "where it is built and reported");
      assert.doesNotMatch(
        words,
        /Motion feedback|\[warning\]|\[info\]|Settle the motion|An intentional effect|built with warnings|No picture came/,
      );
    }
  });

  it("says nothing of a model with none", async () => {
    const result = await call(CHECK_TOOL, { script: "cube" });
    assert.doesNotMatch(wordsOf(result), /motion feedback/i);
    assert.equal(reportOf(result).motionWarnings, undefined);
  });
});

describe("motionFeedback", () => {
  it("answers an engine without motion warnings as before", () => {
    const omitted = [{ like: RAW, count: 3 }];
    const read = motionFeedback([RAW, "other"], omitted, undefined, isRaw);
    assert.deepEqual(read.warnings, [RAW, "other"]);
    assert.deepEqual(read.omitted, omitted);
    assert.deepEqual(read.kept, []);
    assert.deepEqual(read.messages, []);
  });

  it("takes the raw sentences out of the skipped and the omitted", () => {
    const read = motionFeedback(
      [RAW, "`camera` was skipped: `fov` 2", RAW],
      [
        { like: RAW, count: 40 },
        { like: 'texture "a.png" was not supplied', count: 2 },
      ],
      [one()],
      isRaw,
    );
    assert.deepEqual(read.warnings, ["`camera` was skipped: `fov` 2"]);
    assert.deepEqual(read.omitted, [
      { like: 'texture "a.png" was not supplied', count: 2 },
    ]);
    assert.deepEqual(read.messages, [one().message]);
    assert.equal(read.more, 0);
  });

  it("keeps the material ones first, within the bound", () => {
    const many = [
      ...Array.from({ length: 20 }, (_, at) =>
        one({ severity: "info", line: at, message: `info ${at}` }),
      ),
      one({ line: 99, message: `${"long ".repeat(200)}end` }),
    ];
    const read = motionFeedback([], undefined, many, isRaw);
    assert.equal(read.kept.length, MOST_MOTION_WARNINGS);
    assert.equal(read.kept[0]?.line, 99);
    assert.equal(read.more, many.length - MOST_MOTION_WARNINGS);
    assert.ok((read.messages[0]?.length ?? 0) <= 400);
    // The engine's object is passed on as it came.
    assert.equal(read.kept[0], many[many.length - 1]);
  });
});
