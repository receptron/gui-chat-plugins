// The `mulmo3d` command line, read: which command, which file, and its
// options, each checked before anything is built or written.

import { PASSES, type Pass } from "./passData";

/** A command line that cannot be run as written: exit code 2. */
export class UsageError extends Error {
  override name = "UsageError";
}

/** What went wrong in running a command, said as it is: exit code 1. */
export class CliError extends Error {
  override name = "CliError";
}

export const COMMANDS = [
  "check",
  "render",
  "movie",
  "audio",
  "inspect",
  "benchmark",
] as const;
export type Command = (typeof COMMANDS)[number];

/** Commands that are not about one `.shape` file: each word, and the module
 *  (./doctor, ./docs) that reads the rest of its line itself. */
export const GROUPS = {
  doctor: "doctor",
  setup: "doctor",
  docs: "docs",
  examples: "docs",
} as const;
export type GroupCommand = keyof typeof GROUPS;

export const isGroupCommand = (
  word: string | undefined,
): word is GroupCommand => word !== undefined && Object.hasOwn(GROUPS, word);

export interface CliOptions {
  command: Command;
  /** The `.shape` file, as written. */
  file: string;
  json: boolean;
  /** Ask nothing of the network: an imported part comes from the cache. */
  offline: boolean;
  out?: string;
  time?: number;
  times?: number[];
  fps: number;
  start: number;
  end?: number;
  width: number;
  height: number;
  /** A directory of font pages (`fontDirectoryLoader`). */
  fonts?: string;
  /** A local terrain ZIP, for a script's own `terrain` block. */
  terrain?: string;
  /** render: what to draw each frame as, in place of the picture. */
  pass?: Pass;
  /** render --pass depth: the depths its greys are spread between. */
  depthRange?: [near: number, far: number];
}

export const HELP = `mulmo3d — check, draw and hear a Mulmo3DScript (.shape) file

Usage:
  mulmo3d check scene.shape [--json]
  mulmo3d render scene.shape --time 1 -o frame.png
  mulmo3d render scene.shape --times 0,1,2 -o frames
  mulmo3d render scene.shape --pass depth --time 1 -o depth.png
  mulmo3d inspect scene.shape [--time 1] [--json]
  mulmo3d movie scene.shape [--fps 24] [--start 0] [--end 2] -o movie.mp4
  mulmo3d audio scene.shape [--start 0] [--end 2] -o audio.wav
  mulmo3d benchmark scene.shape [--times 0,1,2] [--width 1280] [--height 720] [--json]
  mulmo3d search "ocean waves" [--kind shape|shader] [--category nature] [--json]
  mulmo3d fetch "author/slug@1.0" [--json] [--offline]
  mulmo3d doctor [--json] [--fonts dir]
  mulmo3d setup [--install]
  mulmo3d docs [topic]
  mulmo3d examples [topic]

Commands:
  check   Build the script and report it: errors with their line, counts,
          a memory estimate, the duration and the motion warnings.
  render  Draw one frame as a PNG (--time), or several into a directory
          (--times, as frame-0001.png …).
  movie   Draw every frame from --start to --end (the motion's length by
          default) and encode an MP4, with the model's sound. An export:
          only when a video file is explicitly asked for.
  audio   Render the model's sound (its jingle and recorded lines) as a WAV.
  inspect Say what is seen of each named object in the frame at --time: its
          id, the pixels it is the nearest surface in, their box, and its
          colour in the object-id pass. Objects not seen are listed too.
  benchmark
          Time the script: its build in Node, the browser's startup, the first
          frame and each frame after it (at --times), with memory, counts and
          what takes longest. Writes nothing.
  search  List published parts (shapes and shaders) that match a query, each
          with its exact version, from share.mulmocast.com.
  fetch   Get one part by its exact version and keep it in the local cache:
          its licence, its options and the import line that uses it.
  doctor  Say what this machine has of what the commands need: Node,
          puppeteer and its Chromium, WebGL 2, ffmpeg, and the font pages of
          --fonts.
  setup   Say how to install what is missing, and change nothing. With
          --install, put Puppeteer 25 and Chrome Headless Shell in a directory
          of their own: MULMO3D_HOME, or ~/.mulmo3d. FFmpeg is not installed:
          that is done by hand.
  docs    Show the documentation, or one topic of it.
  examples
          Show example scripts, or those of one topic.

Options:
  -o, --output <path>  Where to write. An existing file is never overwritten.
  --width <pixels>     Frame width (default 1280).
  --height <pixels>    Frame height (default 720).
  --fonts <dir>        A local directory of font pages, for text { font "…" }.
  --terrain <file.zip> A local terrain ZIP (height.f32, surface.u8 and
                       terrain.json), for the script's own terrain { … }: at
                       most 12 MB. Not with an imported terrain part, which
                       brings its own.
  --pass <name>        render: draw each frame as one of
                         depth      16-bit grey, nearer the brighter, spread
                                    between the frame's nearest and farthest
                                    (printed beside the file); 0 is nothing
                         normals    camera-space normals, as n / 2 + 0.5
                         object-id  each named object in its own colour
                         shadows    white in the light, black in shadow
                         lighting   the frame with every lit surface white
  --depth-range <near>,<far>
                       render --pass depth: the depths the greys are spread
                       between, so the frames of --times share one scale.
  --json               check, inspect, benchmark, doctor, search, fetch:
                       answer as JSON.
  --offline            Ask nothing of the network: an imported part must be
                       in the cache already (mulmo3d fetch), and search fails.
  -h, --help           Show this help.

A script's import "author/slug@1.0" as Alias lines are resolved before any
command reads it: each part is fetched once from share.mulmocast.com and kept
in MULMO3D_CACHE_DIR, or this user's cache directory. A terrain part's survey
(a ZIP) is fetched and kept with it. A script with no import asks nothing of
the network, and --offline never does.

check and audio need nothing but Node 22 or later. render, inspect, movie and
benchmark's frames need Puppeteer 25 and a browser: mulmo3d setup --install
installs both (see setup above). movie also needs ffmpeg on the PATH,
installed by hand. A video file is an export: run movie only when one is
explicitly asked for, and look at a scene with render.

An agent starts with mulmo3d docs and mulmo3d examples, for the language and
the commands, and with mulmo3d doctor, then setup --install where a browser
is missing.
`;

