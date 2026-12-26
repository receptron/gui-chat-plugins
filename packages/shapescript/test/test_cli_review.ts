// `mulmo3d storyboard`, `compare` and `analyze-motion`: what the command line
// takes and refuses, what it asks of the page (one page a script, its frames
// one after another, both scripts of `compare` at the same times) and what it
// writes, with a stand-in for the browser. The sheet, the report and the
// times are ./sheet, ./motionReview and ./reviewTimes, tried by their own
// tests.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { UsageError, parseArgs, type CliOptions } from "../src/cli/args";
import type { FrameViews } from "../src/cli/frames";
import { run, type CliDeps, type WithFrames } from "../src/cli/main";
import { inspectionOf, type ObjectEntry } from "../src/cli/passData";
import { encodeRgbaPng } from "../src/export/png";

const MOVING = `animate {
key 0 position 0 0 0
key 2 position 2 0 0
cube {
name "crate"
}
}`;
const MOVED = MOVING.replace("2 0 0", "0 2 0");

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mulmo3d-review-"));
  writeFileSync(path.join(dir, "scene.shape"), MOVING);
  writeFileSync(path.join(dir, "after.shape"), MOVED);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

type Call = [string, ...unknown[]];

/** A page that draws a real PNG of the size asked for, greyer the later the
 *  time and by the script's length, and says what it was asked. */
const fakeFrames =
  (calls: Call[] = []): WithFrames =>
  async (options, use) => {
    calls.push(["open", options.script, options.width, options.height]);
    const views: FrameViews = {
      async pass() {
        throw new Error("no pass was asked for");
      },
      async inspect(time) {
        calls.push(["inspect", time]);
        const entries: ObjectEntry[] = [
          { id: 1, name: "crate", parent: null, drawables: 1 },
        ];
        const ids = new Array<number>(16).fill(0);
        ids[Math.min(3, Math.floor(time * 2))] = 1;
        return inspectionOf(entries, ids, 4, 4, time);
      },
    };
    await use(async (time) => {
      calls.push(["frame", time]);
      const grey = Math.round(time * 100 + (options.script.length % 2) * 50);
      const pixels = new Uint8Array(options.width * options.height * 4);
      for (let at = 0; at < pixels.length; at += 4)
        pixels.set([grey, grey, grey, 255], at);
      return encodeRgbaPng(pixels, options.width, options.height);
    }, views);
    calls.push(["close"]);
  };

async function cli(
  argv: string[],
  deps: Partial<CliDeps> = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, {
    cwd: dir,
    stdout: (said) => (out += said),
    stderr: (said) => (err += said),
    frames: fakeFrames(),
    spawn: () => {
      throw new Error("a process was started");
    },
    fetch: () => {
      throw new Error("the network was asked");
    },
    ...deps,
  });
  return { code, out, err };
}

const parsed = (line: string): CliOptions => {
  const options = parseArgs(line.split(" "));
  assert.notEqual(options, "help");
  return options as CliOptions;
};

const isPng = (file: string): boolean =>
  readFileSync(path.join(dir, file)).subarray(1, 4).toString() === "PNG";

