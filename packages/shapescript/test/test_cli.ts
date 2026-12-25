// The `mulmo3d` command (src/cli): what each command answers and writes, that
// `check` and `audio` need neither a network nor a browser, that a file that
// is there is never written over, and that a movie's frames go to ffmpeg no
// faster than it reads them and leave nothing behind. No browser and no
// ffmpeg is started: the frames and the encoder are stand-ins.

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough, Writable } from "node:stream";
import { samples } from "../src/core/samples";
import { HELP, UsageError, parseArgs } from "../src/cli/args";
import { run, type CliDeps, type WithFrames } from "../src/cli/main";
import {
  FFMPEG_HINT,
  clipSound,
  encodeMovie,
  type Spawn,
} from "../src/cli/movie";

const JINGLE = (
  samples.find((one) => one.name === "Jingle")?.args as { script: string }
).script;
/** A quarter circle read in two steps: off its formula. One second long. */
const OFF = `animate {
duration 1
steps 2
motion position cos(pi * time / 2) sin(pi * time / 2) 0
cube
}`;

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mulmo3d-test-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const scene = (script: string, name = "scene.shape"): string => {
  writeFileSync(path.join(dir, name), script);
  return name;
};

/** A frame that says which it is: its time, and the size it was asked at. */
const fakeFrames =
  (asked: Parameters<WithFrames>[0][] = []): WithFrames =>
  async (options, use) => {
    asked.push(options);
    await use(async (time) =>
      new TextEncoder().encode(
        `png ${time} ${options.width}x${options.height}`,
      ),
    );
  };

const noFrames: WithFrames = async () => {
  throw new Error("a browser was asked for");
};
const noSpawn: Spawn = () => {
  throw new Error("a process was started");
};

async function cli(
  argv: string[],
  deps: Partial<CliDeps> = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, {
    cwd: dir,
    stdout: (text) => (out += text),
    stderr: (text) => (err += text),
    frames: noFrames,
    spawn: noSpawn,
    ...deps,
  });
  return { code, out, err };
}

/** A stand-in for ffmpeg: reads its input as `read` says, writes the bytes
 *  it was given to its last argument, and ends with `code`. */
function fakeFfmpeg(
  options: {
    code?: number;
    said?: string;
    /** Milliseconds each frame takes to be read. */
    slow?: number;
    missing?: boolean;
  } = {},
): {
  spawn: Spawn;
  calls: { command: string; args: string[] }[];
  frames: Buffer[];
} {
  const calls: { command: string; args: string[] }[] = [];
  const frames: Buffer[] = [];
  const spawn: Spawn = (command, args, spawned) => {
    assert.equal(spawned.shell, false);
    calls.push({ command, args });
    const child = new EventEmitter() as ChildProcess;
    const stderr = new PassThrough();
    let closed = false;
    const close = (code: number | null, signal: string | null): void => {
      if (closed) return;
      closed = true;
      stderr.end(options.said ?? "");
      setImmediate(() => child.emit("close", code, signal));
    };
    const stdin = new Writable({
      highWaterMark: 1,
      write(chunk: Buffer, _encoding, done) {
        frames.push(chunk);
        setTimeout(done, options.slow ?? 0);
      },
      final(done) {
        if (!options.code)
          writeFileSync(args.at(-1) as string, Buffer.concat(frames));
        close(options.code ?? 0, null);
        done();
      },
    });
    Object.assign(child, {
      stdin,
      stderr,
      kill: () => {
        close(null, "SIGTERM");
        return true;
      },
    });
    if (options.missing)
      process.nextTick(() =>
        child.emit(
          "error",
          Object.assign(new Error("spawn ffmpeg ENOENT"), { code: "ENOENT" }),
        ),
      );
    else if (options.code) setTimeout(() => close(options.code ?? 1, null), 5);
    return child;
  };
  return { spawn, calls, frames };
}