/** Which options take a value, and which commands take each. */
const VALUED: Record<string, readonly Command[]> = {
  output: ["render", "movie", "audio"],
  time: ["render", "inspect"],
  times: ["render", "benchmark"],
  fps: ["movie"],
  start: ["movie", "audio"],
  end: ["movie", "audio"],
  width: ["render", "movie", "inspect", "benchmark"],
  height: ["render", "movie", "inspect", "benchmark"],
  fonts: COMMANDS,
  terrain: COMMANDS,
  pass: ["render"],
  "depth-range": ["render"],
};
const FLAGS: Record<string, readonly Command[]> = {
  json: ["check", "inspect", "benchmark"],
  offline: COMMANDS,
};

/** The longest motion the engine plays, in seconds. */
const MOST_SECONDS = 300;
export const MOST_TIMES = 64;
export const MOST_FRAMES = MOST_SECONDS * 60;
const LEAST_SIDE = 16;
const MOST_SIDE = 4096;

function numberOf(name: string, text: string): number {
  const value = text.trim() === "" ? NaN : Number(text);
  if (!Number.isFinite(value))
    throw new UsageError(`--${name} takes a number, not "${text}"`);
  return value;
}

function secondsOf(name: string, text: string): number {
  const value = numberOf(name, text);
  if (value < 0 || value > MOST_SECONDS)
    throw new UsageError(`--${name} is from 0 to ${MOST_SECONDS} seconds`);
  return value;
}

function sideOf(name: string, text: string): number {
  const value = numberOf(name, text);
  if (!Number.isInteger(value) || value < LEAST_SIDE || value > MOST_SIDE)
    throw new UsageError(
      `--${name} is a whole number of pixels from ${LEAST_SIDE} to ${MOST_SIDE}`,
    );
  return value;
}

const isCommand = (word: string | undefined): word is Command =>
  (COMMANDS as readonly string[]).includes(word ?? "");

/** The command line as options, or "help" where help was asked for. Throws
 *  a `UsageError` for anything it cannot take as written. */
