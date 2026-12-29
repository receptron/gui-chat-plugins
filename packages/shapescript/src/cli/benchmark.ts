// `mulmo3d benchmark`: where a script's time goes, measured on this run. The
// model is built once in Node, as `check` builds it (read, made, reported
// on), then drawn in the page `render` uses: how long until the page can
// draw (the browser started and the model built in it), the first frame
// (shaders compiled, buffers sent to the GPU) and each frame after it, apart.
// A frame's time is to its PNG in Node's hands, as `render` and `movie` wait
// for it. Nothing is written.

import { sceneInfoOf } from "../shapescript/toThreeJS";
import { exposureAdvice } from "./exposureAdvice";
import { describeTrend, meterTrend, type MeterTrend } from "./meterTrend";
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
import type { PageDrawStats, PageJob } from "./page";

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

/** How the model is drawn in the page, and where its objects go. `drawables`
 *  is what the script made; `drawn` what the renderer is handed for them
 *  once repeats are drawn as runs; `frame.drawCalls` what a whole frame
 *  really cost, shadow maps and effects with it. */
export interface Drawing extends PageDrawStats {
  meterTrend?: MeterTrend;
  suggestedExposureKeys?: string[];
  trimmedExposureKeys?: string[];
  /** The draw calls instancing spares: `drawables` less `drawn`. */
  saved: number;
  /** The part of the model's objects drawn in runs, from 0 to 1. */
  instancedShare: number;
  /** What to change in the script, where something is worth changing. */
  recommendation?: string;
}

/** The fewest objects drawn one by one for one reason, and the least part
 *  of what is drawn they are, for a recommendation about them. */
export const ADVISED_OBJECTS = 50;
export const ADVISED_SHARE = 0.25;
/** How many times the model's objects a frame's draw calls are before the
 *  shadows and effects are named. */
export const ADVISED_REDRAWS = 3;

type AloneReason = Exclude<keyof PageDrawStats["alone"], "total" | "byName">;

const ALONE_ADVICE: Record<AloneReason, (count: number) => string> = {
  sameSizeAsAnother: (count) =>
    `${count} meshes are the size of another and still each a draw call of its own: repeats are drawn as one only with the same geometry and the same material. Give copies one material (the same color, roughness and so on, not one a copy), keep them opaque and unmirrored (no negative scale, no skew), and without a texture or shader of their own; \`scatter\` or a \`define\` used again makes them alike.`,
  uniqueShapes: (count) =>
    `${count} meshes are each a shape of their own, a draw call each: build what repeats from one definition (\`define\`, \`scatter\`, a \`for\` that makes the same shape) so it is drawn as one run, and join still detail that never repeats into fewer shapes (a \`union\`, or one \`mesh\`).`,
  moving: (count) =>
    `${count} objects are under \`animate\` blocks, which are never drawn as runs: keep what stands still outside the \`animate\`, and move fewer, larger shapes (join the parts of one moving thing).`,
  notOpaque: (count) =>
    `${count} objects are not opaque, so they are sorted and drawn one by one: make those that need not be seen through opaque (opacity 1), or join them into fewer shapes.`,
  notMeshes: (count) =>
    `${count} lines, points or sprites are a draw call each: join paths that are drawn alike into one, or draw fewer.`,
};

/** A page's draw stats with what they come to, and what to change where a
 *  reason holds many objects. */
export function drawingOf(stats: PageDrawStats): Drawing {
  const { alone, frame, drawn, drawables } = stats;
  const advice: string[] = [];
  const reasons = Object.keys(ALONE_ADVICE) as AloneReason[];
  const most = reasons.reduce((a, b) => (alone[b] > alone[a] ? b : a));
  if (alone[most] >= ADVISED_OBJECTS && alone[most] >= ADVISED_SHARE * drawn) {
    const where = alone.byName[0];
    advice.push(
      ALONE_ADVICE[most](alone[most]) +
        (where && where.objects >= ADVISED_SHARE * alone.total
          ? ` Most objects drawn alone are ${
              where.name === null ? "under no name" : `under "${where.name}"`
            } (${where.objects} of ${alone.total}).`
          : ""),
    );
  }
  if (
    frame &&
    drawn >= ADVISED_OBJECTS &&
    frame.drawCalls >= ADVISED_REDRAWS * drawn
  )
    advice.push(
      `A frame is ${frame.drawCalls} draw calls for ${drawn} objects: the model is drawn again for each shadow map and \`postprocess\` pass. Fewer lights that cast shadows, or shapes that cast none, cut it.`,
    );
  const trend = stats.profile && meterTrend(stats.profile);
  return {
    ...stats,
    ...(trend ? { meterTrend: trend } : {}),
    saved: drawables - drawn,
    instancedShare:
      drawables > 0 ? Math.round((stats.instances / drawables) * 100) / 100 : 0,
    ...(advice.length ? { recommendation: advice.join(" ") } : {}),
  };
}

