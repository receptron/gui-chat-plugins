// The frames of `mulmo3d render` and `mulmo3d movie`: one headless Chromium,
// one page (`./page`, carried in this file as a string), one model and one
// renderer, and a PNG for each time asked.
//
// Puppeteer is optional and loaded when a frame is first wanted: `check` and
// `audio` never reach this module's browser. Nothing leaves the machine: the
// page is answered from memory at an origin that cannot exist, every other
// request is refused, and the page's own policy allows it no connection. The
// browser is started with its sandbox and no flag that weakens it.
//
// NODE-ONLY.
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { FontFaces } from "../render/fonts";
import type { Survey } from "../shapescript/survey";
import type { MulmoPage, PageDrawStats, PageJob, PageOpened } from "./page";
import type { Inspection, Pass } from "./passData";

/** The page's script: put here by the command's build (esbuild `define`). */
declare const __MULMO_PAGE__: string;
export function browserBundle() {
  return __MULMO_PAGE__;
}

type Puppeteer = typeof import("puppeteer");
type Browser = Awaited<ReturnType<Puppeteer["launch"]>>;
type Page = Awaited<ReturnType<Browser["newPage"]>>;

export interface FramesOptions {
  volumeCache?: Uint8Array;
  vertexCache?: string;
  physicsWindow?: boolean;
  physicsBake?: string;
  supersample?: 2 | 4;
  meter?: boolean | "preview";
  profile?: boolean;
  evidence?: boolean;
  freezeEffects?: boolean;
  script: string;
  width: number;
  height: number;
  fonts?: FontFaces;
  texture?: PageJob["texture"];
  /** The survey a `terrain` block draws. */
  terrain?: Survey;
  glb?: { name: string; bytes: Uint8Array };
  impostors?: Uint8Array;
  /** Told what the engine skipped or could not draw (a `texture` with no
   *  picture, say). Without it they are written to stderr. */
  onWarning?: (message: string) => void;
  /** Draws with the browser's software renderer and nothing else, so that a
   *  frame does not depend on this machine's GPU: what a picture kept to
   *  compare later is made with. */
  software?: boolean;
  /** Told which browser draws, once it has the page up. */
  onBrowser?: (browser: DrawingBrowser) => void;
}

/** The browser that draws, in its own words. */
export interface DrawingBrowser {
  /** `Chrome/…`, as the browser says its version. */
  version: string;
  /** The WebGL renderer, as the browser names it. */
  renderer: string;
}

/** A frame drawn as a pass (`./passes`). */
export interface PassFrame {
  png: Uint8Array;
  /** For `depth`: the depths its brightest and its darkest grey are. */
  depth?: [near: number, far: number];
}

/** What of a frame is not its picture. */
export interface FrameViews {
  layer?(
    ...args: Parameters<MulmoPage["layer"]>
  ): Promise<Omit<ReturnType<MulmoPage["layer"]>, "url"> & { png: Uint8Array }>;
  probe?(
    ...args: Parameters<MulmoPage["probe"]>
  ): Promise<Omit<ReturnType<MulmoPage["probe"]>, "url"> & { png: Uint8Array }>;
  /** The frame at `time` as a pass, the model as it stands then. `range` is
   *  the depths a `depth` pass's greys are spread between, in place of the
   *  frame's own nearest and farthest. */
  pass(
    time: number,
    pass: Pass,
    range?: readonly [number, number],
  ): Promise<PassFrame>;
  /** What is seen of each object of the model in the frame at `time`. */
  inspect(time: number): Promise<Inspection>;
  /** How the model is drawn (its runs of instances, and what is left one
   *  by one), and what the last frame drawn cost in draw calls. Nothing is
   *  drawn or built for it. A stand-in may hand none. */
  draws?(): Promise<PageDrawStats>;
}

/** Thrown where this machine cannot draw at all: no Puppeteer, no Chromium,
 *  or a Chromium with no WebGL. Not a fault of the script. */
export class FramesUnavailableError extends Error {}

