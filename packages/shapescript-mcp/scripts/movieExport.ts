// What `render-movie.ts` decides and does outside the browser: what was asked
// on the command line, which frames a movie has, how the files it reads and
// writes are handled, and the ffmpeg that takes the frames. For a movie of
// several shots (a `.movie.json`), also which scenes each frame is made of,
// and the sound that goes under it. No puppeteer here, so the tests need no
// browser (and stand in for ffmpeg).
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
import {
  animationOf,
  astToThreeJS,
  compileMovie,
  findMovieShot,
  movieSourceTime,
  parseShapeScript,
  sampleMovieFrame,
  sampleMovieStoryboard,
  sceneInfoOf,
  type MovieSpec,
  type MovieTimeline,
} from "@gui-chat-plugin/shapescript";
import {
  encodeWav,
  renderMovieAudio,
} from "@gui-chat-plugin/shapescript/sound";
import type { FontFetch } from "../src/fonts";
import { MOVIE_FPS, movieSize } from "../src/view/movie";
import { DEFAULT_SAMPLES, DEFAULT_SHUTTER, MOST_SAMPLES } from "./movieBlur";
import type { MovieSheet, MovieShown } from "./movie-page";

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

/** Stills a shot has in a storyboard, unless told. */
export const DEFAULT_PANELS = 3;
export const MOST_PANELS = 240;

