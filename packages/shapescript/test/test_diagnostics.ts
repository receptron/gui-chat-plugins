// What a large script's build says (DIAGNOSTICS.md): a warning said of many
// blocks is one sentence with a count and where, and does not use up the
// list before a warning of another kind is said; what is said to a model
// stays within a budget; the budgets a build used are told beside their
// limits; and a failure is placed in the source, with the other statements
// that fail too where that can be told.

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { executePresentShapeScript } from "../src/core/index";
import {
  diagnosticOf,
  furtherFailures,
  MAX_FURTHER_FAILURES,
} from "../src/core/diagnose";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { MAX_POSE_FORMULA_READS } from "../src/shapescript/pose";
import { MAX_IK_SOLVES } from "../src/shapescript/ik";
import {
  describeUsage,
  describeWarnings,
  failureOf,
  groupWarnings,
  isMotionWarning,
  locateFailure,
  noteFailure,
  MAX_GROUP_PLACES,
  MAX_MOTION_WARNINGS,
  MAX_MOTION_WARNING_PLACES,
  MOTION_WARNING_FROM,
  MotionWarningLog,
  MAX_WARNINGS_PER_KIND,
  MIN_WARNING_CHARS,
  WARNING_BUDGET,
  WarningLog,
  warningKind,
  type ShapeScriptUsage,
} from "../src/shapescript/diagnostics";
import { withoutElapsed } from "./sceneInfoParity";

const context = {} as Parameters<typeof executePresentShapeScript>[0];

/** What a script's build says, read and then released. */
function infoOf(script: string) {
  const root = astToThreeJS(parseShapeScript(script), { drawTextures: false });
  try {
    return sceneInfoOf(root);
  } finally {
    disposeObject3D(root);
  }
}

/** A quarter circle read in two steps: off its formula, and says so. Six
 *  lines, so the nth (from 0) begins on line 6n + 1. */
const OFF = `animate {
duration 1
steps 2
motion position cos(pi * time / 2) sin(pi * time / 2) 0
cube
}`;
const MISSING_TEXTURE = 'texture "nowhere.png"\ncube';
/** More blocks than the engine keeps warnings in all (200). */
const MANY = 230;
const LARGE = `${Array.from({ length: MANY }, () => OFF).join("\n")}\n${MISSING_TEXTURE}`;

/** Even motions, read as often as one block may be: 4094 reads each. */
const EVEN = `animate {
duration 9
steps 1023
motion position 3 * time orientation 0.1 * time
cube
}`;
const EVEN_READS = 2 * (2 * 1023 + 1);

describe("the kind of a warning", () => {
  it("is its sentence without its numbers, its names and its line", () => {
    assert.equal(
      warningKind('`ik "foot l"` (line 21) is out of reach at 1.5 s'),
      warningKind('`ik "foot r"` (line 304) is out of reach at 0.25 s'),
    );
    assert.notEqual(
      warningKind('`ik "foot"` (line 21) is out of reach at 1.5 s'),
      warningKind('`ik "foot"` (line 21) is nearer than it can fold at 1.5 s'),
    );
  });
});

describe("the warnings of a conversion", () => {
  it("keep a few of each kind and count the rest", () => {
    const log = new WarningLog(200);
    for (let line = 1; line <= 50; line++)
      log.add(`\`animate\` (line ${line}) does not move`);
    log.add('texture "a.png" was not supplied');
    // Said again: once is enough.
    log.add('texture "a.png" was not supplied');
    assert.equal(log.messages.length, MAX_WARNINGS_PER_KIND + 1);
    assert.equal(log.messages.at(-1), 'texture "a.png" was not supplied');
    assert.deepEqual(log.omitted(), [
      {
        like: "`animate` (line 1) does not move",
        count: 50 - MAX_WARNINGS_PER_KIND,
      },
    ]);
    assert.equal(log.total, 51);
  });

  it("keep no more than the most in all, and still count", () => {
    const log = new WarningLog(3);
    for (const kind of ["a", "b", "c", "d"]) log.add(`${kind} happened`);
    assert.deepEqual(log.messages, ["a happened", "b happened", "c happened"]);
    assert.deepEqual(log.omitted(), [{ like: "d happened", count: 1 }]);
  });

  it("are not used up by one kind: another kind after it is still said", () => {
    const info = infoOf(LARGE);
    const moving = info.warnings.filter((warning) =>
      warning.includes("goes evenly between"),
    );
    assert.equal(moving.length, MAX_WARNINGS_PER_KIND);
    assert.equal(
      info.warnings.filter((warning) => warning.includes("nowhere.png")).length,
      1,
    );
    assert.equal(info.warnings.length, MAX_WARNINGS_PER_KIND + 1);
    assert.deepEqual(info.omittedWarnings, [
      { like: moving[0], count: MANY - MAX_WARNINGS_PER_KIND },
    ]);
  });

  it("are as they were for a script that says few", () => {
    const info = infoOf(`${OFF}\n${OFF}\n${MISSING_TEXTURE}`);
    assert.equal(info.warnings.length, 3);
    assert.equal(info.omittedWarnings, undefined);
  });
});

