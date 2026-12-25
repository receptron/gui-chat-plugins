// `mulmo3d benchmark`: where a script's time goes, measured on this run. The
// model is built once in Node, as `check` builds it (read, made, reported
// on), then drawn in the page `render` uses: how long until the page can
// draw (the browser started and the model built in it), the first frame
// (shaders compiled, buffers sent to the GPU) and each frame after it, apart.
// A frame's time is to its PNG in Node's hands, as `render` and `movie` wait
// for it. Nothing is written.

import type { FontFaces } from "../render/fonts";
import { disposeObject3D } from "../shapescript/dispose";
import type { ShapeScriptUsage } from "../shapescript/diagnostics";
import type { Survey } from "../shapescript/survey";
import type { TextureAssets } from "../shapescript/textures";
import {
  buildScene,
  heldBytes,
  megabytes,
  reportScene,
  type CheckPassed,
} from "./check";
import type { WithFrames } from "./main";

/** The frame rate a motion's frames are counted at for the bottleneck. */
export const MOVIE_FPS = 24;

export interface BuildTimings {
  /** The script read into its tree. */
  parseMs: number;
  /** The tree made into the model. */
  buildMs: number;
  /** The model measured: its counts, warnings and duration. */
  reportMs: number;
  totalMs: number;
}

export interface RenderTimings {
  /** From asking for a page to one that can draw: the browser started, the
   *  page loaded and the model built in it. Once a command. */
  startupMs: number;
  /** The first frame drawn (at the first time): with its shaders compiled
   *  and its buffers and pictures sent to the GPU. Once a command. */
  firstFrameMs: number;
  /** The median of `frames`: what one more frame costs. */
  frameMs: number;
  slowestFrameMs: number;
  /** Each time asked for, drawn after the first frame, in the order given. */
  frames: { time: number; ms: number }[];
  /** The browser closed. */
  closeMs: number;
}

export type BottleneckPhase = "build" | "startup" | "firstFrame" | "frames";

export interface Bottleneck {
  phase: BottleneckPhase;
  /** What the phase costs for `basis`. */
  ms: number;
  /** Its part of the whole, from 0 to 1. */
  share: number;
  /** What the costs are of: one still, or every frame of the motion. */
  basis: string;
  /** What to change. */
  advice: string;
}

export interface BenchmarkResult {
  /** False where no frame could be drawn: the build was timed, the frames
   *  asked for were not, and the rest is a partial result. */
  ok: boolean;
  width: number;
  height: number;
  duration: number;
  counts: CheckPassed["counts"];
  memory: CheckPassed["memory"] & {
    /** The most memory this Node process held at once (its resident set):
     *  the engine and the model in it, not the browser's. */
    peakRssBytes: number;
  };
  usage?: ShapeScriptUsage;
  build: BuildTimings;
  /** Null where no frame could be drawn: `renderError` says why. */
  render: RenderTimings | null;
  renderError?: string;
  /** Null with `render`: the costliest phase is not known from the build
   *  alone. */
  bottleneck: Bottleneck | null;
}

const rounded = (ms: number): number => Math.round(ms * 100) / 100;

/** Seconds as written for a person: six digits that count, so a motion of
 *  a few milliseconds is not shown as 0. */
const seconds = (time: number): number => Number(time.toPrecision(6));

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/** The times drawn when none are given: the start, the middle and the end
 *  of the motion, or the one frame of a model that stands still. They are
 *  not rounded: a motion shorter than a hundredth of a second has three
 *  times too. */
export const defaultTimes = (duration: number): number[] =>
  duration > 0 ? [0, duration / 2, duration] : [0];

/** The phase that costs most, and what shortens it. For a model that moves
 *  the frames are those of its whole motion at `MOVIE_FPS`; for one that
 *  stands still a picture is the first frame, and no frame follows. */
