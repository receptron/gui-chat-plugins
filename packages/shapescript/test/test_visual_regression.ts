// Visual regression (VISION-PLAN.md, stage 6; ./visualRegression): what is
// kept in `test/regression/` for the examples, read here without a browser,
// and what a run does, with a stand-in for the browser whose frames are
// known pixel for pixel. The run in a real browser is
// `scripts/visual-regression.ts`, the last step of `yarn test`.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { FramesUnavailableError, withBrowser } from "../src/cli/frames";
import { makeSheet, sheetPlaces } from "../src/cli/sheet";
import { readComparisonPicture } from "../src/export/compare";
import { encodeRgbaPng } from "../src/export/png";
import {
  BASELINES_FILE,
  SHEET,
  TOLERANCE,
  diffFile,
  diffSheet,
  diffSheetProblems,
  exampleNames,
  readBaselines,
  referenceFile,
  referenceProblems,
  runRegression,
  sheetFrames,
  timesOf,
  type Baselines,
  type Draw,
  type RegressionOptions,
} from "./visualRegression";

const PACKAGE = path.join(import.meta.dirname, "..");
const EXAMPLES = path.join(PACKAGE, "examples");
const REFERENCES = path.join(PACKAGE, "test", "regression");

const { width: W, height: H } = SHEET;
const PIXELS = W * H;

/** A frame of one grey, but its first `pixels` pixels `by` levels lighter. */
async function frame(grey: number, pixels = 0, by = 0): Promise<Uint8Array> {
  const data = new Uint8Array(PIXELS * 4);
  for (let i = 0; i < PIXELS; i++) {
    const level = i < pixels ? grey + by : grey;
    data.set([level, level, level, 255], i * 4);
  }
  return encodeRgbaPng(data, W, H);
}

const pixelsOf = async (png: Uint8Array) =>
  (await readComparisonPicture(png, "a frame", { maxSide: 4096 })).data;

const SOFTWARE = {
  version: "Chrome/1.0.0.0",
  renderer: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader)",
};
const HOST = { platform: "linux", arch: "x64" };
const TIMES = [0, 1.5, 3];

let work = "";
let examples = "";
let references = "";
let out = "";
beforeEach(async () => {
  work = await mkdtemp(path.join(tmpdir(), "mulmo3d-regression-test-"));
  examples = path.join(work, "examples");
  references = path.join(work, "references");
  out = path.join(work, "out");
});
afterEach(async () => {
  await rm(work, { recursive: true, force: true });
});

/** What the stand-in draws for an example: the script is this, as JSON. */
interface Picture {
  grey: number;
  /** At the time of index 1 only: so many pixels, so much lighter. */
  pixels?: number;
  by?: number;
}

async function example(name: string, picture: Picture): Promise<void> {
  const file = path.join(examples, `${name}.shape`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(picture));
}

/** A stand-in browser, and how many scenes it was asked to draw. */
function standIn(browser = SOFTWARE): { draw: Draw; drawn: number } {
  const made = {
    drawn: 0,
    draw: (async ({ script, width, height, times }) => {
      made.drawn++;
      assert.deepEqual([width, height], [W, H]);
      const { grey, pixels = 0, by = 0 } = JSON.parse(script) as Picture;
      return {
        browser,
        frames: await Promise.all(
          times.map((_, index) =>
            index === 1 ? frame(grey, pixels, by) : frame(grey),
          ),
        ),
      };
    }) as Draw,
  };
  return made;
}

async function run(given: Partial<RegressionOptions> = {}) {
  const lines: string[] = [];
  const result = await runRegression({
    examples,
    references,
    out,
    draw: standIn().draw,
    host: HOST,
    log: (line) => lines.push(line),
    times: () => TIMES,
    ...given,
  });
  return { ...result, lines };
}

const filesUnder = async (directory: string): Promise<string[]> =>
  (await readdir(directory, { recursive: true }).catch(() => []))
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => file.includes("."))
    .sort();

const baselines = async (): Promise<Baselines> =>
  (await readBaselines(references)) as Baselines;

