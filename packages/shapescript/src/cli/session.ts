// `mulmo3d render-server`: `render`, asked for again and again of one browser.
//
// A `render` starts a browser, builds the model in its page and closes it:
// what a script that is changed and drawn again, a few frames at a time, pays
// every time. Here the browser and its page are started once. Each line of
// the input is one request, as JSON, and each is answered with one line of
// JSON on the output, in order. A request is a `render` command line said as
// an object, and is run as that command is: what it writes, what it refuses
// and the bytes of its frames are `render`'s own. The model stays built
// between requests, so a frame of a script that has not changed costs its
// drawing only; a script (or a size, or a file it draws with) that has
// changed is built in the same page, in place of the model before.
//
// A request that fails is answered with its failure, and the next is read.
//
// NODE-ONLY.
import { createHash } from "node:crypto";
import { UsageError } from "./args";
import { ScriptError } from "./check";
import type { DrawingBrowser, FrameViews } from "./frames";
import type { CliDeps, WithFrames } from "./main";

type FrameJob = Parameters<WithFrames>[0];

/** A browser kept for one model after another: `FrameSession` of ./frames,
 *  as much of it as is asked here. */
export interface SessionPage {
  browser: DrawingBrowser;
  open(options: FrameJob & { onWarning?: (message: string) => void }): Promise<{
    draw: (time: number) => Promise<Uint8Array>;
    views?: FrameViews;
  }>;
  close(): Promise<void>;
}

/** `openSession` of ./frames. */
export type OpenSession = (options: {
  software?: boolean;
}) => Promise<SessionPage>;

export const SESSION_HELP = `mulmo3d render-server — one browser for many renders

Usage:
  mulmo3d render-server [--software]

render starts a browser every time. render-server starts one, keeps it, and
draws for as long as its input lasts: for a script that is edited and drawn
again, a few frames at a time. It reads one request a line, as JSON, and
answers each with one line of JSON, in order. Its first line is
{"ready":true,...}: wait for it.

A request is a render said as an object:
  {"id":1,"file":"scene.shape","time":3.5,"width":640,"height":360,"out":"preview-1.png"}

  id       Yours, a number or a string: answered back as it is.
  file     The .shape file. Or
  source   the script itself, in place of a file.
  time     The frame's time in seconds (0 without it). Or
  times    a list of times, with a directory as "out" (frame-0001.png ...).
  width, height   Of the frame (1280 by 720 without them).
  out      Where to write. As with render, a file that is there is not
           written over: give each frame a new name.
  options  Any other option of render, as words: ["--pass","depth"],
           ["--fonts","fonts"], ["--texture","wall.png=wall.png"].

It is answered:
  {"id":1,"ok":true,"out":"preview-1.png","files":["preview-1.png"],"rebuilt":true,
   "warnings":[],"timing":{"buildMs":120,"renderMs":250,"totalMs":380}}

The frames are the bytes render writes. The model stays built between
requests: a script that has not changed (with its size and the files it draws
with) is not built again, "rebuilt" is false and "buildMs" 0, and a frame
costs its drawing only. A changed file, or another source, is built in the
same page, in place of the model before.

A request that fails is answered and the next one is read:
  {"id":2,"ok":false,"error":{"kind":"script","message":"...","diagnostics":[
   {"code":"PARSE_ERROR","message":"...","line":3,"column":1}]},"timing":{...}}
"kind" is request (the line cannot be read as a request), usage (an option
render does not take), script (it does not build: with "diagnostics") or
render (anything else: a file that is there, a frame the browser refused).

{"command":"close"}, or the end of its input, closes the browser and ends it.
It draws with WebGL: for WebGPU use render --backend webgpu. --software draws
with the browser's software renderer only, as a machine with no GPU does.

Keep its input open between requests. Where each shell command is a process
of its own, give it a named pipe, held open by a process that stays:
  mkfifo requests
  (sleep 86400 > requests & nohup mulmo3d render-server < requests > answers.jsonl &)
  echo '{"id":1,"file":"scene.shape","out":"preview-1.png"}' > requests
and read the line added to answers.jsonl. Where background processes do not
last from one command to the next, use render with --times instead.
`;

/** What a request cost, in milliseconds. */
interface Timing {
  /** Building the model in the browser: 0 where the one before was kept. */
  buildMs: number;
  /** Drawing its frames, each read back as a PNG. */
  renderMs: number;
  /** The whole request: reading and checking the script, and writing the
   *  files, besides. */
  totalMs: number;
}