describe("motions off their formulas, as data", () => {
  /** A six-line block, so the nth (from 0) begins on line 6n + 1. */
  const moving = (steps: number, motion: string): string =>
    `animate {\nduration 1\nsteps ${steps}\nmotion ${motion}\ncube\n}`;
  /** A turn that speeds up, in four steps: a little off (1.6% of its span).
   *  An `orientation` as the wing's is, so that the two are one kind. */
  const MILD = moving(4, "orientation 0 0 0.25 * time * time");
  /** A wing that beats once and is read where it is level each time. */
  const WING = moving(2, "orientation 0 0 0.3 * sin(2 * pi * time)");
  /** A part that is at 0 and then, at once, at 1. */
  const SWITCH = moving(2, "position floor(time * 1.6) 0 0");

  it("are absent for a script with none, and beside the sentences otherwise", () => {
    assert.equal(infoOf(EVEN).motionWarnings, undefined);
    const info = infoOf(OFF);
    // The sentence is where it was, word for word.
    assert.equal(info.warnings.length, 1);
    assert.ok(isMotionWarning(info.warnings[0] ?? ""));
    assert.ok(!isMotionWarning('texture "nowhere.png" was not supplied'));
    assert.equal(info.motionWarnings?.length, 1);
    const [motion] = info.motionWarnings ?? [];
    assert.equal(motion?.line, 1);
    assert.equal(motion?.property, "position");
    assert.equal(motion?.count, 1);
    assert.equal(motion?.steps, 2);
    assert.equal(motion?.span, 1);
    // (About 7% of the span: past `MOTION_WARNING_FROM`.)
    assert.ok((motion?.maxError ?? 0) >= MOTION_WARNING_FROM);
    assert.equal(motion?.severity, "warning");
    assert.match(motion?.suggestion ?? "", /^Use more steps \(2 now/);
    assert.match(
      motion?.message ?? "",
      /^line 1 · position — midpoint error 0\.0\d+ \(7(\.\d)?%\)\. Use more steps \(2 now, up to \d+\) for a smoother move\.$/,
    );
    assert.ok((motion?.message.length ?? 0) <= 150);
    assert.doesNotMatch(motion?.message ?? "", /[`;]/);
  });

  it("keep a serious one that comes after twenty of its kind, and say it first", () => {
    const MILD_BLOCKS = 30;
    const info = infoOf(
      `${Array.from({ length: MILD_BLOCKS }, () => MILD).join("\n")}\n${WING}`,
    );
    const wingLine = 6 * MILD_BLOCKS + 1;
    // The sentences are capped as they were: the wing's is counted, not kept.
    assert.equal(info.warnings.length, MAX_WARNINGS_PER_KIND);
    assert.ok(
      !info.warnings.some((warning) => warning.includes(`line ${wingLine})`)),
    );
    assert.equal(info.motionWarnings?.length, MILD_BLOCKS + 1);
    const [first, second] = info.motionWarnings ?? [];
    assert.equal(first?.line, wingLine);
    assert.equal(first?.property, "orientation");
    assert.equal(first?.severity, "warning");
    assert.equal(first?.maxError, 0.3);
    assert.equal(first?.span, 0.6);
    assert.match(first?.suggestion ?? "", /^Use more steps.*smoother turn\.$/);
    assert.equal(second?.severity, "info");
    assert.equal(second?.line, 1);
  });

  it("count a line built many times once, with every time it was said", () => {
    const info = infoOf(`for i in 1 to 40 {\n${WING}\n}`);
    assert.equal(info.motionWarnings?.length, 1);
    assert.equal(info.motionWarnings?.[0]?.count, 40);
    assert.equal(info.motionWarnings?.[0]?.line, 2);
    const [motion] = info.motionWarnings ?? [];
    assert.match(
      motion?.message ?? "",
      /^line 2 · orientation ×40 — midpoint error 0\.3 \(50%\)\./,
    );
  });

  it("suggest held keys where it may be a switch, and do not say it is one", () => {
    const [motion] = infoOf(SWITCH).motionWarnings ?? [];
    assert.equal(motion?.severity, "warning");
    assert.equal(motion?.maxError, 0.5);
    assert.match(
      motion?.suggestion ?? "",
      /^For a reset, hide the object across the step\. For a switch, use ease hold keys\.$/,
    );
    assert.equal(
      motion?.message,
      "line 1 · position — midpoint error 0.5 (50%). For a reset, hide the object across the step. For a switch, use ease hold keys.",
    );
    assert.doesNotMatch(motion?.message ?? "", /jump/);
  });

  it("hold a bounded number, the most serious of them", () => {
    const log = new MotionWarningLog();
    const reading = (line: number, error: number) => ({
      line,
      property: "position",
      steps: 4,
      mostSteps: 1023,
      error,
      span: 1,
      abrupt: false,
    });
    for (let line = 1; line <= 2 * MAX_MOTION_WARNING_PLACES; line++)
      log.add(reading(line, 0.01));
    // Late, and serious: it takes the place of one that is not.
    log.add(reading(9999, 0.4));
    log.add(reading(9999, 0.2));
    const said = log.warnings();
    assert.equal(said.length, MAX_MOTION_WARNINGS);
    assert.equal(said[0]?.line, 9999);
    assert.equal(said[0]?.count, 2);
    assert.equal(said[0]?.maxError, 0.4);
    assert.equal(said[0]?.severity, "warning");
    assert.ok(said.slice(1).every((each) => each.severity === "info"));
  });
});

describe("warnings as said to a model", () => {
  it("says one or two of a kind word for word", () => {
    const warnings = [
      "`animate` (line 1) does not move",
      'texture "a.png" was not supplied',
      "`animate` (line 9) does not move",
    ];
    assert.deepEqual(describeWarnings(warnings), [
      "`animate` (line 1) does not move",
      "`animate` (line 9) does not move",
      'texture "a.png" was not supplied',
    ]);
  });

  it("says a kind of three or more once, with its count and its lines", () => {
    const warnings = [
      ...Array.from(
        { length: 8 },
        (_, index) => `\`animate\` (line ${index * 3 + 2}) does not move`,
      ),
      'texture "a.png" was not supplied',
    ];
    const groups = groupWarnings(warnings);
    assert.equal(groups.length, 2);
    assert.equal(groups[0]?.count, 8);
    assert.equal(groups[0]?.lines.length, MAX_GROUP_PLACES);
    assert.deepEqual(describeWarnings(warnings), [
      "`animate` (line 2) does not move [×8 like this, at lines 2, 5, 8, 11, 14 and 3 more]",
      'texture "a.png" was not supplied',
    ]);
  });

  it("counts the ones a conversion did not keep", () => {
    const kept = ["`animate` (line 1) does not move"];
    assert.deepEqual(
      describeWarnings(kept, { omitted: [{ like: kept[0] ?? "", count: 40 }] }),
      ["`animate` (line 1) does not move [×41 like this, at lines 1 and more]"],
    );
  });

  it("names what a kind without lines is said of", () => {
    const warnings = ["a", "b", "c", "d"].map(
      (name) => `texture "${name}.png" was not supplied`,
    );
    assert.deepEqual(describeWarnings(warnings), [
      'texture "a.png" was not supplied [×4 like this, for "a.png", "b.png", "c.png", "d.png"]',
    ]);
  });

  it("stays within its budget, and cuts every kind before it drops one", () => {
    // Twelve kinds, each far longer than its share.
    const warnings = Array.from(
      { length: 12 },
      (_, index) => `kind ${"abcdefghijkl"[index]} ${"word ".repeat(200)}`,
    );
    const said = describeWarnings(warnings);
    assert.equal(said.length, 12);
    assert.ok(said.join("").length <= WARNING_BUDGET);
    for (const [index, line] of said.entries()) {
      assert.ok(line.startsWith(`kind ${"abcdefghijkl"[index]} word`));
      assert.ok(line.endsWith("…"));
    }
    // More kinds than fit even cut short: the rest are counted.
    const kinds = Array.from(
      { length: 60 },
      (_, index) =>
        `${String.fromCharCode(65 + (index % 26)).repeat(1 + Math.floor(index / 26))} ${"x".repeat(2 * MIN_WARNING_CHARS)}`,
    );
    const short = describeWarnings(kinds, { budget: 10 * MIN_WARNING_CHARS });
    assert.equal(short.length, 11);
    assert.match(
      short.at(-1) ?? "",
      /^… and 50 more warnings of 50 kinds not listed/,
    );
  });

  it("is what the tool says of a large script: grouped, and the rest kept", async () => {
    const result = await executePresentShapeScript(context, {
      title: "Many",
      script: LARGE,
    });
    assert.ok(result.data);
    const line =
      (result.message ?? "")
        .split("\n")
        .find((each) => each.startsWith("Not rendered: ")) ?? "";
    assert.match(
      line,
      new RegExp(
        `^Not rendered: \`animate\` \\(line 1\\) goes evenly between .* \\[×${MANY} like this, at lines 1, 7, 13, 19, 25 and ${MAX_WARNINGS_PER_KIND - MAX_GROUP_PLACES} more\\]; texture "nowhere\\.png" was not supplied`,
      ),
    );
    assert.ok(line.length < WARNING_BUDGET);
    assert.equal(line.match(/goes evenly between/g)?.length, 1);
  });
});