export function parseArgs(argv: readonly string[]): CliOptions | "help" {
  if (argv.includes("--help") || argv.includes("-h") || argv[0] === "help")
    return "help";
  const [command, ...rest] = argv;
  if (command === undefined) throw new UsageError("no command given");
  if (!isCommand(command))
    throw new UsageError(
      `unknown command "${command}" (one of ${COMMANDS.join(", ")})`,
    );
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const files: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i] as string;
    if (word === "-o" || word.startsWith("--")) {
      const [name = "", inline] =
        word === "-o" ? ["output"] : word.slice(2).split(/=(.*)/s, 2);
      const takes = VALUED[name] ?? FLAGS[name];
      if (!takes) throw new UsageError(`unknown option ${word}`);
      if (!takes.includes(command))
        throw new UsageError(`${command} takes no --${name}`);
      if (values.has(name) || flags.has(name))
        throw new UsageError(`--${name} is given twice`);
      if (name in FLAGS) {
        if (inline !== undefined)
          throw new UsageError(`--${name} takes no value`);
        flags.add(name);
        continue;
      }
      const value = inline ?? rest[++i];
      if (value === undefined || value === "")
        throw new UsageError(`--${name} needs a value`);
      values.set(name, value);
      continue;
    }
    if (word.startsWith("-") && word !== "-")
      throw new UsageError(`unknown option ${word}`);
    files.push(word);
  }
  const [file, extra] = files;
  if (file === undefined || file === "-")
    throw new UsageError(`${command} needs a .shape file`);
  if (extra !== undefined)
    throw new UsageError(`${command} takes one file, not "${extra}" too`);

  const text = (name: string): string | undefined => values.get(name);
  const out = text("output");
  if (VALUED.output?.includes(command) && out === undefined)
    throw new UsageError(`${command} needs -o <path>`);

  const options: CliOptions = {
    command,
    file,
    json: flags.has("json"),
    offline: flags.has("offline"),
    fps: 24,
    start: 0,
    width: 1280,
    height: 720,
    ...(out === undefined ? {} : { out }),
  };
  const fonts = text("fonts");
  if (fonts !== undefined) options.fonts = fonts;
  const terrain = text("terrain");
  if (terrain !== undefined) options.terrain = terrain;
  const width = text("width");
  if (width !== undefined) options.width = sideOf("width", width);
  const height = text("height");
  if (height !== undefined) options.height = sideOf("height", height);
  const start = text("start");
  if (start !== undefined) options.start = secondsOf("start", start);
  const end = text("end");
  if (end !== undefined) {
    options.end = secondsOf("end", end);
    if (options.end <= options.start)
      throw new UsageError("--end must be after --start");
  }
  const fps = text("fps");
  if (fps !== undefined) {
    options.fps = numberOf("fps", fps);
    if (options.fps < 1 || options.fps > 60)
      throw new UsageError("--fps is from 1 to 60");
  }

  const timesOf = (given: string): number[] => {
    const times = given.split(",").map((one) => secondsOf("times", one));
    if (times.length > MOST_TIMES)
      throw new UsageError(`--times takes at most ${MOST_TIMES} times`);
    return times;
  };
  if (command === "benchmark") {
    const times = text("times");
    if (times !== undefined) options.times = timesOf(times);
  }
  if (command === "render") {
    const time = text("time");
    const times = text("times");
    if (time !== undefined && times !== undefined)
      throw new UsageError("give --time or --times, not both");
    if (times === undefined) {
      options.time = time === undefined ? 0 : secondsOf("time", time);
      if (!/\.png$/i.test(out ?? ""))
        throw new UsageError("render --time writes a .png file: -o frame.png");
    } else {
      options.times = timesOf(times);
    }
  }
  if (command === "render") {
    const pass = text("pass");
    if (pass !== undefined) {
      if (!(PASSES as readonly string[]).includes(pass))
        throw new UsageError(
          `unknown --pass "${pass}" (one of ${PASSES.join(", ")})`,
        );
      options.pass = pass as Pass;
    }
    const range = text("depth-range");
    if (range !== undefined) {
      if (options.pass !== "depth")
        throw new UsageError("--depth-range goes with --pass depth");
      const [near, far, extra] = range
        .split(",")
        .map((one) => numberOf("depth-range", one));
      if (
        near === undefined ||
        far === undefined ||
        extra !== undefined ||
        near < 0 ||
        far <= near
      )
        throw new UsageError(
          "--depth-range is two depths, the nearer first: --depth-range 2,10",
        );
      options.depthRange = [near, far];
    }
  }
  if (command === "inspect") {
    const time = text("time");
    options.time = time === undefined ? 0 : secondsOf("time", time);
  }
  if (command === "movie") {
    if (!/\.mp4$/i.test(out ?? ""))
      throw new UsageError("movie writes a .mp4 file: -o movie.mp4");
    if (options.width % 2 !== 0 || options.height % 2 !== 0)
      throw new UsageError("movie needs an even --width and --height");
  }
  if (command === "audio" && !/\.wav$/i.test(out ?? ""))
    throw new UsageError("audio writes a .wav file: -o audio.wav");
  return options;
}