/** A request that cannot be read as one. */
class RequestError extends Error {}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const now = (): number => performance.now();
const since = (from: number): number => Math.round(now() - from);

const sha256 = (bytes: string | Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/** A job with each run of bytes as its hash. (Before it is written as JSON:
 *  a Node `Buffer` writes itself there a number a byte, and is never shown
 *  to a replacer as bytes.) */
const hashed = (value: unknown): unknown =>
  ArrayBuffer.isView(value)
    ? `bytes:${sha256(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))}`
    : Array.isArray(value)
      ? value.map(hashed)
      : typeof value === "object" && value !== null
        ? Object.fromEntries(
            Object.entries(value).map(([name, each]) => [name, hashed(each)]),
          )
        : value;

/** What a model is built from, as one word: two jobs of the same word build
 *  the same model. (A function is told by nothing: it builds nothing.) */
export const keyOf = (job: FrameJob): string =>
  sha256(JSON.stringify(hashed(job)));

/** The name a script that came in its request goes by, in a diagnostic. */
const SOURCE_NAME = "source";

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** A request as the `render` command line it stands for. */
function argvOf(request: Record<string, unknown>): string[] {
  const { file, source, out, time, times, width, height, options } = request;
  if ((typeof file === "string") === (typeof source === "string"))
    throw new RequestError(
      'a render request names its script once: "file" (a path) or "source" (the script itself)',
    );
  if (typeof out !== "string" || out === "")
    throw new RequestError('a render request needs "out": the file to write');
  const argv = ["render", typeof file === "string" ? file : SOURCE_NAME];
  for (const [name, value] of Object.entries({ time, width, height })) {
    if (value === undefined) continue;
    if (!isNumber(value)) throw new RequestError(`"${name}" must be a number`);
    argv.push(`--${name}=${value}`);
  }
  if (times !== undefined) {
    if (!Array.isArray(times) || !times.length || !times.every(isNumber))
      throw new RequestError('"times" must be a list of numbers');
    argv.push(`--times=${times.join(",")}`);
  }
  argv.push(`--output=${out}`);
  if (options !== undefined) {
    if (
      !Array.isArray(options) ||
      !options.every((word) => typeof word === "string")
    )
      throw new RequestError(
        '"options" must be a list of words, as on a render command line',
      );
    const words = options as string[];
    // (The command line answers these with its help and exit code 0, which
    // would be told here as a frame drawn.)
    if (words.includes("--help") || words.includes("-h"))
      throw new RequestError(
        "a render request takes no --help: run mulmo3d render-server --help",
      );
    const backend = words.findIndex((word) => /^--backend(=|$)/.test(word));
    if (
      backend >= 0 &&
      (words[backend] === "--backend"
        ? words[backend + 1]
        : (words[backend] as string).slice("--backend=".length)) !== "webgl"
    )
      throw new RequestError(
        "render-server draws with WebGL, in the one browser it keeps: for WebGPU use mulmo3d render --backend webgpu",
      );
    argv.push(...words);
  }
  return argv;
}

/** The files a `render` said it wrote: the first word of each line. */
const filesOf = (stdout: string): string[] =>
  stdout
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.split("\t")[0] as string);

const linesOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.replace(/^warning: /, ""))
    .filter((line) => line !== "");

const idOf = (request: unknown): string | number | null => {
  const id = (request as { id?: unknown } | null)?.id;
  return typeof id === "string" || typeof id === "number" ? id : null;
};

/**
 * Reads requests from `deps.lines` until it ends or one asks to close, and
 * answers each on `deps.stdout`. `run` is the command line (`run` of
 * ./main), which each render is handed to.
 *
 * Throws what starting the browser throws: nothing is read then.
 */