describe("the budgets a build used", () => {
  it("are told beside their limits", () => {
    const { usage } = infoOf(`${EVEN}\ncube\ncube { position 2 }`);
    assert.ok(usage);
    assert.deepEqual(usage.poseFormulaReads, {
      used: EVEN_READS,
      limit: MAX_POSE_FORMULA_READS,
    });
    assert.deepEqual(usage.ikSolves, { used: 0, limit: MAX_IK_SOLVES });
    assert.ok(usage.objects.used >= 3);
    assert.ok(usage.objects.used < usage.objects.limit);
    assert.ok(usage.vertices.used > 0);
    assert.ok(usage.drawnVertices.used >= usage.vertices.used);
    assert.ok(usage.vertices.used <= usage.vertices.limit);
    assert.equal(usage.warnings.used, 0);
  });

  it("are the same of two builds of a script, but for the time each took", () => {
    const script = `${EVEN}\ncube\ncube { position 2 }`;
    const first = infoOf(script);
    const second = infoOf(script);
    assert.ok(first.usage && second.usage);
    // The clock's, whatever it said: 0 ms of one build and 1 ms of the other
    // failed a comparison of the whole of both (Node 22).
    const slower = {
      ...second,
      usage: {
        ...second.usage,
        durationMs: {
          ...second.usage.durationMs,
          used: first.usage.durationMs.used + 1,
        },
      },
    };
    assert.notDeepEqual(slower, first);
    assert.deepEqual(withoutElapsed(slower), withoutElapsed(first));
    // Only the time is left out: its limit is compared, and every other
    // budget's use and limit.
    const { durationMs, ...budgets } = first.usage;
    const { durationMs: compared, ...others } =
      withoutElapsed(first).usage ?? first.usage;
    assert.deepEqual(compared, { limit: durationMs.limit });
    assert.deepEqual(others, budgets);
    assert.notDeepEqual(
      withoutElapsed({
        ...first,
        usage: {
          ...first.usage,
          durationMs: { ...durationMs, limit: durationMs.limit + 1 },
        },
      }),
      withoutElapsed(first),
    );
    assert.notDeepEqual(
      withoutElapsed({
        ...first,
        usage: {
          ...first.usage,
          objects: {
            ...first.usage.objects,
            used: first.usage.objects.used + 1,
          },
        },
      }),
      withoutElapsed(first),
    );
    // And the info given is as it was.
    assert.equal(typeof first.usage.durationMs.used, "number");
  });

  it("are said from half of one, and not of a model well within them", async () => {
    const usage: ShapeScriptUsage = {
      objects: { used: 12, limit: 100_000 },
      vertices: { used: 2_500_000, limit: 5_000_000 },
      drawnVertices: { used: 2_500_000, limit: 20_000_000 },
      poseFormulaReads: { used: 40_000, limit: 65_536 },
      ikSolves: { used: 0, limit: 16_384 },
      swayWork: { used: 0, limit: 24_000_000 },
      skinWork: { used: 0, limit: 16_000_000 },
      durationMs: { used: 29_000, limit: 30_000 },
      warnings: { used: 3, limit: 200 },
    };
    assert.equal(
      describeUsage(usage),
      "Budgets used: 2500000 of 5000000 vertices (50%); 40000 of 65536 `motion` formula reads (61%).",
    );
    assert.match(describeUsage(usage, { duration: true }), /29000 of 30000 ms/);
    assert.equal(describeUsage(usage, { from: 0.9 }), "");

    const small = await executePresentShapeScript(context, {
      title: "Cube",
      script: "cube",
    });
    assert.doesNotMatch(small.message ?? "", /Budgets used/);
    assert.ok((small.jsonData as { usage?: ShapeScriptUsage }).usage);

    const reads = 9 * EVEN_READS;
    const heavy = await executePresentShapeScript(context, {
      title: "Reads",
      script: Array.from({ length: 9 }, () => EVEN).join("\n"),
    });
    assert.ok(heavy.data);
    assert.ok(
      (heavy.message ?? "").includes(
        `Budgets used: ${reads} of ${MAX_POSE_FORMULA_READS} \`motion\` formula reads (${Math.round((100 * reads) / MAX_POSE_FORMULA_READS)}%).`,
      ),
      heavy.message,
    );
    assert.deepEqual(
      (heavy.jsonData as { usage: ShapeScriptUsage }).usage.poseFormulaReads,
      { used: reads, limit: MAX_POSE_FORMULA_READS },
    );
  });

  it("come with the refusal of a limit, as they stood, and its line", async () => {
    const blocks = Math.floor(MAX_POSE_FORMULA_READS / EVEN_READS) + 1;
    const result = await executePresentShapeScript(context, {
      title: "Too many reads",
      script: Array.from({ length: blocks }, () => EVEN).join("\n"),
    });
    assert.equal(result.data, undefined);
    assert.ok(result.error);
    assert.equal(result.error.code, "LIMIT_EXCEEDED");
    const used = (blocks - 1) * EVEN_READS;
    assert.deepEqual(result.error.usage?.poseFormulaReads, {
      used,
      limit: MAX_POSE_FORMULA_READS,
    });
    assert.equal(result.error.line, (blocks - 1) * 6 + 1);
    assert.equal(result.error.column, 1);
    assert.ok(
      (result.message ?? "").includes(
        `\nBudgets used: ${used} of ${MAX_POSE_FORMULA_READS} \`motion\` formula reads (100%)`,
      ),
      result.message,
    );
    // A limit is of the whole model: no other statement is tried.
    assert.equal(result.error.related, undefined);
  });
});

