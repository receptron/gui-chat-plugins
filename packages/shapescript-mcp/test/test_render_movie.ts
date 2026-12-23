// The offline movie renderer's part outside the browser
// (scripts/movieExport.ts): what the command line asks, which frames a movie
// has, how its files are handled, and what ffmpeg is told. ffmpeg itself is
// stood in for.

import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import { after, describe, it } from "node:test";
import {
  DEFAULT_GROUND,
  MOST_MOVIE_FRAMES,
  MOST_SHAPE_BYTES,
  UsageError,
  checkProbe,
  checkWav,
  claimTarget,
  commitTarget,
  dropTarget,
  ffmpegArgs,
  ffprobeBeside,
  frameTime,
  localFonts,
  parseMovieArgs,
  planFrames,
  readProbe,
  readShape,
  startEncoder,
} from "../scripts/movieExport";
import { loadFonts } from "../src/fonts";

const dir = mkdtempSync(join(tmpdir(), "render-movie-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const file = (name: string, content: string | Uint8Array = "cube"): string => {
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
};
const wav = (): Buffer => {
  const bytes = Buffer.alloc(48);
  bytes.write("RIFF", 0, "latin1");
  bytes.writeUInt32LE(40, 4);
  bytes.write("WAVEfmt ", 8, "latin1");
  return bytes;
};

describe("the command line", () => {
  it("has the view's movie as its default", () => {
    assert.deepEqual(parseMovieArgs(["a/clock.shape"]), {
      input: "a/clock.shape",
      out: join("a", "clock.mp4"),
      fps: 30,
      width: 1280,
      height: 720,
      from: 0,
      to: undefined,
      draft: false,
      audio: undefined,
      ground: DEFAULT_GROUND,
      fonts: undefined,
      ffmpeg: "ffmpeg",
      force: false,
    });
  });

  it("reads fps, size, from and to, sound and ground", () => {
    const options = parseMovieArgs([
      "clock.shape",
      "-o",
      "out.MP4",
      "--fps",
      "24",
      "--size",
      "1920x1080",
      "--from",
      "1.5",
      "--to",
      "4",
      "--audio",
      "clock.wav",
      "--background",
      "#FF8000",
      "--force",
    ]);
    assert.equal(options.out, "out.MP4");
    assert.equal(options.fps, 24);
    assert.deepEqual([options.width, options.height], [1920, 1080]);
    assert.deepEqual([options.from, options.to], [1.5, 4]);
    assert.equal(options.audio, "clock.wav");
    assert.equal(options.ground, 0xff8000);
    assert.equal(options.force, true);
  });

  it("reads a height as 16:9", () => {
    const options = parseMovieArgs(["clock.shape", "--size", "1080p"]);
    assert.deepEqual([options.width, options.height], [1920, 1080]);
  });

  it("halves a draft each way, with even sides, and keeps its timing", () => {
    const draft = parseMovieArgs([
      "clock.shape",
      "--draft",
      "--size",
      "1284x722",
      "--fps",
      "60",
    ]);
    assert.deepEqual([draft.width, draft.height], [642, 362]);
    assert.equal(draft.fps, 60);
    assert.equal(draft.draft, true);
  });

  it("refuses what it does not understand", () => {
    for (const args of [
      [],
      ["a.shape", "b.shape"],
      ["model.txt"],
      ["a.shape", "-o", "a.mov"],
      ["a.shape", "--fps", "0"],
      ["a.shape", "--fps", "29.97"],
      ["a.shape", "--fps", "121"],
      ["a.shape", "--fps", "1e1"],
      ["a.shape", "--size", "1281x720"],
      ["a.shape", "--size", "32x32"],
      ["a.shape", "--size", "8000x4000"],
      ["a.shape", "--size", "big"],
      ["a.shape", "--from", "-1"],
      ["a.shape", "--to", "soon"],
      ["a.shape", "--to", "99999"],
      ["a.shape", "--from", "2", "--to", "2"],
      ["a.shape", "--audio", "sound.mp3"],
      ["a.shape", "--background", "red"],
      ["a.shape", "--unknown"],
    ])
      assert.throws(() => parseMovieArgs(args), UsageError, args.join(" "));
  });
});

describe("the frames of a movie", () => {
  it("are one every 1/fps from `from`, as long as before `to`", () => {
    const plan = planFrames({ fps: 30, from: 0, to: undefined }, 6);
    assert.equal(plan.count, 180);
    assert.equal(plan.seconds, 6);
    assert.equal(frameTime(plan, 0), 0);
    assert.equal(frameTime(plan, 179), 179 / 30);
  });

  it("count exactly where the span is a whole number of frames", () => {
    // (Sums a binary float gets a hair wrong, either way.)
    for (const [fps, from, to, count] of [
      // (1.1 - 0.6) * 24 is 12.000000000000004: 12 frames, not 13.
      [24, 0.6, 1.1, 12],
      [24, 0.7, 2.2, 36],
      [24, 1.2, 2.2, 24],
      // (0.3 - 0.1) * 30 is 5.999999999999999.
      [30, 0.1, 0.3, 6],
      [30, 0, 0.1, 3],
      [25, 0, 299.96, 7499],
      [120, 0, 300, 36000],
    ] as const)
      assert.equal(planFrames({ fps, from, to }, 300).count, count);
  });

  it("take in a last frame that begins before `to`", () => {
    assert.equal(planFrames({ fps: 30, from: 0, to: 2.01 }, 6).count, 61);
    assert.equal(planFrames({ fps: 30, from: 0, to: 0.001 }, 6).count, 1);
  });

  it("are timed from the start, not from the frame before", () => {
    const plan = planFrames({ fps: 30, from: 0.1, to: 100.1 }, 300);
    assert.equal(frameTime(plan, 2999), 0.1 + 2999 / 30);
  });

  it("end where the motion does, unless told", () => {
    assert.equal(planFrames({ fps: 10, from: 1, to: undefined }, 3).to, 3);
    assert.equal(planFrames({ fps: 10, from: 1, to: 5 }, 3).count, 40);
  });

  it("need an end for a model that stands still", () => {
    assert.throws(
      () => planFrames({ fps: 30, from: 0, to: undefined }, 0),
      /stands still/,
    );
    assert.equal(planFrames({ fps: 30, from: 0, to: 2 }, 0).count, 60);
  });

  it("refuse a start at or after the end, and too many", () => {
    assert.throws(
      () => planFrames({ fps: 30, from: 6, to: undefined }, 6),
      UsageError,
    );
    assert.throws(
      () => planFrames({ fps: 120, from: 0, to: 3600 }, 6),
      new RegExp(String(MOST_MOVIE_FRAMES)),
    );
  });
});

describe("the files read", () => {
  it("a model is a file of a script's size, in UTF-8", () => {
    assert.equal(readShape(file("ok.shape", "cube\n")), "cube\n");
    assert.throws(() => readShape(join(dir, "none.shape")), /not there/);
    assert.throws(() => readShape(dir), /not a file/);
    assert.throws(
      () => readShape(file("big.shape", "c".repeat(MOST_SHAPE_BYTES + 1))),
      /at most/,
    );
    assert.throws(
      () => readShape(file("bin.shape", new Uint8Array([0xff, 0xfe, 0xfd]))),
      /UTF-8/,
    );
    assert.throws(() => readShape(file("empty.shape", " \n")), /empty/);
  });

  it("a sound is a WAV by what it begins with", () => {
    const path = file("ok.wav", wav());
    assert.equal(checkWav(path), path);
    assert.throws(
      () => checkWav(file("mp3.wav", Buffer.alloc(64, 1))),
      /not a WAV/,
    );
    assert.throws(() => checkWav(file("short.wav", "RIFF")), /not a WAV/);
    assert.throws(() => checkWav(join(dir, "none.wav")), /not there/);
  });

  it("fonts come from a directory, by page names alone", async () => {
    const read = localFonts(dir);
    file("greatvibes-400-0.bin", "page");
    const found = await read(
      "https://share.mulmocast.com/fonts/v1/greatvibes-400-0.bin",
    );
    assert.equal(await found.text(), "page");
    for (const url of [
      "https://share.mulmocast.com/fonts/v1/greatvibes-400-9.bin",
      "https://share.mulmocast.com/fonts/v1/ok.shape",
      "https://share.mulmocast.com/fonts/v1/..%2Fok.shape",
    ])
      assert.equal((await read(url)).ok, false, url);
    // And what `loadFonts` asks of a real page is an error where it is not.
    await assert.rejects(
      loadFonts('overlay {\n text "Hi"\n font "Noto Sans JP"\n}', read),
      /Cannot load/,
    );
  });
});

describe("the file written", () => {
  const claimed = (name: string, force = false, reading: string[] = []) =>
    claimTarget(join(dir, name), force, reading);
  const parts = (): string[] =>
    readdirSync(dir).filter((name) => name.endsWith(".part"));

  it("is written beside the movie and renamed when whole", () => {
    const target = claimed("new.mp4");
    assert.equal(target.out, join(dir, "new.mp4"));
    assert.equal(existsSync(target.out), false);
    assert.deepEqual(parts().length, 1);
    writeFileSync(target.part, "movie");
    commitTarget(target);
    assert.equal(readFileSync(target.out, "utf8"), "movie");
    assert.deepEqual(parts(), []);
  });

  it("does not replace a movie unless forced", () => {
    const path = file("kept.mp4", "old");
    assert.throws(() => claimed("kept.mp4"), /already there/);
    assert.equal(readFileSync(path, "utf8"), "old");
    assert.deepEqual(parts(), []);
    const target = claimed("kept.mp4", true);
    writeFileSync(target.part, "new");
    // (Until it is whole, the old movie is the movie.)
    assert.equal(readFileSync(path, "utf8"), "old");
    commitTarget(target);
    assert.equal(readFileSync(path, "utf8"), "new");
  });

  it("keeps a movie that appeared while it was written", () => {
    const target = claimed("raced.mp4");
    writeFileSync(target.part, "mine");
    writeFileSync(target.out, "theirs");
    assert.throws(() => commitTarget(target), /appeared meanwhile/);
    assert.equal(readFileSync(target.out, "utf8"), "theirs");
    dropTarget(target);
    assert.deepEqual(parts(), []);
  });

  it("refuses what is not a plain file, even forced", () => {
    mkdirSync(join(dir, "folder.mp4"));
    assert.throws(() => claimed("folder.mp4", true), /not a plain file/);
    const model = file("linked.shape");
    let linked = true;
    try {
      symlinkSync(model, join(dir, "link.mp4"));
    } catch {
      // (Windows without the right to make links: nothing to refuse.)
      linked = false;
    }
    if (linked) {
      assert.throws(() => claimed("link.mp4", true), /not a plain file/);
      assert.equal(readFileSync(model, "utf8"), "cube");
    }
    assert.throws(() => claimed("nowhere/x.mp4"), /no directory/);
    assert.deepEqual(parts(), []);
  });

  it("refuses to write over a file it reads", () => {
    const sound = file("sound.mp4", wav());
    assert.throws(() => claimed("sound.mp4", true, [sound]), /being read/);
  });

  it("leaves nothing behind when given up", () => {
    const target = claimed("failed.mp4");
    writeFileSync(target.part, "half");
    dropTarget(target);
    dropTarget(target);
    assert.deepEqual(parts(), []);
    assert.equal(existsSync(target.out), false);
  });
});

describe("ffmpeg", () => {
  const plan = planFrames({ fps: 24, from: 1.5, to: 4 }, 6);
  const part = join(dir, "x.part");
  const after1 = (args: string[], flag: string): string | undefined =>
    args[args.indexOf(flag) + 1];

  it("is told the rate, the exact count, and nothing of when", () => {
    const args = ffmpegArgs({ plan, draft: false, part });
    assert.equal(after1(args, "-framerate"), "24");
    assert.equal(after1(args, "-frames:v"), "60");
    assert.equal(after1(args, "-crf"), "18");
    assert.ok(args.includes("-an"));
    assert.ok(args.includes("+bitexact"));
    assert.equal(after1(args, "-map_metadata"), "-1");
    assert.deepEqual(args.slice(-3), ["-f", "mp4", part]);
    assert.equal(after1(ffmpegArgs({ plan, draft: true, part }), "-crf"), "28");
  });

  it("cuts the sound to the movie's span, and pads it to its end", () => {
    const audio = join(dir, "ok.wav");
    const args = ffmpegArgs({ plan, draft: false, part, audio });
    assert.equal(args.includes("-an"), false);
    assert.deepEqual(args.slice(args.indexOf("pipe:0") + 1).slice(0, 2), [
      "-i",
      audio,
    ]);
    assert.equal(
      after1(args, "-af"),
      "atrim=start=1.500000:duration=2.500000,asetpts=PTS-STARTPTS,apad=whole_dur=2.500000",
    );
  });

  it("takes only absolute paths: none can be read as an option", () => {
    assert.throws(
      () => ffmpegArgs({ plan, draft: false, part: "-y.mp4" }),
      /absolute/,
    );
    assert.throws(
      () => ffmpegArgs({ plan, draft: false, part, audio: "-i.wav" }),
      /absolute/,
    );
  });

  it("has its ffprobe beside it", () => {
    assert.equal(ffprobeBeside("ffmpeg"), "ffprobe");
    assert.equal(
      ffprobeBeside(join("/opt", "bin", "ffmpeg")),
      join("/opt", "bin", "ffprobe"),
    );
    assert.equal(
      ffprobeBeside(join("/opt", "bin", "ffmpeg7")),
      join("/opt", "bin", "ffprobe7"),
    );
  });

  it("is checked by counting the frames it wrote", () => {
    const probed = readProbe(
      JSON.stringify({
        streams: [
          {
            nb_read_frames: "60",
            width: 640,
            height: 360,
            r_frame_rate: "24/1",
          },
        ],
      }),
    );
    const size = { width: 640, height: 360 };
    checkProbe(probed, plan, size);
    assert.throws(
      () => checkProbe({ ...probed, frames: 59 }, plan, size),
      /59 frames, not 60/,
    );
    assert.throws(
      () => checkProbe({ ...probed, width: 638 }, plan, size),
      /638x360/,
    );
    assert.throws(
      () => checkProbe({ ...probed, rate: "30/1" }, plan, size),
      /30\/1/,
    );
    assert.throws(() => readProbe('{"streams":[]}'), /no picture/);
  });

  /** A process that takes its input at `water` bytes at a time. */
  const fake = (water = 16) => {
    const taken: Buffer[] = [];
    const child = new EventEmitter() as ChildProcess;
    const stdin = new Writable({
      highWaterMark: water,
      write(chunk: Buffer, _encoding, done) {
        taken.push(chunk);
        setImmediate(done);
      },
      final(done) {
        done();
        setImmediate(() => child.emit("close", 0, null));
      },
    });
    const stderr = new PassThrough();
    Object.assign(child, { stdin, stderr, kill: () => true });
    const calls: { command: string; args: string[] }[] = [];
    const run = (command: string, args: string[]) => {
      calls.push({ command, args });
      return child;
    };
    return { child, stderr, taken, calls, run };
  };
  const encoding = { plan, draft: false, part };

  it("is given every frame in order, waited for when it is full", async () => {
    const { taken, calls, run } = fake();
    const encoder = startEncoder("/opt/ffmpeg", encoding, run);
    for (let index = 0; index < 20; index++)
      await encoder.write(Buffer.alloc(64, index));
    await encoder.finish();
    assert.equal(calls[0]?.command, "/opt/ffmpeg");
    assert.deepEqual(calls[0]?.args, ffmpegArgs(encoding));
    assert.deepEqual(
      Buffer.concat(taken),
      Buffer.concat(Array.from({ length: 20 }, (_, i) => Buffer.alloc(64, i))),
    );
  });

  it("fails the write that waits when it ends early, with what it said", async () => {
    const { child, stderr, run } = fake();
    const encoder = startEncoder("ffmpeg", encoding, run);
    await encoder.write(Buffer.alloc(8));
    stderr.write("Invalid PNG signature\n");
    setImmediate(() => child.emit("close", 1, null));
    await assert.rejects(
      (async () => {
        for (let index = 0; index < 50; index++)
          await encoder.write(Buffer.alloc(64));
        await encoder.finish();
      })(),
      /code 1:\nInvalid PNG signature/,
    );
  });

  it("says so where there is no ffmpeg", async () => {
    const { child, run } = fake();
    const encoder = startEncoder("ffmpeg", encoding, run);
    child.emit("error", Object.assign(new Error("spawn"), { code: "ENOENT" }));
    await assert.rejects(encoder.finish(), /ffmpeg was not found/);
  });
});