describe("mulmo3d: the command line", () => {
  it("shows its help, and says how to ask for it", async () => {
    for (const argv of [["--help"], ["-h"], ["help"], ["check", "--help"]]) {
      const { code, out } = await cli(argv);
      assert.equal(code, 0);
      assert.equal(out, HELP);
    }
    for (const command of ["check", "render", "movie", "audio"])
      assert.match(HELP, new RegExp(`mulmo3d ${command} scene\\.shape`));
    const none = await cli([]);
    assert.equal(none.code, 2);
    assert.match(none.err, /no command given\nRun mulmo3d --help/);
  });

  it("reads each command's options", () => {
    assert.deepEqual(parseArgs(["check", "a.shape", "--json"]), {
      command: "check",
      file: "a.shape",
      json: true,
      fps: 24,
      start: 0,
      width: 1280,
      height: 720,
    });
    const render = parseArgs([
      "render",
      "a.shape",
      "--times=0,1,2.5",
      "-o",
      "f",
    ]);
    assert.ok(render !== "help");
    assert.deepEqual(render.times, [0, 1, 2.5]);
    const movie = parseArgs(
      "movie a.shape --fps 30 --start 1 --end 2 --width 640 --height 360 --fonts pages --output m.mp4".split(
        " ",
      ),
    );
    assert.ok(movie !== "help");
    assert.deepEqual(
      [movie.fps, movie.start, movie.end, movie.width, movie.height],
      [30, 1, 2, 640, 360],
    );
    assert.deepEqual([movie.fonts, movie.out], ["pages", "m.mp4"]);
  });

  it("refuses a command line it cannot run, before reading a file", async () => {
    const refused: [string, RegExp][] = [
      ["draw a.shape", /unknown command "draw"/],
      ["check", /check needs a \.shape file/],
      ["check a.shape b.shape", /takes one file/],
      ["check a.shape --verbose", /unknown option --verbose/],
      ["check a.shape -x", /unknown option -x/],
      ["check a.shape --time 1", /check takes no --time/],
      ["check a.shape --json=yes", /--json takes no value/],
      ["render a.shape --time 1", /render needs -o <path>/],
      ["render a.shape -o", /--output needs a value/],
      ["render a.shape --time 1 -o frame.jpg", /writes a \.png file/],
      ["render a.shape --time x -o f.png", /--time takes a number, not "x"/],
      ["render a.shape --time -1 -o f.png", /--time is from 0 to 300/],
      ["render a.shape --time 1 --times 1,2 -o f", /not both/],
      ["render a.shape --times 1,,2 -o f", /--times takes a number/],
      ["render a.shape --time 1 --time 2 -o f.png", /--time is given twice/],
      ["render a.shape -o f.png --width 0", /--width is a whole number/],
      ["render a.shape -o f.png --height 1.5", /--height is a whole number/],
      ["movie a.shape -o m.mov", /writes a \.mp4 file/],
      ["movie a.shape -o m.mp4 --fps 0", /--fps is from 1 to 60/],
      ["movie a.shape -o m.mp4 --width 641", /even --width and --height/],
      ["movie a.shape -o m.mp4 --start 2 --end 1", /--end must be after/],
      ["audio a.shape -o a.mp3", /writes a \.wav file/],
    ];
    for (const [line, said] of refused) {
      assert.throws(() => parseArgs(line.split(" ")), UsageError, line);
      const { code, err, out } = await cli(line.split(" "));
      assert.equal(code, 2, line);
      assert.match(err, said, line);
      assert.equal(out, "");
    }
  });

  it("says which file it could not read", async () => {
    const { code, err } = await cli(["check", "missing.shape"]);
    assert.equal(code, 1);
    assert.match(err, /^mulmo3d: cannot read missing\.shape: /);
    const fonts = await cli(["check", scene("cube"), "--fonts", "nowhere"]);
    assert.equal(fonts.code, 1);
    assert.match(fonts.err, /--fonts nowhere is not a directory/);
  });
});