const INSTALL_HINT =
  "render and movie need Puppeteer 25 and a Chromium: run `mulmo3d setup --install` " +
  "(its own copy of both, outside your project), or `npm install puppeteer` where you " +
  "run mulmo3d, or set PUPPETEER_EXECUTABLE_PATH to a Chrome or Chromium already on " +
  "this machine (`mulmo3d doctor` says what is found)";

// `.invalid` is reserved (RFC 2606): it can never become a real host.
const ORIGIN = "https://mulmo3d.invalid";
const PAGE_HTML = `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data: blob:">
<body style="margin:0;overflow:hidden">
<script src="/page.js"></script>`;

/** How the browser is asked for its graphics: as it comes first (a GPU, or
 *  what it falls back to by itself), then its software renderer named
 *  outright, for a machine with no GPU. Neither is `--enable-unsafe-…` or
 *  `--no-sandbox`. */
const SOFTWARE: readonly string[] = ["--use-angle=swiftshader"];
const GRAPHICS: readonly (readonly string[])[] = [[], SOFTWARE];

const LAUNCH_TIMEOUT_MS = 60_000;
/** A heavy model is minutes to build and a 4K frame seconds to draw. */
const PROTOCOL_TIMEOUT_MS = 15 * 60_000;
const MAX_SIDE = 8192;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function launcherOf(loaded: unknown): Puppeteer | null {
  const has = (value: unknown): value is Puppeteer =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as { launch?: unknown }).launch === "function";
  if (has(loaded)) return loaded;
  // (The CommonJS build arrives as `{ default: … }`.)
  const inner = (loaded as { default?: unknown } | null)?.default;
  return has(inner) ? inner : null;
}