describe("where a failure is", () => {
  it("is a parse error's own line and column, as before", async () => {
    const result = await executePresentShapeScript(context, {
      title: "Unclosed",
      script: "cube {\n size 1",
    });
    assert.equal(result.error?.code, "PARSE_ERROR");
    assert.equal(typeof result.error?.line, "number");
    assert.equal(typeof result.error?.column, "number");
  });

  it("is the first use of a name that is not known", async () => {
    const result = await executePresentShapeScript(context, {
      title: "Unknown",
      script: "// missing is not defined\ncube\n  cube { size missing }",
    });
    assert.equal(result.error?.code, "EVALUATION_ERROR");
    assert.match(result.error?.message ?? "", /Undefined variable: missing$/);
    // Not the comment's: the name where the script uses it.
    assert.equal(result.error?.line, 3);
    assert.equal(result.error?.column, 15);
    // The message is as it was, and one mistake is one diagnostic.
    assert.equal(
      result.message,
      `Mulmo3DScript error: ${result.error?.message}`,
    );
    assert.equal(result.error?.related, undefined);
  });

  it("is the line a message names, at the column its statement begins", () => {
    const script = "cube\n  animate {\n    duration 1\n  }";
    assert.deepEqual(
      locateFailure(Error("`animate` (line 2) has no lines"), script),
      { line: 2, column: 3 },
    );
    // A line past the source's end is no line of it.
    assert.deepEqual(locateFailure(Error("see line 99"), script), {});
    assert.deepEqual(locateFailure(Error("nothing to place"), script), {});
    assert.deepEqual(locateFailure("not an error", script), {});
  });

  it("is the line the converter was on, for a message that names none", () => {
    // An `animate` has a line; the cube in it, whose size fails, has none.
    const script = `cube\n${OFF.replace("cube", "cube { size nope }")}`;
    let thrown: unknown;
    try {
      infoOf(script);
    } catch (cause) {
      thrown = cause;
    }
    assert.ok(thrown instanceof Error);
    assert.match(thrown.message, /Undefined variable: nope/);
    assert.equal(failureOf(thrown)?.line, 2);
    assert.equal(failureOf(thrown)?.statement, 1);
    assert.deepEqual(
      { ...diagnosticOf(thrown, "EVALUATION_ERROR", script) },
      {
        code: "EVALUATION_ERROR",
        message: thrown.message,
        line: 2,
        column: 1,
      },
    );
  });

  it("is not looked for in an argument that was refused", async () => {
    const result = await executePresentShapeScript(context, {
      title: "",
      script: "cube",
    });
    assert.equal(result.error?.code, "INVALID_ARGUMENT");
    assert.equal(result.error?.line, undefined);
  });
});