describe("mulmo3d check", () => {
  it("reports a model as JSON: counts, memory, duration", async () => {
    const { code, out, err } = await cli(["check", scene("cube"), "--json"]);
    assert.equal(code, 0);
    assert.equal(err, "");
    const report = JSON.parse(out);
    assert.equal(report.ok, true);
    assert.equal(report.file, "scene.shape");
    assert.equal(report.duration, 0);
    assert.equal(report.size.length, 3);
    assert.equal(report.counts.meshes, 1);
    assert.equal(report.counts.paths, 0);
    assert.equal(report.counts.triangles, 12);
    assert.ok(report.counts.objects >= 1);
    assert.ok(report.counts.vertices > 0);
    // Twelve triangles' corners at least, three floats each.
    assert.ok(report.memory.estimatedBytes >= 8 * 3 * 4);
    assert.ok(report.memory.measuredBuildBytes >= 0);
    assert.equal(report.sound, false);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(report.motionWarnings, []);
    assert.equal(report.motionWarningsOmitted, 0);
    assert.equal(report.usage.objects.used, report.counts.objects);
  });

  it("counts a shared shape's buffers once", async () => {
    const one = JSON.parse(
      (await cli(["check", scene("sphere"), "--json"])).out,
    );
    const many = JSON.parse(
      (
        await cli([
          "check",
          scene("for i in 1 to 20 {\nsphere { position i 0 0 }\n}"),
          "--json",
        ])
      ).out,
    );
    assert.ok(one.memory.estimatedBytes > 0);
    assert.ok(many.memory.estimatedBytes < 20 * one.memory.estimatedBytes);
  });

  it("gives a parse error its line, its column and the line itself", async () => {
    const file = scene("cube\nsphere\ncube { size 1.2.3 }\n");
    const { code, out } = await cli(["check", file, "--json"]);
    assert.equal(code, 1);
    const report = JSON.parse(out);
    assert.equal(report.ok, false);
    assert.equal(report.file, "scene.shape");
    assert.equal(report.error.code, "PARSE_ERROR");
    assert.match(report.error.message, /Invalid number/);
    assert.equal(report.error.line, 3);
    assert.ok(report.error.column >= 1);
    assert.equal(report.error.source, "cube { size 1.2.3 }");
    assert.deepEqual(report.related, []);

    const plain = await cli(["check", file]);
    assert.equal(plain.code, 1);
    assert.equal(plain.out, "");
    assert.match(plain.err, /^scene\.shape:\d+:\d+: PARSE_ERROR: /);
  });

  it("lists every statement that fails, each at its line", async () => {
    const file = scene("cube { size first }\nsphere\ncube { size second }");
    const report = JSON.parse((await cli(["check", file, "--json"])).out);
    assert.equal(report.ok, false);
    assert.equal(report.error.code, "EVALUATION_ERROR");
    assert.equal(report.error.message, "Undefined variable: first");
    assert.equal(report.error.line, 1);
    assert.equal(report.error.source, "cube { size first }");
    assert.deepEqual(report.related, [
      {
        code: "EVALUATION_ERROR",
        message: "Undefined variable: second",
        line: 3,
        column: 13,
        source: "cube { size second }",
      },
    ]);
    const plain = await cli(["check", file]);
    assert.match(
      plain.err,
      /\nscene\.shape:3:13: EVALUATION_ERROR: Undefined variable: second\n {4}cube \{ size second \}\n$/,
    );
  });

  it("puts the material motion warnings first, and says them once", async () => {
    const even = `animate {
duration 1
steps 64
motion position cos(pi * time / 2) sin(pi * time / 2) 0
cube
}`;
    const file = scene(`${even}\n${OFF}`);
    const { code, out } = await cli(["check", file, "--json"]);
    assert.equal(code, 0);
    const report = JSON.parse(out);
    assert.equal(report.duration, 1);
    const [first] = report.motionWarnings;
    assert.equal(first.severity, "warning");
    assert.equal(first.line, 7);
    assert.equal(first.property, "position");
    assert.match(first.suggestion, /more steps/);
    const severities = report.motionWarnings.map(
      (each: { severity: string }) => each.severity,
    );
    assert.deepEqual(severities, [...severities].sort().reverse());
    assert.equal(report.motionWarningsOmitted, 0);
    assert.deepEqual(report.notRendered, []);

    const plain = await cli(["check", file]);
    assert.match(plain.out, /^scene\.shape: ok\n/);
    assert.match(plain.out, /motion \[warning\]: line 7 · position/);
  });

  it("keeps eight motion warnings and counts the rest", async () => {
    const file = scene(Array.from({ length: 10 }, () => OFF).join("\n"));
    const report = JSON.parse((await cli(["check", file, "--json"])).out);
    assert.equal(report.motionWarnings.length, 8);
    assert.equal(report.motionWarningsOmitted, 2);
  });

  it("says what was not drawn, and what was printed", async () => {
    const file = scene('texture "nowhere.png"\ncube\nprint "side" 1');
    const report = JSON.parse((await cli(["check", file, "--json"])).out);
    assert.equal(report.ok, true);
    assert.equal(report.notRendered.length, 1);
    assert.deepEqual(report.logs, ["side 1"]);
    const plain = await cli(["check", file]);
    assert.match(plain.out, /\nnot rendered: .+\nprint: side 1\n$/);
  });

  it("fetches nothing, starts nothing and writes nothing", async () => {
    const fetching = globalThis.fetch;
    globalThis.fetch = () => {
      throw new Error("the network was asked");
    };
    try {
      const { code, out } = await cli(["check", scene(JINGLE), "--json"]);
      assert.equal(code, 0);
      const report = JSON.parse(out);
      assert.equal(report.sound, true);
      assert.ok(report.duration > 0);
    } finally {
      globalThis.fetch = fetching;
    }
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
  });
});

