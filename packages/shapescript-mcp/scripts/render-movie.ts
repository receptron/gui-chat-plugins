// One `.shape` file to one MP4, on this machine and nowhere else: the model is
// drawn by the view's own stage in a headless Chrome (puppeteer), stood at
// each frame's time with the stage's own seek, and the frames are handed to
// ffmpeg. No clock is read: frame k is the model at `from + k / fps`, so the
// same script gives the same frames however long each takes to draw.
//
//   yarn build   (at the root: the page is bundled from the built engine)
//   yarn tsx scripts/render-movie.ts model.shape -o model.mp4
//
// The page reaches no network: its requests are answered here, and only the
// page itself and its script are. Usage and options: MOVIE.md.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { build } from "esbuild";
import puppeteer, { type Browser } from "puppeteer";
import { loadFonts } from "../src/fonts";
import type { MovieJob, MovieOpened, MoviePage } from "./movie-page";
import {
  USAGE,
  UsageError,
  checkProbe,
  checkWav,
  claimTarget,
  commitTarget,
  dropTarget,
  ffprobeBeside,
  frameTime,
  localFonts,
  parseMovieArgs,
  planFrames,
  probeArgs,
  readProbe,
  readShape,
  startEncoder,
  type Encoder,
  type MovieTarget,
} from "./movieExport";

const PAGE = "https://movie.invalid/";
const SCRIPT = `${PAGE}page.js`;
const FONTS = join(
  import.meta.dirname,
  "../../share-site/worker/public/fonts/v1",
);

type Held = Window & { shapescriptMovie: MoviePage };

async function main(argv: readonly string[]): Promise<void> {
  const options = parseMovieArgs(argv);
  const input = resolve(options.input);
  const script = readShape(input);
  const audio = options.audio ? checkWav(options.audio) : undefined;
  const fontFolder = resolve(options.fonts ?? FONTS);
  if (/\bfont\b/.test(script) && !existsSync(fontFolder))
    throw new Error(`the fonts are not there: ${fontFolder} (see --fonts)`);
  const fonts = await loadFonts(script, localFonts(fontFolder));

  let target: MovieTarget | undefined;
  let browser: Browser | undefined;
  let encoder: Encoder | undefined;
  const stop = (): void => {
    encoder?.kill();
    if (target) dropTarget(target);
    browser?.process()?.kill("SIGKILL");
    process.exit(130);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    target = claimTarget(options.out, options.force, [
      input,
      ...(audio ? [audio] : []),
    ]);
    const bundle = await build({
      entryPoints: [join(import.meta.dirname, "movie-page.ts")],
      bundle: true,
      format: "esm",
      platform: "browser",
      // (Manifold's branch for Node, which a page never takes.)
      external: ["node:*"],
      write: false,
      logLevel: "silent",
    }).catch((error: unknown) => {
      throw new Error(
        `the page could not be bundled (run \`yarn build\` at the root first): ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    const code = bundle.outputFiles[0]?.text ?? "";

    browser = await puppeteer.launch({
      headless: true,
      args: [
        // Drawn in software: the same pixels whatever card the machine has.
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--force-color-profile=srgb",
        "--hide-scrollbars",
      ],
    });
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setViewport({
      width: options.width,
      height: options.height,
      deviceScaleFactor: 1,
    });
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const address = request.url();
      const answered =
        address === PAGE
          ? request.respond({
              contentType: "text/html",
              body: '<!doctype html><meta charset="utf-8"><style>body{margin:0}</style><body><script type="module" src="/page.js"></script>',
            })
          : address === SCRIPT
            ? request.respond({ contentType: "text/javascript", body: code })
            : /^(data|blob):/.test(address)
              ? request.continue()
              : request.abort();
      answered.catch(() => {});
    });
    await page.goto(PAGE);
    await page
      .waitForFunction("window.shapescriptMovie", { timeout: 60_000 })
      .catch(() => {
        throw new Error(
          `the page did not start${errors.length ? `: ${errors.join("; ")}` : ""}`,
        );
      });

    // (The job goes as an argument: nothing of it is made into code.)
    const job: MovieJob = {
      script,
      fonts,
      width: options.width,
      height: options.height,
      ground: options.ground,
    };
    const opened: MovieOpened = await page
      .evaluate(
        (given) => (window as unknown as Held).shapescriptMovie.open(given),
        job,
      )
      .catch((error: unknown) => {
        throw new Error(
          `the model could not be drawn: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
        );
      });
    if (opened.width !== options.width || opened.height !== options.height)
      throw new Error(
        `this browser draws ${opened.width}x${opened.height} at most, not ${options.width}x${options.height}: ask for a smaller --size`,
      );
    for (const warning of opened.warnings) console.error(`note: ${warning}`);
    if (opened.sound && !audio)
      console.error(
        "note: the model has sound, which is not rendered here: the movie is silent (--audio takes a WAV of it)",
      );

    const plan = planFrames(options, opened.duration);
    if (plan.to > opened.duration + 1e-6 && opened.duration > 0)
      console.error(
        `note: the motion ends at ${opened.duration.toFixed(3)} s: the frames after it hold its last pose`,
      );
    console.error(
      `${plan.count} frames, ${opened.width}x${opened.height} at ${plan.fps} a second (${plan.from} s to ${Number(plan.to.toFixed(6))} s)${options.draft ? ", draft" : ""}`,
    );

    encoder = startEncoder(options.ffmpeg, {
      plan,
      draft: options.draft,
      part: target.part,
      ...(audio ? { audio } : {}),
    });
    const show = process.stderr.isTTY;
    for (let index = 0; index < plan.count; index++) {
      const png = await page.evaluate(
        (time) => (window as unknown as Held).shapescriptMovie.frame(time),
        frameTime(plan, index),
      );
      await encoder.write(Buffer.from(png, "base64"));
      if (show && (index % 10 === 9 || index === plan.count - 1))
        process.stderr.write(`\rframe ${index + 1} / ${plan.count}`);
    }
    if (show) process.stderr.write("\n");
    await encoder.finish();
    encoder = undefined;
    if (errors.length)
      throw new Error(`the page failed while drawing: ${errors.join("; ")}`);

    const ffprobe = ffprobeBeside(options.ffmpeg);
    const { stdout } = await promisify(execFile)(
      ffprobe,
      probeArgs(target.part),
    ).catch((error: NodeJS.ErrnoException) => {
      throw new Error(
        error.code === "ENOENT"
          ? `ffprobe was not found (${ffprobe}), so the movie's frames could not be counted: it comes with ffmpeg`
          : `ffprobe could not read the movie: ${error.message}`,
      );
    });
    checkProbe(readProbe(stdout), plan, opened);
    commitTarget(target);
    console.log(
      `${target.out}  ${plan.count} frames, ${plan.seconds.toFixed(3)} s${audio ? ", with sound" : ""}`,
    );
  } catch (error) {
    encoder?.kill();
    if (target) dropTarget(target);
    throw error;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    const open = browser;
    if (open) {
      // (A page busy in a loop may not let go: the process is ended.)
      const kill = setTimeout(() => open.process()?.kill("SIGKILL"), 5_000);
      await open.close().catch(() => {});
      clearTimeout(kill);
    }
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  if (error instanceof UsageError) {
    if (error.message) console.error(`${error.message}\n`);
    console.error(USAGE);
    process.exitCode = error.message ? 2 : 0;
  } else {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
