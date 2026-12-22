// A `MovieHost` for a developer's own machine: it runs the movie CLI
// (`scripts/render-movie.ts` and `scripts/review-movie.ts` of the directory
// given as `cli`: the package's root, not its `scripts/`) with `execFile`,
// never a shell. For `yarn dev` and trusted
// use only: the scenes are run by the CLI with this user's rights. Not part
// of the published package.
//
// Nothing a caller wrote is a path here. A job is written into a directory
// made for it, under names made here; the movie's `source`s are rewritten to
// those names; and the CLI is given only them. What it makes is handed to
// `keep` (the movie) or read back (a picture, a report), then the directory
// is removed whatever came of it. A run has so long and may write so much.
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  copyFile,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import {
  MOVIE_ARTIFACT,
  type MovieHost,
  type MovieJob,
  type MovieResult,
} from "../src/movieRender";

const MOST_PICTURE_BYTES = 8_000_000;
const MOST_REPORT_BYTES = 64_000;
/** A shot's name as the CLI is given it (`--shot=NAME`, one argument, so it
 *  is never read as an option): letters and digits of any script. */
const SHOT = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} _.-]{0,63}$/u;
/** `review-movie.ts` ends with this when the movie has findings: its report
 *  is whole. Anything else but 0 is a failure, as it is of every script. */
const REVIEW_FOUND = 1;

const missing = (cause: unknown): boolean =>
  (cause as { code?: unknown } | null)?.code === "ENOENT";

/** Every string of a parsed JSON value, and every key, through `scrub`.
 *  (After parsing: in the text a path's separators may be escaped.) */
function scrubbedJson(
  value: unknown,
  scrub: (text: string) => string,
): unknown {
  if (typeof value === "string") return scrub(value);
  if (Array.isArray(value)) return value.map((one) => scrubbedJson(one, scrub));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [
        scrub(key),
        scrubbedJson(one, scrub),
      ]),
    );
  return value;
}

export type LocalMovieOptions = {
  /** The root of the package whose `scripts/render-movie.ts` and
   *  `scripts/review-movie.ts` are run, and where they run: the directory
   *  that has `scripts/` in it, not `scripts/` itself. */
  cli: string;
  /** Takes the movie at `path` before it is removed, and answers the id it
   *  keeps it under (`MOVIE_ARTIFACT`). */
  keep: (movie: { path: string; bytes: number }) => Promise<string>;
  /** Writes the movie kept under `artifact` to `path`; false where there is
   *  none. */
  find: (artifact: string, path: string) => Promise<boolean>;
  timeoutMs?: number;
  /** The largest movie kept. */
  mostBytes?: number;
  /** Jobs run one at a time; with this many waiting, another is refused. */
  mostWaiting?: number;
  /** What Node is given before the script. */
  nodeArgs?: readonly string[];
};

/** A `keep` and a `find` over a directory of this machine: a movie is
 *  `<uuid>.mp4` in it. */
export function movieShelf(directory: string) {
  return {
    keep: async ({ path }: { path: string }): Promise<string> => {
      const artifact = randomUUID();
      await copyFile(path, join(directory, `${artifact}.mp4`));
      return artifact;
    },
    find: async (artifact: string, path: string): Promise<boolean> =>
      MOVIE_ARTIFACT.test(artifact) &&
      copyFile(join(directory, `${artifact}.mp4`), path).then(
        () => true,
        // (Only a movie that is not there is "none": another failure is one.)
        (cause: unknown) => {
          if (missing(cause)) return false;
          throw new Error("the movie could not be read");
        },
      ),
  };
}