describe("mulmo3d audio", () => {
  it("renders the model's sound as a WAV, offline, and never over a file", async () => {
    const fetching = globalThis.fetch;
    globalThis.fetch = () => {
      throw new Error("the network was asked");
    };
    try {
      const file = scene(JINGLE);
      const { code, out, err } = await cli(["audio", file, "-o", "sound.wav"]);
      assert.equal(err, "");
      assert.equal(code, 0);
      assert.equal(out, "sound.wav\n");
      const wav = readFileSync(path.join(dir, "sound.wav"));
      assert.equal(wav.subarray(0, 4).toString("latin1"), "RIFF");
      assert.equal(wav.subarray(8, 12).toString("latin1"), "WAVE");
      const rate = wav.readUInt32LE(24);
      const seconds = (wav.length - 44) / 4 / rate;
      const report = JSON.parse((await cli(["check", file, "--json"])).out);
      assert.ok(Math.abs(seconds - report.duration) < 0.001);
      // It is heard: not silence.
      assert.ok(wav.subarray(44).some((byte) => byte !== 0));

      // A part of it is as long as was asked for: half a second.
      const part = await cli(
        "audio scene.shape --start 2 --end 2.5 -o part.wav".split(" "),
      );
      assert.equal(part.code, 0);
      const cut = readFileSync(path.join(dir, "part.wav"));
      assert.equal(cut.length, 44 + Math.round(0.5 * rate) * 4);
      assert.equal(cut.readUInt32LE(40), cut.length - 44);

      const again = await cli(["audio", file, "-o", "sound.wav"]);
      assert.equal(again.code, 1);
      assert.match(
        again.err,
        /sound\.wav already exists: it is not overwritten/,
      );
      assert.deepEqual(readFileSync(path.join(dir, "sound.wav")), wav);
    } finally {
      globalThis.fetch = fetching;
    }
  });

  it("says so of a model with no sound, and writes nothing", async () => {
    const { code, err } = await cli(["audio", scene(OFF), "-o", "a.wav"]);
    assert.equal(code, 1);
    assert.match(err, /has no sound to render/);
    assert.ok(!existsSync(path.join(dir, "a.wav")));
  });

  it("cuts a sound to the seconds asked for", () => {
    const left = Float32Array.from({ length: 100 }, (_, i) => i);
    const cut = clipSound({ audio: [left, left], sampleRate: 10 }, 2, 4.5);
    assert.deepEqual([...cut.audio[0]], [...left.subarray(20, 45)]);
    assert.equal(
      clipSound({ audio: [left, left], sampleRate: 10 }, 9, 30).audio[1].length,
      10,
    );
  });
});

