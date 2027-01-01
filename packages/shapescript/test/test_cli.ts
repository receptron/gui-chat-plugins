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
import { shapeScriptToGlb } from "../src/core/index";
import { samples } from "../src/core/samples";
import { HELP, UsageError, parseArgs } from "../src/cli/args";
import type { FrameViews } from "../src/cli/frames";
import {
  depthLevels,
  idColor,
  idOfColor,
  idPicture,
  inspectionOf,
} from "../src/cli/passData";
import {
  bottleneckOf,
  defaultTimes,
  type BenchmarkResult,
} from "../src/cli/benchmark";
import {
  run,
  type CliDeps,
  type CommandGroup,
  type WithFrames,
} from "../src/cli/main";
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
const noGroup: CommandGroup = async () => {
  throw new Error("a command group was loaded");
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
    doctor: noGroup,
    docs: noGroup,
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
    for (const argv of [
      ["--help"],
      ["-h"],
      ["help"],
      ["check", "--help"],
      ["doctor", "--help"],
      ["docs", "-h"],
    ]) {
      const { code, out } = await cli(argv);
      assert.equal(code, 0);
      assert.equal(out, HELP);
    }
    for (const command of [
      "check",
      "render",
      "inspect",
      "movie",
      "audio",
      "benchmark",
    ])
      assert.match(HELP, new RegExp(`mulmo3d ${command} scene\\.shape`));
    assert.match(HELP, /--pass <name>/);
    assert.match(HELP, /--depth-range <near>,<far>/);
    // A browser is set up by the command, and a video file is an export.
    assert.doesNotMatch(HELP, /npm install puppeteer/);
    assert.match(HELP, /run movie only when one is\s+explicitly asked for/);
    for (const line of [
      "doctor [--json] [--fonts dir]",
      "setup [--install]",
      "docs [topic]",
      "examples [topic]",
    ])
      assert.ok(HELP.includes(`  mulmo3d ${line}\n`), line);
    // Where an agent starts, and what installs the browser.
    assert.match(
      HELP,
      /An agent starts with mulmo3d docs and mulmo3d examples/,
    );
    assert.match(HELP, /mulmo3d setup --install\n/);
    assert.match(HELP, /MULMO3D_HOME, or ~\/\.mulmo3d/);
    assert.match(HELP, /change nothing/);
    const none = await cli([]);
    assert.equal(none.code, 2);
    assert.match(none.err, /no command given\nRun mulmo3d --help/);
  });

  it("reads each command's options", () => {
    assert.deepEqual(parseArgs(["check", "a.shape", "--json"]), {
      command: "check",
      file: "a.shape",
      json: true,
      legacy: false,
      offline: false,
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

  it("hands doctor, setup, docs and examples their own line", async () => {
    const calls: string[] = [];
    const group =
      (name: string, code: number): CommandGroup =>
      async (argv, deps) => {
        calls.push(`${name}: ${argv.join(" ")}`);
        assert.deepEqual(Object.keys(deps).sort(), ["cwd", "stderr", "stdout"]);
        assert.equal(deps.cwd, dir);
        deps.stdout(`${name} out\n`);
        deps.stderr(`${name} err\n`);
        return code;
      };
    const deps = { doctor: group("doctor", 0), docs: group("docs", 3) };
    // Options and words that no command of a file takes are theirs to read.
    const lines: [string, string, number][] = [
      ["doctor --json --fonts pages", "doctor", 0],
      ["setup", "doctor", 0],
      ["docs camera", "docs", 3],
      ["examples", "docs", 3],
    ];
    for (const [line, name, code] of lines) {
      const ran = await cli(line.split(" "), deps);
      assert.deepEqual(
        [ran.code, ran.out, ran.err],
        [code, `${name} out\n`, `${name} err\n`],
        line,
      );
    }
    assert.deepEqual(
      calls,
      lines.map(([line, name]) => `${name}: ${line}`),
    );
    // A command of a file loads neither.
    assert.equal((await cli(["check", scene("cube")])).code, 0);
    const failed = await cli(["doctor"], {
      doctor: async () => {
        throw new Error("no such check");
      },
    });
    assert.equal(failed.code, 1);
    assert.equal(failed.err, "mulmo3d: no such check\n");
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
      ["render a.shape -o f.png --pass colour", /unknown --pass "colour"/],
      ["render a.shape -o f.png --depth-range 1,2", /goes with --pass depth/],
      [
        "render a.shape -o f.png --pass depth --depth-range 5,2",
        /two depths, the nearer first/,
      ],
      ["check a.shape --pass depth", /check takes no --pass/],
      ["inspect a.shape -o seen.json", /inspect takes no --output/],
      ["inspect a.shape --times 0,1", /inspect takes no --times/],
      ["benchmark a.shape --time 1", /benchmark takes no --time/],
      ["benchmark", /benchmark needs a \.shape file/],
      ["benchmark a.shape -o b.json", /benchmark takes no --output/],
      ["benchmark a.shape --time 1", /benchmark takes no --time/],
      ["benchmark a.shape --times 1,x", /--times takes a number/],
      ["benchmark a.shape --width 8", /--width is a whole number/],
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

it("loads only an explicitly supplied static GLB and forwards its bytes for rendering", async () => {
  const file = scene('model "prop.glb" {}');
  const data = await shapeScriptToGlb("cube");
  writeFileSync(path.join(dir, "prop.glb"), data);
  const args = [file, "--model", "prop.glb"];
  assert.match((await cli(["check", file])).err, /No GLB/);
  assert.equal((await cli(["check", ...args])).code, 0);
  const asked: Parameters<WithFrames>[0][] = [];
  const result = await cli(["render", ...args, "-o", "test.png"], {
    frames: fakeFrames(asked),
  });
  assert.equal(result.code, 0, result.err);
  assert.equal(asked[0]?.glb?.name, "prop.glb");
  assert.deepEqual(
    new Uint8Array(asked[0]?.glb?.bytes ?? []),
    new Uint8Array(data),
  );
  scene('model "other.glb" {}');
  assert.match((await cli(["check", ...args])).err, /No GLB/);
  writeFileSync(path.join(dir, "prop.glb"), data.slice(0, 15));
  assert.match((await cli(["check", ...args])).err, /Invalid or oversized GLB/);
});

describe("mulmo3d check", () => {
  it("requires volume for new work and checks archived clouds explicitly", async () => {
    const file = scene("cube\nclouds { type cumulus }");
    const checked = await cli(["check", file]);
    assert.equal(checked.code, 1);
    assert.match(checked.err, /scene.shape:2:.*clouds.*volume/);
    assert.equal((await cli(["check", file, "--legacy"])).code, 0);
    assert.equal(
      (await cli(["check", scene("cube\nvolume { type cumulus }")])).code,
      0,
    );
  });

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
    assert.match(
      err,
      /need Puppeteer 25 and a browser: run mulmo3d setup --install/,
    );
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
  });
});

/** Frames with their passes: each says which it is, and is drawn once. */
function fakeViews(drawn: string[]): WithFrames {
  const views: FrameViews = {
    pass: async (time, pass, range) => {
      drawn.push(`${pass} ${time}`);
      return {
        png: new TextEncoder().encode(`${pass} ${time}`),
        ...(pass === "depth" ? { depth: range ? [...range] : [2, 9] } : {}),
      } as Awaited<ReturnType<FrameViews["pass"]>>;
    },
    inspect: async (time) => {
      drawn.push(`inspect ${time}`);
      const entries = [
        { id: 1, name: "box", parent: null, drawables: 1 },
        { id: 2, name: null, parent: null, drawables: 0 },
      ];
      return inspectionOf(entries, [0, 1, 1, 0, 1, 1, 0, 0], 4, 2, time);
    },
  };
  return async (_options, use) => {
    await use(async (time) => {
      drawn.push(`frame ${time}`);
      return new TextEncoder().encode(`png ${time}`);
    }, views);
  };
}

describe("mulmo3d render --pass and inspect", () => {
  it("reads --pass, --depth-range and inspect's options", () => {
    const pass = parseArgs(
      "render a.shape --pass depth --depth-range 2,10 -o d.png".split(" "),
    );
    assert.ok(pass !== "help");
    assert.deepEqual([pass.pass, pass.depthRange], ["depth", [2, 10]]);
    const seen = parseArgs(
      "inspect a.shape --time 1.5 --width 64 --height 32 --json".split(" "),
    );
    assert.ok(seen !== "help");
    assert.deepEqual(
      [seen.command, seen.time, seen.width, seen.height, seen.json, seen.out],
      ["inspect", 1.5, 64, 32, true, undefined],
    );
    const still = parseArgs(["inspect", "a.shape"]);
    assert.ok(still !== "help");
    assert.equal(still.time, 0);
  });

  it("draws each frame once, as the pass, with its depths beside it", async () => {
    const file = scene("cube");
    const drawn: string[] = [];
    const frames = fakeViews(drawn);
    const one = await cli(
      ["render", file, "--pass", "depth", "--time", "1", "-o", "depth.png"],
      { frames },
    );
    assert.deepEqual([one.code, one.err], [0, ""]);
    assert.equal(one.out, "depth.png\tdepth 2..9\n");
    assert.equal(readFileSync(path.join(dir, "depth.png"), "utf8"), "depth 1");
    const several = await cli(
      "render scene.shape --pass depth --depth-range 1,4 --times 0,1 -o d".split(
        " ",
      ),
      { frames },
    );
    assert.equal(several.code, 0);
    assert.equal(
      several.out,
      `${path.join("d", "frame-0001.png")}\t0\tdepth 1..4\n` +
        `${path.join("d", "frame-0002.png")}\t1\tdepth 1..4\n`,
    );
    const ids = await cli(
      "render scene.shape --pass object-id -o ids.png".split(" "),
      { frames },
    );
    assert.equal(ids.out, "ids.png\n");
    // The picture is not drawn beside its pass.
    assert.deepEqual(drawn, ["depth 1", "depth 0", "depth 1", "object-id 0"]);
    // Without a pass the picture is drawn, as before.
    const plain = await cli("render scene.shape -o plain.png".split(" "), {
      frames,
    });
    assert.equal(plain.out, "plain.png\n");
    assert.equal(drawn.at(-1), "frame 0");
  });

  it("says so where the frames have no passes, and writes nothing", async () => {
    const file = scene("cube");
    for (const argv of [
      ["render", file, "--pass", "normals", "-o", "n.png"],
      ["inspect", file],
    ]) {
      const { code, err } = await cli(argv, { frames: fakeFrames() });
      assert.equal(code, 1);
      assert.match(err, /draws pictures only: no passes/);
    }
    assert.ok(!existsSync(path.join(dir, "n.png")));
  });

  it("inspects a frame as lines or as JSON, and writes nothing", async () => {
    const file = scene("cube");
    const drawn: string[] = [];
    const lines = await cli(["inspect", file, "--time", "1"], {
      frames: fakeViews(drawn),
    });
    assert.deepEqual([lines.code, lines.err], [0, ""]);
    const [head, , box, rest] = lines.out.split("\n") as string[];
    assert.equal(
      head,
      "scene.shape at 1 s, 4x2: 1 of 2 objects seen, 50.00% empty",
    );
    assert.equal(
      box,
      [
        "1",
        "#" + idColor(1).toString(16).padStart(6, "0"),
        "4",
        "50.00%",
        "0 0 3 2",
        "box",
      ].join("\t"),
    );
    assert.match(rest ?? "", /\tnot drawn\t\(no name\)$/);
    const json = await cli(["inspect", file, "--json"], {
      frames: fakeViews(drawn),
    });
    const seen = JSON.parse(json.out);
    assert.deepEqual(
      [seen.file, seen.time, seen.background, seen.objects.length],
      ["scene.shape", 0, 4, 2],
    );
    assert.deepEqual(seen.objects[0].bbox, { x: 0, y: 0, width: 3, height: 2 });
    assert.deepEqual(
      [seen.objects[1].visible, seen.objects[1].bbox],
      [false, null],
    );
    assert.deepEqual(drawn, ["inspect 1", "inspect 0"]);
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
    // A script that does not build says where, and starts no browser.
    const broken = await cli(["inspect", scene("cube {", "bad.shape")]);
    assert.equal(broken.code, 1);
    assert.match(broken.err, /^bad\.shape:1:/);
  });

  it("gives each id a colour of its own, and reads it back", () => {
    const colors = new Set<number>();
    for (let id = 0; id < 5000; id++) {
      assert.equal(idOfColor(idColor(id)), id);
      colors.add(idColor(id));
    }
    assert.equal(colors.size, 5000);
    assert.equal(idColor(0), 0);
    const color = idColor(7);
    assert.deepEqual(
      [...idPicture([0, 7])],
      [0, 0, 0, 255, color >> 16, (color >> 8) & 0xff, color & 0xff, 255],
    );
  });

  it("spreads depths as 16-bit grey, nearer the brighter", () => {
    const own = depthLevels([0, 2, 6, 4]);
    assert.deepEqual([own.near, own.far], [2, 6]);
    assert.deepEqual([...own.levels], [0, 65535, 1, 32768]);
    // A range shared by several frames: depths outside it are its ends.
    const shared = depthLevels([1, 12, 6], [2, 10]);
    assert.deepEqual([shared.near, shared.far], [2, 10]);
    assert.deepEqual([...shared.levels], [65535, 1, 32768]);
    const empty = depthLevels([0, 0]);
    assert.deepEqual([empty.near, empty.far, ...empty.levels], [0, 0, 0, 0]);
    const flat = depthLevels([3, 3]);
    assert.deepEqual([...flat.levels], [65535, 65535]);
  });
});

describe("mulmo3d benchmark", () => {
  /** A page that takes 500 ms to open, 80 ms for its first frame, 10 ms for
   *  each after it and 30 ms to close, on a clock only it moves. */
  const timedFrames = (drawn: number[] = []) => {
    let clock = 0;
    const frames: WithFrames = async (_options, use) => {
      clock += 500;
      await use(async (time) => {
        clock += drawn.length ? 10 : 80;
        drawn.push(time);
        return new Uint8Array();
      });
      clock += 30;
    };
    return { frames, now: () => clock };
  };

  it("profiles WebGPU warmup and out-of-order seeks without fabricating GPU times", async () => {
    const { benchmarkScript, describeBenchmark } =
      await import("../src/cli/benchmark");
    const { gpuReport } = await import("../src/cli/gpuProfile");
    const frames: WithFrames = async (job, use) => {
      await use(async (time) => {
        job.onWebGPUProfile?.({
          time,
          cpuMs: {
            pose: 1,
            submit: 2,
            readback: 3,
            composite: 4,
            png: 5,
            query: 0,
          },
          gpuMs: { render: null, compute: null },
          computeBlocks: 0,
        });
        return new Uint8Array();
      });
    };
    const opts = {
      script: OFF,
      width: 128,
      height: 128,
      times: [1, 0, 1],
      frames,
      backend: "webgpu" as const,
    };
    assert.equal((await benchmarkScript(opts)).webgpu, undefined);
    const result = await benchmarkScript({ ...opts, profile: true });
    assert.deepEqual(
      result.webgpu?.map((row) => row.time),
      [1, 1, 0, 1],
    );
    assert.match(describeBenchmark("test", result), /GPU compute unmeasured/);
    const html = gpuReport("<file>", 128, 128, result.webgpu ?? []);
    assert.match(html, /&lt;file&gt;/);
    assert.match(html, /First · 1 s/);
    assert.throws(
      () =>
        parseArgs(["benchmark", "a.shape", "--backend", "webgpu", "--meter"]),
      /requires --backend webgl/,
    );
  });

  it("times the build, the startup, the first frame and each after it", async () => {
    const { benchmarkScript } = await import("../src/cli/benchmark");
    const drawn: number[] = [];
    const result = await benchmarkScript({
      script: OFF,
      width: 640,
      height: 360,
      times: [0, 0.5, 1],
      ...timedFrames(drawn),
    });
    // The first time is drawn twice: once to warm the page, once to time.
    assert.deepEqual(drawn, [0, 0, 0.5, 1]);
    assert.deepEqual(result.render, {
      startupMs: 500,
      firstFrameMs: 80,
      frameMs: 10,
      slowestFrameMs: 10,
      frames: [
        { time: 0, ms: 10 },
        { time: 0.5, ms: 10 },
        { time: 1, ms: 10 },
      ],
      closeMs: 30,
    });
    // (The stand-in's clock stands still while Node builds.)
    assert.deepEqual(result.build, {
      parseMs: 0,
      buildMs: 0,
      reportMs: 0,
      totalMs: 0,
    });
    assert.equal(result.duration, 1);
    assert.equal(result.counts.triangles, 12);
    assert.ok(result.memory.estimatedBytes > 0);
    assert.ok(result.memory.peakRssBytes > result.memory.estimatedBytes);
    // 24 frames at 10 ms are less than the 500 ms of starting.
    assert.equal(result.ok, true);
    assert.equal(result.bottleneck?.phase, "startup");
    assert.equal(result.bottleneck?.ms, 500);
    assert.equal(result.bottleneck?.share, 0.61);
  });

  it("keeps the times of a motion shorter than a hundredth of a second", async () => {
    assert.deepEqual(defaultTimes(0.004), [0, 0.002, 0.004]);
    const { describeBenchmark } = await import("../src/cli/benchmark");
    const short = await cli(["benchmark", scene(OFF), "--json"], {
      frames: fakeFrames(),
    });
    const result = JSON.parse(short.out) as BenchmarkResult;
    const lines = describeBenchmark("scene.shape", {
      ...result,
      duration: 0.0004,
      render: result.render && {
        ...result.render,
        frames: [{ time: 0.0002, ms: 1 }],
      },
    });
    assert.match(lines, /duration 0\.0004 s\n/);
    assert.match(lines, /\n {2}0\.0002 s\t1 ms\n/);
  });

  it("prints it as JSON or as lines, with real times, and writes nothing", async () => {
    const asked: Parameters<WithFrames>[0][] = [];
    const args = ["--times", "0,1", "--width", "320", "--height", "180"];
    const json = await cli(["benchmark", scene(OFF), "--json", ...args], {
      frames: fakeFrames(asked),
    });
    assert.equal(json.code, 0);
    assert.equal(json.err, "");
    const result = JSON.parse(json.out) as BenchmarkResult & { file: string };
    assert.equal(result.file, "scene.shape");
    assert.deepEqual(
      [asked[0]?.width, asked[0]?.height, result.width, result.height],
      [320, 180, 320, 180],
    );
    const { build, render } = result;
    assert.ok(build.buildMs > 0);
    assert.ok(build.totalMs >= build.buildMs);
    assert.deepEqual(
      render?.frames.map((each) => each.time),
      [0, 1],
    );
    for (const ms of [render?.startupMs, render?.firstFrameMs, render?.frameMs])
      assert.ok(typeof ms === "number" && ms >= 0);
    assert.equal(result.ok, true);
    assert.ok((result.bottleneck?.advice.length ?? 0) > 0);
    assert.equal(result.usage?.objects.used, result.counts.objects);

    const lines = await cli(["benchmark", "scene.shape"], {
      frames: fakeFrames(),
    });
    assert.equal(lines.code, 0);
    assert.match(lines.out, /^scene\.shape: 1280 × 720, duration 1 s\n/);
    assert.match(lines.out, /\nbuild \(Node\): [\d.]+ ms: read /);
    assert.match(
      lines.out,
      /\nstartup .*: [\d.]+ ms\nfirst frame: [\d.]+ ms\n/,
    );
    // Without --times: the start, the middle and the end of the motion.
    assert.match(lines.out, /\n {2}0 s\t.*\n {2}0\.5 s\t.*\n {2}1 s\t/);
    assert.match(lines.out, /\nmemory: about .* of geometry/);
    assert.match(lines.out, /\nbottleneck: \w+, [\d.]+ ms, \d+% of /);
    assert.deepEqual(readdirSync(dir), ["scene.shape"]);
    assert.deepEqual(defaultTimes(0), [0]);
  });

  it("reports the build and says why no frame was timed", async () => {
    const missing: WithFrames = async () => {
      throw Object.assign(new Error("Cannot find package 'puppeteer'"), {
        code: "ERR_MODULE_NOT_FOUND",
      });
    };
    const { code, out } = await cli(["benchmark", scene("cube"), "--json"], {
      frames: missing,
    });
    assert.equal(code, 1);
    const result = JSON.parse(out) as BenchmarkResult;
    // A partial result: not ok, the build's times, and no phase named as
    // the costliest when the frames were never timed.
    assert.equal(result.ok, false);
    assert.equal(result.render, null);
    assert.match(result.renderError ?? "", /mulmo3d setup --install/);
    assert.ok(result.build.totalMs > 0);
    assert.equal(result.counts.triangles, 12);
    assert.equal(result.bottleneck, null);
    const lines = await cli(["benchmark", "scene.shape"], { frames: missing });
    assert.equal(lines.code, 1);
    assert.match(
      lines.out,
      /\nframes: not measured: .*mulmo3d setup --install/,
    );
    assert.match(lines.out, /\nbottleneck: not known: no frame was timed\n$/);
    assert.doesNotMatch(lines.out, /Building the model takes/);
  });

  it("says where a script fails, and starts no browser", async () => {
    const lines = await cli(["benchmark", scene("cube {\n  size\n")]);
    assert.equal(lines.code, 1);
    assert.match(lines.err, /^scene\.shape:\d+/);
    const json = await cli(["benchmark", "scene.shape", "--json"]);
    assert.equal(json.code, 1);
    assert.equal(JSON.parse(json.out).ok, false);
    assert.equal(typeof JSON.parse(json.out).error.line, "number");
  });

  it("names the phase that costs most, for a still and for a motion", () => {
    const counts = { meshes: 1, paths: 0, triangles: 12, geometries: 1 };
    const build = { parseMs: 1, buildMs: 8, reportMs: 1, totalMs: 10 };
    const render = {
      startupMs: 400,
      firstFrameMs: 900,
      frameMs: 50,
      slowestFrameMs: 60,
      frames: [{ time: 0, ms: 50 }],
      closeMs: 5,
    };
    const size = { width: 1920, height: 1080 };
    // A still is its first frame: the frames after it are not counted.
    const still = bottleneckOf({ ...size, counts, build, render, duration: 0 });
    assert.deepEqual(
      [still.phase, still.ms, still.basis],
      ["firstFrame", 900, "one still"],
    );
    assert.match(still.advice, /900 ms against 50 ms/);
    // Four seconds are 96 frames: 4.8 s of drawing.
    const motion = bottleneckOf({
      ...size,
      counts,
      build,
      render,
      duration: 4,
    });
    assert.deepEqual([motion.phase, motion.ms], ["frames", 4800]);
    assert.match(motion.basis, /96 frames at 24 fps/);
    assert.match(motion.advice, /1920 × 1080.*--width and --height/);
    // A startup that is mostly the model's own build says so.
    const heavy = bottleneckOf({
      ...size,
      counts,
      build: { ...build, buildMs: 2998, totalMs: 3000 },
      render: { ...render, startupMs: 4000 },
      duration: 0,
    });
    assert.equal(heavy.phase, "startup");
    assert.match(heavy.advice, /about 3000 ms of it is the model's own build/);
    assert.match(
      bottleneckOf({
        ...size,
        counts,
        build,
        render: { ...render, firstFrameMs: 5 },
        duration: 0,
      }).advice,
      /little of it is the model/,
    );
  });
});

describe("mulmo3d movie", () => {
  it("exports an effects-only scene with the same timed audio as the WAV command", async () => {
    const score = {
      format: "jinglescript/1",
      tempo: 120,
      length: { seconds: 0.25 },
      master: { reverb: "none" },
      instruments: {
        tap: { kind: "sfx", blocks: [{ noise: "pink", decay: 0.1 }] },
      },
      tracks: [{ instrument: "tap", notes: [{ at: 0 }] }],
    };
    const file =
      scene(`define Tick sound { score ${JSON.stringify(JSON.stringify(score))} }
sound Tick { time 0.25 }
cube`);
    const report = JSON.parse((await cli(["check", file, "--json"])).out);
    assert.equal(report.sound, true);
    assert.equal(report.duration, 0.5);
    const audio = await cli(["audio", file, "-o", "tick.wav"]);
    assert.equal(audio.code, 0, audio.err);
    const wav = readFileSync(path.join(dir, "tick.wav"));
    const onset = 44 + wav.readUInt32LE(24);
    assert.ok(!wav.subarray(44, onset).some(Boolean));
    assert.ok(wav.subarray(onset).some(Boolean));

    const ffmpeg = fakeFfmpeg();
    const movie = await cli(["movie", file, "--fps", "8", "-o", "tick.mp4"], {
      frames: fakeFrames(),
      spawn(command, args, options) {
        const input = args[args.lastIndexOf("-i") + 1] as string;
        assert.deepEqual(readFileSync(input), wav);
        return ffmpeg.spawn(command, args, options);
      },
    });
    assert.equal(movie.code, 0, movie.err);
    assert.equal(movie.out, "tick.mp4\t4 frames at 8 fps, with sound\n");
  });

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

describe("mulmo3d impostor bake", () => {
  it("embeds a single local prototype without changing comments or replacing files", async () => {
    const source = scene(`// impostor { ignore }
export define Plant {
 impostor {
 views 2
 resolution 16
 cube
 }
}
Plant {}`);
    const cmd = ["impostor", "embed", source, "-o", "plant.shape"];
    const result = await cli(cmd);
    assert.equal(result.code, 0, result.err);
    const packed = readFileSync(path.join(dir, "plant.shape"), "utf8");
    assert.ok(packed.startsWith("// impostor { ignore }"));
    assert.match(packed, /impostor \{\n atlas "/);
    assert.match((await cli(cmd)).err, /already exists/);
  });
  it("bakes without a browser and forwards the same binary to render and movie", async () => {
    const source = scene(`${OFF}
impostor {
  views 2
  resolution 16
  cube
}`);
    const bake = ["impostor", "bake", source, "-o", "scene.imp"];
    const result = await cli(bake);
    assert.equal(result.code, 0, result.err);
    const bytes = readFileSync(path.join(dir, "scene.imp"));
    assert.equal(bytes.subarray(0, 8).toString(), "M3DIMP01");
    assert.match((await cli(bake)).err, /already exists/);
    const asked: Parameters<WithFrames>[0][] = [];
    for (const [command, file] of [
      ["render", "picture.png"],
      ["movie", "film.mp4"],
    ] as const) {
      const done = await cli(
        [command, source, "--impostors", "scene.imp", "-o", file],
        { frames: fakeFrames(asked), spawn: fakeFfmpeg().spawn },
      );
      assert.equal(done.code, 0, done.err);
    }
    assert.equal(asked.length, 2);
    for (const job of asked) assert.deepEqual(job.impostors, bytes);
  });
  it("rejects invalid commands, empty scenes and short caches before opening a browser", async () => {
    const source = scene("cube");
    for (const argv of [
      ["impostor", source, "-o", "s.imp"],
      ["impostor", "bake", source, "-o", "s.png"],
      ["check", source, "--impostors", "s.imp"],
    ]) {
      assert.equal((await cli(argv)).code, 2);
    }
    assert.match(
      (await cli(["impostor", "bake", source, "-o", "s.imp"])).err,
      /No enabled impostors/,
    );
    scene("broken", "s.imp");
    assert.match(
      (await cli(["render", source, "-o", "s.png", "--impostors", "s.imp"]))
        .err,
      /Invalid --impostors/,
    );
  });
});

it("bounds opt-in colour supersampling and preserves requested dimensions", () => {
  const args = [
    "render",
    "a.shape",
    "-o",
    "a.png",
    "--width",
    "1920",
    "--height",
    "1080",
  ];
  const normal = parseArgs(args);
  assert.ok(normal !== "help");
  assert.equal(normal.supersample, undefined);
  const opt = parseArgs([...args, "--supersample", "2"]);
  assert.ok(opt !== "help");
  assert.deepEqual([opt.width, opt.height, opt.supersample], [1920, 1080, 2]);
  for (const command of ["render", "movie"]) {
    for (const scale of ["2", "4"]) {
      const opt = parseArgs([
        command,
        "a.shape",
        "-o",
        command === "movie" ? "a.mp4" : "a.png",
        "--width",
        "1024",
        "--height",
        "1024",
        "--supersample",
        scale,
      ]);
      assert.ok(opt !== "help");
      assert.deepEqual(
        [opt.width, opt.height, opt.supersample],
        [1024, 1024, Number(scale)],
      );
    }
  }
  assert.throws(() => parseArgs([...args, "--supersample", "4"]), /budget/);
  assert.throws(
    () =>
      parseArgs([
        "movie",
        "a.shape",
        "-o",
        "a.mp4",
        "--width",
        "4096",
        "--height",
        "128",
        "--supersample",
        "4",
      ]),
    /8192/,
  );
  for (const extra of [["3"], ["2", "--pass", "depth"]])
    assert.throws(
      () => parseArgs([...args, "--supersample", ...extra]),
      /supersample/,
    );
  assert.throws(
    () =>
      parseArgs([
        "render",
        "a.shape",
        "-o",
        "a.png",
        "--width",
        "4096",
        "--height",
        "4096",
        "--supersample",
        "2",
      ]),
    /budget/,
  );
});

it("selects WebGPU for render, movie and benchmark", () => {
  const render = ["render", "a.shape", "-o", "a.png"];
  for (const command of [
    "render a.shape -o a.png --backend webgpu --time 2 --supersample 2 --fonts path --terrain a.zip --texture a.png=a.png --geometry a.bin=a.bin",
    "render a.shape -o frames --backend=webgpu --times 0,1",
    "movie a.shape -o a.mp4 --backend webgpu --fps 30",
    "benchmark a.shape --backend webgpu --profile --json",
  ]) {
    const opt = parseArgs(command.split(" "));
    assert.ok(opt !== "help");
    assert.equal(opt.backend, "webgpu");
  }
  for (const option of [
    "pass depth",
    "depth-range 1,2",
    "impostors scene.imp",
  ]) {
    assert.throws(
      () =>
        parseArgs([
          ...render,
          "--backend",
          "webgpu",
          ...("--" + option).split(" "),
        ]),
      /--backend webgpu does not support/,
    );
  }
  assert.doesNotThrow(() =>
    parseArgs([...render, "--backend", "webgl", "--pass", "depth"]),
  );
  assert.throws(
    () => parseArgs([...render, "--backend", "auto"]),
    /--backend takes/,
  );
  const inspection = parseArgs(["inspect", "a.shape", "--backend", "webgpu"]);
  assert.ok(inspection !== "help");
  assert.equal(inspection.backend, "webgpu");
});

it("limits path tracing to bounded WebGPU stills", () => {
  const args = [
    "render",
    "test.shape",
    "-o",
    "shot.png",
    "--backend",
    "webgpu",
    "--trace",
  ];
  const parsed = parseArgs([...args, "128", "--time", "1"]);
  assert.ok(parsed !== "help");
  assert.equal(parsed.trace, 128);
  for (const tail of [
    ["0"],
    ["1.1"],
    ["513"],
    ["1", "--evidence"],
    ["2", "--times", "0,1"],
    ["8", "--supersample", "2"],
    ["4", "--vertex-cache", "a.json"],
  ])
    assert.throws(() => parseArgs([...args, ...tail]), /trace/);
  assert.throws(
    () => parseArgs(["render", "a.shape", "--trace", "4", "-o", "shot.png"]),
    /webgpu/,
  );
});