export function bottleneckOf(
  measured: Pick<
    BenchmarkResult,
    "build" | "duration" | "counts" | "width" | "height"
  > & { render: RenderTimings },
): Bottleneck {
  const { build, render, duration, counts, width, height } = measured;
  const frameCount =
    duration > 0 ? Math.max(1, Math.round(duration * MOVIE_FPS)) : 0;
  const costs: Record<BottleneckPhase, number> = {
    build: build.totalMs,
    startup: render.startupMs,
    firstFrame: render.firstFrameMs,
    frames: render.frameMs * frameCount,
  };
  const phases = Object.keys(costs) as BottleneckPhase[];
  const phase = phases.reduce((most, each) =>
    costs[each] > costs[most] ? each : most,
  );
  const total = phases.reduce((sum, each) => sum + costs[each], 0);
  const ms = rounded(costs[phase]);
  const model = `${counts.triangles} triangles${
    counts.objects === undefined
      ? ""
      : `, ${counts.objects} objects, ${counts.drawnVertices} drawn vertices`
  }`;
  const advice: Record<BottleneckPhase, () => string> = {
    build: () =>
      `Building the model takes ${ms} ms in Node (read ${build.parseMs}, made ${build.buildMs}, measured ${build.reportMs}), and the page builds it again. Make less of it (${model}): fewer CSG operations, lower detail, one shape repeated rather than many alike.`,
    startup: () =>
      `Starting the browser and building the model in its page takes ${ms} ms, once a command${
        build.totalMs * 2 >= costs.startup
          ? `; about ${build.totalMs} ms of it is the model's own build, so a lighter model (${model}) shortens it`
          : ", and little of it is the model"
      }. Ask for several frames in one command (render --times, or movie) rather than a command a frame.`,
    firstFrame: () =>
      `The first frame takes ${ms} ms against ${render.frameMs} ms for one after it: shaders are compiled and buffers sent to the GPU once a command. Fewer different materials, lights with shadows and pictures shorten it; so do several frames in one command.`,
    frames: () =>
      `A frame takes ${render.frameMs} ms at ${width} × ${height}, so the motion's ${frameCount} frames at ${MOVIE_FPS} fps take about ${rounded(ms / 1000)} s. Lower --width and --height or movie's --fps, or draw less in a frame (${model}): fewer shadows and effects, lower detail.`,
  };
  return {
    phase,
    ms,
    share: total > 0 ? Math.round((costs[phase] / total) * 100) / 100 : 0,
    basis: frameCount
      ? `a movie of the motion: ${frameCount} frames at ${MOVIE_FPS} fps`
      : "one still",
    advice: advice[phase](),
  };
}

async function timeFrames(
  frames: WithFrames,
  options: Parameters<WithFrames>[0],
  times: readonly number[],
  now: () => number,
): Promise<RenderTimings> {
  const asked = now();
  let drawn: Omit<RenderTimings, "closeMs"> | undefined;
  let closing = asked;
  await frames(options, async (draw) => {
    const startupMs = rounded(now() - asked);
    const timed = async (time: number): Promise<number> => {
      const from = now();
      await draw(time);
      return rounded(now() - from);
    };
    const firstFrameMs = await timed(times[0] as number);
    const each: RenderTimings["frames"] = [];
    for (const time of times) each.push({ time, ms: await timed(time) });
    const all = each.map((one) => one.ms);
    drawn = {
      startupMs,
      firstFrameMs,
      frameMs: rounded(median(all)),
      slowestFrameMs: Math.max(...all),
      frames: each,
    };
    closing = now();
  });
  if (!drawn) throw new Error("no frame was drawn");
  return { ...drawn, closeMs: rounded(now() - closing) };
}

export interface BenchmarkOptions {
  script: string;
  fonts?: FontFaces;
  /** `texture.png`, as a PNG data URL: an imported part's picture. */
  texture?: string;
  /** The pictures the build in Node may name (it draws none): this build's
   *  alone, in place of the package-wide set. */
  textures?: TextureAssets;
  /** The survey a `terrain` block draws. */
  terrain?: Survey;
  width: number;
  height: number;
  /** The times to draw: `defaultTimes` of the motion without them. */
  times?: readonly number[];
  frames: WithFrames;
  /** A failure to draw, in words. */
  said?: (error: unknown) => string;
  /** Milliseconds from any fixed moment (`performance.now`). */
  now?: () => number;
}

/** Times a script's build and its frames. Throws a `ScriptError` for one
 *  that does not build; a page that cannot draw is `ok: false` with the
 *  build's times, `renderError` and no bottleneck. */
export async function benchmarkScript(
  options: BenchmarkOptions,
): Promise<BenchmarkResult> {
  const { script, fonts, texture, terrain, width, height } = options;
  const now = options.now ?? (() => performance.now());
  const before = heldBytes();
  const started = now();
  let parsedAt = started;
  const model = buildScene(
    script,
    fonts,
    () => {
      parsedAt = now();
    },
    options.textures,
    terrain,
  );
  let report: CheckPassed;
  let build: BuildTimings;
  try {
    const builtAt = now();
    report = reportScene(model, before);
    const reportedAt = now();
    build = {
      parseMs: rounded(parsedAt - started),
      buildMs: rounded(builtAt - parsedAt),
      reportMs: rounded(reportedAt - builtAt),
      totalMs: rounded(reportedAt - started),
    };
  } finally {
    disposeObject3D(model);
  }

  let render: RenderTimings | null = null;
  let renderError: string | undefined;
  try {
    render = await timeFrames(
      options.frames,
      {
        script,
        width,
        height,
        ...(fonts ? { fonts } : {}),
        ...(texture ? { texture } : {}),
        ...(terrain ? { terrain } : {}),
      },
      options.times ?? defaultTimes(report.duration),
      now,
    );
  } catch (error) {
    renderError = (options.said ?? String)(error);
  }

  const measured = {
    width,
    height,
    duration: report.duration,
    counts: report.counts,
    build,
  };
  return {
    ok: render !== null,
    ...measured,
    render,
    memory: {
      ...report.memory,
      // (`maxRSS` is in kilobytes.)
      peakRssBytes: process.resourceUsage().maxRSS * 1024,
    },
    ...(report.usage ? { usage: report.usage } : {}),
    ...(renderError === undefined ? {} : { renderError }),
    bottleneck: render ? bottleneckOf({ ...measured, render }) : null,
  };
}

/** A benchmark as lines for a person. */
export function describeBenchmark(
  file: string,
  result: BenchmarkResult,
): string {
  const { build, render, counts, memory, bottleneck } = result;
  return [
    `${file}: ${result.width} × ${result.height}, duration ${seconds(result.duration)} s`,
    `counts: ${counts.meshes} meshes, ${counts.paths} paths, ${counts.triangles} triangles${
      counts.objects === undefined
        ? ""
        : `, ${counts.objects} objects, ${counts.vertices} vertices (${counts.drawnVertices} drawn)`
    }`,
    `build (Node): ${build.totalMs} ms: read ${build.parseMs}, made ${build.buildMs}, measured ${build.reportMs}`,
    ...(render
      ? [
          `startup (browser, page and the model built in it): ${render.startupMs} ms`,
          `first frame: ${render.firstFrameMs} ms`,
          `frame after it: ${render.frameMs} ms (median of ${render.frames.length}, slowest ${render.slowestFrameMs} ms)`,
          ...render.frames.map(
            (each) => `  ${seconds(each.time)} s\t${each.ms} ms`,
          ),
          `browser closed: ${render.closeMs} ms`,
        ]
      : [`frames: not measured: ${result.renderError}`]),
    `memory: about ${megabytes(memory.estimatedBytes)} of geometry; this process grew by ${megabytes(memory.measuredBuildBytes)} building it and held ${megabytes(memory.peakRssBytes)} at most (the browser's is not measured)`,
    ...(bottleneck
      ? [
          `bottleneck: ${bottleneck.phase}, ${bottleneck.ms} ms, ${Math.round(bottleneck.share * 100)}% of ${bottleneck.basis}`,
          bottleneck.advice,
        ]
      : ["bottleneck: not known: no frame was timed"]),
  ].join("\n");
}
