// Render a movie of `.shape` scenes (a `.movie.json`, see shapescript's
// docs/TIMELINE.md) in pieces, and keep the pieces: the timeline is cut where
// a shot or a transition starts or ends, each piece is rendered by
// scripts/render-movie.ts into a cache, and ffmpeg joins them in order. A
// piece is rendered again only when what it shows has changed.
//
//   node --import tsx scripts/render-batch.ts edit.movie.json -o edit.mp4
//
// MOVIE-BATCH.md says what the options are and what this does not do.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants, existsSync, realpathSync } from "node:fs";
import {
  copyFile,
  link,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  compileMovie,
  type MovieShot,
  type MovieSpec,
  type MovieTimeline,
  type MovieTransition,
} from "@gui-chat-plugin/shapescript";

/** Part of every key: raise it when a clip made before would no longer do. */
export const BATCH_FORMAT = 1;
export const MAX_JOBS = 4;
export const MAX_CHUNKS = 2000;
/** The most that is read of a `.movie.json`, and of one `.shape`. */
export const MAX_MOVIE_BYTES = 4 * 1024 * 1024;
export const MAX_SCENE_BYTES = 16 * 1024 * 1024;
export const MAX_SCENES = 1000;
/** A shot is at least one chunk, so more shots than chunks cannot be. */
export const MAX_SHOTS = MAX_CHUNKS;
const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export class UsageError extends Error {}

/** Frames `start` to `end - 1` of the movie: one shot alone, or the overlap
 *  of two. No two chunks share a frame, and together they are the movie. */
export interface Chunk {
  index: number;
  kind: "shot" | "transition";
  start: number;
  end: number;
  /** Indexes of the shots on screen: one, or the leaving then the arriving. */
  shots: number[];
}

/** Cut the timeline wherever a shot starts or ends. A transition's overlap
 *  starts with the arriving shot and ends with the leaving one, so those are
 *  its edges too. */
export function planChunks(timeline: MovieTimeline): Chunk[] {
  const edges = new Set([0, timeline.frames]);
  for (const shot of timeline.shots) edges.add(shot.start).add(shot.end);
  const cuts = [...edges].sort((a, b) => a - b);
  const chunks: Chunk[] = [];
  for (const [at, start] of cuts.entries()) {
    const end = cuts[at + 1];
    if (end === undefined) break;
    const shots = timeline.shots
      .filter((shot) => shot.start < end && shot.end > start)
      .map((shot) => shot.index);
    const kind = shots.length > 1 ? "transition" : "shot";
    chunks.push({ index: chunks.length, kind, start, end, shots });
  }
  return chunks;
}