export interface BenchmarkResult {
  backend?: "webgl" | "webgpu";
  webgpu?: import("./gpuProfile").GpuSample[];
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
  /** How the page draws the model: absent where no frame was drawn, or the
   *  page says nothing of it. */
  drawing?: Drawing;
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
      `Building the model takes ${ms} ms in Node (read ${build.parseMs}, made ${build.buildMs}, measured ${build.reportMs}), and the renderer builds it again. Make less of it (${model}): fewer CSG operations, lower detail, one shape repeated rather than many alike.`,
    startup: () =>
      `Starting the renderer and building the model takes ${ms} ms, once a command${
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
): Promise<RenderTimings & { draws?: PageDrawStats }> {
  const asked = now();
  let draws: PageDrawStats | undefined;
  let drawn: Omit<RenderTimings, "closeMs"> | undefined;
  let closing = asked;
  await frames(options, async (draw, views) => {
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
    // Of the model the page already built, and the last frame timed: no
    // frame is drawn for it, and a page that cannot say is not a failure.
    draws = await views?.draws?.().catch(() => undefined);
    closing = now();
  });
  if (!drawn) throw new Error("no frame was drawn");
  return {
    ...drawn,
    closeMs: rounded(now() - closing),
    ...(draws ? { draws } : {}),
  };
}

export interface BenchmarkOptions {
  backend?: "webgl" | "webgpu";
  meter?: boolean | "preview";
  profile?: boolean;
  script: string;
  fonts?: FontFaces;
  texture?: PageJob["texture"];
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
  const lens = sceneInfoOf(model).postprocess;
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

  const webgpu: import("./gpuProfile").GpuSample[] = [];
  let render: RenderTimings | null = null;
  let drawing: Drawing | undefined;
  let renderError: string | undefined;
  try {
    const { draws, ...timings } = await timeFrames(
      options.frames,
      {
        script,
        width,
        height,
        ...(options.meter ? { meter: options.meter } : {}),
        ...(options.profile ? { profile: true } : {}),
        ...(options.profile && options.backend === "webgpu"
          ? {
              onWebGPUProfile: (sample: import("./gpuProfile").GpuSample) =>
                webgpu.push(sample),
            }
          : {}),
        ...(fonts ? { fonts } : {}),
        ...(texture ? { texture } : {}),
        ...(terrain ? { terrain } : {}),
      },
      options.times ?? defaultTimes(report.duration),
      now,
    );
    render = timings;
    if (draws) drawing = drawingOf(draws);
    if (lens && drawing?.profile && options.meter) {
      const keys = exposureAdvice(drawing.profile, lens, report.duration);
      if (keys) drawing.suggestedExposureKeys = keys;
      const trimmed = exposureAdvice(
        drawing.profile,
        lens,
        report.duration,
        "trimmedMean",
      );
      if (trimmed) drawing.trimmedExposureKeys = trimmed;
    }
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
    ...(options.backend ? { backend: options.backend } : {}),
    ...(render && webgpu.length ? { webgpu } : {}),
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
    ...(drawing ? { drawing } : {}),
  };
}

const named = (name: string | null): string => name ?? "(no name)";

/** How the model is drawn, as lines for a person. */
export function describeDrawing(drawing: Drawing): string[] {
  const { alone, frame } = drawing;
  const why = (
    [
      ["moving", alone.moving],
      ["not opaque", alone.notOpaque],
      ["a shape of its own", alone.uniqueShapes],
      ["the size of another, not drawn with it", alone.sameSizeAsAnother],
      ["lines, points or sprites", alone.notMeshes],
    ] as const
  )
    .filter(([, count]) => count > 0)
    .map(([reason, count]) => `${count} ${reason}`);
  return [
    `drawing: ${drawing.drawables} objects in the model are drawn as ${drawing.drawn}: ${drawing.batches} instanced ${
      drawing.batches === 1 ? "run" : "runs"
    } of ${drawing.instances} (${Math.round(drawing.instancedShare * 100)}%), ${alone.total} one by one`,
    ...(frame
      ? [
          `  frame at ${seconds(frame.time)} s: ${frame.drawCalls} draw calls, ${frame.triangles} triangles (shadow maps, effects and overlays with them)`,
        ]
      : []),
    ...(drawing.largestBatches.length
      ? [
          `  largest runs: ${drawing.largestBatches
            .map(
              (run) =>
                `${named(run.name)} × ${run.instances} (${run.triangles} triangles each)`,
            )
            .join(", ")}`,
        ]
      : []),
    ...(why.length ? [`  one by one: ${why.join(", ")}`] : []),
    ...(alone.byName.length && alone.total > 1
      ? [
          `  most under: ${alone.byName
            .map((one) => `${named(one.name)} ${one.objects}`)
            .join(", ")}`,
        ]
      : []),
    ...(drawing.recommendation
      ? [`  recommendation: ${drawing.recommendation}`]
      : []),
  ];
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
          `startup (renderer and model): ${render.startupMs} ms`,
          `first frame: ${render.firstFrameMs} ms`,
          `frame after it: ${render.frameMs} ms (median of ${render.frames.length}, slowest ${render.slowestFrameMs} ms)`,
          ...render.frames.map(
            (each) => `  ${seconds(each.time)} s\t${each.ms} ms`,
          ),
          `renderer closed: ${render.closeMs} ms`,
        ]
      : [`frames: not measured: ${result.renderError}`]),
    ...(result.webgpu?.map((r, i) =>
      [
        i ? r.time + " s" : "first",
        ...Object.entries(r.cpuMs).map(
          ([key, v]) => key + " " + v.toFixed(2) + " ms",
        ),
        ...Object.entries(r.gpuMs).map(
          ([key, v]) =>
            "GPU " +
            key +
            " " +
            (v === null ? "unmeasured" : v.toFixed(3) + " ms"),
        ),
      ].join(" · "),
    ) ?? []),
    ...(result.drawing ? describeDrawing(result.drawing) : []),
    ...(result.drawing?.meterTrend
      ? [describeTrend(result.drawing.meterTrend)]
      : []),
    ...(result.drawing?.profile?.map((row, i) =>
      [
        i ? row.requestedTime + " s" : "first",
        ...(row.light
          ? [
              "mean Y " + row.light.mean.toFixed(4),
              "near black " + (100 * row.light.nearBlack).toFixed(1) + "%",
              "near white " + (100 * row.light.nearWhite).toFixed(1) + "%",
              "channel at max " +
                (100 * row.light.clippedChannel).toFixed(1) +
                "%",
              ...(row.light.changeStops === null
                ? []
                : [row.light.changeStops.toFixed(2) + " stops"]),
            ]
          : []),
        ...(row.programWork
          ? [
              `included: ${row.programWork.compiles} shader compiles, ${row.programWork.links} links, submission ${row.programWork.submissionMs.toFixed(2)} ms, link status ${row.programWork.linkStatusMs.toFixed(2)} ms`,
            ]
          : []),
        ...Object.entries(row.cpuMs).map(
          ([k, v]) => k + " " + v.toFixed(2) + " ms",
        ),
        "GPU " +
          (row.gpuMs === null ? "unmeasured" : row.gpuMs.toFixed(2) + " ms"),
      ].join(" · "),
    ) ?? []),
    `memory: about ${megabytes(memory.estimatedBytes)} of geometry; this process grew by ${megabytes(memory.measuredBuildBytes)} building it and held ${megabytes(memory.peakRssBytes)} at most (the browser's is not measured)`,
    ...(bottleneck
      ? [
          `bottleneck: ${bottleneck.phase}, ${bottleneck.ms} ms, ${Math.round(bottleneck.share * 100)}% of ${bottleneck.basis}`,
          bottleneck.advice,
        ]
      : ["bottleneck: not known: no frame was timed"]),
  ].join("\n");
}
