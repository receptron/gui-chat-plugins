// `mulmo3d`: Mulmo3DScript from a terminal. `check` and `audio` are the
// engine alone, in Node, with nothing fetched; `render` and `movie` draw in a
// headless Chromium (./frames, which needs puppeteer) and `movie` encodes
// with ffmpeg; `benchmark` times both. `doctor`, `setup`, `docs` and
// `examples` are not about one file: ./doctor and ./docs read their lines. A file is written only where a command was asked to write it,
// and never over one that is there.
//
// Built by scripts/build-cli.mjs into the one file dist/mulmo3d.mjs.

import { spawn as spawnProcess } from "node:child_process";
import { constants, realpathSync, rmSync } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fontDirectoryLoader, type FontFaces } from "../render/fonts";
import { encodeWav, renderModelAudio } from "../sound/mix";
import {
  CliError,
  GROUPS,
  HELP,
  MOST_FRAMES,
  UsageError,
  isGroupCommand,
  parseArgs,
  type CliOptions,
} from "./args";
import { benchmarkScript, describeBenchmark } from "./benchmark";
import {
  ScriptError,
  checkScript,
  describeCheck,
  describeFailure,
  sceneOf,
} from "./check";
import { clipSound, encodeMovie, type Spawn } from "./movie";

/** `withFrames` of ./frames: a page that draws the script, for as long as
 *  `use` runs. */
export type WithFrames = (
  options: {
    script: string;
    width: number;
    height: number;
    fonts?: FontFaces;
  },
  use: (draw: (time: number) => Promise<Uint8Array>) => Promise<void>,
) => Promise<void>;

/** A group of commands that reads its own line, its command first, and
 *  answers the exit code. */
export type CommandGroup = (
  argv: string[],
  deps: Pick<CliDeps, "stdout" | "stderr" | "cwd">,
) => Promise<number>;

/** What a run touches besides the files it is asked for. */
export interface CliDeps {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Where relative paths are from. */
  cwd: string;
  frames: WithFrames;
  spawn: Spawn;
  /** `doctor` and `setup`. */
  doctor: CommandGroup;
  /** `docs` and `examples`. */
  docs: CommandGroup;
}

const BROWSER_HINT =
  "render and movie need puppeteer 25 and its Chromium: npm install puppeteer";

// Loaded when a frame is first asked for: `check` and `audio` never reach it.
const browserFrames: WithFrames = async (options, use) => {
  const { withFrames } = await import("./frames");
  return withFrames(options, use);
};

// Each loaded when one of its commands is run.
const doctorGroup: CommandGroup = async (argv, deps) =>
  (await import("./doctor")).runDoctor(argv, deps);
const docsGroup: CommandGroup = async (argv, deps) =>
  (await import("./docs")).runDocs(argv, deps);

const codeOf = (error: unknown): unknown =>
  (error as { code?: unknown } | null | undefined)?.code;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A failure in words: what to install, where it is puppeteer missing. */
const saidOf = (error: unknown): string =>
  codeOf(error) === "ERR_MODULE_NOT_FOUND" && /puppeteer/.test(messageOf(error))
    ? BROWSER_HINT
    : messageOf(error);

const exists = (file: string): Promise<boolean> =>
  lstat(file).then(
    () => true,
    () => false,
  );

async function refuseExisting(file: string, shown: string): Promise<void> {
  if (await exists(file))
    throw new CliError(`${shown} already exists: it is not overwritten`);
}

/** Writes a file that is not there yet. */
async function writeNew(
  file: string,
  shown: string,
  bytes: Uint8Array,
): Promise<void> {
  try {
    await writeFile(file, bytes, { flag: "wx" });
  } catch (error) {
    throw new CliError(
      codeOf(error) === "EEXIST"
        ? `${shown} already exists: it is not overwritten`
        : `cannot write ${shown}: ${messageOf(error)}`,
    );
  }
}

interface Scene {
  script: string;
  fonts?: FontFaces;
}