export function localMovieHost({
  cli,
  keep,
  find,
  timeoutMs = 600_000,
  mostBytes = 512 * 1024 * 1024,
  mostWaiting = 2,
  nodeArgs = ["--import", "tsx"],
}: LocalMovieOptions): MovieHost {
  let waiting = 0;
  let turn: Promise<unknown> = Promise.resolve();

  async function run(job: MovieJob): Promise<MovieResult> {
    const made = await mkdtemp(join(tmpdir(), "ss-movie-"));
    const dir = await realpath(made);
    const file = (ending: string): string =>
      join(dir, `${randomBytes(8).toString("hex")}${ending}`);
    /** Words of the CLI's, without the names made here. */
    const scrubbed = (words: string): string =>
      [dir, made]
        .flatMap((one) => [one, one.split(sep).join("/")])
        .flatMap((one) => [one + sep, one + "/", one])
        .reduce((left, one) => left.split(one).join(""), words);
    /** Runs a script. It ended with 0, or with a status of `also`: then the
     *  answer is the failure that status would otherwise have been. */
    const node = (
      script: string,
      args: string[],
      also: readonly number[] = [],
    ): Promise<Error | undefined> =>
      new Promise((resolve, reject) => {
        execFile(
          process.execPath,
          [...nodeArgs, join(cli, "scripts", script), ...args],
          {
            cwd: cli,
            timeout: timeoutMs,
            killSignal: "SIGKILL",
            maxBuffer: 1024 * 1024,
            windowsHide: true,
          },
          (error, _stdout, stderr) => {
            if (!error) return resolve(undefined);
            // (The last line that says something: not Node's own sign-off.)
            const said = scrubbed(String(stderr))
              .split("\n")
              .map((line) => line.trim())
              .filter((line) => line && !/^(Node\.js v|at )/.test(line))
              .pop();
            const failure = new Error(
              error.killed
                ? `${script} took too long`
                : `${script} failed${said ? `: ${said.slice(0, 120)}` : ""}`,
            );
            // (A number is the status it ended with: a signal, too much
            // output and a script that never started have none.)
            if (
              !error.killed &&
              !error.signal &&
              typeof error.code === "number" &&
              also.includes(error.code)
            )
              return resolve(failure);
            reject(failure);
          },
        );
      });
    /** What the CLI wrote at `path`, where it is no larger than `most`. */
    const sized = async (path: string, most: number): Promise<number> => {
      const { size } = await stat(path).catch((cause: unknown) => {
        throw new Error(
          missing(cause)
            ? "nothing was written"
            : "what was written is unreadable",
        );
      });
      if (size > most) throw new Error("what was written is too large");
      return size;
    };
    const read = async (path: string, most: number): Promise<Uint8Array> => {
      await sized(path, most);
      return new Uint8Array(await readFile(path));
    };
    try {
      if (job.kind === "review") {
        if (!MOVIE_ARTIFACT.test(job.artifact))
          throw new Error("no such movie");
        const movie = file(".mp4");
        if (!(await find(job.artifact, movie)))
          throw new Error("no such movie");
        await sized(movie, mostBytes);
        const report = file(".json");
        const sheet = file(".png");
        // Findings end it with 1 and a whole report; so may a script that
        // broke, with none: then what it failed with is the answer.
        const found = await node(
          "review-movie.ts",
          [movie, "--report", report, "--sheet", sheet],
          [REVIEW_FOUND],
        );
        const unreadable = new Error(
          "review-movie.ts wrote no readable report",
        );
        const parsed = await read(report, MOST_REPORT_BYTES)
          .then((bytes): unknown =>
            JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
          )
          .catch((cause: unknown) => {
            if (found) throw found;
            if (cause instanceof SyntaxError || cause instanceof TypeError)
              throw unreadable;
            throw cause;
          });
        if (!parsed || typeof parsed !== "object") throw found ?? unreadable;
        // (A sheet is the script's to leave out; one it wrote and that
        // cannot be read is a failure.)
        const drawn = await stat(sheet).then(
          () => true,
          (cause: unknown) => {
            if (missing(cause)) return false;
            throw new Error("what was written is unreadable");
          },
        );
        return {
          kind: "review",
          report: scrubbedJson(parsed, scrubbed),
          ...(drawn ? { sheet: await read(sheet, MOST_PICTURE_BYTES) } : {}),
        };
      }
      // Every scene under a name of this server's, and the movie naming those.
      const sources = new Map<string, string>();
      for (const [name, text] of Object.entries(job.scenes)) {
        const path = file(".shape");
        await writeFile(path, text, { flag: "wx" });
        sources.set(name, path);
      }
      const input = file(".movie.json");
      await writeFile(
        input,
        JSON.stringify({
          ...job.movie,
          scenes: job.movie.scenes.map((scene) => {
            const source = sources.get(scene.name);
            if (!source) throw new Error("a scene has no text");
            return { ...scene, source };
          }),
        }),
        { flag: "wx" },
      );
      const size = ["--size", `${job.width}x${job.height}`];
      if (job.kind === "storyboard") {
        const board = file(".png");
        await node("render-movie.ts", [input, "--storyboard", board, ...size]);
        return {
          kind: "storyboard",
          png: await read(board, MOST_PICTURE_BYTES),
        };
      }
      const output = file(".mp4");
      const more: string[] = [];
      if (job.shot !== undefined) {
        // (One argument, `--shot=NAME`: the name is never read as an option
        // or as another's value, whatever script it is written in.)
        if (!SHOT.test(job.shot)) throw new Error("no such shot");
        more.push(`--shot=${job.shot}`);
      }
      if (job.audio !== undefined) {
        const music = file(".shape");
        await writeFile(music, job.audio, { flag: "wx" });
        more.push("--audio", music);
      }
      if (job.draft) more.push("--draft");
      await node("render-movie.ts", [input, "-o", output, ...size, ...more]);
      const bytes = await sized(output, mostBytes);
      const artifact = await keep({ path: output, bytes });
      if (!MOVIE_ARTIFACT.test(artifact))
        throw new Error("the movie was kept under no usable id");
      return { kind: "movie", artifact, bytes };
    } catch (cause) {
      // A callback's words too: no name made here leaves this function, so
      // the error that has them is not passed on as a `cause`.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(
        scrubbed(cause instanceof Error ? cause.message : String(cause)),
      );
    } finally {
      await rm(made, { recursive: true, force: true });
    }
  }

  return (job) => {
    if (waiting > mostWaiting)
      return Promise.reject(new Error("the renderer is busy: try again"));
    waiting += 1;
    const done = turn.then(() => run(job));
    turn = done.then(
      () => undefined,
      () => undefined,
    );
    return done.finally(() => {
      waiting -= 1;
    });
  };
}
