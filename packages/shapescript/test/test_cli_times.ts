// The times `mulmo3d storyboard`, `compare` and `analyze-motion` look at a
// motion at (src/cli/reviewTimes), and what the command line makes of them:
// the cuts are those of the built scene (a key's expression, the jingle's
// tempo, a cut on the very end), `compare` has one plan for both scripts,
// `--times` are drawn as given, and what is refused is refused before a
// frame is drawn, by the limits the sheet itself has (src/cli/sheet).

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  MOST_REVIEW_FRAMES,
  MOST_SHEET_PIXELS,
  MOST_TILE_SIDE,
  UsageError,
  checkReviewSize,
  parseArgs,
  sheetSize,
  type CliOptions,
} from "../src/cli/args";
import type { FrameViews } from "../src/cli/frames";
import { run, type CliDeps, type WithFrames } from "../src/cli/main";
import { inspectionOf } from "../src/cli/passData";
import { reviewTimes } from "../src/cli/reviewTimes";
import * as sheet from "../src/cli/sheet";
import { encodeRgbaPng } from "../src/export/png";

const increasing = (times: readonly number[]): boolean =>
  times.every((time, index) => index === 0 || time > (times[index - 1] ?? 0));

describe("the times a motion is looked at", () => {
  it("are the two ends and what is evenly between, with no cut", () => {
    assert.deepEqual(reviewTimes([], 2, 5), {
      times: [0, 0.5, 1, 1.5, 2],
      cuts: [],
    });
    assert.deepEqual(reviewTimes([], 2, 2).times, [0, 2]);
    assert.deepEqual(reviewTimes([], 2, 1).times, [0]);
  });

  it("look at a scene that does not move once", () => {
    for (const duration of [0, -1, NaN, Infinity])
      assert.deepEqual(reviewTimes([1], duration, 8), { times: [0], cuts: [] });
  });

  it("have each cut at its own time, and the moment before it", () => {
    // Neither is a time a rounding to four places would keep.
    const third = 8 / 3;
    const cuts = [1.23456789, third];
    const made = reviewTimes(cuts, 4, 8);
    assert.deepEqual(made.cuts, cuts);
    for (const cut of cuts) {
      const at = made.times.indexOf(cut);
      assert.ok(at > 0, `the cut at ${cut} is looked at, exactly`);
      const before = made.times[at - 1] as number;
      assert.ok(before < cut && cut - before <= 1 / 30 + 1e-4, `${before}`);
    }
    assert.equal(made.times.length, 8);
    assert.equal(made.times[0], 0);
    assert.equal(made.times.at(-1), 4);
    assert.ok(increasing(made.times));
  });

  it("take cuts in any order, once each, and only those of the motion", () => {
    const made = reviewTimes([3, 1, 1, 0, -2, 5, 2.5], 3, 8);
    // 5 is after the end; 3 is on it, and is a cut all the same.
    assert.deepEqual(made.cuts, [1, 2.5, 3]);
    assert.ok(increasing(made.times));
  });

  it("show a cut on the very end by the moment before it", () => {
    const made = reviewTimes([2], 2, 4);
    assert.deepEqual(made.cuts, [2]);
    assert.equal(made.times.at(-1), 2);
    const before = made.times.at(-2) as number;
    assert.ok(before < 2 && before >= 2 - 1 / 30 - 1e-4, `${before}`);
    assert.equal(made.times.length, 4);
  });

  it("put the cuts before the moments before them, where room is short", () => {
    // Four times: the ends and both cuts, no moment before either.
    assert.deepEqual(reviewTimes([1, 2], 3, 4).times, [0, 1, 2, 3]);
    // More cuts than room: some of them, evenly, and every one in `cuts`.
    const cuts = [1, 2, 3, 4, 5, 6, 7, 8];
    const few = reviewTimes(cuts, 9, 4);
    assert.deepEqual(few.cuts, cuts);
    assert.equal(few.times.length, 4);
    assert.deepEqual(few.times, [0, 1, 5, 9]);
  });

  it("halve a shot shorter than two frames, for the moment before its cut", () => {
    const made = reviewTimes([1, 1.02], 2, 8);
    assert.ok(made.times.includes(1) && made.times.includes(1.02));
    assert.ok(made.times.includes(1.01), "half way through the short shot");
    assert.ok(increasing(made.times));
  });

  it("are never more than were asked for, nor more than 32", () => {
    for (const count of [1, 2, 3, 8, 32, 100]) {
      const made = reviewTimes([0.5, 1, 1.5], 2, count);
      assert.ok(made.times.length <= Math.min(count, MOST_REVIEW_FRAMES));
      assert.ok(increasing(made.times), `${count}`);
    }
    assert.equal(reviewTimes([], 10, 100).times.length, 32);
  });
});

