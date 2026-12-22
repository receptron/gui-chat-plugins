// What `render-movie.ts` decides and does outside the browser: what was asked
// on the command line, which frames a movie has, how the files it reads and
// writes are handled, and the ffmpeg that takes the frames. No puppeteer here,
// so the tests need no browser (and stand in for ffmpeg).
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  resolve,
} from "node:path";
import { parseArgs } from "node:util";
import type { FontFetch } from "../src/fonts";
import { MOVIE_FPS, movieSize } from "../src/view/movie";

/** The most a `.shape` file may hold: what the server takes of a script. */
export const MOST_SHAPE_BYTES = 200_000;
export const LEAST_FPS = 1;
export const MOST_FPS = 120;
export const LEAST_SIDE = 64;
export const MOST_WIDTH = 3840;
export const MOST_HEIGHT = 2160;
/** The latest time a movie may end at, in seconds. */
export const MOST_SECONDS = 3600;
/** The most frames one movie may have. */
export const MOST_MOVIE_FRAMES = 108_000;
export const DEFAULT_SIZE = { width: 1280, height: 720 } as const;
/** Behind a model whose script names no background. */
export const DEFAULT_GROUND = 0x14171c;

export const USAGE = `usage: render-movie <model.shape> [options]

  -o, --out <file.mp4>   where the movie goes (default: beside the model)
      --fps <n>          frames a second, a whole number from ${LEAST_FPS} to ${MOST_FPS} (default ${MOVIE_FPS})
      --size <WxH|Np>    the picture, e.g. 1920x1080 or 1080p (default ${DEFAULT_SIZE.width}x${DEFAULT_SIZE.height})
      --from <seconds>   the time of the first frame (default 0)
      --to <seconds>     where the movie ends (default: the end of the motion)
      --draft            a quick look: half the size each way and a fast encode
      --audio <file.wav> a WAV of the model's sound, from time 0
      --background <hex> behind a model with no background (default ${`#${DEFAULT_GROUND.toString(16).padStart(6, "0")}`})
      --fonts <dir>      the font outline pages (default: share-site's)
      --ffmpeg <path>    the ffmpeg to use (default: the one on PATH)
      --force            replace a movie that is already there
  -h, --help`;

/** What was asked wrong: said with the usage, and nothing is rendered. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export interface MovieOptions {
  input: string;
  out: string;
  fps: number;
  width: number;
  height: number;
  from: number;
  /** Undefined: the end of the model's motion. */
  to: number | undefined;
  draft: boolean;
  audio: string | undefined;
  ground: number;
  fonts: string | undefined;
  ffmpeg: string;
  force: boolean;
}

const even = (value: number): number => Math.max(2, Math.round(value / 2) * 2);

/** `1920x1080`, or `1080p` (16:9 at that height): whole, even sides. */
export function parseSize(text: string): { width: number; height: number } {
  const high = /^(\d{2,4})p$/.exec(text);
  const sides = /^(\d{2,4})x(\d{2,4})$/i.exec(text);
  const size = high
    ? movieSize(16, 9, Number(high[1]))
    : sides
      ? { width: Number(sides[1]), height: Number(sides[2]) }
      : undefined;
  if (!size)
    throw new UsageError(
      `--size is WxH or Np (1920x1080, 720p), not "${text}"`,
    );
  if (
    size.width < LEAST_SIDE ||
    size.height < LEAST_SIDE ||
    size.width > MOST_WIDTH ||
    size.height > MOST_HEIGHT
  )
    throw new UsageError(
      `--size is from ${LEAST_SIDE}x${LEAST_SIDE} to ${MOST_WIDTH}x${MOST_HEIGHT}`,
    );
  if (size.width % 2 || size.height % 2)
    throw new UsageError("--size has even sides: a video codec wants them");
  return size;
}

/** The size of a draft of a movie that size: half each way, even sides. */
export const draftSize = (size: {
  width: number;
  height: number;
}): { width: number; height: number } => ({
  width: even(size.width / 2),
  height: even(size.height / 2),
});

const seconds = (text: string, name: string): number => {
  const value = /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
  if (!Number.isFinite(value) || value > MOST_SECONDS)
    throw new UsageError(
      `--${name} is a time in seconds from 0 to ${MOST_SECONDS}, not "${text}"`,
    );
  return value;
};

/** What the command line asks for. Throws a `UsageError` for anything it
 *  does not understand; touches no file. */
export function parseMovieArgs(argv: readonly string[]): MovieOptions {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        out: { type: "string", short: "o" },
        fps: { type: "string" },
        size: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        draft: { type: "boolean" },
        audio: { type: "string" },
        background: { type: "string" },
        fonts: { type: "string" },
        ffmpeg: { type: "string" },
        force: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    throw new UsageError(
      error instanceof Error ? error.message : String(error),
    );
  }
  const { values, positionals } = parsed;
  if (values.help) throw new UsageError("");
  const [input, ...more] = positionals;
  if (!input || more.length)
    throw new UsageError("give one .shape file to render");
  if (extname(input).toLowerCase() !== ".shape")
    throw new UsageError(`the model is a .shape file, not "${input}"`);

  const fps = values.fps === undefined ? MOVIE_FPS : Number(values.fps);
  if (
    (values.fps !== undefined && !/^\d+$/.test(values.fps)) ||
    fps < LEAST_FPS ||
    fps > MOST_FPS
  )
    throw new UsageError(
      `--fps is a whole number from ${LEAST_FPS} to ${MOST_FPS}, not "${values.fps}"`,
    );

  const asked =
    values.size === undefined ? DEFAULT_SIZE : parseSize(values.size);
  const draft = values.draft ?? false;
  const size = draft ? draftSize(asked) : asked;

  const from = values.from === undefined ? 0 : seconds(values.from, "from");
  const to = values.to === undefined ? undefined : seconds(values.to, "to");
  if (to !== undefined && to <= from)
    throw new UsageError("--to is later than --from");

  let ground = DEFAULT_GROUND;
  if (values.background !== undefined) {
    const hex = /^#?([0-9a-f]{6})$/i.exec(values.background);
    if (!hex?.[1])
      throw new UsageError(
        `--background is a colour as #RRGGBB, not "${values.background}"`,
      );
    ground = Number.parseInt(hex[1], 16);
  }

  const out =
    values.out ??
    join(dirname(input), `${basename(input, extname(input))}.mp4`);
  if (extname(out).toLowerCase() !== ".mp4")
    throw new UsageError(`the movie is an .mp4 file, not "${out}"`);
  if (
    values.audio !== undefined &&
    extname(values.audio).toLowerCase() !== ".wav"
  )
    throw new UsageError(`--audio is a .wav file, not "${values.audio}"`);

  return {
    input,
    out,
    fps,
    width: size.width,
    height: size.height,
    from,
    to,
    draft,
    audio: values.audio,
    ground,
    fonts: values.fonts,
    ffmpeg: values.ffmpeg ?? "ffmpeg",
    force: values.force ?? false,
  };
}