async function readScene(options: CliOptions, cwd: string): Promise<Scene> {
  let script: string;
  try {
    script = await readFile(path.resolve(cwd, options.file), "utf8");
  } catch (error) {
    throw new CliError(`cannot read ${options.file}: ${messageOf(error)}`);
  }
  if (options.fonts === undefined) return { script };
  const directory = path.resolve(cwd, options.fonts);
  const isDirectory = await stat(directory).then(
    (found) => found.isDirectory(),
    () => false,
  );
  if (!isDirectory)
    throw new CliError(`--fonts ${options.fonts} is not a directory`);
  try {
    return { script, fonts: await fontDirectoryLoader(directory)(script) };
  } catch (error) {
    throw new CliError(`--fonts ${options.fonts}: ${messageOf(error)}`);
  }
}

const frameOptions = (
  options: CliOptions,
  scene: Scene,
): Parameters<WithFrames>[0] => ({
  script: scene.script,
  width: options.width,
  height: options.height,
  ...(scene.fonts ? { fonts: scene.fonts } : {}),
});

async function check(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const result = checkScript(scene.script, scene.fonts);
  if (options.json)
    deps.stdout(
      `${JSON.stringify({ file: options.file, ...result }, null, 2)}\n`,
    );
  else if (result.ok) deps.stdout(`${describeCheck(options.file, result)}\n`);
  else deps.stderr(`${describeFailure(options.file, result)}\n`);
  return result.ok ? 0 : 1;
}

async function render(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  // A script that does not build says where, before a browser is started.
  sceneOf(scene.script, scene.fonts);
  if (options.times === undefined) {
    const time = options.time ?? 0;
    await refuseExisting(out, shown);
    await deps.frames(frameOptions(options, scene), async (draw) => {
      await writeNew(out, shown, await draw(time));
    });
    deps.stdout(`${shown}\n`);
    return 0;
  }
  const { times } = options;
  const files = times.map(
    (_, index) => `frame-${String(index + 1).padStart(4, "0")}.png`,
  );
  if ((await exists(out)) && !(await stat(out)).isDirectory())
    throw new CliError(`${shown} is not a directory`);
  for (const file of files)
    await refuseExisting(path.join(out, file), path.join(shown, file));
  await deps.frames(frameOptions(options, scene), async (draw) => {
    await mkdir(out, { recursive: true });
    for (const [index, file] of files.entries()) {
      const png = await draw(times[index] as number);
      await writeNew(path.join(out, file), path.join(shown, file), png);
      deps.stdout(`${path.join(shown, file)}\t${times[index]}\n`);
    }
  });
  return 0;
}

async function audio(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  await refuseExisting(out, shown);
  const { info, duration } = sceneOf(scene.script, scene.fonts);
  const sound = await renderModelAudio(
    info,
    Math.max(duration, options.end ?? 0),
  );
  if (!sound)
    throw new CliError(
      `${options.file} has no sound to render: no jingle and no recorded line`,
    );
  // One round of the motion, as the viewers play it, unless told otherwise.
  const end =
    options.end ??
    (duration > 0 ? duration : sound.audio[0].length / sound.sampleRate);
  if (end <= options.start)
    throw new CliError(
      `--start ${options.start} is not before the end of the sound (${end} s)`,
    );
  await writeNew(out, shown, encodeWav(clipSound(sound, options.start, end)));
  deps.stdout(`${shown}\n`);
  return 0;
}