describe("mulmo3d storyboard, compare, analyze-motion: the command line", () => {
  it("has small frames and few of them by default", () => {
    const board = parsed("storyboard a.shape -o sheet.png");
    assert.deepEqual(
      [board.frames, board.width, board.height, board.columns],
      [8, 384, 216, 3],
    );
    const pair = parsed("compare a.shape b.shape -o pair.png");
    assert.deepEqual(
      [pair.file, pair.after, pair.frames, pair.columns],
      ["a.shape", "b.shape", 8, 1],
    );
    const motion = parsed("analyze-motion a.shape --subject crate --json");
    assert.deepEqual(
      [motion.frames, motion.subject, motion.columns, motion.json],
      [16, "crate", undefined, true],
    );
    const timed = parsed("storyboard a.shape --times 0,0.5,1 -o sheet.png");
    assert.deepEqual([timed.times, timed.frames], [[0, 0.5, 1], undefined]);
  });

  it("refuses what it cannot draw, before anything is read", () => {
    const refused: [string, RegExp][] = [
      ["storyboard a.shape", /storyboard needs -o <path>/],
      ["storyboard a.shape -o sheet.jpg", /writes a \.png file/],
      [
        "storyboard a.shape -o s.png --frames 1",
        /--frames is a whole number from 2 to 32/,
      ],
      ["storyboard a.shape -o s.png --frames 33", /from 2 to 32/],
      [
        "storyboard a.shape -o s.png --frames 4 --times 0,1",
        /--frames or --times, not both/,
      ],
      [
        `storyboard a.shape -o s.png --times ${Array.from({ length: 33 }, (_, i) => i).join(",")}`,
        /at most 32 times/,
      ],
      ["storyboard a.shape -o s.png --width 127", /at least 128x72/],
      ["storyboard a.shape -o s.png --height 71", /at least 128x72/],
      [
        "storyboard a.shape -o s.png --frames 2 --width 2049",
        /at most 2048 pixels a side/,
      ],
      [
        "storyboard a.shape -o s.png --times 0,1,1",
        /each later than the one before: 1 follows 1/,
      ],
      [
        "storyboard a.shape -o s.png --columns 0",
        /--columns is a whole number from 1 to 12/,
      ],
      // 32 x 1280 x 720 is 29,491,200 pixels.
      [
        "storyboard a.shape -o s.png --frames 32 --width 1280 --height 720",
        /more than 12000000/,
      ],
      // Each of the two scripts is drawn: 2 x 8 x 1024 x 768 is 12,582,912.
      [
        "compare a.shape b.shape -o p.png --width 1024 --height 768",
        /16 frames of 1024x768 are 12582912 pixels/,
      ],
      [
        "storyboard a.shape -o s.png --frames 32 --columns 1 --height 300",
        /over 8192 pixels a side/,
      ],
      [
        "storyboard a.shape -o s.png --width 1024 --height 128 --columns 9 --frames 9",
        /over 8192 pixels a side/,
      ],
      ["compare a.shape -o p.png", /compare needs two \.shape files/],
      [
        "compare a.shape b.shape c.shape -o p.png",
        /takes two files, not "c\.shape" too/,
      ],
      ["storyboard a.shape b.shape -o s.png", /takes one file/],
      [
        "analyze-motion a.shape -o report.json",
        /analyze-motion takes no --output/,
      ],
      [
        "analyze-motion a.shape --columns 2",
        /analyze-motion takes no --columns/,
      ],
      [
        "storyboard a.shape -o s.png --subject crate",
        /storyboard takes no --subject/,
      ],
      ["storyboard a.shape -o s.png --fps 24", /storyboard takes no --fps/],
      ["render a.shape -o a.png --frames 4", /render takes no --frames/],
    ];
    for (const [line, message] of refused)
      assert.throws(
        () => parseArgs(line.split(" ")),
        (error) => {
          assert.ok(error instanceof UsageError, line);
          assert.match(error.message, message, line);
          return true;
        },
      );
    // The same pixels in one script's frames are within the limit.
    assert.equal(
      parsed("storyboard a.shape -o s.png --width 1024 --height 768").width,
      1024,
    );
  });
});