export interface FramePlan {
  fps: number;
  from: number;
  to: number;
  /** How many frames the movie has: exactly. */
  count: number;
  /** Seconds the movie lasts: `count / fps`. */
  seconds: number;
}

/** The frames of a movie from `from` to `to`: one at `from` and one every
 *  1/fps after it, as long as its time is before `to`. So a movie of 2 s at
 *  30 a second has 60 frames, the last at 59/30: played again from its first,
 *  a loop does not show its seam twice. `to` is the end of the motion
 *  (`duration`) where none was asked. */
export function planFrames(
  wanted: { fps: number; from: number; to: number | undefined },
  duration: number,
): FramePlan {
  const { fps, from } = wanted;
  const to = wanted.to ?? duration;
  if (wanted.to === undefined && !(duration > 0))
    throw new UsageError(
      "the model stands still: say how long the movie is with --to",
    );
  if (!(to > from))
    throw new UsageError(
      `--from (${from} s) is before the end (${Number(to.toFixed(3))} s)`,
    );
  // (A span that is a whole number of frames, said in binary, may come out a
  // hair over it: 0.6 s to 1.1 s at 24 a second is 12 frames, not 13.)
  const count = Math.max(1, Math.ceil((to - from) * fps - 1e-6));
  if (count > MOST_MOVIE_FRAMES)
    throw new UsageError(
      `${count} frames is more than the ${MOST_MOVIE_FRAMES} one movie may have`,
    );
  return { fps, from, to, count, seconds: count / fps };
}