export const USAGE = `usage: render-movie <model.shape | edit.movie.json> [options]

  -o, --out <file.mp4>   where the movie goes (default: beside the input;
                         with --storyboard and no --out, only the sheet is made)
      --fps <n>          frames a second, a whole number from ${LEAST_FPS} to ${MOST_FPS} (default ${MOVIE_FPS};
                         a .movie.json has its own)
      --size <WxH|Np>    the picture, e.g. 1920x1080 or 1080p (default ${DEFAULT_SIZE.width}x${DEFAULT_SIZE.height})
      --from <seconds>   the time of the first frame (default 0)
      --to <seconds>     where the movie ends (default: the end of the motion)
      --draft            a quick look: half the size each way and a fast encode
      --shot <name>      only that shot of a .movie.json
      --storyboard <png> a sheet of stills, some of each shot
      --panels <n>       stills a shot has in the sheet (default ${DEFAULT_PANELS})
      --shutter <0..1>   motion blur: the part of a frame the shutter is open
                         (default 0, none; ${DEFAULT_SHUTTER} with only --samples)
      --samples <n>      pictures a blurred frame is the mean of, from 1 to ${MOST_SAMPLES}
                         (default 1, none; ${DEFAULT_SAMPLES} with only --shutter)
      --audio <file>     the sound, from time 0: a .wav, a .shape whose sound
                         is rendered, or a .cues.json of sounds and their
                         times (default: a single scene's own)
      --silent           no sound at all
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
  /** True where the input is a movie of shots (`.json`), not one `.shape`. */
  movie: boolean;
  /** Undefined: only a storyboard was asked for. */
  out: string | undefined;
  fps: number;
  /** False where `fps` is the default: a `.movie.json` then has its own. */
  fpsAsked: boolean;
  width: number;
  height: number;
  from: number;
  /** Undefined: the end of the model's motion. */
  to: number | undefined;
  draft: boolean;
  /** The part of a frame its pictures are spread over, 0 to 1: 0 for no
   *  motion blur. */
  shutter: number;
  /** The pictures a frame is the mean of: 1 for no motion blur. */
  samples: number;
  /** A `.wav`, a `.shape` whose sound is rendered, or a `.cues.json`. */
  audio: string | undefined;
  /** No sound, not even a single scene's own. */
  silent: boolean;
  /** The one shot of a movie to render, by name. */
  shot: string | undefined;
  /** Where a sheet of stills goes, a `.png`. */
  storyboard: string | undefined;
  /** Stills a shot has in it. */
  panels: number;
  ground: number;
  fonts: string | undefined;
  ffmpeg: string;
  force: boolean;
}

/** True for the name of a cue list (`film.cues.json`): `--audio` takes one. */
export const isCues = (path: string): boolean => /\.cues\.json$/i.test(path);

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
        shutter: { type: "string" },
        samples: { type: "string" },
        audio: { type: "string" },
        silent: { type: "boolean" },
        shot: { type: "string" },
        storyboard: { type: "string" },
        panels: { type: "string" },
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
    throw new UsageError("give one .shape or .movie.json file to render");
  const kind = extname(input).toLowerCase();
  if (kind !== ".shape" && kind !== ".json")
    throw new UsageError(
      `the input is a .shape file or a .movie.json, not "${input}"`,
    );
  const movie = kind === ".json";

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

  // (Motion blur is asked for: either option alone gives the other a value
  // that blurs, and neither is no blur at all.)
  const shutter =
    values.shutter === undefined
      ? values.samples === undefined
        ? 0
        : DEFAULT_SHUTTER
      : /^(\d+(\.\d+)?|\.\d+)$/.test(values.shutter)
        ? Number(values.shutter)
        : NaN;
  if (!(shutter >= 0 && shutter <= 1))
    throw new UsageError(
      `--shutter is the part of a frame the shutter is open, from 0 to 1, not "${values.shutter}"`,
    );
  const samples =
    values.samples === undefined
      ? values.shutter === undefined
        ? 1
        : DEFAULT_SAMPLES
      : /^\d+$/.test(values.samples)
        ? Number(values.samples)
        : NaN;
  if (!(samples >= 1 && samples <= MOST_SAMPLES))
    throw new UsageError(
      `--samples is a whole number from 1 to ${MOST_SAMPLES}, not "${values.samples}"`,
    );

  let ground = DEFAULT_GROUND;
  if (values.background !== undefined) {
    const hex = /^#?([0-9a-f]{6})$/i.exec(values.background);
    if (!hex?.[1])
      throw new UsageError(
        `--background is a colour as #RRGGBB, not "${values.background}"`,
      );
    ground = Number.parseInt(hex[1], 16);
  }

  const { storyboard } = values;
  if (storyboard !== undefined && extname(storyboard).toLowerCase() !== ".png")
    throw new UsageError(`--storyboard is a .png file, not "${storyboard}"`);
  const panels =
    values.panels === undefined ? DEFAULT_PANELS : Number(values.panels);
  if (
    (values.panels !== undefined && !/^\d+$/.test(values.panels)) ||
    panels < 1 ||
    panels > MOST_PANELS
  )
    throw new UsageError(
      `--panels is a whole number from 1 to ${MOST_PANELS}, not "${values.panels}"`,
    );
  if (values.shot !== undefined && !movie)
    throw new UsageError("--shot is for a .movie.json: a .shape is one shot");
  if (values.shot !== undefined && (values.from ?? values.to) !== undefined)
    throw new UsageError("--shot is a whole shot: not with --from or --to");

  // (With only a storyboard asked for, no movie is made.)
  const out =
    values.out ??
    (storyboard === undefined
      ? join(
          dirname(input),
          `${basename(input).replace(/(\.movie)?\.[^.]+$/i, "")}.mp4`,
        )
      : undefined);
  if (out !== undefined && extname(out).toLowerCase() !== ".mp4")
    throw new UsageError(`the movie is an .mp4 file, not "${out}"`);
  if (
    values.audio !== undefined &&
    ![".wav", ".shape"].includes(extname(values.audio).toLowerCase()) &&
    !isCues(values.audio)
  )
    throw new UsageError(
      `--audio is a .wav, a .shape or a .cues.json file, not "${values.audio}"`,
    );
  if (values.audio !== undefined && values.silent)
    throw new UsageError("--silent is no sound: not with --audio");

  return {
    input,
    movie,
    out,
    fps,
    fpsAsked: values.fps !== undefined,
    width: size.width,
    height: size.height,
    from,
    to,
    draft,
    shutter,
    samples,
    audio: values.audio,
    silent: values.silent ?? false,
    shot: values.shot,
    storyboard,
    panels,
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
export function readShape(path: string, what = "the model"): string {
  const size = regular(path, what);
  if (size > MOST_SHAPE_BYTES)
    throw new Error(
      `${what} is ${size} bytes: a script is ${MOST_SHAPE_BYTES} at most`,
    );
  const bytes = readFileSync(path);
  if (bytes.length > MOST_SHAPE_BYTES)
    throw new Error(`${what} is longer than ${MOST_SHAPE_BYTES} bytes`);
  let script: string;
  try {
    script = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${what} is not text in UTF-8: ${path}`);
  }
  if (!script.trim()) throw new Error(`${what} is empty: ${path}`);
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
  /** Where in the WAV the movie's first frame is, in seconds: `plan.from`
   *  unless given. */
  audioFrom?: number;
  /** The file to write, absolute. */
  part: string;
}

/** The arguments of the ffmpeg that reads PNG frames on its input and writes
 *  the MP4: H.264 in yuv420p (BT.709), exactly `plan.count` frames, the sound
 *  cut to the same span and padded with silence to its end, and nothing of
 *  when or by what it was made, so the same frames give the same file. */
export function ffmpegArgs({
  plan,
  draft,
  audio,
  audioFrom,
  part,
}: Encoding): string[] {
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
          `atrim=start=${(audioFrom ?? plan.from).toFixed(6)}:duration=${length},asetpts=PTS-STARTPTS,apad=whole_dur=${length}`,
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

export const soundProbeArgs = (path: string): string[] => [
  "-v",
  "error",
  "-select_streams",
  "a:0",
  "-show_entries",
  "stream=codec_name,duration",
  "-of",
  "json",
  path,
];

/** How far a movie's sound may end from its picture, in seconds: an AAC
 *  frame or two (1024 samples each) of the encoder's own rounding. */
export const SOUND_SLACK = 0.05;

/** Throws unless ffprobe's JSON says the file has a sound stream as long as
 *  the movie: none cut short, none running on. Returns its seconds. */
export function checkSound(json: string, plan: FramePlan): number {
  const stream = (JSON.parse(json) as { streams?: { duration?: string }[] })
    .streams?.[0];
  if (!stream) throw new Error("the movie has no sound, and one was asked");
  const length = Number(stream.duration);
  if (!Number.isFinite(length))
    throw new Error("ffprobe could not tell how long the movie's sound is");
  if (Math.abs(length - plan.seconds) > SOUND_SLACK)
    throw new Error(
      `the movie's sound is ${length.toFixed(3)} s, not the picture's ${plan.seconds.toFixed(3)} s`,
    );
  return length;
}

// ---- A movie of shots (`.movie.json`) -------------------------------------

/** The most a `.movie.json` may hold. */
export const MOST_MOVIE_BYTES = 2_000_000;
/** The most scenes one movie may have, and the most sources one cue list. */
export const MOST_SCENES = 64;
/** The most text all of a movie's scenes may be together, in bytes; and all
 *  of a cue list's sources. Each is held as a string, parsed and built. */
export const MOST_SOURCE_BYTES = 8_000_000;

/** Throws unless the `.shape` files at `paths` (absolute, one for each use)
 *  are few and small enough to load: no more than `MOST_SCENES`, and no more
 *  than `MOST_SOURCE_BYTES` together, by the sizes the files have now. None
 *  is opened: what is too much is refused before any of it is in memory. */
export function checkSources(
  paths: readonly { path: string; what: string }[],
  said: { many: string; all: string },
): void {
  if (paths.length > MOST_SCENES)
    throw new Error(
      `${paths.length} ${said.many} is more than the ${MOST_SCENES} ${said.all} may have`,
    );
  let bytes = 0;
  for (const { path, what } of paths) bytes += regular(path, what);
  if (bytes > MOST_SOURCE_BYTES)
    throw new Error(
      `the ${said.many} are ${bytes} bytes together: ${MOST_SOURCE_BYTES} at most for ${said.all}`,
    );
}

export interface MovieFile {
  /** What `compileMovie` takes. */
  spec: MovieSpec;
  /** Each scene's `.shape`, absolute, and its script, by scene name. */
  scenes: Map<string, { path: string; script: string }>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What a compiled `MovieTimeline` was compiled from, as far as it says: so
 *  that one saved as JSON is checked like any other movie, not trusted. */
function specOf(timeline: Record<string, unknown>): unknown {
  const list = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value) ? value.filter(isRecord) : [];
  return {
    ...(typeof timeline.name === "string" ? { name: timeline.name } : {}),
    fps: timeline.fps,
    scenes: list(timeline.scenes).map(({ name, source, duration }) => ({
      name,
      source,
      ...(typeof duration === "number" ? { duration } : {}),
    })),
    shots: list(timeline.shots).map((shot) => {
      const arrives = isRecord(shot.transitionIn)
        ? shot.transitionIn
        : undefined;
      return {
        name: shot.name,
        scene: shot.scene,
        in: shot.sourceIn,
        frames: shot.frames,
        speed: shot.speed,
        handles: shot.handles,
        ...(arrives
          ? {
              transition: {
                kind: arrives.kind,
                frames: arrives.frames,
                ease: arrives.ease,
                ...(arrives.direction === undefined
                  ? {}
                  : { direction: arrives.direction }),
                ...(arrives.kind === "luma"
                  ? { order: arrives.order, softness: arrives.softness }
                  : {}),
              },
            }
          : {}),
      };
    }),
  };
}

/** Reads a movie: a `MovieSpec` as an author writes it, or the
 *  `MovieTimeline` `compileMovie` made of one, and the script of each scene,
 *  whose `source` is a path from the movie's own directory. The spec is
 *  checked here (`compileMovie` throws what is wrong with it) before a scene
 *  is opened; it is compiled again once the scenes' lengths are known. */
export function readMovie(path: string): MovieFile {
  const size = regular(path, "the movie's edit");
  if (size > MOST_MOVIE_BYTES)
    throw new Error(
      `the movie's edit is ${size} bytes: ${MOST_MOVIE_BYTES} at most`,
    );
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(
      `the movie's edit is not JSON: ${path} (${error instanceof Error ? error.message : String(error)})`,
      { cause: error },
    );
  }
  if (!isRecord(json))
    throw new Error(`the movie's edit is not a movie: ${path}`);
  const compiled =
    Array.isArray(json.transitions) && typeof json.frames === "number";
  const spec = (compiled ? specOf(json) : json) as MovieSpec;
  compileMovie(spec);
  const sources = spec.scenes.map((scene) => ({
    name: scene.name,
    path: resolve(dirname(path), scene.source),
    what: `scene "${scene.name}"`,
  }));
  // (How many, and how much together, before any is in memory.)
  checkSources(sources, { many: "scenes", all: "one movie" });
  const scenes = new Map<string, { path: string; script: string }>();
  for (const { name, path: source, what } of sources)
    scenes.set(name, { path: source, script: readShape(source, what) });
  return { spec, scenes };
}