describe("mulmo3d storyboard", () => {
  it("draws the frames in one page, in order, and writes one sheet", async () => {
    const calls: Call[] = [];
    const { code, out, err } = await cli(
      [
        "storyboard",
        "scene.shape",
        "--frames",
        "4",
        "-o",
        "sheet.png",
        "--json",
      ],
      { frames: fakeFrames(calls) },
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    const said = JSON.parse(out);
    assert.equal(said.file, "scene.shape");
    assert.equal(said.out, "sheet.png");
    assert.deepEqual([said.width, said.height, said.columns], [384, 216, 3]);
    assert.ok(said.times.length >= 2 && said.times.length <= 4);
    assert.ok(Array.isArray(said.cuts));
    assert.deepEqual(
      calls.map(([what]) => what),
      ["open", ...said.times.map(() => "frame"), "close"],
    );
    assert.deepEqual(calls[0]?.slice(2), [384, 216]);
    assert.deepEqual(
      calls.filter(([what]) => what === "frame").map(([, time]) => time),
      said.times,
    );
    assert.ok(isPng("sheet.png"));
  });

  it("draws the times it is given, as given", async () => {
    const calls: Call[] = [];
    const { code, out } = await cli(
      ["storyboard", "scene.shape", "--times", "0,0.25,1.5", "-o", "sheet.png"],
      { frames: fakeFrames(calls) },
    );
    assert.equal(code, 0);
    assert.deepEqual(
      calls.filter(([what]) => what === "frame").map(([, time]) => time),
      [0, 0.25, 1.5],
    );
    assert.match(
      out,
      /^sheet\.png\t3 frames of 384x216\ntimes: 0, 0\.25, 1\.5\ncuts: /,
    );
  });

  it("never writes over a file, and starts no browser to find out", async () => {
    writeFileSync(path.join(dir, "sheet.png"), "mine");
    const calls: Call[] = [];
    const { code, err } = await cli(
      ["storyboard", "scene.shape", "-o", "sheet.png"],
      { frames: fakeFrames(calls) },
    );
    assert.equal(code, 1);
    assert.match(err, /sheet\.png already exists: it is not overwritten/);
    assert.deepEqual(calls, []);
    assert.equal(readFileSync(path.join(dir, "sheet.png"), "utf8"), "mine");
  });

  it("says where a script does not build, and draws nothing", async () => {
    writeFileSync(path.join(dir, "bad.shape"), "cube {\nsize\n");
    const calls: Call[] = [];
    const { code, err } = await cli(
      ["storyboard", "bad.shape", "-o", "sheet.png"],
      { frames: fakeFrames(calls) },
    );
    assert.equal(code, 1);
    assert.match(err, /bad\.shape/);
    assert.deepEqual(calls, []);
    assert.ok(!existsSync(path.join(dir, "sheet.png")));
  });
});

describe("mulmo3d compare", () => {
  it("draws both scripts at the same times, a page each, and measures the change", async () => {
    const calls: Call[] = [];
    const { code, out, err } = await cli(
      [
        "compare",
        "scene.shape",
        "after.shape",
        "--frames",
        "3",
        "-o",
        "pair.png",
        "--json",
      ],
      { frames: fakeFrames(calls) },
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    const said = JSON.parse(out);
    assert.deepEqual([said.before, said.after], ["scene.shape", "after.shape"]);
    assert.equal(said.columns, 1);
    assert.deepEqual(said.continuity.skipped, []);
    assert.deepEqual(said.notes, []);
    const opened = calls.filter(([what]) => what === "open");
    assert.deepEqual(
      opened.map(([, script]) => script),
      [MOVING, MOVED],
    );
    // The first page is closed before the second is opened.
    const order = calls.map(([what]) => what);
    assert.ok(order.indexOf("close") < order.lastIndexOf("open"));
    const drawn = calls
      .filter(([what]) => what === "frame")
      .map(([, time]) => time);
    assert.deepEqual(drawn, [...said.times, ...said.times]);
    assert.equal(said.changes.length, said.times.length);
    for (const change of said.changes) {
      assert.ok(change.changedFraction >= 0 && change.changedFraction <= 1);
      assert.ok(change.meanAbsoluteError >= 0 && change.meanAbsoluteError <= 1);
    }
    assert.deepEqual(
      said.changes.map((change: { time: number }) => change.time),
      said.times,
    );
    assert.ok(isPng("pair.png"));
  });

  it("plans the times once, over the longer of the two motions", async () => {
    writeFileSync(
      path.join(dir, "longer.shape"),
      MOVING.replace("key 2 position", "key 3 position"),
    );
    const calls: Call[] = [];
    const { code, out, err } = await cli(
      [
        "compare",
        "scene.shape",
        "longer.shape",
        "--frames",
        "4",
        "-o",
        "pair.png",
        "--json",
      ],
      { frames: fakeFrames(calls) },
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    const said = JSON.parse(out);
    assert.equal(said.times[0], 0);
    assert.equal(said.times.at(-1), 3);
    assert.deepEqual(said.notes, [
      "scene.shape is 2 s long and longer.shape 3 s: the times are over the longer",
    ]);
    const drawn = calls
      .filter(([what]) => what === "frame")
      .map(([, time]) => time);
    assert.deepEqual(drawn, [...said.times, ...said.times]);
    // The same two scripts the other way round are looked at as far.
    const { out: back } = await cli([
      "compare",
      "longer.shape",
      "scene.shape",
      "--frames",
      "4",
      "-o",
      "back.png",
      "--json",
    ]);
    assert.deepEqual(JSON.parse(back).times, said.times);
  });

  it("names the file it cannot read, and writes nothing", async () => {
    const { code, err } = await cli([
      "compare",
      "scene.shape",
      "gone.shape",
      "-o",
      "pair.png",
    ]);
    assert.equal(code, 1);
    assert.match(err, /cannot read gone\.shape/);
    assert.ok(!existsSync(path.join(dir, "pair.png")));
  });
});

describe("mulmo3d analyze-motion", () => {
  it("inspects each frame in one page and writes no file", async () => {
    const calls: Call[] = [];
    const { code, out, err } = await cli(
      [
        "analyze-motion",
        "scene.shape",
        "--frames",
        "4",
        "--subject",
        "crate",
        "--json",
      ],
      { frames: fakeFrames(calls) },
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    const said = JSON.parse(out);
    assert.equal(said.file, "scene.shape");
    assert.equal(said.subject, "crate");
    assert.ok("report" in said);
    assert.deepEqual(
      calls.map(([what]) => what),
      ["open", ...said.times.map(() => "inspect"), "close"],
    );
    assert.deepEqual(
      calls.filter(([what]) => what === "inspect").map(([, time]) => time),
      said.times,
    );
  });

  it("says which names there are, for a subject that is not one", async () => {
    const { code, err } = await cli([
      "analyze-motion",
      "scene.shape",
      "--subject",
      "lid",
    ]);
    assert.equal(code, 1);
    assert.match(err, /no object named "lid" \(it names crate\)/);
  });
});

describe("targeted movie frames for storyboard and compare", () => {
  it("aligns both scripts exactly on the longer movie's frame grid", async () => {
    writeFileSync(
      path.join(dir, "after.shape"),
      MOVED.replace("key 2", "key 4"),
    );
    const calls: Call[] = [];
    const { code, out, err } = await cli(
      "compare scene.shape after.shape --around 60 --fps 30 --frames 5 -o pair.png --json".split(
        " ",
      ),
      { frames: fakeFrames(calls) },
    );
    assert.equal(code, 0, err);
    const result = JSON.parse(out);
    assert.equal(result.fps, 30);
    const numbers = [58, 59, 60, 61, 62];
    const times = numbers.map((i) => i / 30);
    assert.deepEqual(result.frameNumbers, numbers);
    assert.deepEqual(result.times, times);
    assert.deepEqual(
      calls.filter(([op]) => op === "frame").map(([, t]) => t),
      times.concat(times),
    );
    assert.ok(result.notes.length);
  });

  it("clips the default window at frame zero and the movie's exclusive end", async () => {
    const left = await cli(
      "storyboard scene.shape --around 0 -o left.png".split(" "),
    );
    assert.equal(left.code, 0, left.err);
    assert.match(left.out, /frames at 24 fps: 0, 1, 2\n/);
    const right = await cli(
      "storyboard scene.shape --around 59 --fps 29.97 -o right.png --json".split(
        " ",
      ),
    );
    assert.equal(right.code, 0, right.err);
    const result = JSON.parse(right.out);
    assert.deepEqual(result.frameNumbers, [57, 58, 59]);
    assert.deepEqual(result.times, [57 / 29.97, 58 / 29.97, 59 / 29.97]);
    assert.equal(result.continuity.pairs.length, 2);
  });

  it("keeps only frame zero for a still", async () => {
    writeFileSync(path.join(dir, "still.shape"), "cube {}");
    const { code, out, err } = await cli(
      "storyboard still.shape --around 0 --frames 31 --width 1280 --height 720 -o still.png --json".split(
        " ",
      ),
    );
    assert.equal(code, 0, err);
    assert.deepEqual(JSON.parse(out).frameNumbers, [0]);
  });

  it("rejects missing frames and excessive actual pixel counts before drawing", async () => {
    const calls: Call[] = [];
    for (const [args, why] of [
      ["--around 48", /outside frames 0 to 47/],
      ["--around 24 --frames 31 --width 1280 --height 720", /pixels/],
    ] as const) {
      const { code, err } = await cli(
        `storyboard scene.shape ${args} -o detail.png`.split(" "),
        { frames: fakeFrames(calls) },
      );
      assert.notEqual(code, 0);
      assert.match(err, why);
    }
    assert.deepEqual(calls, []);
    assert.ok(!existsSync(path.join(dir, "detail.png")));
  });

  it("rejects invalid indices, rates, counts and conflicting schedules", () => {
    for (const extra of [
      "--around -1",
      "--around 3.5",
      "--around 18000",
      "--around 1 --fps 61",
      "--around 2 --times 0,1",
      "--around 4 --frames 4",
      "--around 4 --frames 1",
      "--around 4 --frames 32",
      "--fps 30",
    ]) {
      assert.throws(
        () => parsed(`storyboard scene.shape -o detail.png ${extra}`),
        UsageError,
      );
    }
    assert.throws(
      () => parsed("analyze-motion scene.shape --around 1"),
      /takes no --around/,
    );
  });
});