/** Where to look, instead of this process's own. */
export interface RuntimeWhere {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

/** The directory `mulmo3d setup --install` keeps its own Puppeteer and
 *  browser in: the user's, and no project's. */
export function runtimeDirectory(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(
    env.MULMO3D_HOME || path.join(homedir(), ".mulmo3d"),
    "runtime",
  );
}

/** What `setup` writes there once its browser is in: `{ executablePath }`. */
export const RUNTIME_RECORD = "runtime.json";

/** The browser `setup` installed, where it is still there. */
function setupBrowser(env: NodeJS.ProcessEnv): string | null {
  try {
    const record: unknown = JSON.parse(
      readFileSync(path.join(runtimeDirectory(env), RUNTIME_RECORD), "utf8"),
    );
    const file = (record as { executablePath?: unknown } | null)
      ?.executablePath;
    return typeof file === "string" && isFile(file) ? file : null;
  } catch {
    return null;
  }
}

const isFile = (file: string): boolean => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

/** A browser to try, and who named it. Without a path it is the one
 *  Puppeteer finds by itself (its own download). */
export interface BrowserChoice {
  from: "PUPPETEER_EXECUTABLE_PATH" | "puppeteer" | "setup";
  executablePath?: string;
}

export interface Runtime {
  puppeteer: Puppeteer;
  /** Where Puppeteer was found: beside this file, where the command is run,
   *  or in `setup`'s directory. */
  from: "package" | "project" | "setup";
  /** The file it was loaded from. */
  entry: string;
  /** The browsers to try, in order. */
  browsers: BrowserChoice[];
  /** A PUPPETEER_EXECUTABLE_PATH that names no file: not used. */
  brokenPath?: string;
  /** Each browser is started with its software renderer only. */
  software?: boolean;
}

/**
 * The Puppeteer and the browsers `render` and `movie` draw with. Puppeteer
 * is looked for beside this file, then where the command is run (the one
 * file may be anywhere, and the user installs beside their work), then in
 * `setup`'s directory. The browser is PUPPETEER_EXECUTABLE_PATH where that
 * names a file; otherwise Puppeteer's own, then `setup`'s. A path that names
 * no file is not handed to Puppeteer, which would only fail on it: `setup`'s
 * browser is drawn with instead, where there is one.
 *
 * Throws `FramesUnavailableError` where there is no Puppeteer.
 */
export async function resolveRuntime(
  where: RuntimeWhere = {},
): Promise<Runtime> {
  const env = where.env ?? process.env;
  const places: [Runtime["from"], string][] = [
    ["package", import.meta.url],
    [
      "project",
      pathToFileURL(path.join(where.cwd ?? process.cwd(), "mulmo3d.js")).href,
    ],
    [
      "setup",
      pathToFileURL(path.join(runtimeDirectory(env), "mulmo3d.js")).href,
    ],
  ];
  for (const [from, place] of places) {
    try {
      const entry = createRequire(place).resolve("puppeteer");
      const puppeteer = launcherOf(await import(pathToFileURL(entry).href));
      if (!puppeteer) continue;
      const browsers: BrowserChoice[] = [];
      const asked = env.PUPPETEER_EXECUTABLE_PATH;
      const broken = asked !== undefined && asked !== "" && !isFile(asked);
      if (asked && !broken)
        browsers.push({
          from: "PUPPETEER_EXECUTABLE_PATH",
          executablePath: asked,
        });
      // (Puppeteer reads the variable too: left to itself it would start
      // the broken path.)
      else if (!broken) browsers.push({ from: "puppeteer" });
      const installed = setupBrowser(env);
      if (installed && installed !== asked)
        browsers.push({ from: "setup", executablePath: installed });
      return {
        puppeteer,
        from,
        entry,
        browsers,
        ...(broken ? { brokenPath: asked } : {}),
      };
    } catch {
      // Not there.
    }
  }
  throw new FramesUnavailableError(INSTALL_HINT);
}

/** A browser that started, and how it was asked for its graphics. */
export interface Started extends BrowserChoice {
  args: readonly string[];
}

/**
 * Starts the runtime's browsers in turn, each as it comes and then with its
 * software renderer, until `attempt` answers something other than null (a
 * null is "no WebGL here"), and closes each. What `attempt` throws is
 * thrown: only a browser that does not start is passed over.
 *
 * Throws `FramesUnavailableError` where none started or none had WebGL.
 */
export async function withBrowser<T>(
  runtime: Runtime,
  attempt: (browser: Browser, started: Started) => Promise<T | null>,
): Promise<T> {
  const broken = runtime.brokenPath
    ? `PUPPETEER_EXECUTABLE_PATH names ${runtime.brokenPath}, which is not a file: unset it or correct it. `
    : "";
  let failed: unknown;
  let started = false;
  for (const choice of runtime.browsers) {
    for (const args of runtime.software ? [SOFTWARE] : GRAPHICS) {
      let browser: Browser;
      try {
        browser = await runtime.puppeteer.launch({
          headless: choice.from === "setup" ? "shell" : true,
          timeout: LAUNCH_TIMEOUT_MS,
          protocolTimeout: PROTOCOL_TIMEOUT_MS,
          args: [...args],
          ...(choice.executablePath
            ? { executablePath: choice.executablePath }
            : {}),
        });
      } catch (error) {
        failed = error;
        break;
      }
      started = true;
      try {
        const got = await attempt(browser, { ...choice, args });
        if (got !== null) return got;
      } finally {
        // A browser that will not close must not replace what happened.
        await browser.close().catch(() => undefined);
      }
    }
  }
  if (started)
    throw new FramesUnavailableError(
      `${broken}this machine's Chromium gives no WebGL 2, with its GPU or its software renderer: ` +
        "render and movie need one that does (set PUPPETEER_EXECUTABLE_PATH to another Chrome)",
    );
  throw new FramesUnavailableError(
    `${broken}${INSTALL_HINT}${failed === undefined ? "" : ` (the browser did not start: ${messageOf(failed)})`}`,
    failed === undefined ? undefined : { cause: failed },
  );
}

/** The page with its script run, or null where this browser gives no WebGL
 *  2. Every request but the page's own two is refused. */
async function openPage(browser: Browser): Promise<Page | null> {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = request.url();
    const answer =
      url === `${ORIGIN}/`
        ? { contentType: "text/html; charset=utf-8", body: PAGE_HTML }
        : url === `${ORIGIN}/page.js`
          ? {
              contentType: "text/javascript; charset=utf-8",
              body: browserBundle(),
            }
          : null;
    // (A request of a page already closed rejects: nothing to do.)
    void (
      answer ? request.respond({ status: 200, ...answer }) : request.abort()
    ).catch(() => undefined);
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(messageOf(error)));
  await page.goto(`${ORIGIN}/`, { waitUntil: "load" });
  const state = await page.evaluate(() => {
    const ready =
      typeof (window as unknown as { mulmo3d?: unknown }).mulmo3d === "object";
    const webgl = !!document.createElement("canvas").getContext("webgl2");
    return { ready, webgl };
  });
  if (!state.ready)
    throw new Error(
      `the mulmo3d page did not start${errors.length ? `: ${errors.join("; ")}` : ""}`,
    );
  return state.webgl ? page : null;
}