/** The frames of a movie's timeline that are rendered: all of it, one shot
 *  (`shot`, by name), or from `from` to `to` in seconds, each taken to the
 *  frame it falls in. `first` is the timeline frame of the plan's frame 0,
 *  and `from` its time: where the movie starts in a sound laid under the
 *  whole timeline. */
export function planMovie(
  timeline: MovieTimeline,
  wanted: {
    /** Given, it must be the movie's own. */
    fps?: number | undefined;
    from?: number;
    to?: number | undefined;
    shot?: string | undefined;
  } = {},
): FramePlan & { first: number } {
  const { fps } = timeline;
  if (wanted.fps !== undefined && wanted.fps !== fps)
    throw new UsageError(
      `the movie is ${fps} frames a second: --fps does not change it`,
    );
  let first = Math.floor((wanted.from ?? 0) * fps + 1e-6);
  let end =
    wanted.to === undefined
      ? timeline.frames
      : Math.min(timeline.frames, Math.ceil(wanted.to * fps - 1e-6));
  if (wanted.shot !== undefined) {
    const shot = findMovieShot(timeline, wanted.shot);
    if (!shot)
      throw new UsageError(
        `the movie has no shot "${wanted.shot}": it has ${timeline.shots.map((one) => one.name).join(", ")}`,
      );
    first = shot.start;
    end = shot.end;
  }
  if (!(end > first))
    throw new UsageError(
      `--from (${wanted.from ?? 0} s) is before the end (${Number(Math.min(wanted.to ?? Infinity, timeline.seconds).toFixed(3))} s)`,
    );
  const count = end - first;
  if (count > MOST_MOVIE_FRAMES)
    throw new UsageError(
      `${count} frames is more than the ${MOST_MOVIE_FRAMES} one movie may have`,
    );
  return {
    fps,
    from: first / fps,
    to: end / fps,
    count,
    seconds: count / fps,
    first,
  };
}