describe("mulmo3d render", () => {
  it("writes one frame at the time and the size asked for", async () => {
    scene(OFF);
    const asked: Parameters<WithFrames>[0][] = [];
    const { code, out } = await cli(
      "render scene.shape --time 0.5 --width 320 --height 200 -o frame.png".split(
        " ",
      ),
      { frames: fakeFrames(asked) },
    );
    assert.equal(code, 0);
    assert.equal(out, "frame.png\n");
    assert.equal(
      readFileSync(path.join(dir, "frame.png"), "utf8"),
      "png 0.5 320x200",
    );
    assert.deepEqual(asked, [{ script: OFF, width: 320, height: 200 }]);
  });

  it("writes several frames into a directory, in one page", async () => {
    scene(OFF);
    const asked: Parameters<WithFrames>[0][] = [];
    const { code, out } = await cli(
      ["render", "scene.shape", "--times", "0,0.5,1", "-o", "frames"],
      { frames: fakeFrames(asked) },
    );
    assert.equal(code, 0);
    assert.equal(asked.length, 1);
    const names = ["frame-0001.png", "frame-0002.png", "frame-0003.png"];
    assert.deepEqual(readdirSync(path.join(dir, "frames")).sort(), names);
    assert.equal(
      readFileSync(path.join(dir, "frames", "frame-0002.png"), "utf8"),
      "png 0.5 1280x720",
    );
    assert.deepEqual(
      out.trim().split("\n"),
      names.map((name, i) => `${path.join("frames", name)}\t${[0, 0.5, 1][i]}`),
    );

    // Again: nothing is drawn, and nothing is written over.
    const again = await cli(
      ["render", "scene.shape", "--times", "0,1", "-o", "frames"],
      { frames: noFrames },
    );
    assert.equal(again.code, 1);
    assert.match(again.err, /frame-0001\.png already exists/);
  });

  it("does not write over a file, or start a browser to find that out", async () => {
    scene(OFF);
    writeFileSync(path.join(dir, "frame.png"), "mine");
    const { code, err } = await cli(
      ["render", "scene.shape", "--time", "1", "-o", "frame.png"],
      { frames: noFrames },
    );
    assert.equal(code, 1);
    assert.match(err, /frame\.png already exists: it is not overwritten/);
    assert.equal(readFileSync(path.join(dir, "frame.png"), "utf8"), "mine");
    const into = await cli(
      ["render", "scene.shape", "--times", "0", "-o", "frame.png"],
      { frames: noFrames },
    );
    assert.match(into.err, /frame\.png is not a directory/);
  });

  it("says where a script fails before a browser is started", async () => {
    const { code, err } = await cli(
      ["render", scene("cube\ncube { size nope }"), "-o", "f.png"],
      { frames: noFrames },
    );
    assert.equal(code, 1);
    assert.match(
      err,
      /^scene\.shape:2:13: EVALUATION_ERROR: Undefined variable: nope\n/,
    );
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
  });

  it("says what to install when puppeteer is missing", async () => {
    const { code, err } = await cli(["render", scene("cube"), "-o", "f.png"], {
      frames: async () => {
        throw Object.assign(new Error("Cannot find package 'puppeteer'"), {
          code: "ERR_MODULE_NOT_FOUND",
        });
      },
    });
    assert.equal(code, 1);
    assert.match(err, /need puppeteer 25 and its Chromium: npm install/);
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
  });
});