export async function serveSession(
  argv: readonly string[],
  deps: CliDeps,
  run: (argv: readonly string[], deps: Partial<CliDeps>) => Promise<number>,
): Promise<number> {
  const software = argv.includes("--software");
  const unknown = argv.find((word) => word !== "--software");
  if (unknown !== undefined)
    throw new UsageError(
      `render-server takes --software and nothing else, not "${unknown}": each request is a line of JSON on its input`,
    );
  const say = (answer: object): void =>
    deps.stdout(`${JSON.stringify(answer)}\n`);

  const started = now();
  const page = await deps.session(software ? { software } : {});
  /** The model in the page, what it was built from and what was said of it
   *  as it was built. */
  let model:
    | {
        key: string;
        built: Awaited<ReturnType<SessionPage["open"]>>;
        warnings: string[];
      }
    | undefined;
  /** The request being answered. */
  let lap = { buildMs: 0, renderMs: 0, rebuilt: false, drew: false };

  const frames: WithFrames = async (options, use) => {
    const key = keyOf(options);
    if (model?.key !== key) {
      // (The page disposes of its model before it builds: one that fails to
      // build leaves none.)
      model = undefined;
      const warnings: string[] = [];
      const from = now();
      try {
        const built = await page.open({
          ...options,
          onWarning: (message) => warnings.push(message),
        });
        model = { key, built, warnings };
      } finally {
        lap.buildMs += since(from);
        lap.rebuilt = true;
      }
    }
    const timed = async <T>(drawing: () => Promise<T>): Promise<T> => {
      const from = now();
      try {
        return await drawing();
      } finally {
        lap.renderMs += since(from);
      }
    };
    lap.drew = true;
    const { draw, views } = model.built;
    const timedViews =
      views &&
      (Object.fromEntries(
        Object.entries(views).map(([name, view]) => [
          name,
          (...args: unknown[]) =>
            timed(() =>
              (view as (...args: unknown[]) => Promise<unknown>)(...args),
            ),
        ]),
      ) as unknown as FrameViews);
    try {
      await use((time) => timed(() => draw(time)), timedViews);
    } catch (error) {
      // What the page was left with is not known: the next request builds.
      model = undefined;
      throw error;
    }
  };

  const render = async (
    id: string | number | null,
    request: Record<string, unknown>,
  ): Promise<object> => {
    const from = now();
    lap = { buildMs: 0, renderMs: 0, rebuilt: false, drew: false };
    /** What it wrote beside the files it names on its output. */
    const beside: string[] = [];
    const timing = (): Timing => ({
      buildMs: lap.buildMs,
      renderMs: lap.renderMs,
      totalMs: since(from),
    });
    let stdout = "";
    let stderr = "";
    let thrown: unknown;
    const code = await run(argvOf(request), {
      ...deps,
      frames,
      stdout: (text) => (stdout += text),
      stderr: (text) => (stderr += text),
      request: {
        ...(typeof request.source === "string"
          ? { source: request.source }
          : {}),
        held: (job) => model?.key === keyOf(job),
        failed: (error) => (thrown = error),
        wrote: (shown) => beside.push(shown),
      },
    });
    if (code === 0)
      return {
        id,
        ok: true,
        out: request.out,
        files: [...filesOf(stdout), ...beside],
        rebuilt: lap.rebuilt,
        // (Of the model in the browser, where this request drew it.)
        warnings: [
          ...((lap.drew && model?.warnings) || []),
          ...linesOf(stderr),
        ],
        timing: timing(),
      };
    return {
      id,
      ok: false,
      error: {
        kind:
          thrown instanceof UsageError
            ? "usage"
            : thrown instanceof ScriptError
              ? "script"
              : "render",
        message: stderr.trim().replace(/^mulmo3d: /, ""),
        ...(thrown instanceof ScriptError
          ? {
              diagnostics: [thrown.failed.error, ...thrown.failed.related].map(
                ({ code: name, message, line, column, source }) => ({
                  code: name,
                  message,
                  ...(line === undefined ? {} : { line }),
                  ...(column === undefined ? {} : { column }),
                  ...(source ? { source: source.trim() } : {}),
                }),
              ),
            }
          : {}),
      },
      timing: timing(),
    };
  };

  try {
    say({
      ready: true,
      browser: page.browser.version,
      renderer: page.browser.renderer,
      timing: { browserMs: since(started) },
    });
    for await (const line of deps.lines()) {
      if (line.trim() === "") continue;
      let request: unknown;
      try {
        try {
          request = JSON.parse(line);
        } catch (error) {
          throw new RequestError(`the line is not JSON: ${messageOf(error)}`);
        }
        if (
          typeof request !== "object" ||
          request === null ||
          Array.isArray(request)
        )
          throw new RequestError("a request is a JSON object");
        const asked = request as Record<string, unknown>;
        const command = asked.command ?? "render";
        if (command === "close") {
          say({ id: idOf(request), ok: true, closed: true });
          break;
        }
        if (command !== "render")
          throw new RequestError(
            `unknown command ${JSON.stringify(command)} (one of render, close)`,
          );
        say(await render(idOf(request), asked));
      } catch (error) {
        // (A request that cannot be read. Anything else is this command's
        // own fault, and is said as that.)
        say({
          id: idOf(request),
          ok: false,
          error: {
            kind: error instanceof RequestError ? "request" : "render",
            message: messageOf(error),
          },
        });
      }
    }
  } finally {
    await page.close();
  }
  return 0;
}