/** The time of frame `index` (from 0): each from the start, not from the
 *  frame before, so nothing adds up. */
export const frameTime = (plan: FramePlan, index: number): number =>
  plan.from + index / plan.fps;

const regular = (path: string, what: string): number => {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    throw new Error(`${what} is not there: ${path}`);
  }
  if (!stat.isFile()) throw new Error(`${what} is not a file: ${path}`);
  return stat.size;
};

/** The script of a `.shape` file: a file, of a script's size, in UTF-8. */
export function readShape(path: string): string {
  const size = regular(path, "the model");
  if (size > MOST_SHAPE_BYTES)
    throw new Error(
      `the model is ${size} bytes: a script is ${MOST_SHAPE_BYTES} at most`,
    );
  const bytes = readFileSync(path);
  if (bytes.length > MOST_SHAPE_BYTES)
    throw new Error(`the model is longer than ${MOST_SHAPE_BYTES} bytes`);
  let script: string;
  try {
    script = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`the model is not text in UTF-8: ${path}`);
  }
  if (!script.trim()) throw new Error(`the model is empty: ${path}`);
  return script;
}

/** Checks that `path` is a WAV by what it begins with (ffmpeg reads the
 *  rest), and returns it absolute. */
export function checkWav(path: string): string {
  const full = resolve(path);
  if (regular(full, "the sound") < 44)
    throw new Error(`the sound is not a WAV file: ${path}`);
  const head = Buffer.alloc(12);
  const file = openSync(full, "r");
  try {
    readSync(file, head, 0, 12, 0);
  } finally {
    closeSync(file);
  }
  const riff = head.toString("latin1", 0, 4);
  if (
    !["RIFF", "RF64"].includes(riff) ||
    head.toString("latin1", 8, 12) !== "WAVE"
  )
    throw new Error(`the sound is not a WAV file: ${path}`);
  return full;
}

const real = (path: string): string | undefined => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

export interface MovieTarget {
  /** Where the movie is to be, absolute. */
  out: string;
  /** Where it is written until it is whole: beside `out`, ours alone. */
  part: string;
  force: boolean;
}

/** Where a movie goes, checked before anything is rendered, and the file it
 *  is written to meanwhile: made here, new and empty, in the same directory
 *  (so the last step is a rename and not a copy). Refused: a directory that
 *  is not there, a movie already there without `force`, anything there that
 *  is not a plain file (a directory, a link to somewhere else), and one of
 *  the files being read. */
export function claimTarget(
  out: string,
  force: boolean,
  reading: readonly string[] = [],
): MovieTarget {
  const full = resolve(out);
  const folder = dirname(full);
  let within;
  try {
    within = statSync(folder);
  } catch {
    throw new Error(`there is no directory ${folder}`);
  }
  if (!within.isDirectory()) throw new Error(`${folder} is not a directory`);
  let there;
  try {
    there = lstatSync(full);
  } catch {
    there = undefined;
  }
  if (there) {
    if (!there.isFile())
      throw new Error(`${full} is there and is not a plain file: not replaced`);
    const same = real(full);
    if (reading.some((path) => real(path) === same))
      throw new Error(`${full} is a file being read: not replaced`);
    if (!force)
      throw new Error(`${full} is already there: --force replaces it`);
  }
  const part = join(
    folder,
    `.${basename(full)}.${randomBytes(6).toString("hex")}.part`,
  );
  // (New, or not at all: nothing of that name is followed or written over.)
  closeSync(openSync(part, "wx", 0o600));
  return { out: full, part, force };
}