describe("mulmo3d movie", () => {
  it("pipes every frame to ffmpeg, with the sound cut to them", async () => {
    scene(JINGLE);
    const ffmpeg = fakeFfmpeg({ slow: 1 });
    const heard: { wav?: Buffer } = {};
    const spawn: Spawn = (command, args, options) => {
      heard.wav = readFileSync(args[args.lastIndexOf("-i") + 1] as string);
      return ffmpeg.spawn(command, args, options);
    };
    const { code, out, err } = await cli(
      "movie scene.shape --fps 4 --start 1.5 --end 2.5 --width 320 --height 240 -o movie.mp4".split(
        " ",
      ),
      { frames: fakeFrames(), spawn },
    );
    assert.equal(err, "");
    assert.equal(code, 0);
    assert.equal(out, "movie.mp4\t4 frames at 4 fps, with sound\n");

    const [call] = ffmpeg.calls;
    assert.ok(call);
    assert.equal(call.command, "ffmpeg");
    const { args } = call;
    const after = (flag: string): string | undefined =>
      args[args.indexOf(flag) + 1];
    assert.equal(after("-framerate"), "4");
    assert.equal(after("-f"), "image2pipe");
    assert.equal(after("-c:a"), "aac");
    assert.ok(args.includes("pipe:0"));
    // Every frame, in order, at its time.
    assert.equal(
      readFileSync(path.join(dir, "movie.mp4"), "utf8"),
      [1.5, 1.75, 2, 2.25].map((time) => `png ${time} 320x240`).join(""),
    );
    // The sound is as long as the frames: one second, from where they begin.
    const { wav } = heard;
    assert.ok(wav);
    assert.equal(wav.subarray(0, 4).toString("latin1"), "RIFF");
    assert.equal(wav.length, 44 + wav.readUInt32LE(24) * 4);
    // What ffmpeg read and wrote was in a directory that is gone.
    const work = path.dirname(args.at(-1) as string);
    assert.notEqual(work, dir);
    assert.equal(
      path.dirname(args[args.lastIndexOf("-i") + 1] as string),
      work,
    );
    assert.ok(!existsSync(work));
    assert.deepEqual(readdirSync(dir).sort(), ["movie.mp4", "scene.shape"]);
  });

  it("is the motion's length by default, and silent without a sound", async () => {
    scene(OFF);
    const ffmpeg = fakeFfmpeg();
    const { code, out } = await cli(
      ["movie", "scene.shape", "-o", "movie.mp4"],
      { frames: fakeFrames(), spawn: ffmpeg.spawn },
    );
    assert.equal(code, 0);
    assert.equal(out, "movie.mp4\t24 frames at 24 fps\n");
    assert.equal(ffmpeg.frames.length, 24);
    const args = ffmpeg.calls[0]?.args ?? [];
    assert.equal(args.filter((arg) => arg === "-i").length, 1);
    assert.ok(!args.includes("-c:a"));
  });

  it("asks for --end of a model that does not move", async () => {
    const { code, err } = await cli(
      ["movie", scene("cube"), "-o", "movie.mp4"],
      { frames: noFrames },
    );
    assert.equal(code, 1);
    assert.match(err, /does not move: give --end/);
  });

  it("does not write over a movie", async () => {
    scene(OFF);
    writeFileSync(path.join(dir, "movie.mp4"), "mine");
    const { code, err } = await cli(
      ["movie", "scene.shape", "-o", "movie.mp4"],
      { frames: noFrames },
    );
    assert.equal(code, 1);
    assert.match(err, /movie\.mp4 already exists/);
    assert.equal(readFileSync(path.join(dir, "movie.mp4"), "utf8"), "mine");
  });

  it("says what ffmpeg said when it fails, and leaves nothing", async () => {
    scene(OFF);
    const ffmpeg = fakeFfmpeg({ code: 1, said: "Unknown encoder 'libx264'\n" });
    const { code, err } = await cli(
      ["movie", "scene.shape", "-o", "movie.mp4"],
      { frames: fakeFrames(), spawn: ffmpeg.spawn },
    );
    assert.equal(code, 1);
    assert.match(err, /ffmpeg failed \(1\): Unknown encoder 'libx264'/);
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
    assert.ok(!existsSync(path.dirname(ffmpeg.calls[0]?.args.at(-1) ?? "")));
  });

  it("says so when ffmpeg is missing, before a browser is started", async () => {
    scene(OFF);
    const ffmpeg = fakeFfmpeg({ missing: true });
    const { code, err } = await cli(
      ["movie", "scene.shape", "-o", "movie.mp4"],
      { frames: noFrames, spawn: ffmpeg.spawn },
    );
    assert.equal(code, 1);
    assert.equal(err, `mulmo3d: ${FFMPEG_HINT}\n`);
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
  });

  it("stops ffmpeg when a frame cannot be drawn, and says why", async () => {
    scene(OFF);
    const ffmpeg = fakeFfmpeg();
    const { code, err } = await cli(
      ["movie", "scene.shape", "-o", "movie.mp4"],
      {
        spawn: ffmpeg.spawn,
        frames: async (_options, use) =>
          use(async (time) => {
            if (time > 0.2) throw new Error("the page crashed");
            return new Uint8Array(4);
          }),
      },
    );
    assert.equal(code, 1);
    assert.equal(err, "mulmo3d: the page crashed\n");
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
  });

  it("writes a frame only once the last was taken", async () => {
    const ffmpeg = fakeFfmpeg({ slow: 5 });
    /** Frames drawn and not yet read. */
    let ahead = 0;
    let most = 0;
    await encodeMovie({
      spawn: ffmpeg.spawn,
      fps: 24,
      out: path.join(dir, "out.mp4"),
      frames: async (write) => {
        for (let i = 0; i < 8; i++) {
          ahead = i + 1 - ffmpeg.frames.length;
          most = Math.max(most, ahead);
          await write(new Uint8Array(1024).fill(i));
        }
      },
    });
    assert.equal(ffmpeg.frames.length, 8);
    // One being read and one waiting: never the whole movie in memory.
    assert.ok(most <= 2, `${most} frames were ahead of ffmpeg`);
    assert.equal(readFileSync(path.join(dir, "out.mp4")).length, 8 * 1024);
  });
});
