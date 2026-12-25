// The `mulmo3d` command line, read: which command, which file, and its
// options, each checked before anything is built or written.

/** A command line that cannot be run as written: exit code 2. */
export class UsageError extends Error {
  override name = "UsageError";
}

/** What went wrong in running a command, said as it is: exit code 1. */
export class CliError extends Error {
  override name = "CliError";
}

export const COMMANDS = ["check", "render", "movie", "audio"] as const;
export type Command = (typeof COMMANDS)[number];

export interface CliOptions {
  command: Command;
  /** The `.shape` file, as written. */
  file: string;
  json: boolean;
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
}

export const HELP = `mulmo3d — check, draw and hear a Mulmo3DScript (.shape) file

Usage:
  mulmo3d check scene.shape [--json]
  mulmo3d render scene.shape --time 1 -o frame.png
  mulmo3d render scene.shape --times 0,1,2 -o frames
  mulmo3d movie scene.shape [--fps 24] [--start 0] [--end 2] -o movie.mp4
  mulmo3d audio scene.shape [--start 0] [--end 2] -o audio.wav

Commands:
  check   Build the script and report it: errors with their line, counts,
          a memory estimate, the duration and the motion warnings.
  render  Draw one frame as a PNG (--time), or several into a directory
          (--times, as frame-0001.png …).
  movie   Draw every frame from --start to --end (the motion's length by
          default) and encode an MP4, with the model's sound.
  audio   Render the model's sound (its jingle and recorded lines) as a WAV.

Options:
  -o, --output <path>  Where to write. An existing file is never overwritten.
  --width <pixels>     Frame width (default 1280).
  --height <pixels>    Frame height (default 720).
  --fonts <dir>        A local directory of font pages, for text { font "…" }.
  --json               check: answer as JSON.
  -h, --help           Show this help.

check and audio need nothing but Node 22 or later. render and movie need
puppeteer 25 and its Chromium (npm install puppeteer); movie also needs ffmpeg
on the PATH.
`;

/** Which options take a value, and which commands take each. */
const VALUED: Record<string, readonly Command[]> = {
  output: ["render", "movie", "audio"],
  time: ["render"],
  times: ["render"],
  fps: ["movie"],
  start: ["movie", "audio"],
  end: ["movie", "audio"],
  width: ["render", "movie"],
  height: ["render", "movie"],
  fonts: COMMANDS,
};
const FLAGS: Record<string, readonly Command[]> = { json: ["check"] };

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
  if (command !== "check" && out === undefined)
    throw new UsageError(`${command} needs -o <path>`);

  const options: CliOptions = {
    command,
    file,
    json: flags.has("json"),
    fps: 24,
    start: 0,
    width: 1280,
    height: 720,
    ...(out === undefined ? {} : { out }),
  };
  const fonts = text("fonts");
  if (fonts !== undefined) options.fonts = fonts;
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
      options.times = times.split(",").map((one) => secondsOf("times", one));
      if (options.times.length > MOST_TIMES)
        throw new UsageError(`--times takes at most ${MOST_TIMES} times`);
    }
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