/** Two examples, their references made. */
async function made(): Promise<void> {
  await example("one/still", { grey: 100 });
  await example("two/moving", { grey: 40 });
  const first = await run({ update: true });
  assert.equal(first.status, "updated");
  assert.deepEqual(first.written, ["one/still", "two/moving"]);
}

describe("the references kept for the examples", () => {
  it("has one for every example, with a tolerance, and nothing else", async () => {
    const names = await exampleNames(EXAMPLES);
    assert.ok(names.length >= 22, `${names.length} examples`);
    assert.ok(names.includes("cloth/scarf"));
    const kept = await readBaselines(REFERENCES);
    assert.ok(kept, "there is a baselines.json");
    assert.deepEqual(Object.keys(kept.examples), names);
    assert.deepEqual(await referenceProblems(EXAMPLES, REFERENCES), []);
    for (const name of names) {
      const { tolerance, times } = kept.examples[name] as NonNullable<
        Baselines["examples"][string]
      >;
      // The plan's numbers are where a tolerance starts: it is tightened,
      // not loosened.
      assert.ok(
        tolerance.meanAbsoluteError <= TOLERANCE.meanAbsoluteError &&
          tolerance.changedFraction <= TOLERANCE.changedFraction,
        `${name}: ${JSON.stringify(tolerance)}`,
      );
      assert.equal(times[0], 0, name);
      assert.ok(times.length <= kept.sheet.frames, name);
      // Its sheet is a storyboard of those times: every tile reads out.
      const frames = await sheetFrames(
        await readFile(referenceFile(REFERENCES, name)),
        kept.sheet,
        times,
        name,
      );
      assert.equal(frames.length, times.length, name);
    }
  });

  it("was made with a software renderer, on a browser it names", async () => {
    const kept = (await readBaselines(REFERENCES)) as Baselines;
    assert.match(kept.pinned.renderer, /SwiftShader/);
    assert.match(kept.pinned.version, /^Chrome\/\d+\.\d+\.\d+\.\d+$/);
    assert.ok(kept.pinned.platform && kept.pinned.arch);
  });

  it("keeps a diff sheet for each reference that was updated", async () => {
    assert.deepEqual(await diffSheetProblems(REFERENCES), []);
  });

  it("keeps the original reference budget and bounds the VFX gallery separately", async () => {
    let original = 0,
      vfx = 0;
    for (const file of await filesUnder(REFERENCES)) {
      const { size } = await stat(path.join(REFERENCES, file));
      if (file.startsWith("vfx/")) vfx += size;
      else original += size;
    }
    assert.ok(original < 3_000_000, `original: ${original} bytes`);
    assert.ok(vfx < 4_000_000, `vfx: ${vfx} bytes`);
  });

  it("is compared by `yarn test`, and updated only by a command of its own", async () => {
    const { scripts } = JSON.parse(
      await readFile(path.join(PACKAGE, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    assert.match(
      scripts.test as string,
      /&& tsx scripts\/visual-regression\.ts$/,
    );
    assert.doesNotMatch(scripts.test as string, /--update/);
    assert.equal(scripts.regression, "tsx scripts/visual-regression.ts");
    assert.equal(
      scripts["regression:update"],
      "tsx scripts/visual-regression.ts --update",
    );
  });

  it("draws a scene that stands once", () => {
    assert.deepEqual(timesOf("cube"), [0]);
  });
});

describe("a regression run", () => {
  it("passes at 0 where nothing changed, and writes nothing", async () => {
    await made();
    const before = await filesUnder(references);
    assert.deepEqual(before, [
      BASELINES_FILE,
      "one/still.png",
      "two/moving.png",
    ]);
    const kept = await baselines();
    assert.deepEqual(kept.pinned, { ...SOFTWARE, ...HOST });
    assert.deepEqual(kept.sheet, SHEET);
    assert.deepEqual(kept.examples["one/still"]?.times, TIMES);
    assert.deepEqual(kept.examples["one/still"]?.tolerance, TOLERANCE);
    const bytes = await readFile(path.join(references, BASELINES_FILE));

    const again = await run();
    assert.equal(again.status, "passed");
    assert.deepEqual(again.failures, []);
    assert.deepEqual(again.drawn, ["one/still", "two/moving"]);
    assert.ok(
      again.lines.includes(
        "ok   one/still: meanAbsoluteError 0.0000, changedFraction 0.0000",
      ),
      again.lines.join("\n"),
    );
    assert.deepEqual(await filesUnder(references), before);
    assert.deepEqual(
      await readFile(path.join(references, BASELINES_FILE)),
      bytes,
    );
    assert.deepEqual(await filesUnder(out), []);
  });

  it("fails over either tolerance, naming the example, the time and both numbers", async () => {
    await made();
    const sheet = await readFile(referenceFile(references, "two/moving"));

    // 2.5% of the pixels, 10 levels lighter: over by its share alone.
    const share = Math.round(PIXELS * 0.025);
    await example("two/moving", { grey: 40, pixels: share, by: 10 });
    const wide = await run();
    assert.equal(wide.status, "failed");
    const mean = ((share / PIXELS) * 10) / 255;
    assert.ok(mean < TOLERANCE.meanAbsoluteError);
    assert.deepEqual(wide.failures, [
      `two/moving at 1.5 s: meanAbsoluteError ${mean.toFixed(4)} (at most 0.01), changedFraction ${(share / PIXELS).toFixed(4)} (at most 0.02)`,
    ]);
    // Its diff sheet: the reference as A and what is drawn now as B.
    assert.deepEqual(await filesUnder(out), ["two/moving.diff.png"]);
    const pair = await readFile(path.join(out, "two", "moving.diff.png"));
    const [a, b] = await Promise.all(
      (["a", "b"] as const).map((side) =>
        sheetFrames(pair, SHEET, TIMES, "the diff sheet", side),
      ),
    );
    assert.deepEqual(
      await pixelsOf(a?.[1] as Uint8Array),
      await pixelsOf(await frame(40)),
    );
    assert.deepEqual(
      await pixelsOf(b?.[1] as Uint8Array),
      await pixelsOf(await frame(40, share, 10)),
    );
    // The reference is as it was: a run never writes one.
    assert.deepEqual(
      await readFile(referenceFile(references, "two/moving")),
      sheet,
    );

    // 1.5% of the pixels, 215 levels lighter: over by its mean alone.
    const few = Math.round(PIXELS * 0.015);
    await example("two/moving", { grey: 40, pixels: few, by: 215 });
    const deep = await run();
    assert.equal(deep.failures.length, 1);
    assert.match(
      deep.failures[0] as string,
      /^two\/moving at 1\.5 s: meanAbsoluteError 0\.0126 \(at most 0\.01\), changedFraction 0\.0150 \(at most 0\.02\)$/,
    );

    // 1% of the pixels, 10 levels: within both.
    await example("two/moving", {
      grey: 40,
      pixels: Math.round(PIXELS * 0.01),
      by: 10,
    });
    const small = await run();
    assert.equal(small.status, "passed");
    assert.ok(
      small.lines.includes(
        "ok   two/moving: meanAbsoluteError 0.0004, changedFraction 0.0100",
      ),
      small.lines.join("\n"),
    );
  });

  it("holds each example to its own tolerance", async () => {
    await made();
    const share = Math.round(PIXELS * 0.025);
    await example("two/moving", { grey: 40, pixels: share, by: 10 });
    assert.equal((await run()).status, "failed");
    const kept = await baselines();
    (kept.examples["two/moving"] as { tolerance: object }).tolerance = {
      meanAbsoluteError: 0.01,
      changedFraction: 0.03,
    };
    await writeFile(
      path.join(references, BASELINES_FILE),
      JSON.stringify(kept),
    );
    assert.equal((await run()).status, "passed");
    // And an update keeps it.
    await example("two/moving", { grey: 60 });
    await run({ update: true });
    assert.equal(
      (await baselines()).examples["two/moving"]?.tolerance.changedFraction,
      0.03,
    );
  });

  it("reports and does not fail on a machine the references were not made on", async () => {
    await made();
    await example("two/moving", { grey: 40, pixels: PIXELS, by: 100 });
    for (const other of [
      { draw: standIn({ ...SOFTWARE, version: "Chrome/2.0.0.0" }).draw },
      { draw: standIn({ ...SOFTWARE, renderer: "ANGLE (Apple M9)" }).draw },
      { host: { ...HOST, platform: "win32" } },
      { host: { ...HOST, arch: "arm64" } },
    ]) {
      const elsewhere = await run(other);
      assert.equal(elsewhere.status, "reported", JSON.stringify(other));
      assert.deepEqual(elsewhere.failures, []);
      assert.equal(elsewhere.reports.length, 1);
      assert.match(
        elsewhere.reports[0] as string,
        /^two\/moving at 1\.5 s: meanAbsoluteError 0\.3922 .*changedFraction 1\.0000/,
      );
      assert.ok(
        elsewhere.lines.some((line) =>
          /differences are reported and do not fail/.test(line),
        ),
      );
    }
    // Where they were made, the same difference fails.
    assert.equal((await run()).status, "failed");
  });

  it("is skipped where there is no browser, after one try", async () => {
    await made();
    await example("two/moving", { grey: 200 });
    let tried = 0;
    const none = await run({
      concurrency: 3,
      draw: async () => {
        tried++;
        throw new FramesUnavailableError("render needs Puppeteer");
      },
    });
    assert.equal(none.status, "skipped");
    assert.deepEqual(none.failures, []);
    assert.equal(tried, 1);
    assert.match(none.lines.join("\n"), /skipped: there is no browser/);
  });

  it("fails for an example that does not draw, wherever it is run", async () => {
    await made();
    const broken = await run({
      host: { ...HOST, platform: "win32" },
      draw: async (job) => {
        if (job.script.includes("40")) throw new Error("line 3: no such shape");
        return standIn().draw(job);
      },
    });
    assert.equal(broken.status, "failed");
    assert.deepEqual(broken.failures, ["two/moving: line 3: no such shape"]);
    assert.deepEqual(broken.drawn, ["one/still"]);
  });

  it("fails for an example with no reference, and for a reference with no example", async () => {
    await made();
    await example("three/new", { grey: 9 });
    const more = await run();
    assert.equal(more.status, "failed");
    assert.deepEqual(more.failures, [
      "three/new has no reference: make it with `yarn regression:update` three/new",
    ]);
    // The others are still compared.
    assert.deepEqual(more.drawn, ["one/still", "two/moving"]);

    await rm(path.join(examples, "three"), { recursive: true });
    await rm(path.join(examples, "one"), { recursive: true });
    const fewer = await run();
    assert.equal(fewer.status, "failed");
    assert.match(fewer.failures.join("\n"), /^one\/still has a reference/);
    // A whole update takes it away, with its sheet.
    const tidy = await run({ update: true });
    assert.equal(tidy.status, "updated");
    assert.deepEqual(await filesUnder(references), [
      BASELINES_FILE,
      "two/moving.png",
    ]);
    assert.equal((await run()).status, "passed");
  });

  it("fails for a reference changed by hand", async () => {
    await made();
    const { png } = await makeSheet({
      times: TIMES,
      width: W,
      height: H,
      columns: SHEET.columns,
      before: await Promise.all(TIMES.map(() => frame(41))),
    });
    await writeFile(referenceFile(references, "two/moving"), png);
    const result = await run();
    assert.equal(result.status, "failed");
    assert.match(
      result.failures.join("\n"),
      /two\/moving: its reference sheet is not the one baselines\.json records/,
    );
  });

  it("compares only the examples it is given, and refuses a name that is none", async () => {
    await made();
    await example("one/still", { grey: 250 });
    const other = await run({ only: ["two/moving"] });
    assert.equal(other.status, "passed");
    assert.deepEqual(other.drawn, ["two/moving"]);
    assert.equal((await run({ only: ["one/still"] })).status, "failed");
    const wrong = await run({ only: ["one"] });
    assert.equal(wrong.status, "failed");
    assert.match(wrong.failures[0] as string, /^one: no such example/);
  });

  it("is to end within its time where the references were made, and stops drawing elsewhere", async () => {
    await made();
    await example("three/more", { grey: 9 });
    await run({ update: true });
    // A clock that each scene drawn moves on by two minutes.
    const clocked = () => {
      const one = standIn();
      return {
        now: () => one.drawn * 120_000,
        draw: one.draw,
      };
    };
    const slow = await run(clocked());
    assert.equal(slow.status, "failed");
    assert.deepEqual(slow.failures, [
      "the run took 360 s, and it is to take under 300 s",
    ]);
    assert.equal(
      (await run({ ...clocked(), limit: 400_000 })).status,
      "passed",
    );

    const elsewhere = await run({
      ...clocked(),
      host: { ...HOST, platform: "win32" },
      limit: 200_000,
    });
    assert.equal(elsewhere.status, "reported");
    assert.deepEqual(elsewhere.failures, []);
    assert.deepEqual(elsewhere.drawn, ["one/still", "three/more"]);
    assert.ok(
      elsewhere.lines.includes(
        "     two/moving: not drawn, the run is out of time",
      ),
      elsewhere.lines.join("\n"),
    );
  });

  it("draws every example whatever the concurrency, and says them in order", async () => {
    for (const name of ["a/1", "a/2", "b/1", "b/2", "c/1", "c/2", "c/3"])
      await example(name, { grey: 30 });
    await run({ update: true, concurrency: 3 });
    let most = 0;
    let open = 0;
    const one = standIn();
    const result = await run({
      concurrency: 3,
      draw: async (job) => {
        most = Math.max(most, ++open);
        await new Promise((resolve) => setTimeout(resolve, 5));
        try {
          return await one.draw(job);
        } finally {
          open--;
        }
      },
    });
    assert.equal(result.status, "passed");
    assert.deepEqual(result.drawn, await exampleNames(examples));
    assert.equal(one.drawn, 7);
    assert.equal(most, 3);
  });
});

describe("an update of the references", () => {
  it("leaves the diff sheet of each reference it changes, and leaves the rest alone", async () => {
    await made();
    const old = await readFile(referenceFile(references, "two/moving"));
    const still = await readFile(referenceFile(references, "one/still"));
    const before = await baselines();
    const share = Math.round(PIXELS * 0.25);
    await example("two/moving", { grey: 40, pixels: share, by: 50 });

    const updated = await run({ update: true });
    assert.equal(updated.status, "updated");
    assert.deepEqual(updated.written, ["two/moving"]);
    assert.ok(updated.lines.includes("same one/still"));
    assert.match(
      updated.lines.join("\n"),
      /new {2}two\/moving: meanAbsoluteError 0\.0490, changedFraction 0\.2500 from the reference before; review two\/moving\.diff\.png/,
    );
    assert.deepEqual(await filesUnder(references), [
      BASELINES_FILE,
      "one/still.png",
      "two/moving.diff.png",
      "two/moving.png",
    ]);
    assert.deepEqual(
      await readFile(referenceFile(references, "one/still")),
      still,
    );
    const after = await baselines();
    assert.deepEqual(after.examples["one/still"], before.examples["one/still"]);
    const record = after.examples["two/moving"];
    assert.equal(record?.updated?.from, before.examples["two/moving"]?.sha256);
    assert.deepEqual(
      record?.updated?.changes.map((change) => change.changedFraction),
      [0, 0.25, 0],
    );
    assert.notEqual(record?.sha256, before.examples["two/moving"]?.sha256);

    // The diff sheet is the old reference's frames beside the new one's.
    const pair = await readFile(diffFile(references, "two/moving"));
    const sides = await Promise.all(
      (["a", "b"] as const).map((side) =>
        sheetFrames(pair, SHEET, TIMES, "the diff sheet", side),
      ),
    );
    const sheets = [
      old,
      await readFile(referenceFile(references, "two/moving")),
    ];
    for (const [index, sheet] of sheets.entries()) {
      const frames = await sheetFrames(sheet, SHEET, TIMES, "a reference");
      const { changes } = await diffSheet(
        SHEET,
        TIMES,
        frames,
        sides[index] as Uint8Array[],
      );
      assert.deepEqual(
        changes.map((change) => change.changedFraction),
        [0, 0, 0],
      );
    }
    assert.deepEqual(await referenceProblems(examples, references), []);
    assert.deepEqual(await diffSheetProblems(references), []);
    assert.equal((await run()).status, "passed");
    // The file is as the repository's prettier would leave it.
    const { format } = await import("prettier");
    const text = await readFile(path.join(references, BASELINES_FILE), "utf8");
    assert.equal(await format(text, { parser: "json" }), text);

    // An update with nothing changed leaves all of it as it is.
    const all = await filesUnder(references);
    const again = await run({ update: true });
    assert.deepEqual(again.written, []);
    assert.deepEqual(await filesUnder(references), all);
    assert.equal(
      await readFile(path.join(references, BASELINES_FILE), "utf8"),
      text,
    );
  });

  it("is not whole without its diff sheet, or with another's", async () => {
    await made();
    await example("two/moving", { grey: 40, pixels: 4000, by: 50 });
    await example("one/still", { grey: 100, pixels: 3000, by: 50 });
    await run({ update: true });
    assert.deepEqual(await diffSheetProblems(references), []);

    // The diff sheet of another update in its place.
    const own = await readFile(diffFile(references, "two/moving"));
    await writeFile(
      diffFile(references, "two/moving"),
      await readFile(diffFile(references, "one/still")),
    );
    assert.deepEqual(await diffSheetProblems(references), [
      "two/moving.diff.png does not show two/moving.png as its B: it is the diff sheet of another update",
    ]);
    await writeFile(diffFile(references, "two/moving"), own);

    await rm(diffFile(references, "two/moving"));
    assert.deepEqual(await referenceProblems(examples, references), [
      "two/moving: its reference was updated and two/moving.diff.png, the diff sheet of that update, is missing",
    ]);
    assert.equal((await run()).status, "failed");

    // And a diff sheet of no update is left over.
    await writeFile(diffFile(references, "two/moving"), own);
    const kept = await baselines();
    delete kept.examples["two/moving"]?.updated;
    await writeFile(
      path.join(references, BASELINES_FILE),
      JSON.stringify(kept),
    );
    assert.deepEqual(await referenceProblems(examples, references), [
      "two/moving.diff.png is the diff sheet of no update",
    ]);
  });

  it("is refused on a GPU, and writes nothing", async () => {
    await example("one/still", { grey: 100 });
    const gpu = await run({
      update: true,
      draw: standIn({ ...SOFTWARE, renderer: "ANGLE (Apple, Apple M9, Metal)" })
        .draw,
    });
    assert.equal(gpu.status, "failed");
    assert.match(
      gpu.failures[0] as string,
      /references are made with the software renderer/,
    );
    assert.deepEqual(await filesUnder(references), []);
  });

  it("of some examples is refused on another browser than the rest were made on", async () => {
    await made();
    const all = await filesUnder(references);
    const text = await readFile(path.join(references, BASELINES_FILE), "utf8");
    await example("two/moving", { grey: 90 });
    const other = { ...SOFTWARE, version: "Chrome/2.0.0.0" };
    const part = await run({
      update: true,
      only: ["two/moving"],
      draw: standIn(other).draw,
    });
    assert.equal(part.status, "failed");
    assert.match(part.failures[0] as string, /so update them all/);
    assert.deepEqual(await filesUnder(references), all);
    assert.equal(
      await readFile(path.join(references, BASELINES_FILE), "utf8"),
      text,
    );
    // All of them, there: that browser is then the one.
    const whole = await run({ update: true, draw: standIn(other).draw });
    assert.equal(whole.status, "updated");
    assert.equal((await baselines()).pinned.version, "Chrome/2.0.0.0");
    // On the browser they were made on, one alone is updated.
    await example("one/still", { grey: 120 });
    const one = await run({
      update: true,
      only: ["one/still"],
      draw: standIn(other).draw,
    });
    assert.deepEqual(one.written, ["one/still"]);
  });

  it("writes nothing when an example does not draw", async () => {
    await made();
    const all = await filesUnder(references);
    const sheet = await readFile(referenceFile(references, "one/still"));
    await example("one/still", { grey: 130 });
    await example("two/moving", { grey: 131 });
    const failed = await run({
      update: true,
      draw: async (job) => {
        if (job.script.includes("131")) throw new Error("no such shape");
        return standIn().draw(job);
      },
    });
    assert.equal(failed.status, "failed");
    assert.deepEqual(failed.written, []);
    assert.deepEqual(await filesUnder(references), all);
    assert.deepEqual(
      await readFile(referenceFile(references, "one/still")),
      sheet,
    );
  });

  it("makes a reference with no diff sheet where its times changed", async () => {
    await made();
    const moved = await run({ update: true, times: () => [0, 2] });
    assert.deepEqual(moved.written, ["one/still", "two/moving"]);
    assert.deepEqual(await filesUnder(references), [
      BASELINES_FILE,
      "one/still.png",
      "two/moving.png",
    ]);
    assert.deepEqual((await baselines()).examples["one/still"]?.times, [0, 2]);
    assert.equal((await baselines()).examples["one/still"]?.updated, undefined);
    assert.equal((await run()).status, "passed");
  });
});

describe("what the run stands on", () => {
  it("reads the frames of a sheet back out of it, pixel for pixel", async () => {
    const times = [0, 1, 2, 3, 4];
    const before = await Promise.all(
      times.map((time) => frame(20 + time * 30, 500 * time, 17)),
    );
    const after = await Promise.all(times.map((time) => frame(200 - time)));
    const shape = { ...SHEET, columns: 3 };
    const plain = await makeSheet({
      times,
      width: W,
      height: H,
      columns: 3,
      before,
    });
    const read = await sheetFrames(plain.png, shape, times, "the sheet");
    for (const [index, png] of read.entries())
      assert.deepEqual(
        await pixelsOf(png),
        await pixelsOf(before[index] as Uint8Array),
      );
    const places = sheetPlaces({ times, width: W, height: H, columns: 3 });
    assert.equal(places.tiles.length, 5);
    assert.equal(places.tiles[0]?.b, undefined);

    const pair = await diffSheet(shape, times, before, after);
    for (const [side, frames] of [
      ["a", before],
      ["b", after],
    ] as const) {
      const got = await sheetFrames(pair.png, shape, times, "the pair", side);
      for (const [index, png] of got.entries())
        assert.deepEqual(
          await pixelsOf(png),
          await pixelsOf(frames[index] as Uint8Array),
        );
    }
    // A sheet of another shape is not read as this one.
    await assert.rejects(
      sheetFrames(plain.png, SHEET, times, "the sheet"),
      /the sheet is \d+ × \d+, and a sheet of 5 frames/,
    );
  });

  it("starts a browser with its software renderer only, when asked to", async () => {
    const launched: string[][] = [];
    const runtime = {
      puppeteer: {
        launch: async (options: { args: string[] }) => {
          launched.push(options.args);
          return { close: async () => undefined };
        },
      },
      from: "project",
      entry: "",
      browsers: [{ from: "puppeteer" }],
    } as unknown as Parameters<typeof withBrowser>[0];
    const software = { ...runtime, software: true };
    await withBrowser(software, async () => true);
    assert.deepEqual(launched, [["--use-angle=swiftshader"]]);
    // With no WebGL in software there is no GPU to fall back to.
    launched.length = 0;
    await assert.rejects(
      withBrowser(software, async () => null),
      FramesUnavailableError,
    );
    assert.deepEqual(launched, [["--use-angle=swiftshader"]]);
    // As it comes, the GPU is tried first.
    launched.length = 0;
    await withBrowser(runtime, async () => true);
    assert.deepEqual(launched, [[]]);
  });
});