// ---------------------------------------------------------------------------

const animate = (seconds: number, to = "2 0 0"): string => `animate {
key 0 position 0 0 0
key ${seconds} position ${to}
cube {
name "crate"
}
}`;

/** Cuts at an expression's time (3), and on the very end (4). */
const SHOTS = `define T 1.5
camera {
key 0 position 0 1 6 target 0 0 0
key T * 2 cut position 6 0.5 0 target 0 0 0
key 4 cut position -2 1 6 target -2 0 0
}
${animate(4)}`;
/** A cut a bar into a jingle of 90 beats a minute: 4 × 60 / 90 s. */
const BARS = `jingle {
tempo 90
musicbox "C5 D5"
}
camera {
key bar 0 position 0 1 6 target 0 0 0
key bar 1 cut position 6 0.5 0 target 0 0 0
}
${animate(6, "0 2 0")}`;
const BAR = (4 * 60) / 90;
const PLAIN = animate(2);

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mulmo3d-times-"));
  writeFileSync(path.join(dir, "shots.shape"), SHOTS);
  writeFileSync(path.join(dir, "bars.shape"), BARS);
  writeFileSync(path.join(dir, "plain.shape"), PLAIN);
  writeFileSync(path.join(dir, "bad.shape"), "cube {\nsize\n");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

type Call = [string, ...unknown[]];

/** A page that draws a grey PNG of the size asked for and says what it was
 *  asked. */
const fakeFrames =
  (calls: Call[] = []): WithFrames =>
  async (options, use) => {
    calls.push(["open", options.script]);
    const views: FrameViews = {
      async pass() {
        throw new Error("no pass was asked for");
      },
      async inspect(time) {
        calls.push(["inspect", time]);
        return inspectionOf(
          [{ id: 1, name: "crate", parent: null, drawables: 1 }],
          [1, 0, 0, 0],
          2,
          2,
          time,
        );
      },
    };
    await use(async (time) => {
      calls.push(["frame", time]);
      const pixels = new Uint8Array(options.width * options.height * 4).fill(
        options.script.length % 256,
      );
      return encodeRgbaPng(pixels, options.width, options.height);
    }, views);
  };

async function cli(
  argv: string[],
  calls: Call[] = [],
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const deps: Partial<CliDeps> = {
    cwd: dir,
    stdout: (said) => (out += said),
    stderr: (said) => (err += said),
    frames: fakeFrames(calls),
    spawn: () => {
      throw new Error("a process was started");
    },
    fetch: () => {
      throw new Error("the network was asked");
    },
  };
  return { code: await run(argv, deps), out, err };
}

const drawn = (calls: Call[], what = "frame"): unknown[] =>
  calls.filter(([name]) => name === what).map(([, time]) => time);