/** What the page draws for a frame of the timeline: each scene on screen at
 *  its own time, and how two of them share the picture. */
export function movieShown(timeline: MovieTimeline, frame: number): MovieShown {
  const { layers, transition } = sampleMovieFrame(timeline, frame);
  return {
    layers: layers.map(({ scene, sourceTime, weight }) => ({
      scene,
      time: sourceTime,
      weight,
    })),
    ...(transition
      ? {
          mix: {
            kind: transition.kind,
            black: transition.black,
            ...(transition.direction
              ? { direction: transition.direction }
              : {}),
            ...(transition.kind === "luma"
              ? { order: transition.order, softness: transition.softness }
              : {}),
          },
        }
      : {}),
  };
}

/** The pictures a frame of the timeline is the mean of, with motion blur:
 *  the frame itself, then the same shots stood later in their own sources,
 *  `offsets` of a frame on (`shutterOffsets`), each at its shot's own speed
 *  there. The shots and their shares are the frame's own throughout: a
 *  picture is never of the shot after a cut, and a transition's mix does not
 *  move inside a frame. Past a shot's last frame, where it has no source of
 *  its own to read, it goes on as fast as it was going. */
export function movieBlurShown(
  timeline: MovieTimeline,
  frame: number,
  offsets: readonly number[],
): MovieShown[] {
  const shown = movieShown(timeline, frame);
  const { layers } = sampleMovieFrame(timeline, frame);
  const later = (index: number, offset: number): number => {
    const layer = layers[index];
    const shot = layer && timeline.shots[layer.shot];
    if (!layer || !shot || !(offset > 0)) return layer?.sourceTime ?? 0;
    const at = layer.localFrame;
    if (at + offset <= shot.frames - 1 + shot.handles.tail)
      return movieSourceTime(timeline, shot, at + offset);
    if (at - offset >= -shot.handles.head)
      return (
        2 * layer.sourceTime - movieSourceTime(timeline, shot, at - offset)
      );
    return layer.sourceTime;
  };
  return offsets.map((offset) => ({
    ...shown,
    layers: shown.layers.map((layer, index) => ({
      ...layer,
      time: later(index, offset),
    })),
  }));
}

