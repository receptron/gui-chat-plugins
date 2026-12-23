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
  MovieTimelineError,
  compileMovie,
  type MovieSpec,
  type MovieTimeline,
} from "@gui-chat-plugin/shapescript";
import {
  DEFAULT_GROUND,
  MOST_MOVIE_FRAMES,
  MOST_SHAPE_BYTES,
  MOST_SHEET_WIDTH,
  UsageError,
  boardPanels,
  checkProbe,
  checkSound,
  checkWav,
  movieShown,
  ownSoundAt,
  planMovie,
  readMovie,
  sheetLayout,
  soundOf,
  soundProbeArgs,
  spreadFrames,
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
      movie: false,
      out: join("a", "clock.mp4"),
      fps: 30,
      fpsAsked: false,
      width: 1280,
      height: 720,
      from: 0,
      to: undefined,
      draft: false,
      shutter: 0,
      samples: 1,
      audio: undefined,
      silent: false,
      shot: undefined,
      storyboard: undefined,
      panels: 3,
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
      ["a.shape", "--audio", "a.wav", "--silent"],
      ["a.shape", "--shot", "one"],
      ["a.movie.json", "--shot", "one", "--from", "1"],
      ["a.shape", "--storyboard", "sheet.jpg"],
      ["a.shape", "--panels", "0"],
      ["a.shape", "--panels", "2.5"],
      ["a.shape", "--background", "red"],
      ["a.shape", "--unknown"],
    ])
      assert.throws(() => parseMovieArgs(args), UsageError, args.join(" "));
  });

  it("takes a movie of shots, one shot of it, a score and a storyboard", () => {
    const options = parseMovieArgs([
      "films/watch.movie.json",
      "--shot",
      "hero",
      "--audio",
      "music.shape",
      "--storyboard",
      "sheet.png",
      "--panels",
      "2",
      "-o",
      "hero.mp4",
    ]);
    assert.equal(options.movie, true);
    assert.equal(options.fpsAsked, false);
    assert.deepEqual(
      [options.shot, options.audio, options.storyboard, options.panels],
      ["hero", "music.shape", "sheet.png", 2],
    );
    assert.equal(options.out, "hero.mp4");
    // Beside the edit, by its name without `.movie.json`.
    assert.equal(
      parseMovieArgs(["films/watch.movie.json"]).out,
      join("films", "watch.mp4"),
    );
    assert.equal(parseMovieArgs(["a.json", "--fps", "24"]).fpsAsked, true);
  });

  it("makes only the sheet where only a storyboard is asked for", () => {
    const only = parseMovieArgs(["a.shape", "--storyboard", "a.png"]);
    assert.equal(only.out, undefined);
    assert.equal(
      parseMovieArgs(["a.shape", "--storyboard", "a.png", "-o", "a.mp4"]).out,
      "a.mp4",
    );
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

  it("starts the sound where it is told the movie's first frame is", () => {
    const audio = join(dir, "ok.wav");
    const args = ffmpegArgs({ plan, draft: false, part, audio, audioFrom: 0 });
    assert.match(
      after1(args, "-af") ?? "",
      /^atrim=start=0\.000000:duration=2\.500000,/,
    );
  });

  it("is checked to have sound as long as the picture, where asked", () => {
    const probed = (duration?: string): string =>
      JSON.stringify({
        streams:
          duration === undefined ? [] : [{ codec_name: "aac", duration }],
      });
    assert.deepEqual(soundProbeArgs(part).slice(2, 4), [
      "-select_streams",
      "a:0",
    ]);
    assert.equal(checkSound(probed("2.500000"), plan), 2.5);
    // (An AAC frame of the encoder's rounding is not a cut.)
    assert.equal(checkSound(probed("2.521333"), plan), 2.521333);
    assert.throws(() => checkSound(probed(), plan), /no sound/);
    assert.throws(() => checkSound(probed("2.1"), plan), /2\.100 s, not/);
    assert.throws(() => checkSound(probed("3"), plan), /3\.000 s, not/);
    assert.throws(() => checkSound(probed("N/A"), plan), /how long/);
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

describe("a movie of shots", () => {
  // Three shots of two scenes, 24 a second: a 12-frame dissolve into the
  // second and an 8-frame wipe into the third. 48 + 48 + 24 - 20 = 100.
  const spec: MovieSpec = {
    fps: 24,
    scenes: [
      { name: "a", source: "a.shape" },
      { name: "b", source: "sub/b.shape" },
    ],
    shots: [
      { name: "open", scene: "a", frames: 48 },
      {
        name: "middle",
        scene: "b",
        in: 1,
        frames: 48,
        speed: 0.5,
        transition: { kind: "dissolve", frames: 12 },
      },
      {
        name: "close",
        scene: "a",
        in: 2,
        frames: 24,
        transition: { kind: "wipe", frames: 8, direction: "up" },
      },
    ],
  };
  const timeline = compileMovie(spec);
  const folder = join(dir, "film");
  mkdirSync(join(folder, "sub"), { recursive: true });
  writeFileSync(join(folder, "a.shape"), "cube");
  writeFileSync(join(folder, "sub", "b.shape"), "sphere");
  const edit = (name: string, content: unknown): string => {
    const path = join(folder, name);
    writeFileSync(
      path,
      typeof content === "string" ? content : JSON.stringify(content),
    );
    return path;
  };

  it("is read with its scenes, from its own directory", () => {
    const movie = readMovie(edit("film.movie.json", spec));
    assert.deepEqual(movie.spec, spec);
    assert.deepEqual(
      [...movie.scenes],
      [
        ["a", { path: join(folder, "a.shape"), script: "cube" }],
        ["b", { path: join(folder, "sub", "b.shape"), script: "sphere" }],
      ],
    );
  });

  it("is the same movie read as what compileMovie made of it", () => {
    const movie = readMovie(edit("compiled.movie.json", timeline));
    assert.deepEqual(compileMovie(movie.spec), timeline);
    assert.equal(movie.scenes.size, 2);
  });

  it("keeps a luma dissolve's order and softness, read either way and drawn", () => {
    const shots = spec.shots.map((shot, index) =>
      index === 1
        ? {
            ...shot,
            transition: {
              kind: "luma" as const,
              frames: 12,
              order: "dark" as const,
              softness: 0.1,
            },
          }
        : shot,
    );
    const luma = compileMovie({ ...spec, shots });
    const read = readMovie(edit("luma.movie.json", luma));
    assert.deepEqual(compileMovie(read.spec), luma);
    // The same frame of the same movie with a plain dissolve: the same two
    // scenes at the same times and shares, and only the mix is another.
    const plain = movieShown(timeline, 40);
    const shown = movieShown(luma, 40);
    assert.deepEqual(shown.layers, plain.layers);
    assert.deepEqual(shown.mix, {
      kind: "luma",
      black: 0,
      order: "dark",
      softness: 0.1,
    });
    assert.deepEqual(movieShown(luma, 80).mix, movieShown(timeline, 80).mix);
  });

  it("is refused for what is wrong with it, before a scene is read", () => {
    assert.throws(() => readMovie(edit("bad.json", "{")), /not JSON/);
    assert.throws(() => readMovie(edit("list.json", [])), /not a movie/);
    assert.throws(
      () =>
        readMovie(
          edit("lost.json", {
            ...spec,
            shots: [{ scene: "nowhere", frames: 4 }],
          }),
        ),
      MovieTimelineError,
    );
    assert.throws(
      () =>
        readMovie(
          edit("gone.json", {
            ...spec,
            scenes: [{ name: "a", source: "gone.shape" }],
            shots: [{ scene: "a", frames: 4 }],
          }),
        ),
      /scene "a" is not there/,
    );
  });

  it("is all of its frames, at its own rate", () => {
    assert.deepEqual(planMovie(timeline), {
      fps: 24,
      from: 0,
      to: 100 / 24,
      count: 100,
      seconds: 100 / 24,
      first: 0,
    });
    assert.equal(planMovie(timeline, { fps: 24 }).count, 100);
    assert.throws(() => planMovie(timeline, { fps: 30 }), UsageError);
  });

  it("is a part of it, taken to whole frames", () => {
    const part = planMovie(timeline, { from: 1.01, to: 2 });
    assert.deepEqual(
      [part.first, part.count, part.from, part.to],
      [24, 24, 1, 2],
    );
    // (A `to` past the end is the end.)
    assert.equal(planMovie(timeline, { from: 4, to: 60 }).count, 4);
    assert.throws(() => planMovie(timeline, { from: 5 }), UsageError);
  });

  it("is one shot of it, with the frames it shares", () => {
    const middle = planMovie(timeline, { shot: "middle" });
    assert.deepEqual([middle.first, middle.count], [36, 48]);
    assert.equal(middle.from, 1.5);
    assert.throws(
      () => planMovie(timeline, { shot: "coda" }),
      /no shot "coda": it has open, middle, close/,
    );
  });

  it("draws one scene at its own time, at the shot's speed", () => {
    assert.deepEqual(movieShown(timeline, 10), {
      layers: [{ scene: "a", time: 10 / 24, weight: 1 }],
    });
    // Frame 60 is the middle shot's 24th, at half speed from 1 s.
    assert.deepEqual(movieShown(timeline, 60), {
      layers: [{ scene: "b", time: 1.5, weight: 1 }],
    });
  });

  it("draws two scenes in a transition, each at its own time", () => {
    const { layers, mix } = movieShown(timeline, 40);
    assert.deepEqual(mix, { kind: "dissolve", black: 0 });
    assert.deepEqual(
      layers.map((layer) => layer.scene),
      ["a", "b"],
    );
    assert.equal(layers[0]?.time, 40 / 24);
    assert.equal(layers[1]?.time, 1 + (4 * 0.5) / 24);
    assert.ok(Math.abs((layers[1]?.weight ?? 0) - 5 / 13) < 1e-9);
    assert.ok(
      Math.abs((layers[0]?.weight ?? 0) + (layers[1]?.weight ?? 0) - 1) < 1e-9,
    );
    assert.deepEqual(movieShown(timeline, 80).mix, {
      kind: "wipe",
      black: 0,
      direction: "up",
    });
  });

  it("has stills of each shot in its storyboard, outside the transitions", () => {
    const all = boardPanels(timeline, planMovie(timeline), 2);
    assert.deepEqual(
      all.map((panel) => panel.label.split("  ")[0]),
      ["1 open", "1 open", "2 middle", "2 middle", "3 close", "3 close"],
    );
    for (const panel of all)
      assert.equal(movieShown(timeline, panel.frame).mix, undefined);
    assert.match(all[0]?.label ?? "", /^1 open {2}0\.38 s$/);
    const one = boardPanels(
      timeline,
      planMovie(timeline, { shot: "close" }),
      2,
    );
    assert.deepEqual(
      one.map((panel) => panel.label.split("  ")[0]),
      ["3 close", "3 close"],
    );
  });

  it("spreads a single scene's stills over its frames", () => {
    assert.deepEqual(spreadFrames(60, 3), [10, 30, 50]);
    assert.deepEqual(spreadFrames(2, 5), [0, 1]);
  });

  it("lays the stills on a sheet no wider than a screen", () => {
    const size = { width: 640, height: 360 };
    assert.deepEqual(sheetLayout(12, size), {
      columns: 4,
      rows: 3,
      width: 480,
      height: 270,
      label: 27,
      gap: 8,
    });
    assert.equal(sheetLayout(3, { width: 320, height: 180 }).width, 320);
    const many = sheetLayout(400, size);
    assert.ok(
      many.gap + many.columns * (many.width + many.gap) <= MOST_SHEET_WIDTH,
    );
    assert.throws(() => sheetLayout(0, size), /no still/);
    assert.throws(() => sheetLayout(401, size), UsageError);
  });

  it("has its one scene's own sound only when played straight", () => {
    const one = (shot: MovieSpec["shots"][number]): MovieTimeline =>
      compileMovie({ ...spec, shots: [shot] });
    assert.equal(ownSoundAt(one({ scene: "a", in: 1.5, frames: 24 })), 1.5);
    assert.equal(
      ownSoundAt(one({ scene: "a", frames: 24, speed: 0.5 })),
      undefined,
    );
    assert.equal(ownSoundAt(timeline), undefined);
  });
});

describe("a script's own sound", () => {
  const moving = `animate {
    key 0 orientation 0
    key 2 orientation 0.5
    cube
}`;

  it("is rendered as a WAV as long as its motion", async () => {
    const sound = await soundOf(
      `jingle {\n    tempo 120\n    vibraphone "C4 E4 G4 C5" 0.7\n}\n${moving}`,
    );
    assert.ok(sound);
    assert.equal(sound.seconds, 2);
    assert.equal(sound.unheard, 0);
    const head = Buffer.from(sound.wav.subarray(0, 12)).toString("latin1");
    assert.equal(head.slice(0, 4) + head.slice(8), "RIFFWAVE");
    // 16-bit stereo: four bytes a sample, after the 44 of the header.
    const bytes = new DataView(sound.wav.buffer, sound.wav.byteOffset);
    assert.equal(sound.wav.length, 44 + 2 * bytes.getUint32(24, true) * 4);
    assert.ok(sound.wav.subarray(44).some((byte) => byte !== 0));
    // (And the file handling takes it for one.)
    assert.equal(checkWav(file("made.wav", sound.wav)), join(dir, "made.wav"));
  });

  it("is none for a script with no sound, or one that stands still", async () => {
    assert.equal(await soundOf(moving), undefined);
    assert.equal(
      await soundOf('jingle {\n    vibraphone "C4 E4" 0.7\n}\ncube'),
      undefined,
    );
  });
});