/** What the command line cannot draw, said where the engine's own message
 *  speaks of hosts. */
function explained(error: unknown): Error {
  const message = messageOf(error).replace(/^Error: /, "");
  const file = /no VRM model of that name was supplied/.test(message)
    ? "vrm"
    : /No GLB supplied/.test(message)
      ? "model"
      : null;
  return new Error(
    file
      ? `${message} — mulmo3d render and movie draw from the script alone: a \`${file}\` file is not loaded by the command line yet`
      : message,
    { cause: error },
  );
}

/** The bytes of a survey handed to the page at once: a multiple of 3, so
 *  that each piece is base64 by itself. */
const HELD_PIECE = 3 * 1024 * 1024;

function checkSize(width: number, height: number): void {
  for (const [name, value] of [
    ["width", width],
    ["height", height],
  ] as const)
    if (!Number.isInteger(value) || value < 2 || value > MAX_SIDE)
      throw new Error(
        `--${name} must be a whole number from 2 to ${MAX_SIDE}, not ${value}`,
      );
}

/** The runtime a command draws with, and a warning where the browser it
 *  was told to use is not there. */
async function runtimeFor(
  software: boolean | undefined,
  warn: (message: string) => void,
): Promise<Runtime> {
  const runtime: Runtime = {
    ...(await resolveRuntime()),
    ...(software ? { software: true } : {}),
  };
  if (runtime.brokenPath && runtime.browsers.length)
    warn(
      `PUPPETEER_EXECUTABLE_PATH names ${runtime.brokenPath}, which is not a file: drawing with the browser of mulmo3d setup instead`,
    );
  return runtime;
}

const stderrWarning = (message: string): void =>
  void process.stderr.write(`warning: ${message}\n`);

/** Which browser draws, asked of it. */
async function drawingBrowser(
  browser: Browser,
  page: Page,
): Promise<DrawingBrowser> {
  return {
    version: await browser.version(),
    renderer: await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const named = gl?.getExtension("WEBGL_debug_renderer_info");
      return String(
        gl?.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ??
          "",
      );
    }),
  };
}

/** A model built in a page: its frames, and what of them is not a picture. */
export interface BuiltFrames {
  draw: (time: number) => Promise<Uint8Array>;
  views: FrameViews;
}

/** Builds `options.script` in `page`, in place of the model it had (the page
 *  disposes of that one first), and answers the way to draw it. */