/** Puts the finished file where the movie goes. Without `force` a movie that
 *  appeared there meanwhile is kept, and this throws. */
export function commitTarget(target: MovieTarget): void {
  chmodSync(target.part, 0o666 & ~process.umask());
  if (target.force) {
    renameSync(target.part, target.out);
    return;
  }
  try {
    // (A link is refused where the name is taken: a rename would replace it.)
    linkSync(target.part, target.out);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EEXIST")
      throw new Error(`${target.out} appeared meanwhile: --force replaces it`, {
        cause: error,
      });
    // A filesystem with no hard links: copied, still only to a new name.
    copyFileSync(target.part, target.out, constants.COPYFILE_EXCL);
  }
  rmSync(target.part, { force: true });
}

/** Takes away what was being written. Safe to call after a commit. */
export function dropTarget(target: MovieTarget): void {
  rmSync(target.part, { force: true });
}

/** Reads the font outline pages `loadFonts` asks for out of `folder`, by
 *  their file names alone: nothing is fetched. */
export const localFonts =
  (folder: string): FontFetch =>
  async (url) => {
    const name = new URL(url).pathname.split("/").pop() ?? "";
    if (!/^[a-z0-9]+-\d+-\d+\.bin$/.test(name))
      return new Response(null, { status: 404 });
    try {
      return new Response(await readFile(join(folder, name)));
    } catch {
      return new Response(null, { status: 404 });
    }
  };

export interface Encoding {
  plan: FramePlan;
  draft: boolean;
  /** A WAV, absolute, whose time 0 is the model's. */
  audio?: string;
  /** The file to write, absolute. */
  part: string;
}

/** The arguments of the ffmpeg that reads PNG frames on its input and writes
 *  the MP4: H.264 in yuv420p (BT.709), exactly `plan.count` frames, the sound
 *  cut to the same span and padded with silence to its end, and nothing of
 *  when or by what it was made, so the same frames give the same file. */
export function ffmpegArgs({ plan, draft, audio, part }: Encoding): string[] {
  for (const path of [part, ...(audio ? [audio] : [])])
    if (!isAbsolute(path)) throw new Error(`not an absolute path: ${path}`);
  const length = plan.seconds.toFixed(6);
  return [
    "-hide_banner",
    "-nostdin",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "image2pipe",
    "-framerate",
    String(plan.fps),
    "-c:v",
    "png",
    "-i",
    "pipe:0",
    ...(audio ? ["-i", audio] : []),
    "-map",
    "0:v:0",
    ...(audio ? ["-map", "1:a:0"] : ["-an"]),
    "-frames:v",
    String(plan.count),
    "-vf",
    "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    draft ? "ultrafast" : "medium",
    "-crf",
    draft ? "28" : "18",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-color_range",
    "tv",
    ...(audio
      ? [
          "-af",
          `atrim=start=${plan.from.toFixed(6)}:duration=${length},asetpts=PTS-STARTPTS,apad=whole_dur=${length}`,
          "-c:a",
          "aac",
          "-b:a",
          draft ? "96k" : "192k",
          "-ar",
          "48000",
        ]
      : []),
    "-map_metadata",
    "-1",
    "-fflags",
    "+bitexact",
    "-flags:v",
    "+bitexact",
    ...(audio ? ["-flags:a", "+bitexact"] : []),
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
    part,
  ];
}

type Spawn = (
  command: string,
  args: string[],
  options: { stdio: ["pipe", "ignore", "pipe"] },
) => ChildProcess;

export interface Encoder {
  /** Gives it the next frame, and waits where it is not ready for more. */
  write(png: Uint8Array): Promise<void>;
  /** No more frames: waits for the file to be whole. */
  finish(): Promise<void>;
  /** Stops it now. */
  kill(): void;
}

/** Starts an ffmpeg for `encoding`. Whatever it is doing, a failure of the
 *  process (not found, a bad frame, a full disk) rejects the write or the
 *  finish that is waiting, with what it printed. */