/** The pictures of frame `index` of one `.shape`'s movie, with motion blur:
 *  the model at the frame's time, then `offsets` of a frame later. */
export const shapeBlurShown = (
  plan: FramePlan,
  index: number,
  offsets: readonly number[],
): MovieShown[] =>
  offsets.map((offset) => ({
    layers: [{ scene: "", time: frameTime(plan, index + offset), weight: 1 }],
  }));

/** A frame's pictures, or the one of them where they are all the same
 *  (nothing moves in the frame: a still model, a freeze), which is then drawn
 *  once and not averaged. Pictures of which only some are the same are all
 *  kept: each is its share of the time the shutter is open. */
export function distinctShown(shown: readonly MovieShown[]): MovieShown[] {
  const [first, ...more] = shown;
  if (!first) return [];
  const key = JSON.stringify(first);
  return more.every((one) => JSON.stringify(one) === key)
    ? [first]
    : [...shown];
}

export interface BoardPanel {
  label: string;
  /** The timeline frame it shows. */
  frame: number;
}

/** The stills of a movie's storyboard: `perShot` of each shot, in order,
 *  those that are in the plan, named by shot and time. */
export function boardPanels(
  timeline: MovieTimeline,
  plan: { first: number; count: number },
  perShot: number,
): BoardPanel[] {
  return sampleMovieStoryboard(timeline, { perShot })
    .filter(
      (panel) =>
        panel.frame >= plan.first && panel.frame < plan.first + plan.count,
    )
    .map((panel) => ({
      label: `${panel.shot + 1} ${panel.name}  ${panel.time.toFixed(2)} s`,
      frame: panel.frame,
    }));
}