async function buildIn(
  page: Page,
  options: FramesOptions,
  warn: (message: string) => void,
): Promise<BuiltFrames> {
  const { script, width, height, fonts, texture, terrain } = options;
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  const job: PageJob = {
    ...(options.glb
      ? {
          glb: {
            name: options.glb.name,
            pieces: Math.ceil(options.glb.bytes.length / HELD_PIECE),
          },
        }
      : {}),
    ...(options.vertexCache !== undefined
      ? { vertexCache: options.vertexCache }
      : {}),
    ...(options.physicsWindow ? { physicsWindow: true } : {}),
    ...(options.physicsBake !== undefined
      ? { physicsBake: options.physicsBake }
      : {}),
    ...(options.meter ? { meter: options.meter } : {}),
    ...(options.profile ? { profile: true } : {}),
    ...(options.evidence ? { evidence: true } : {}),
    ...(options.supersample ? { supersample: options.supersample } : {}),
    ...(options.freezeEffects ? { freezeEffects: true } : {}),
    script,
    width,
    height,
    ...(fonts ? { fonts } : {}),
    ...(texture ? { texture } : {}),
    ...(options.volumeCache
      ? { volumePieces: Math.ceil(options.volumeCache.length / HELD_PIECE) }
      : {}),
    ...(options.impostors
      ? { impostorPieces: Math.ceil(options.impostors.length / HELD_PIECE) }
      : {}),
    ...(terrain
      ? {
          terrain: {
            grid: terrain.grid,
            heights: terrain.heights.byteLength,
          },
        }
      : {}),
  };
  let opened: PageOpened;
  try {
    // Match the page reader order: volume, GLB, atlas, then survey heights and classes.
    for (const { buffer, byteOffset, byteLength } of [
      ...(options.volumeCache ? [options.volumeCache] : []),
      ...(options.glb ? [options.glb.bytes] : []),
      ...(options.impostors ? [options.impostors] : []),
      ...(terrain ? [terrain.heights, terrain.mask] : []),
    ])
      for (let at = 0; at < byteLength; at += HELD_PIECE)
        await page.evaluate(
          (piece) =>
            (window as unknown as { mulmo3d: MulmoPage }).mulmo3d.hold(piece),
          Buffer.from(
            buffer,
            byteOffset + at,
            Math.min(HELD_PIECE, byteLength - at),
          ).toString("base64"),
        );
    opened = await page.evaluate(
      (asked) =>
        (window as unknown as { mulmo3d: MulmoPage }).mulmo3d.open(asked),
      job,
    );
  } catch (error) {
    throw explained(error);
  }
  for (const warning of opened.warnings) warn(warning);

  const head = "data:image/png;base64,";
  const timed = (time: number): number => {
    if (!Number.isFinite(time))
      throw new Error(`a frame's time must be a number, not ${time}`);
    return time;
  };
  const pngOf = (url: unknown, time: number): Uint8Array => {
    if (typeof url !== "string" || !url.startsWith(head))
      throw new Error(`the browser drew no frame at ${time} s`);
    return new Uint8Array(Buffer.from(url.slice(head.length), "base64"));
  };
  return {
    draw: async (time) =>
      pngOf(
        await page.evaluate(
          (at) =>
            (window as unknown as { mulmo3d: MulmoPage }).mulmo3d.frame(at),
          timed(time),
        ),
        time,
      ),
    views: {
      async layer(time, layer) {
        const { url, ...stats } = await page.evaluate(
          (at, step) =>
            (window as unknown as { mulmo3d: MulmoPage }).mulmo3d.layer(
              at,
              step,
            ),
          timed(time),
          layer,
        );
        return { ...stats, png: pngOf(url, time) };
      },
      async probe(...args) {
        const { url, ...pose } = await page.evaluate(
          (tuple) =>
            (window as unknown as { mulmo3d: MulmoPage }).mulmo3d.probe(
              ...tuple,
            ),
          args,
        );
        return { ...pose, png: pngOf(url, args[0]) };
      },
      async pass(time, pass, range) {
        const made = await page.evaluate(
          (at, as, between) =>
            (window as unknown as { mulmo3d: MulmoPage }).mulmo3d.pass(
              at,
              as,
              between ?? undefined,
            ),
          timed(time),
          pass,
          (range ? [range[0], range[1]] : null) as [number, number] | null,
        );
        return {
          png: pngOf(made?.url, time),
          ...(made.depth ? { depth: made.depth } : {}),
        };
      },
      inspect: (time) =>
        page.evaluate(
          (at) =>
            (window as unknown as { mulmo3d: MulmoPage }).mulmo3d.inspect(at),
          timed(time),
        ),
      draws: () =>
        page.evaluate(() =>
          (window as unknown as { mulmo3d: MulmoPage }).mulmo3d.draws(),
        ),
    },
  };
}

