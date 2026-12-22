// One `.shape` file, or one movie of shots cut from several (a `.movie.json`:
// what `compileMovie` takes, or what it made), to one MP4, on this machine
// and nowhere else: each scene is drawn by the view's own stage in a headless
// Chrome (puppeteer), stood at each frame's time with the stage's own seek,
// two scenes laid over each other in a transition, and the frames are handed
// to ffmpeg. No clock is read: frame k is the model at `from + k / fps`, so
// the same script gives the same frames however long each takes to draw.
//
//   yarn build   (at the root: the page is bundled from the built engine)
//   yarn tsx scripts/render-movie.ts model.shape -o model.mp4
//   yarn tsx scripts/render-movie.ts film.movie.json --audio music.shape
//   yarn tsx scripts/render-movie.ts film.movie.json --audio film.cues.json
//
// The page reaches no network: its requests are answered here, and only the
// page itself and its script are. Usage and options: MOVIE.md.
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { compileMovie } from "@gui-chat-plugin/shapescript";
import { build } from "esbuild";
import puppeteer, { type Browser } from "puppeteer";
import { loadFonts, type Faces } from "../src/fonts";
import type {
  MovieJob,
  MovieOpened,
  MoviePage,
  MovieShown,
} from "./movie-page";
import { shutterOffsets } from "./movieBlur";
import { readCues, soundOfCues } from "./movieCues";
import {
  USAGE,
  UsageError,
  boardPanels,
  checkProbe,
  checkSound,
  checkWav,
  claimTarget,
  commitTarget,
  distinctShown,
  dropTarget,
  ffprobeBeside,
  frameTime,
  isCues,
  localFonts,
  movieBlurShown,
  movieShown,
  ownSoundAt,
  parseMovieArgs,
  planFrames,
  planMovie,
  probeArgs,
  readMovie,
  readProbe,
  readShape,
  shapeBlurShown,
  sheetLayout,
  soundOf,
  soundProbeArgs,
  spreadFrames,
  startEncoder,
  type Encoder,
  type FramePlan,
  type MovieTarget,
} from "./movieExport";

const PAGE = "https://movie.invalid/";
const SCRIPT = `${PAGE}page.js`;
const FONTS = join(
  import.meta.dirname,
  "../../share-site/worker/public/fonts/v1",
);
/** Scenes open at once, each a WebGL context of its own: a frame needs two
 *  at most, and a browser gives only so many. */
const MOST_OPEN = 4;

type Held = Window & { shapescriptMovie: MoviePage };