/** `count` of a plan's `frames` (no more than it has), spread evenly: the
 *  stills of a storyboard of one `.shape`. */
export const spreadFrames = (frames: number, count: number): number[] => {
  const stills = Math.min(count, frames);
  return Array.from({ length: stills }, (_, index) =>
    Math.floor(((index + 0.5) * frames) / stills),
  );
};

export const MOST_SHEET_WIDTH = 3840;
export const MOST_PANEL_WIDTH = 480;
export const MOST_SHEET_PANELS = 400;

/** How `count` stills of a picture `size` are laid on a sheet: near as many
 *  across as down, each no wider than the picture or `MOST_PANEL_WIDTH`. */
export function sheetLayout(
  count: number,
  size: { width: number; height: number },
): MovieSheet {
  if (count < 1)
    throw new Error(
      "the storyboard has no still in that part of the movie: its stills are outside the transitions, so ask for more --panels or a longer part",
    );
  if (count > MOST_SHEET_PANELS)
    throw new UsageError(
      `${count} stills is more than the ${MOST_SHEET_PANELS} a sheet holds: ask for fewer --panels, or one --shot`,
    );
  const columns = Math.ceil(Math.sqrt(count));
  const gap = 8;
  const width = Math.min(
    MOST_PANEL_WIDTH,
    size.width,
    Math.floor((MOST_SHEET_WIDTH - gap) / columns) - gap,
  );
  return {
    columns,
    rows: Math.ceil(count / columns),
    width,
    height: Math.round((width * size.height) / size.width),
    label: Math.max(14, Math.round(width / 18)),
    gap,
  };
}

/** A script's own sound, rendered here in Node as a WAV from its time 0: its
 *  `jingle` and impact sounds under its recorded lines, one playthrough of
 *  its motion long. Undefined for a script with no sound to render, or one
 *  that stands still (a jingle plays with a motion). `unheard` counts the
 *  lines only a page can speak. */
export async function soundOf(
  script: string,
): Promise<{ wav: Uint8Array; seconds: number; unheard: number } | undefined> {
  const model = astToThreeJS(parseShapeScript(script));
  const duration = animationOf(model)?.duration ?? 0;
  if (!(duration > 0)) return undefined;
  const sound = await renderMovieAudio(sceneInfoOf(model), { duration });
  if (!sound) return undefined;
  return {
    wav: encodeWav(sound),
    seconds: sound.seconds,
    unheard: sound.unheard.length,
  };
}

/** Where a movie's sound starts in its one scene's own, for a movie that is
 *  one shot played at real time: the shot's `in`. Undefined for a movie of
 *  several shots, or one whose speed is not 1 throughout: its sound is not a
 *  scene's, and `--audio` gives it one. */
export function ownSoundAt(timeline: MovieTimeline): number | undefined {
  const [shot, ...more] = timeline.shots;
  if (!shot || more.length) return undefined;
  return shot.speed.every((key) => key.speed === 1) ? shot.sourceIn : undefined;
}