/**
 * Builds `script` once in a headless browser and hands `use` the way to draw
 * it: `draw(time)` answers the frame at `time` seconds (kept within the
 * model's motion; a model that stands still has one frame) as PNG bytes,
 * `width` by `height`. The browser is closed when `use` settles, however it
 * does.
 *
 * Throws `FramesUnavailableError` where there is no Puppeteer, no Chromium
 * or no WebGL, and a plain Error, in the engine's words, for a script that
 * does not build.
 */
export async function withFrames(
  options: FramesOptions,
  use: (
    draw: (time: number) => Promise<Uint8Array>,
    views: FrameViews,
  ) => Promise<void>,
): Promise<void> {
  checkSize(options.width, options.height);
  const warn = options.onWarning ?? stderrWarning;
  const runtime = await runtimeFor(options.software, warn);

  await withBrowser(runtime, async (browser) => {
    const page = await openPage(browser);
    if (!page) return null;
    if (options.onBrowser)
      options.onBrowser(await drawingBrowser(browser, page));
    const built = await buildIn(page, options, warn);
    await use(built.draw, built.views);
    return true;
  });
}

/** A browser and its page kept for one model after another (`mulmo3d
 *  render-server`): a model is built in place of the one before, and the
 *  browser is started once. */
export interface FrameSession {
  /** The browser that draws. */
  browser: DrawingBrowser;
  /** Builds a model in the session's page. The one before it is disposed
   *  of, and what `draw` of it answered is no longer to be asked. Throws as
   *  `withFrames` does. */
  open(options: FramesOptions): Promise<BuiltFrames>;
  /** Closes the browser. */
  close(): Promise<void>;
}

/** A browser held open with its page, until `close`. */
interface Held {
  page: Page;
  said: DrawingBrowser;
  /** Whether the browser is still there and its page has not crashed. */
  alive(): boolean;
  close(): Promise<void>;
}

/** Starts a browser as `withBrowser` does (the GPU, then the software
 *  renderer; each browser in turn) and keeps it until its `close`. */
function hold(runtime: Runtime): Promise<Held> {
  return new Promise((resolve, reject) => {
    let release = (): void => undefined;
    const released = new Promise<void>((done) => {
      release = done;
    });
    const ran: Promise<unknown> = withBrowser(runtime, async (browser) => {
      const page = await openPage(browser);
      if (!page) return null;
      let crashed = false;
      page.on("error", () => {
        crashed = true;
      });
      resolve({
        page,
        said: await drawingBrowser(browser, page),
        alive: () => !crashed && browser.connected && !page.isClosed(),
        close: async () => {
          release();
          await ran.catch(() => undefined);
        },
      });
      await released;
      return true;
    });
    ran.catch(reject);
  });
}

/**
 * Starts a browser and keeps it for one model after another. A browser that
 * has gone, or a page that crashed, is started again at the next `open`.
 *
 * Throws `FramesUnavailableError` where there is no Puppeteer, no Chromium
 * or no WebGL.
 */
export async function openSession(
  options: { software?: boolean; onWarning?: (message: string) => void } = {},
): Promise<FrameSession> {
  const runtime = await runtimeFor(
    options.software,
    options.onWarning ?? stderrWarning,
  );
  let held = await hold(runtime);
  return {
    browser: held.said,
    async open(asked) {
      checkSize(asked.width, asked.height);
      if (!held.alive()) {
        await held.close();
        held = await hold(runtime);
      }
      return buildIn(held.page, asked, asked.onWarning ?? stderrWarning);
    },
    close: () => held.close(),
  };
}