export function startEncoder(
  ffmpeg: string,
  encoding: Encoding,
  run: Spawn = spawn,
): Encoder {
  const child = run(ffmpeg, ffmpegArgs(encoding), {
    stdio: ["pipe", "ignore", "pipe"],
  });
  const input = child.stdin;
  if (!input) throw new Error("ffmpeg has no input");
  let printed = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    printed = (printed + chunk.toString("utf8")).slice(-4000);
  });
  let failure: Error | undefined;
  const ended = new Promise<void>((done) => {
    const fail = (error: Error): void => {
      failure ??= error;
      done();
    };
    child.once("error", (error: NodeJS.ErrnoException) =>
      fail(
        error.code === "ENOENT"
          ? new Error(
              `ffmpeg was not found (${ffmpeg}): install it, or name it with --ffmpeg`,
            )
          : new Error(`ffmpeg could not be run: ${error.message}`),
      ),
    );
    child.once("close", (code, signal) => {
      if (code === 0) done();
      else
        fail(
          new Error(
            `ffmpeg ended with ${signal ?? `code ${code}`}${printed.trim() ? `:\n${printed.trim()}` : ""}`,
          ),
        );
    });
  });
  // (A pipe closed under a write is told by the process's end, above.)
  input.on("error", () => {});
  let over = false;
  void ended.then(() => (over = true));
  return {
    async write(png) {
      if (failure) throw failure;
      if (over) throw new Error("ffmpeg ended before the last frame");
      if (input.write(png)) return;
      await Promise.race([
        new Promise<void>((ready) => input.once("drain", ready)),
        ended,
      ]);
      if (failure) throw failure;
      if (over) throw new Error("ffmpeg ended before the last frame");
    },
    async finish() {
      input.end();
      await ended;
      if (failure) throw failure;
    },
    kill() {
      child.kill("SIGKILL");
    },
  };
}

/** The ffprobe beside an ffmpeg: in its directory where one was named. */
export const ffprobeBeside = (ffmpeg: string): string => {
  if (!/[\\/]/.test(ffmpeg)) return "ffprobe";
  const name = basename(ffmpeg);
  return join(
    dirname(ffmpeg),
    /ffmpeg/i.test(name) ? name.replace(/ffmpeg/i, "ffprobe") : "ffprobe",
  );
};

export interface Probed {
  frames: number;
  width: number;
  height: number;
  rate: string;
}

/** What ffprobe's JSON says of a file's picture, counted frame by frame. */
export function readProbe(json: string): Probed {
  const stream = (
    JSON.parse(json) as {
      streams?: {
        nb_read_frames?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
      }[];
    }
  ).streams?.[0];
  const frames = Number(stream?.nb_read_frames);
  if (!stream || !Number.isInteger(frames))
    throw new Error("ffprobe found no picture in the movie");
  return {
    frames,
    width: stream.width ?? 0,
    height: stream.height ?? 0,
    rate: stream.r_frame_rate ?? "",
  };
}

export const probeArgs = (path: string): string[] => [
  "-v",
  "error",
  "-select_streams",
  "v:0",
  "-count_frames",
  "-show_entries",
  "stream=nb_read_frames,width,height,r_frame_rate",
  "-of",
  "json",
  path,
];

/** Throws unless the file is the movie that was planned: its frames counted,
 *  its size and its rate. */
export function checkProbe(
  probed: Probed,
  plan: FramePlan,
  size: { width: number; height: number },
): void {
  const wrong: string[] = [];
  if (probed.frames !== plan.count)
    wrong.push(`${probed.frames} frames, not ${plan.count}`);
  if (probed.width !== size.width || probed.height !== size.height)
    wrong.push(
      `${probed.width}x${probed.height}, not ${size.width}x${size.height}`,
    );
  if (probed.rate !== `${plan.fps}/1`)
    wrong.push(`${probed.rate} frames a second, not ${plan.fps}`);
  if (wrong.length)
    throw new Error(`the movie is not what was asked: ${wrong.join("; ")}`);
}