async function movie(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  const shown = options.out as string;
  const out = path.resolve(deps.cwd, shown);
  await refuseExisting(out, shown);
  const { info, duration } = sceneOf(scene.script, scene.fonts);
  const { start, fps } = options;
  const until = options.end ?? duration;
  if (until <= start)
    throw new CliError(
      duration > 0
        ? `--start ${start} is not before the end of the motion (${duration} s)`
        : `${options.file} does not move: give --end for a movie of it`,
    );
  const count = Math.max(1, Math.round((until - start) * fps));
  if (count > MOST_FRAMES)
    throw new CliError(
      `${count} frames are more than a movie's ${MOST_FRAMES}: lower --fps or --end`,
    );
  // The sound is cut to the frames: as long as they are, from where they begin.
  const end = start + count / fps;
  const sound = await renderModelAudio(info, Math.max(duration, end));

  // ffmpeg writes in a directory of its own; the movie is put where it was
  // asked for only once it is whole.
  const work = await mkdtemp(path.join(tmpdir(), "mulmo3d-"));
  const interrupted = (): void => {
    rmSync(work, { recursive: true, force: true });
    process.exit(130);
  };
  process.once("SIGINT", interrupted);
  process.once("SIGTERM", interrupted);
  try {
    const made = path.join(work, "movie.mp4");
    let wav: string | undefined;
    if (sound) {
      wav = path.join(work, "audio.wav");
      await writeFile(wav, encodeWav(clipSound(sound, start, end)));
    }
    await encodeMovie({
      spawn: deps.spawn,
      fps,
      out: made,
      ...(wav === undefined ? {} : { audio: wav }),
      frames: (write) =>
        deps.frames(frameOptions(options, scene), async (draw) => {
          for (let frame = 0; frame < count; frame++)
            await write(await draw(start + frame / fps));
        }),
    });
    try {
      await copyFile(made, out, constants.COPYFILE_EXCL);
    } catch (error) {
      if (codeOf(error) === "EEXIST")
        throw new CliError(`${shown} already exists: it is not overwritten`);
      await rm(out, { force: true });
      throw new CliError(`cannot write ${shown}: ${messageOf(error)}`);
    }
  } finally {
    process.off("SIGINT", interrupted);
    process.off("SIGTERM", interrupted);
    await rm(work, { recursive: true, force: true });
  }
  deps.stdout(
    `${shown}\t${count} frames at ${fps} fps${sound ? ", with sound" : ""}\n`,
  );
  return 0;
}

async function benchmark(
  options: CliOptions,
  scene: Scene,
  deps: CliDeps,
): Promise<number> {
  let result;
  try {
    result = await benchmarkScript({
      ...frameOptions(options, scene),
      ...(options.times ? { times: options.times } : {}),
      frames: deps.frames,
      said: saidOf,
    });
  } catch (error) {
    if (!(error instanceof ScriptError) || !options.json) throw error;
    deps.stdout(
      `${JSON.stringify({ file: options.file, ...error.failed }, null, 2)}\n`,
    );
    return 1;
  }
  deps.stdout(
    options.json
      ? `${JSON.stringify({ file: options.file, ...result }, null, 2)}\n`
      : `${describeBenchmark(options.file, result)}\n`,
  );
  // The build was timed, but not what was asked for: the frames.
  return result.render ? 0 : 1;
}

const RUN = { check, render, movie, audio, benchmark };

/** Runs one command line (without `node` and the script's own name) and
 *  answers its exit code: 0, 1 for a script or a run that failed, 2 for a
 *  command line that cannot be run. Never throws. */
export async function run(
  argv: readonly string[],
  given: Partial<CliDeps> = {},
): Promise<number> {
  const deps: CliDeps = {
    stdout: (text) => void process.stdout.write(text),
    stderr: (text) => void process.stderr.write(text),
    cwd: process.cwd(),
    frames: browserFrames,
    spawn: spawnProcess,
    doctor: doctorGroup,
    docs: docsGroup,
    ...given,
  };
  let options: CliOptions | undefined;
  try {
    const [word] = argv;
    // (Asked for help, a group's line is answered with this help too.)
    if (
      isGroupCommand(word) &&
      !argv.includes("--help") &&
      !argv.includes("-h")
    ) {
      const { stdout, stderr, cwd } = deps;
      return await deps[GROUPS[word]]([...argv], { stdout, stderr, cwd });
    }
    const parsed = parseArgs(argv);
    if (parsed === "help") {
      deps.stdout(HELP);
      return 0;
    }
    options = parsed;
    return await RUN[parsed.command](
      parsed,
      await readScene(parsed, deps.cwd),
      deps,
    );
  } catch (error) {
    if (error instanceof UsageError) {
      deps.stderr(`mulmo3d: ${error.message}\nRun mulmo3d --help for usage.\n`);
      return 2;
    }
    if (error instanceof ScriptError) {
      deps.stderr(`${describeFailure(options?.file ?? "", error.failed)}\n`);
      return 1;
    }
    deps.stderr(`mulmo3d: ${saidOf(error)}\n`);
    return 1;
  }
}

/** Whether this file is what `node` was started with (through a link too). */
function isEntry(): boolean {
  const started = process.argv[1];
  if (!started) return false;
  try {
    return pathToFileURL(realpathSync(started)).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isEntry()) process.exitCode = await run(process.argv.slice(2));