describe("the other statements that fail", () => {
  it("are found by building without the ones before, and placed", async () => {
    const result = await executePresentShapeScript(context, {
      title: "Three mistakes",
      script: [
        "cube { size first }",
        "sphere",
        "cube { size second }",
        "cylinder { size third }",
      ].join("\n"),
    });
    assert.equal(result.error?.message, "Undefined variable: first");
    assert.equal(result.error?.line, 1);
    assert.deepEqual(
      result.error?.related?.map(({ message, line, column, code }) => ({
        message,
        line,
        column,
        code,
      })),
      [
        {
          message: "Undefined variable: second",
          line: 3,
          column: 13,
          code: "EVALUATION_ERROR",
        },
        {
          message: "Undefined variable: third",
          line: 4,
          column: 17,
          code: "EVALUATION_ERROR",
        },
      ],
    );
    assert.match(
      result.message ?? "",
      /^Mulmo3DScript error: Undefined variable: first\n2 other statements fail too \(found by building without the one above\):\n {2}line 3, column 13: Undefined variable: second\n {2}line 4, column 17: Undefined variable: third$/,
    );
    assert.deepEqual(result.jsonData, { error: result.error });
  });

  it("are no more than a few", async () => {
    const result = await executePresentShapeScript(context, {
      title: "Many mistakes",
      script: Array.from(
        { length: 10 },
        (_, index) => `cube { size wrong${index} }`,
      ).join("\n"),
    });
    assert.equal(result.error?.related?.length, MAX_FURTHER_FAILURES);
  });

  it("are not looked for where a later failure could be the first's doing", async () => {
    // What a `define` gives is read below it: left out, the next line
    // would fail for that alone. It is not built again at all.
    const failed = Error("its value cannot be read");
    noteFailure(failed, { statement: 0 });
    let builds = 0;
    assert.deepEqual(
      furtherFailures("define side 1\ncube { size other }", failed, () => {
        builds++;
      }),
      [],
    );
    assert.equal(builds, 0);
    // Nor is a failure of no one statement (a model's motion, its stage).
    assert.deepEqual(
      furtherFailures("cube\nsphere", Error("of the whole model"), () => {
        builds++;
      }),
      [],
    );
    assert.equal(builds, 0);
    // A parse error stops the parser: nothing after it is read.
    const unparsed = await executePresentShapeScript(context, {
      title: "Parse",
      script: "cube {\ncube { size nope }",
    });
    assert.equal(unparsed.error?.code, "PARSE_ERROR");
    assert.equal(unparsed.error?.related, undefined);
  });

  it("stop at a failure that quotes a name a statement left out gives", () => {
    const script = 'print "lid"\nsphere\ncube';
    /** A first failure of the `print`, and a rebuild whose first statement
     *  (the sphere, with the `print` left out) fails saying `message`. */
    const tried = (message: string) => {
      const first = Error("the first failure");
      noteFailure(first, { statement: 0 });
      let builds = 0;
      const found = furtherFailures(script, first, (nodes) => {
        builds++;
        if (nodes.length < 2) return;
        const next = Error(message);
        noteFailure(next, { statement: 0 });
        throw next;
      });
      return { builds, found };
    };
    // The name is one the statement left out gave: its doing, perhaps.
    assert.deepEqual(tried('no part is named "lid"'), { builds: 1, found: [] });
    // Another name is the later statement's own mistake: said, and the
    // script is built once more without it, which then builds.
    const other = tried('no part is named "hinge"');
    assert.equal(other.builds, 2);
    assert.deepEqual(
      other.found.map(({ message }) => message),
      ['no part is named "hinge"'],
    );
  });
});