const sha = (data: string | Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");

/** What a shot gives a chunk: its source's bytes and where in it the chunk's
 *  frames are. Nothing here says where the shot is in the movie, so a shot
 *  that only moves (one before it got longer) keeps its clips. */
function shotKey(shot: MovieShot, chunk: Chunk, bytes: string) {
  const { sourceIn, speed } = shot;
  const local = [chunk.start - shot.start, chunk.end - shot.start];
  return { bytes, sourceIn, speed, local };
}

// Everything of a transition that changes its pixels: a `luma` dissolve's
// order and softness too, or a clip of the other order would be reused.
const transitionKey = ({
  kind,
  frames,
  ease,
  direction,
  order,
  softness,
}: MovieTransition) => ({
  kind,
  frames,
  ease,
  direction: direction ?? null,
  order: order ?? null,
  softness: softness ?? null,
});

export interface KeyParts {
  /** The renderer's version: see `rendererVersion`. */
  renderer: string;
  size: string;
  /** sha256 of each scene's source, by scene name. Only its own keys are
   *  read, and `renderBatch` makes it with no prototype: a scene may be
   *  called `constructor` or `__proto__`. */
  sceneBytes: Readonly<Record<string, string>>;
}

export function chunkKey(
  timeline: MovieTimeline,
  chunk: Chunk,
  parts: KeyParts,
): string {
  const shots = chunk.shots.map((index) => {
    const shot = timeline.shots[index];
    const bytes =
      shot && Object.hasOwn(parts.sceneBytes, shot.scene)
        ? parts.sceneBytes[shot.scene]
        : undefined;
    if (!shot || typeof bytes !== "string") throw new Error(`no shot ${index}`);
    return shotKey(shot, chunk, bytes);
  });
  const arriving = timeline.shots[chunk.shots[1] ?? -1];
  const transition = arriving?.transitionIn
    ? transitionKey(arriving.transitionIn)
    : null;
  const { renderer, size } = parts;
  const key = [BATCH_FORMAT, renderer, size, timeline.fps, shots, transition];
  return sha(JSON.stringify(key)).slice(0, 40);
}

// ---------------------------------------------------------------------------
// The machine: what renders a clip and what joins them. Tests stand in for it.

export interface RenderJob {
  movie: string;
  /** Seconds: the first frame's time, and the time one past the last. */
  from: number;
  to: number;
  size: string;
  out: string;
}

export interface ConcatJob {
  clips: string[];
  /** How many frames each clip is, in the clips' order, and their rate. */
  frames: number[];
  fps: number;
  out: string;
  audio?: string;
  seconds: number;
  /** A file this may write beside the clips (ffmpeg's list of them). */
  list: string;
}

export interface BatchHost {
  render(job: RenderJob): Promise<void>;
  concat(job: ConcatJob): Promise<void>;
  /** Milliseconds, for the profile. */
  now(): number;
}

export const renderArgs = (job: RenderJob): string[] => [
  ...["--import", "tsx", "scripts/render-movie.ts", job.movie],
  ...["--from", String(job.from), "--to", String(job.to), "--silent"],
  ...["--size", job.size, "-o", job.out],
];

/** The video is copied, never encoded again; a master WAV is cut to the
 *  movie's length. */
export function concatArgs(job: ConcatJob): string[] {
  const audio = job.audio
    ? ["-i", job.audio, "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac"]
    : ["-map", "0:v:0"];
  return [
    ...["-hide_banner", "-loglevel", "error", "-y"],
    ...["-f", "concat", "-safe", "0", "-i", job.list],
    ...audio,
    ...["-c:v", "copy", "-t", job.seconds.toFixed(6)],
    ...["-movflags", "+faststart", job.out],
  ];
}

/** A path as one argument or one line: nothing in it may end a line (a
 *  second directive in ffmpeg's list) or a string (NUL). */
export function checkPath(path: string, what: string): string {
  if (/[\r\n\0]/.test(path))
    throw new UsageError(`${what} has a line break or a NUL in its path.`);
  return path;
}

const MICRO = 1_000_000;
const micros = (frame: number, fps: number) =>
  Math.round((frame * MICRO) / fps);
const asSeconds = (us: number) =>
  `${Math.floor(us / MICRO)}.${String(us % MICRO).padStart(6, "0")}`;

/** ffmpeg's list of the clips, each with how long it is. Without a
 *  `duration` ffmpeg places a clip by the length its file claims, which is
 *  rounded at a rate a second does not divide by (30, 60: not 24 or 25), and
 *  the rounding adds up over many clips. The durations here are the
 *  differences of the clips' rounded starts, so every clip starts within half
 *  a microsecond of its frame, however many came before. */
export function concatList(
  clips: readonly string[],
  frames: readonly number[],
  fps: number,
): string {
  if (clips.length !== frames.length)
    throw new Error("Every clip needs its number of frames.");
  if (!Number.isInteger(fps) || fps < 1)
    throw new Error("fps is a whole number.");
  const lines = ["ffconcat version 1.0"];
  let at = 0;
  for (const [index, clip] of clips.entries()) {
    const count = frames[index];
    if (count === undefined || !Number.isInteger(count) || count < 1)
      throw new Error(`Clip ${index} has no whole number of frames.`);
    checkPath(clip, `Clip ${index}`);
    const length = micros(at + count, fps) - micros(at, fps);
    lines.push(`file '${clip.replace(/'/g, "'\\''")}'`);
    lines.push(`duration ${asSeconds(length)}`);
    at += count;
  }
  return `${lines.join("\n")}\n`;
}

/** No shell: the command and each argument go to the program as they are. */
function run(command: string, args: string[], timeoutMs: number) {
  return new Promise<void>((done, fail) => {
    const child = spawn(command, args, {
      cwd: PACKAGE,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
      timeout: timeoutMs,
      killSignal: "SIGKILL",
    });
    let said = "";
    child.stderr.on("data", (text) => (said = (said + text).slice(-2000)));
    child.on("error", fail);
    child.on("close", (code, signal) =>
      code === 0
        ? done()
        : fail(
            new Error(
              `${command} ${signal ? `was stopped (${signal}, ${timeoutMs / 1000} s allowed)` : `exited with ${code}`}: ${said.trim()}`,
            ),
          ),
    );
  });
}

export const localHost = (timeoutMs: number): BatchHost => ({
  render: (job) => run(process.execPath, renderArgs(job), timeoutMs),
  concat: async (job) => {
    const list = concatList(job.clips, job.frames, job.fps);
    await writeFile(job.list, list, { flag: "wx" });
    await run("ffmpeg", concatArgs(job), timeoutMs).finally(() =>
      rm(job.list, { force: true }),
    );
  },
  now: () => Date.now(),
});

/** Read a file whole, and refuse one that is not a file or is over `max`
 *  bytes. What is opened is what is measured, and of one that grows
 *  meanwhile no more than `max` + 1 bytes are read. */
export async function readBounded(
  path: string,
  max: number,
  what: string,
): Promise<Buffer> {
  const handle = await open(path, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new UsageError(`${what} is not a file: ${path}`);
    const over = () =>
      new UsageError(`${what} is over ${max} bytes and was not read: ${path}`);
    if (info.size > max) throw over();
    const chunks: Buffer[] = [];
    let length = 0;
    while (length <= max) {
      const room = Math.min(max + 1 - length, 1024 * 1024);
      const buffer = Buffer.alloc(room);
      const { bytesRead } = await handle.read(buffer, 0, room, length);
      if (!bytesRead) break;
      chunks.push(buffer.subarray(0, bytesRead));
      length += bytesRead;
    }
    if (length > max) throw over();
    return Buffer.concat(chunks);
  } finally {
    await handle.close();
  }
}

/** The `.movie.json`, measured before it is read and looked at before it is
 *  compiled: an object with its scenes and shots in lists of a bounded
 *  length. `compileMovie` says everything else that is wrong with it. */
export async function readMovieSpec(movie: string): Promise<MovieSpec> {
  const text = await readBounded(movie, MAX_MOVIE_BYTES, "The movie");
  let spec: unknown;
  try {
    spec = JSON.parse(text.toString("utf8"));
  } catch (error) {
    throw new UsageError(
      `The movie is not JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (typeof spec !== "object" || spec === null || Array.isArray(spec))
    throw new UsageError("The movie is a JSON object.");
  const { scenes, shots } = spec as { scenes?: unknown; shots?: unknown };
  if (!Array.isArray(scenes) || scenes.length > MAX_SCENES)
    throw new UsageError(`scenes is a list of at most ${MAX_SCENES}.`);
  if (!Array.isArray(shots) || shots.length > MAX_SHOTS)
    throw new UsageError(`shots is a list of at most ${MAX_SHOTS}.`);
  return spec as MovieSpec;
}

/** What renders a clip: the command, the page it opens, what draws a frame
 *  there and what encodes it, and the built pages they run. One that is not
 *  there counts as absent, so it appearing is a change too. */
export const RENDERER_FILES: readonly string[] = [
  "scripts/render-movie.ts",
  "scripts/movieExport.ts",
  "scripts/movie-page.ts",
  "scripts/movieBlur.ts",
  "scripts/stage.ts",
  "src/view/movieExport.ts",
  "src/view/movie-page.ts",
  "src/view/movieBlur.ts",
  "src/view/stage.ts",
  "dist/index.js",
  "dist/view.html",
  "dist/animation.html",
  "dist/movie.html",
];
/** Folders whose built `.js`, `.cjs` and `.html` are all part of it: the
 *  engine's chunks have hashed names, so they are found, not listed. */
export const RENDERER_DIST: readonly string[] = ["../shapescript/dist"];
const MAX_RENDERER_BYTES = 256 * 1024 * 1024;

const coded = (error: unknown, ...codes: string[]) =>
  codes.includes(String((error as { code?: unknown } | null)?.code));

async function builtFiles(root: string, folder: string): Promise<string[]> {
  const entries = await readdir(join(root, folder), {
    withFileTypes: true,
  }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && /\.(c?js|html)$/.test(entry.name))
    .map((entry) => `${folder}/${entry.name}`)
    .sort();
}

/** The versions of this package and the engine, and a hash of every file of
 *  `RENDERER_FILES` and `RENDERER_DIST`, each under its path: a clip made by
 *  other ones is not used. */
export async function rendererVersion(root: string = PACKAGE): Promise<string> {
  const version = async (path: string) => {
    const text = await readBounded(join(root, path), 1024 * 1024, path);
    return String(JSON.parse(text.toString("utf8")).version);
  };
  const built = await Promise.all(
    RENDERER_DIST.map((folder) => builtFiles(root, folder)),
  );
  const hash = createHash("sha256");
  for (const path of [...RENDERER_FILES, ...built.flat()]) {
    const bytes = await readBounded(
      join(root, path),
      MAX_RENDERER_BYTES,
      path,
    ).catch((error: unknown) => {
      if (coded(error, "ENOENT", "ENOTDIR")) return undefined;
      throw error;
    });
    hash.update(`${path}\0${bytes ? sha(bytes) : "absent"}\n`);
  }
  return [
    await version("package.json"),
    await version("../shapescript/package.json"),
    hash.digest("hex").slice(0, 16),
  ].join("+");
}

// ---------------------------------------------------------------------------

export interface BatchOptions {
  movie: string;
  out: string;
  cache: string;
  size: string;
  jobs: number;
  audio?: string;
  renderer: string;
  /** Replace a movie that is already at `out`. Without it one is refused. */
  force?: boolean;
}

export interface ChunkProfile extends Chunk {
  shotNames: string[];
  key: string;
  /** Found in the cache: nothing was rendered. */
  cached: boolean;
  /** Rendering time. 0 when cached, or when an equal chunk rendered it. */
  ms: number;
  msPerFrame: number;
}

export interface BatchReport {
  out: string;
  frames: number;
  seconds: number;
  jobs: number;
  rendered: number;
  cached: number;
  renderMs: number;
  concatMs: number;
  totalMs: number;
  chunks: ChunkProfile[];
}

/** Do `work` for every item, `limit` at a time. After a failure nothing new
 *  starts; what is running finishes, and the first failure is thrown. */
async function pool<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  const failures: unknown[] = [];
  let next = 0;
  const worker = async () => {
    while (!failures.length && next < items.length) {
      const item = items[next++] as T;
      await work(item).catch((error: unknown) => failures.push(error));
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  if (failures.length) throw failures[0];
}

const refuseExisting = (out: string) =>
  new UsageError(
    `${out} is already there. Give --force to replace it, or another --output.`,
  );

/** Put the finished movie at `out`, whole or not at all. Without `force` a
 *  hard link does it: it fails when a file is there, however lately it came.
 *  Where links cannot be made the copy is exclusive too, and one that fails
 *  takes away what it wrote. */
async function publish(whole: string, out: string, force: boolean) {
  if (force) return rename(whole, out);
  try {
    await link(whole, out);
  } catch (error) {
    if (coded(error, "EEXIST")) throw refuseExisting(out);
    if (!coded(error, "EPERM", "ENOSYS", "ENOTSUP", "EOPNOTSUPP")) throw error;
    try {
      await copyFile(whole, out, constants.COPYFILE_EXCL);
    } catch (copyError) {
      if (coded(copyError, "EEXIST")) throw refuseExisting(out);
      await rm(out, { force: true });
      throw copyError;
    }
  }
}

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};

export async function renderBatch(
  options: BatchOptions,
  host: BatchHost,
): Promise<BatchReport> {
  const began = host.now();
  const { movie, cache, size, jobs, out } = options;
  const force = options.force === true;
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > MAX_JOBS)
    throw new UsageError(`--jobs is a whole number from 1 to ${MAX_JOBS}`);
  checkPath(movie, "The movie");
  checkPath(out, "--output");
  checkPath(cache, "--cache");
  if (options.audio) checkPath(options.audio, "--audio");
  // Before anything is rendered: minutes of it should not end in a refusal.
  if (!force && existsSync(out)) throw refuseExisting(out);

  const timeline = compileMovie(await readMovieSpec(movie));
  const chunks = planChunks(timeline);
  if (chunks.length > MAX_CHUNKS)
    throw new UsageError(`The movie has more than ${MAX_CHUNKS} chunks.`);

  const inputs = [movie, ...(options.audio ? [options.audio] : [])];
  const sceneBytes: Record<string, string> = Object.create(null);
  for (const scene of timeline.scenes) {
    const what = `Scene "${scene.name}"`;
    const source = checkPath(resolve(dirname(movie), scene.source), what);
    inputs.push(source);
    sceneBytes[scene.name] = sha(
      await readBounded(source, MAX_SCENE_BYTES, what),
    );
  }
  // With --force: never over what the movie is made from.
  if (inputs.some((input) => real(input) === real(out)))
    throw new UsageError(`--output is one of the movie's own files: ${out}`);
  const parts = { renderer: options.renderer, size, sceneBytes };

  await mkdir(cache, { recursive: true });
  const clip = (key: string) => join(cache, `${key}.mp4`);
  const profiles = chunks.map((chunk): ChunkProfile => {
    const key = chunkKey(timeline, chunk, parts);
    const shotNames = chunk.shots.map((at) => timeline.shots[at]?.name ?? "");
    const cached = existsSync(clip(key));
    return { ...chunk, shotNames, key, cached, ms: 0, msPerFrame: 0 };
  });
  // Two chunks of one key (a shot used twice) are one clip, rendered once.
  const missing = [
    ...new Map(
      profiles.filter((p) => !p.cached).map((p) => [p.key, p]),
    ).values(),
  ];
  const tag = `${process.pid}-${began}-${randomBytes(4).toString("hex")}`;
  await pool(missing, jobs, async (profile) => {
    const started = host.now();
    const partial = join(cache, `${profile.key}.partial-${tag}.mp4`);
    try {
      await host.render({
        movie,
        from: profile.start / timeline.fps,
        to: profile.end / timeline.fps,
        size,
        out: partial,
      });
      const made = await stat(partial).catch(() => undefined);
      if (!made?.isFile() || !made.size)
        throw new Error(
          `Chunk ${profile.index} rendered no clip (${partial}).`,
        );
      // A clip of this key from another run is the same clip.
      await rename(partial, clip(profile.key));
    } finally {
      await rm(partial, { force: true });
    }
    profile.ms = host.now() - started;
    profile.msPerFrame = profile.ms / (profile.end - profile.start);
  });

  const concatBegan = host.now();
  // Joined beside the movie, so that publishing it is a link or a rename on
  // one file system, never a copy somebody could see half of.
  const folder = dirname(out);
  const hadFolder = existsSync(folder);
  await mkdir(folder, { recursive: true });
  const whole = join(folder, `.${basename(out, ".mp4")}.partial-${tag}.mp4`);
  const list = join(cache, `concat-${tag}.txt`);
  try {
    await host.concat({
      clips: profiles.map((profile) => clip(profile.key)),
      frames: profiles.map((profile) => profile.end - profile.start),
      fps: timeline.fps,
      out: whole,
      ...(options.audio ? { audio: options.audio } : {}),
      seconds: timeline.seconds,
      list,
    });
    const made = await stat(whole).catch(() => undefined);
    if (!made?.isFile() || !made.size)
      throw new Error(`The join wrote no movie (${whole}).`);
    await publish(whole, out, force);
  } finally {
    await rm(whole, { force: true });
    await rm(list, { force: true });
    // A folder made for a movie that never came: gone if it is still empty.
    if (!hadFolder && !existsSync(out)) await rmdir(folder).catch(() => {});
  }
  const ended = host.now();
  return {
    out,
    frames: timeline.frames,
    seconds: timeline.seconds,
    jobs,
    rendered: missing.length,
    cached: profiles.filter((profile) => profile.cached).length,
    renderMs: concatBegan - began,
    concatMs: ended - concatBegan,
    totalMs: ended - began,
    chunks: profiles,
  };
}

export const USAGE = `render-batch <edit.movie.json> [options]
  -o, --output <file.mp4>  the movie (default: beside the .movie.json)
      --force              replace the movie when it is already there
      --cache <dir>        where clips are kept (default: .render-batch beside the .movie.json)
      --size <WxH>         the picture (default 640x360)
      --jobs <n>           clips rendered at once, 1 to ${MAX_JOBS} (default 2)
      --audio <file.wav>   a master WAV of the whole movie, from time 0
      --timeout <seconds>  the longest one clip, or the join, may take (default 900)`;

export async function parseCommand(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" },
      force: { type: "boolean", default: false },
      cache: { type: "string" },
      size: { type: "string", default: "640x360" },
      jobs: { type: "string", default: "2" },
      audio: { type: "string" },
      timeout: { type: "string", default: "900" },
    },
  });
  const [given, ...rest] = positionals;
  if (!given || rest.length || !given.endsWith(".json"))
    throw new UsageError("Give one .movie.json.");
  checkPath(given, "The movie");
  if (values.output !== undefined) checkPath(values.output, "--output");
  if (values.cache !== undefined) checkPath(values.cache, "--cache");
  if (values.audio !== undefined) checkPath(values.audio, "--audio");
  const movie = resolve(given);
  const out = resolve(
    values.output ?? movie.replace(/(\.movie)?\.json$/, ".mp4"),
  );
  if (!out.endsWith(".mp4")) throw new UsageError("--output ends in .mp4");
  if (!/^\d+x\d+$/.test(values.size))
    throw new UsageError("--size is WxH, as 640x360");
  if (values.audio && !values.audio.endsWith(".wav"))
    throw new UsageError("--audio is a .wav");
  const timeout = Number(values.timeout);
  if (!(timeout > 0 && timeout <= 7200))
    throw new UsageError("--timeout is seconds, up to 7200");
  const options: BatchOptions = {
    movie,
    out,
    cache: resolve(values.cache ?? join(dirname(movie), ".render-batch")),
    size: values.size,
    jobs: Number(values.jobs),
    ...(values.audio ? { audio: resolve(values.audio) } : {}),
    renderer: await rendererVersion(),
    force: values.force,
  };
  return { options, timeoutMs: timeout * 1000 };
}

export async function main(argv: string[]): Promise<number> {
  try {
    const { options, timeoutMs } = await parseCommand(argv);
    const report = await renderBatch(options, localHost(timeoutMs));
    for (const c of report.chunks)
      console.error(
        `${String(c.index).padStart(4)} ${c.kind.padEnd(10)} ${c.start}-${c.end} ${c.shotNames.join(" > ")}: ${c.cached ? "cached" : `${c.ms} ms`}`,
      );
    console.log(JSON.stringify(report, null, 2));
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    const code = String((error as { code?: unknown } | null)?.code);
    const usage =
      error instanceof UsageError || code.startsWith("ERR_PARSE_ARGS");
    if (usage) console.error(`\n${USAGE}`);
    return usage ? 2 : 1;
  }
}

const invoked = () => {
  try {
    const script = process.argv[1];
    const here = realpathSync(fileURLToPath(import.meta.url));
    return !!script && realpathSync(script) === here;
  } catch {
    return false;
  }
};
if (invoked()) process.exitCode = await main(process.argv.slice(2));
