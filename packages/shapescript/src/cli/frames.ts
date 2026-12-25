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
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { FontFaces } from "../render/fonts";
import type { MulmoPage, PageJob, PageOpened } from "./page";

/** The page's script: put here by the command's build (esbuild `define`). */
declare const __MULMO_PAGE__: string;

type Puppeteer = typeof import("puppeteer");
type Browser = Awaited<ReturnType<Puppeteer["launch"]>>;
type Page = Awaited<ReturnType<Browser["newPage"]>>;

export interface FramesOptions {
  script: string;
  width: number;
  height: number;
  fonts?: FontFaces;
  /** Told what the engine skipped or could not draw (a `texture` with no
   *  picture, say). Without it they are written to stderr. */
  onWarning?: (message: string) => void;
}

/** Thrown where this machine cannot draw at all: no Puppeteer, no Chromium,
 *  or a Chromium with no WebGL. Not a fault of the script. */
export class FramesUnavailableError extends Error {}

const INSTALL_HINT =
  "render and movie need Puppeteer 25 and a Chromium: run `npm install puppeteer` " +
  "where you run mulmo3d (it downloads a browser), or set PUPPETEER_EXECUTABLE_PATH " +
  "to a Chrome or Chromium already on this machine";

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
const GRAPHICS: readonly (readonly string[])[] = [
  [],
  ["--use-angle=swiftshader"],
];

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

/** Puppeteer from where this file is, then from where the command is run:
 *  the one file may be anywhere, and the user installs beside their work. */
async function loadPuppeteer(): Promise<Puppeteer> {
  try {
    const found = launcherOf(await import("puppeteer"));
    if (found) return found;
  } catch {
    // Not beside this file.
  }
  try {
    const here = createRequire(
      pathToFileURL(path.join(process.cwd(), "mulmo3d.js")),
    );
    const entry = pathToFileURL(here.resolve("puppeteer")).href;
    const found = launcherOf(await import(entry));
    if (found) return found;
  } catch {
    // Not there either.
  }
  throw new FramesUnavailableError(INSTALL_HINT);
}

async function launch(
  puppeteer: Puppeteer,
  args: readonly string[],
): Promise<Browser> {
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
  try {
    return await puppeteer.launch({
      headless: true,
      timeout: LAUNCH_TIMEOUT_MS,
      protocolTimeout: PROTOCOL_TIMEOUT_MS,
      args: [...args],
      ...(executablePath ? { executablePath } : {}),
    });
  } catch (error) {
    throw new FramesUnavailableError(
      `${INSTALL_HINT} (the browser did not start: ${messageOf(error)})`,
      { cause: error },
    );
  }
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
              body: __MULMO_PAGE__,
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
  use: (draw: (time: number) => Promise<Uint8Array>) => Promise<void>,
): Promise<void> {
  const { script, width, height, fonts } = options;
  checkSize(width, height);
  const warn =
    options.onWarning ??
    ((message: string) => void process.stderr.write(`warning: ${message}\n`));
  const puppeteer = await loadPuppeteer();

  for (const args of GRAPHICS) {
    const browser = await launch(puppeteer, args);
    try {
      const page = await openPage(browser);
      if (!page) continue;
      await page.setViewport({ width, height, deviceScaleFactor: 1 });
      const job: PageJob = {
        script,
        width,
        height,
        ...(fonts ? { fonts } : {}),
      };
      let opened: PageOpened;
      try {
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
      await use(async (time) => {
        if (!Number.isFinite(time))
          throw new Error(`a frame's time must be a number, not ${time}`);
        const url = await page.evaluate(
          (at) =>
            (window as unknown as { mulmo3d: MulmoPage }).mulmo3d.frame(at),
          time,
        );
        if (typeof url !== "string" || !url.startsWith(head))
          throw new Error(`the browser drew no frame at ${time} s`);
        return new Uint8Array(Buffer.from(url.slice(head.length), "base64"));
      });
      return;
    } finally {
      // A browser that will not close must not replace what happened.
      await browser.close().catch(() => undefined);
    }
  }
  throw new FramesUnavailableError(
    "this machine's Chromium gives no WebGL 2, with its GPU or its software renderer: " +
      "render and movie need one that does (set PUPPETEER_EXECUTABLE_PATH to another Chrome)",
  );
}