describe("mulmo3d storyboard and analyze-motion: the built scene's cuts", () => {
  it("looks at a cut an expression places, and one on the very end", async () => {
    const calls: Call[] = [];
    const { code, out, err } = await cli(
      ["storyboard", "shots.shape", "-o", "sheet.png", "--json"],
      calls,
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    const said = JSON.parse(out);
    assert.equal(said.duration, 4);
    assert.deepEqual(said.cuts, [3, 4]);
    assert.equal(said.continuity.pairs.length, said.times.length - 3);
    for (const pair of said.continuity.pairs)
      assert.ok(!said.cuts.includes(pair.to));
    assert.equal(said.times.length, 8);
    assert.ok(said.times.includes(3) && said.times.at(-1) === 4);
    // The moment before each cut is the time before it.
    for (const cut of [3, 4]) {
      const before = said.times[said.times.indexOf(cut) - 1];
      assert.ok(cut - before <= 1 / 30 + 1e-4, `${before} before ${cut}`);
    }
    assert.deepEqual(drawn(calls), said.times);
  });

  it("looks at a cut the jingle's tempo places, at its exact time", async () => {
    const calls: Call[] = [];
    const { code, out, err } = await cli(
      ["analyze-motion", "bars.shape", "--frames", "6", "--json"],
      calls,
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    const said = JSON.parse(out);
    assert.deepEqual(said.cuts, [BAR]);
    assert.ok(said.times.includes(BAR));
    assert.deepEqual(drawn(calls, "inspect"), said.times);
  });

  it("draws --times as given, and still says the cuts", async () => {
    const calls: Call[] = [];
    const { code, out } = await cli(
      [
        "storyboard",
        "shots.shape",
        "--times",
        "0.1,0.123456,3.5",
        "-o",
        "sheet.png",
        "--json",
      ],
      calls,
    );
    assert.equal(code, 0);
    const said = JSON.parse(out);
    assert.deepEqual(said.times, [0.1, 0.123456, 3.5]);
    assert.deepEqual(drawn(calls), [0.1, 0.123456, 3.5]);
    assert.deepEqual(said.cuts, [3, 4]);
  });
});

describe("mulmo3d compare: one plan for both scripts", () => {
  /** The times and cuts of `compare first second`, and what was drawn. */
  const compared = async (first: string, second: string, more: string[]) => {
    const calls: Call[] = [];
    const { code, out, err } = await cli(
      ["compare", first, second, "-o", `${first}.png`, "--json", ...more],
      calls,
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    return { said: JSON.parse(out), frames: drawn(calls) };
  };

  it("is over the cuts of both and the longer motion, whichever is first", async () => {
    const one = await compared("shots.shape", "bars.shape", []);
    const other = await compared("bars.shape", "shots.shape", []);
    assert.deepEqual(one.said.times, other.said.times);
    assert.deepEqual(one.said.cuts, [BAR, 3, 4]);
    assert.deepEqual(other.said.cuts, [BAR, 3, 4]);
    const { times } = one.said;
    assert.equal(times.length, 8);
    // To the end of the longer (6 s), with every cut of either among them.
    assert.equal(times.at(-1), 6);
    for (const cut of [BAR, 3, 4]) assert.ok(times.includes(cut), `${cut}`);
    assert.ok(increasing(times));
    // Each script is drawn at every one of them.
    assert.deepEqual(one.frames, [...times, ...times]);
    assert.match(one.said.notes.join("\n"), /4 s long and bars\.shape 6 s/);
  });

  it("does not count a shorter movie's exclusive endpoint as a shared frame", async () => {
    for (const [a, b] of [
      ["plain.shape", "shots.shape"],
      ["shots.shape", "plain.shape"],
    ] as const) {
      const { said } = await compared(a, b, [
        "--around",
        "60",
        "--fps",
        "30",
        "--frames",
        "5",
      ]);
      assert.deepEqual(said.frameNumbers, [58, 59, 60, 61, 62]);
      assert.deepEqual(
        said.continuity.skipped,
        [59, 60, 61].map((i) => ({
          from: i / 30,
          to: (i + 1) / 30,
          reason: "duration",
        })),
      );
      assert.deepEqual(
        said.continuity.persisted.map((h: { from: number; to: number }) => [
          h.from,
          h.to,
        ]),
        [[58 / 30, 59 / 30]],
      );
    }
  });

  it("skips cuts in either scene even when no sample lands on the cut", async () => {
    const { said } = await compared("bars.shape", "shots.shape", [
      "--times",
      "2.5,2.8,3.2,3.3,4.2",
    ]);
    assert.deepEqual(said.continuity.skipped, [
      { from: 2.5, to: 2.8, reason: "cut" },
      { from: 2.8, to: 3.2, reason: "cut" },
      { from: 3.3, to: 4.2, reason: "duration" },
    ]);
    assert.deepEqual(
      said.continuity.persisted.map((h: { from: number; to: number }) => [
        h.from,
        h.to,
      ]),
      [[3.2, 3.3]],
    );
  });

  it("looks at the second script's cuts where the first has none", async () => {
    const { said } = await compared("plain.shape", "shots.shape", [
      "--frames",
      "4",
    ]);
    assert.deepEqual(said.cuts, [3, 4]);
    // The ends and both cuts, and the one moment there is room for.
    assert.deepEqual(said.times, [0, said.times[1], 3, 4]);
    assert.ok(said.times[1] > 2.9 && said.times[1] < 3);
  });

  it("draws both at --times, as given", async () => {
    const { said, frames } = await compared("shots.shape", "bars.shape", [
      "--times",
      "0.25,1.3333,5.5",
    ]);
    assert.deepEqual(said.times, [0.25, 1.3333, 5.5]);
    assert.deepEqual(frames, [0.25, 1.3333, 5.5, 0.25, 1.3333, 5.5]);
    assert.deepEqual(
      said.changes.map((change: { time: number }) => change.time),
      [0.25, 1.3333, 5.5],
    );
    assert.deepEqual(said.cuts, [BAR, 3, 4]);
  });

  it("names the script that does not build, first or second", async () => {
    for (const [first, second] of [
      ["bad.shape", "plain.shape"],
      ["plain.shape", "bad.shape"],
    ] as const) {
      const calls: Call[] = [];
      const { code, err } = await cli(
        ["compare", first, second, "-o", "pair.png"],
        calls,
      );
      assert.equal(code, 1);
      assert.match(err, /bad\.shape/);
      assert.doesNotMatch(err, /plain\.shape/);
      assert.deepEqual(calls, [], "no browser is started");
      assert.ok(!existsSync(path.join(dir, "pair.png")));
    }
  });

  it("never writes over a file, either script's included", async () => {
    writeFileSync(path.join(dir, "pair.png"), "mine");
    for (const out of ["pair.png", "plain.shape", "shots.png/../plain.shape"]) {
      const calls: Call[] = [];
      const { code, err } = await cli(
        ["compare", "shots.shape", "plain.shape", "-o", out],
        calls,
      );
      if (out.endsWith(".shape")) {
        assert.equal(code, 2);
        assert.match(err, /writes a \.png file/);
      } else {
        assert.equal(code, 1);
        assert.match(err, /pair\.png already exists: it is not overwritten/);
      }
      assert.deepEqual(calls, []);
    }
    assert.equal(readFileSync(path.join(dir, "pair.png"), "utf8"), "mine");
    assert.equal(readFileSync(path.join(dir, "plain.shape"), "utf8"), PLAIN);
  });
});

// ---------------------------------------------------------------------------

const parsed = (line: string): CliOptions => {
  const options = parseArgs(line.split(" "));
  assert.notEqual(options, "help");
  return options as CliOptions;
};

const refused = (line: string, message: RegExp): void =>
  assert.throws(
    () => parseArgs(line.split(" ")),
    (error) => {
      assert.ok(error instanceof UsageError, line);
      assert.match(error.message, message, line);
      return true;
    },
  );

describe("mulmo3d storyboard, compare, analyze-motion: --times and sizes", () => {
  it("takes --times only where each is later than the one before", () => {
    for (const line of [
      "storyboard a.shape -o s.png",
      "compare a.shape b.shape -o s.png",
      "analyze-motion a.shape",
    ]) {
      refused(`${line} --times 0,1,1`, /each later than the one before/);
      refused(`${line} --times 0,2,1`, /1 follows 2/);
      refused(`${line} --times 1,0`, /0 follows 1/);
      assert.deepEqual(parsed(`${line} --times 0,0.5,2`).times, [0, 0.5, 2]);
      assert.deepEqual(parsed(`${line} --times 1.5`).times, [1.5]);
    }
    // (The others take their times in any order, as before.)
    assert.deepEqual(
      parsed("benchmark a.shape --times 2,1,1").times,
      [2, 1, 1],
    );
    assert.deepEqual(parsed("render a.shape -o out --times 2,1").times, [2, 1]);
  });

  it("has the sheet's own limits", () => {
    assert.equal(MOST_TILE_SIDE, sheet.MOST_TILE_SIDE);
    assert.equal(MOST_SHEET_PIXELS, sheet.MOST_SHEET_PIXELS);
    assert.equal(MOST_REVIEW_FRAMES, sheet.MOST_SHEET_FRAMES);
    for (const line of [
      "storyboard a.shape -o s.png --frames 2",
      "compare a.shape b.shape -o s.png --times 0",
      "analyze-motion a.shape --frames 2",
    ]) {
      refused(`${line} --width 2049`, /at most 2048 pixels a side/);
      refused(`${line} --height 2050 --width 128`, /at most 2048 pixels/);
    }
    assert.equal(
      parsed("storyboard a.shape -o s.png --frames 2 --width 2048").width,
      2048,
    );
    // The least is the CLI's own, above the sheet's.
    refused("storyboard a.shape -o s.png --width 127", /at least 128x72/);
    assert.ok(128 >= sheet.LEAST_TILE_SIDE && 72 >= sheet.LEAST_TILE_SIDE);
  });

  it("refuses the sheets the sheet would refuse, and no others", async () => {
    /** Whether ./sheet lays such a sheet out: its frames are not PNGs, which
     *  it finds only after the layout is checked. */
    const laidOut = async (
      count: number,
      scenes: number,
      width: number,
      height: number,
      columns: number,
    ): Promise<[number, number] | undefined> => {
      const frames = Array.from({ length: count }, () => new Uint8Array(8));
      try {
        await sheet.makeSheet({
          times: frames.map((_, index) => index),
          width,
          height,
          columns,
          before: frames,
          ...(scenes === 2 ? { after: frames } : {}),
        });
      } catch (error) {
        assert.ok(error instanceof sheet.SheetError);
        const size = /would be (\d+) × (\d+) pixels/.exec(error.message);
        return size ? [Number(size[1]), Number(size[2])] : undefined;
      }
      return assert.fail("a sheet was made of frames that are not PNGs");
    };
    const cases: [number, number, number, number, number][] = [
      // count, scenes, width, height, columns
      [8, 1, 384, 216, 3],
      [8, 2, 384, 216, 1],
      [32, 1, 128, 72, 12],
      [5, 1, 130, 72, 2],
      [3, 1, 2048, 1952, 3],
      [1, 1, 2048, 2048, 1],
      [9, 1, 160, 2048, 12],
      [4, 1, 2048, 2048, 4],
      [2, 2, 2048, 2048, 1],
      [8, 1, 2048, 1024, 4],
      [4, 2, 1024, 2048, 2],
    ];
    let refusals = 0;
    for (const [count, scenes, width, height, columns] of cases) {
      const size = sheetSize(count, scenes, width, height, columns);
      const over = size[0] * size[1] > MOST_SHEET_PIXELS;
      const theirs = await laidOut(count, scenes, width, height, columns);
      const said = `${count} x ${scenes} of ${width}x${height} in ${columns}`;
      // Its size here is the size the sheet itself works out.
      if (theirs) assert.deepEqual(size, theirs, said);
      assert.equal(over, theirs !== undefined, said);
      if (!over) continue;
      refusals++;
      assert.throws(
        () => checkReviewSize(count, scenes, width, height, columns),
        UsageError,
        said,
      );
    }
    assert.ok(refusals >= 3 && refusals < cases.length);
    // analyze-motion makes no sheet: only its frames are counted.
    checkReviewSize(2, 1, 2048, 2048);
  });
});