async function main(argv: readonly string[]): Promise<void> {
  const options = parseMovieArgs(argv);
  const input = resolve(options.input);
  const movie = options.movie ? readMovie(input) : undefined;
  // (A `.shape` is one scene, named "".)
  const scenes =
    movie?.scenes ?? new Map([["", { path: input, script: readShape(input) }]]);
  const scored =
    options.audio && extname(options.audio).toLowerCase() === ".shape"
      ? resolve(options.audio)
      : undefined;
  const score = scored ? readShape(scored, "the score") : undefined;
  const cued =
    options.audio && isCues(options.audio) ? resolve(options.audio) : undefined;
  const cues = cued ? readCues(cued) : undefined;
  let audio =
    options.audio && !scored && !cued ? checkWav(options.audio) : undefined;
  /** Where in a frame its pictures are taken: one, unless motion blur was
   *  asked for. */
  const offsets = shutterOffsets(options.shutter, options.samples);
  const fontFolder = resolve(options.fonts ?? FONTS);
  const faces = new Map<string, Faces>();
  for (const [name, { script }] of scenes) {
    if (/\bfont\b/.test(script) && !existsSync(fontFolder))
      throw new Error(`the fonts are not there: ${fontFolder} (see --fonts)`);
    faces.set(name, await loadFonts(script, localFonts(fontFolder)));
  }

  const reading = [
    input,
    ...[...scenes.values()].map((scene) => scene.path),
    ...(scored ? [scored] : []),
    ...(cued ? [cued] : []),
    ...[...(cues?.sources.values() ?? [])].map((source) => source.path),
    ...(audio ? [audio] : []),
  ];
  let target: MovieTarget | undefined;
  let sheet: MovieTarget | undefined;
  let made: string | undefined;
  let browser: Browser | undefined;
  let encoder: Encoder | undefined;
  const drop = (): void => {
    encoder?.kill();
    if (target) dropTarget(target);
    if (sheet) dropTarget(sheet);
    if (made) rmSync(made, { recursive: true, force: true });
  };
  const stop = (): void => {
    drop();
    browser?.process()?.kill("SIGKILL");
    process.exit(130);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    if (options.out) target = claimTarget(options.out, options.force, reading);
    if (options.storyboard)
      sheet = claimTarget(options.storyboard, options.force, reading);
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

    // The scenes open in the page, the one used longest ago first: it is
    // closed for another where there are more than a browser draws at once.
    const live: string[] = [];
    const known = new Map<string, MovieOpened>();
    const open = async (name: string): Promise<MovieOpened> => {
      const at = live.indexOf(name);
      const before = known.get(name);
      if (at >= 0 && before) {
        live.push(...live.splice(at, 1));
        return before;
      }
      const old = live.length >= MOST_OPEN ? live.shift() : undefined;
      if (old !== undefined)
        await page.evaluate((scene) => {
          (window as unknown as Held).shapescriptMovie.close(scene);
        }, old);
      const said = name ? `scene "${name}"` : "the model";
      // (The job goes as an argument: nothing of it is made into code.)
      const job: MovieJob = {
        scene: name,
        script: scenes.get(name)?.script ?? "",
        fonts: faces.get(name) ?? {},
        width: options.width,
        height: options.height,
        ground: options.ground,
      };
      const opened = await page
        .evaluate(
          (given) => (window as unknown as Held).shapescriptMovie.open(given),
          job,
        )
        .catch((error: unknown) => {
          throw new Error(
            `${said} could not be drawn: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
          );
        });
      if (opened.width !== options.width || opened.height !== options.height)
        throw new Error(
          `this browser draws ${opened.width}x${opened.height} at most, not ${options.width}x${options.height}: ask for a smaller --size`,
        );
      if (!before)
        for (const warning of opened.warnings)
          console.error(`note: ${name ? `${name}: ` : ""}${warning}`);
      live.push(name);
      known.set(name, opened);
      return opened;
    };
    /** Has the scenes of a frame open before the page draws it. */
    const ready = async (shown: MovieShown): Promise<MovieShown> => {
      for (const layer of shown.layers)
        if (layer.weight > 0) await open(layer.scene);
      return shown;
    };

    // Every scene is drawn once before the first frame: what is wrong with
    // one is told now, and a movie's shots are checked against how long each
    // scene really plays.
    for (const name of scenes.keys()) await open(name);
    let plan: FramePlan;
    let shownAt: (index: number) => MovieShown;
    /** A frame's pictures: more than one where it has motion blur. */
    let blurAt: (index: number) => MovieShown[];
    /** Seconds the whole of it lasts, whatever part is rendered. */
    let whole: number;
    let panels: { label: string; index: number }[];
    /** Where the movie's own sound is in its one scene's: none for a movie
     *  of several shots. */
    let own: { scene: string; from: number } | undefined;
    if (movie) {
      const durations = Object.fromEntries(
        [...known]
          .filter(([, opened]) => opened.duration > 0)
          .map(([name, opened]) => [name, opened.duration]),
      );
      const timeline = compileMovie(movie.spec, { durations });
      const frames = planMovie(timeline, {
        fps: options.fpsAsked ? options.fps : undefined,
        from: options.from,
        to: options.to,
        shot: options.shot,
      });
      plan = frames;
      shownAt = (index) => movieShown(timeline, frames.first + index);
      blurAt = (index) =>
        movieBlurShown(timeline, frames.first + index, offsets);
      whole = timeline.seconds;
      panels = boardPanels(timeline, frames, options.panels).map((panel) => ({
        label: panel.label,
        index: panel.frame - frames.first,
      }));
      const at = ownSoundAt(timeline);
      const scene = timeline.shots[0]?.scene;
      if (at !== undefined && scene !== undefined)
        own = { scene, from: at + frames.from };
      console.error(
        `${timeline.shots.length} shots, ${timeline.transitions.length} transitions, ${timeline.frames} frames in all`,
      );
    } else {
      const duration = known.get("")?.duration ?? 0;
      const frames = planFrames(options, duration);
      plan = frames;
      shownAt = (index) => ({
        layers: [{ scene: "", time: frameTime(frames, index), weight: 1 }],
      });
      blurAt = (index) => shapeBlurShown(frames, index, offsets);
      whole = Math.max(duration, frames.to);
      panels = spreadFrames(frames.count, options.panels).map((index) => ({
        label: `${frameTime(frames, index).toFixed(2)} s`,
        index,
      }));
      own = { scene: "", from: frames.from };
      if (frames.to > duration + 1e-6 && duration > 0)
        console.error(
          `note: the motion ends at ${duration.toFixed(3)} s: the frames after it hold its last pose`,
        );
    }
    console.error(
      `${plan.count} frames, ${options.width}x${options.height} at ${plan.fps} a second (${Number(plan.from.toFixed(6))} s to ${Number(plan.to.toFixed(6))} s)${options.draft ? ", draft" : ""}${offsets.length > 1 ? `, each the mean of ${offsets.length} pictures over ${options.shutter} of a frame` : ""}`,
    );

    // The sound: a WAV as it is, a score rendered here, or (for one scene
    // played straight) the scene's own.
    let audioFrom: number | undefined;
    const wav = (bytes: Uint8Array): string => {
      made = mkdtempSync(join(tmpdir(), "render-movie-"));
      const path = join(made, "sound.wav");
      writeFileSync(path, bytes, { mode: 0o600 });
      return path;
    };
    const unheard = (count: number): void => {
      if (count)
        console.error(
          `note: ${count} spoken line${count === 1 ? " has" : "s have"} no recorded sound, and only a page speaks them: not in the movie`,
        );
    };
    const sounding = [...known].some(([, opened]) => opened.sound);
    if (!target) {
      audio = undefined;
    } else if (score !== undefined) {
      const sound = await soundOf(score);
      if (!sound)
        throw new Error(
          `the score has no sound to render: ${scored} (a jingle, impact sounds or recorded lines, in a model that moves)`,
        );
      unheard(sound.unheard);
      audio = wav(sound.wav);
    } else if (cues) {
      // (Mixed for the whole timeline and cut to this part: the WAV begins
      // at the movie's first frame, so nothing more is cut from its start.)
      const sound = await soundOfCues(cues, {
        duration: Math.max(whole, plan.to),
        from: plan.from,
        until: plan.to,
      });
      unheard(sound.unheard);
      audio = wav(sound.wav);
      audioFrom = 0;
    } else if (!audio && !options.silent && sounding) {
      const sound =
        own && known.get(own.scene)?.sound
          ? await soundOf(scenes.get(own.scene)?.script ?? "").catch(
              (error: unknown) => {
                console.error(
                  `note: the sound could not be rendered: ${error instanceof Error ? error.message : String(error)}`,
                );
                return undefined;
              },
            )
          : undefined;
      if (own && sound && own.from < sound.seconds) {
        unheard(sound.unheard);
        audio = wav(sound.wav);
        audioFrom = own.from;
      } else {
        console.error(
          own
            ? "note: the model's sound has nothing to render here: the movie is silent"
            : "note: the scenes have sound, which a movie of several shots does not take from them: the movie is silent (--audio takes a WAV, or a .shape with the score)",
        );
      }
    }

    const show = process.stderr.isTTY;
    if (sheet) {
      const layout = sheetLayout(panels.length, options);
      await page.evaluate(
        (given) => (window as unknown as Held).shapescriptMovie.sheet(given),
        layout,
      );
      for (const [index, panel] of panels.entries())
        await page.evaluate(
          (at, label, shown) =>
            (window as unknown as Held).shapescriptMovie.panel(
              at,
              label,
              shown,
            ),
          index,
          panel.label,
          await ready(shownAt(panel.index)),
        );
      const png = await page.evaluate(() =>
        (window as unknown as Held).shapescriptMovie.sheetPng(),
      );
      writeFileSync(sheet.part, Buffer.from(png, "base64"));
    }

    if (target) {
      encoder = startEncoder(options.ffmpeg, {
        plan,
        draft: options.draft,
        part: target.part,
        ...(audio ? { audio } : {}),
        ...(audioFrom === undefined ? {} : { audioFrom }),
      });
      for (let index = 0; index < plan.count; index++) {
        // (With no motion blur, a frame is its one picture, as ever.)
        const pictures =
          offsets.length > 1 ? distinctShown(blurAt(index)) : [shownAt(index)];
        const [only] = pictures;
        for (const picture of pictures) await ready(picture);
        const png =
          only && pictures.length === 1
            ? await page.evaluate(
                (shown) =>
                  (window as unknown as Held).shapescriptMovie.frame(shown),
                only,
              )
            : await page.evaluate(
                (shown) =>
                  (window as unknown as Held).shapescriptMovie.blurred(shown),
                pictures,
              );
        await encoder.write(Buffer.from(png, "base64"));
        if (show && (index % 10 === 9 || index === plan.count - 1))
          process.stderr.write(`\rframe ${index + 1} / ${plan.count}`);
      }
      if (show) process.stderr.write("\n");
      await encoder.finish();
      encoder = undefined;
    }
    if (errors.length)
      throw new Error(`the page failed while drawing: ${errors.join("; ")}`);

    let length: number | undefined;
    if (target) {
      const ffprobe = ffprobeBeside(options.ffmpeg);
      const probe = async (args: string[]): Promise<string> =>
        (
          await promisify(execFile)(ffprobe, args).catch(
            (error: NodeJS.ErrnoException) => {
              throw new Error(
                error.code === "ENOENT"
                  ? `ffprobe was not found (${ffprobe}), so the movie's frames could not be counted: it comes with ffmpeg`
                  : `ffprobe could not read the movie: ${error.message}`,
              );
            },
          )
        ).stdout;
      checkProbe(readProbe(await probe(probeArgs(target.part))), plan, options);
      // (Asked for sound: it is there, and as long as the picture.)
      if (audio)
        length = checkSound(await probe(soundProbeArgs(target.part)), plan);
    }
    if (sheet) {
      commitTarget(sheet);
      console.log(`${sheet.out}  ${panels.length} stills`);
    }
    if (target) {
      commitTarget(target);
      console.log(
        `${target.out}  ${plan.count} frames, ${plan.seconds.toFixed(3)} s${length === undefined ? "" : `, with ${length.toFixed(3)} s of sound`}`,
      );
    }
  } catch (error) {
    drop();
    throw error;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    if (made) rmSync(made, { recursive: true, force: true });
    const running = browser;
    if (running) {
      // (A page busy in a loop may not let go: the process is ended.)
      const kill = setTimeout(() => running.process()?.kill("SIGKILL"), 5_000);
      await running.close().catch(() => {});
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
