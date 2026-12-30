import { createVertexCache } from "./vertexCache";
// `mulmo3d check`: a script built once in Node, with the engine's own parser
// and converter, and what it came to as data: the mistake and where it is, or
// the model's counts, an estimate of its geometry's memory beside what the
// process was measured to grow by, its duration and what the engine warned of. Nothing is drawn, read or fetched.

import type * as THREE from "three";
import { diagnosticOf, furtherFailures } from "../core/diagnose";
import type { ShapeScriptDiagnostic } from "../core/types";
import type { FontFaces } from "../render/fonts";
import {
  describeWarnings,
  isMotionWarning,
  type MotionWarning,
  type ShapeScriptUsage,
} from "../shapescript/diagnostics";
import { lineAudioOf } from "../shapescript/dialogue";
import { disposeObject3D } from "../shapescript/dispose";
import { parseShapeScript } from "../shapescript/parser";
import { animationOf } from "../shapescript/pose";
import { shapeReportOf } from "../shapescript/report";
import type { Survey } from "../shapescript/survey";
import type { TextureAssets } from "../shapescript/textures";
import {
  astToThreeJS,
  sceneInfoOf,
  type ShapeScriptSceneInfo,
  type ConversionOptions,
} from "../shapescript/toThreeJS";

/** How many motion warnings are said: the material ones first. */
export const MOST_MOTION_WARNINGS = 8;
/** The most characters of a failing line that are quoted. */
const MOST_SOURCE = 200;

/** A diagnostic with the line it is on, as written. */
export type LocatedDiagnostic = Omit<ShapeScriptDiagnostic, "related"> & {
  source?: string;
};

export interface CheckFailed {
  ok: false;
  error: LocatedDiagnostic;
  /** Other statements that fail too (`furtherFailures`). */
  related: LocatedDiagnostic[];
}

export interface CheckPassed {
  vertexCache?: {
    name: string;
    frames: number;
    duration: number;
    vertices: number;
    triangles: number;
    positionBytes: number;
    bounds: number[][];
  };
  ok: true;
  /** The length of the model's motion in seconds: 0 for one that is still. */
  duration: number;
  /** Width, height and depth of what is drawn: null when nothing is. */
  size: [number, number, number] | null;
  counts: {
    meshes: number;
    paths: number;
    triangles: number;
    /** The geometries the meshes and paths are drawn with, one that several
     *  share counted once: a loop of one shape is 1, however many it draws. */
    geometries: number;
    objects?: number;
    vertices?: number;
    drawnVertices?: number;
  };
  /** The model's vertex and index buffers, each shared one counted once: a
   *  viewer holds about as much again on the GPU. */
  memory: {
    estimatedBytes: number;
    /** What this process's JavaScript heap and array buffers
     *  (`process.memoryUsage()`: `heapUsed` + `arrayBuffers`) grew by from
     *  before the model was built to after it was reported on, the model
     *  still held. Measured on this run, so it varies with garbage
     *  collection: not a peak, and not a limit anywhere. */
    measuredBuildBytes: number;
  };
  /** Whether `mulmo3d audio` has anything to render. */
  sound: boolean;
  /** What to correct or tell the user about (the report's own). */
  warnings: string[];
  /** Commands the engine took and did not draw, by kind. */
  notRendered: string[];
  /** `warning` before `info`, most serious first, at most
   *  `MOST_MOTION_WARNINGS`. */
  motionWarnings: MotionWarning[];
  motionWarningsOmitted: number;
  usage?: ShapeScriptUsage;
  /** Every `print`. */
  logs: string[];
}

export type CheckResult = CheckPassed | CheckFailed;

/** A script that did not build, as its diagnostic. */
export class ScriptError extends Error {
  override name = "ScriptError";
  constructor(readonly failed: CheckFailed) {
    super(failed.error.message);
  }
}

function located(
  diagnostic: ShapeScriptDiagnostic,
  lines: readonly string[],
): LocatedDiagnostic {
  const source =
    diagnostic.line === undefined ? undefined : lines[diagnostic.line - 1];
  return {
    ...diagnostic,
    ...(source?.trim() ? { source: source.slice(0, MOST_SOURCE) } : {}),
  };
}

function failureOf(script: string, cause: unknown): CheckFailed {
  const lines = script.split(/\r?\n/);
  return {
    ok: false,
    error: located(diagnosticOf(cause, "EVALUATION_ERROR", script), lines),
    related: furtherFailures(script, cause).map((each) => located(each, lines)),
  };
}

/** The model of a script, without its pictures. Throws a `ScriptError`.
 *  `parsed` is told when the script is read and the model not yet made.
 *  `textures` are the pictures this one build may name, in place of the
 *  package-wide set (`setTextureAssets`), which no build here changes.
 *  `terrain` is the survey its `terrain` block draws. */
export function buildScene(
  script: string,
  fonts?: FontFaces,
  parsed?: () => void,
  textures?: TextureAssets,
  terrain?: Survey,
  authoring = false,
  physicsSolver?: ConversionOptions["physicsSolver"],
  localModel?: [string, THREE.Group],
): THREE.Group {
  try {
    const ast = parseShapeScript(script, { authoring });
    parsed?.();
    return astToThreeJS(ast, {
      localCrowd: process.env.MULMO3D_LOCAL_CROWD === "1",
      drawTextures: false,
      ...(physicsSolver ? { physicsSolver } : {}),
      ...(fonts ? { fonts } : {}),
      ...(textures ? { textures } : {}),
      models: new Map<string, THREE.Group>([
        ...(localModel ? [localModel] : []),
        ...(terrain ? [["terrain.zip", terrain] as const] : []),
      ]),
    });
  } catch (cause) {
    throw new ScriptError(failureOf(script, cause));
  }
}

/** What a script's sound and motion are made from, the model released. */
export function sceneOf(
  script: string,
  fonts?: FontFaces,
  textures?: TextureAssets,
  terrain?: Survey,
  physicsSolver?: ConversionOptions["physicsSolver"],
  localModel?: [string, THREE.Group],
): { info: ShapeScriptSceneInfo; duration: number } {
  const model = buildScene(
    script,
    fonts,
    undefined,
    textures,
    terrain,
    false,
    physicsSolver,
    localModel,
  );
  try {
    return {
      info: sceneInfoOf(model),
      duration: animationOf(model)?.duration ?? 0,
    };
  } finally {
    disposeObject3D(model);
  }
}

/** The bytes of a model's vertex and index buffers, and how many geometries
 *  they are. */
function geometriesOf(model: THREE.Object3D): { bytes: number; count: number } {
  const seen = new Set<unknown>();
  let bytes = 0;
  model.traverse((object) => {
    const { geometry } = object as Partial<THREE.Mesh>;
    if (geometry && !seen.has(geometry)) {
      seen.add(geometry);
      for (const attribute of Object.values(geometry.attributes))
        bytes += (attribute.array as ArrayBufferView).byteLength;
      bytes +=
        (geometry.getIndex()?.array as ArrayBufferView | undefined)
          ?.byteLength ?? 0;
    }
    const { instanceMatrix } = object as Partial<THREE.InstancedMesh>;
    if (instanceMatrix)
      bytes += (instanceMatrix.array as ArrayBufferView).byteLength;
  });
  return { bytes, count: seen.size };
}

/** The JavaScript heap and the array buffers of this process, in bytes. */
export function heldBytes(): number {
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return heapUsed + arrayBuffers;
}

export function checkScript(
  script: string,
  fonts?: FontFaces,
  textures?: TextureAssets,
  terrain?: Survey,
  authoring = true,
  vertexCache?: string,
  localModel?: [string, THREE.Group],
): CheckResult {
  const before = heldBytes();
  let model: THREE.Group;
  try {
    model = buildScene(
      script,
      fonts,
      undefined,
      textures,
      terrain,
      authoring,
      undefined,
      localModel,
    );
  } catch (error) {
    if (error instanceof ScriptError) return error.failed;
    throw error;
  }
  try {
    if (vertexCache === undefined) return reportScene(model, before);
    let take;
    try {
      take = createVertexCache(vertexCache);
    } catch (error) {
      return {
        ok: false,
        error: diagnosticOf(error, "EVALUATION_ERROR", ""),
        related: [],
      };
    }
    model.add(take.mesh);
    const report = reportScene(model, before);
    report.duration = Math.max(report.duration, take.duration);
    const vertices = take.mesh.geometry.getAttribute("position").count;
    if (report.counts.vertices !== undefined)
      report.counts.vertices += vertices;
    if (report.counts.drawnVertices !== undefined)
      report.counts.drawnVertices += vertices;
    if (report.counts.objects !== undefined) report.counts.objects++;
    report.vertexCache = {
      name: take.mesh.name,
      frames: take.frameCount,
      duration: take.duration,
      vertices,
      triangles: (take.mesh.geometry.index?.count ?? 0) / 3,
      positionBytes: vertices * 3 * 4 * take.frameCount,
      bounds: [take.bounds.min.toArray(), take.bounds.max.toArray()],
    };
    return report;
  } finally {
    disposeObject3D(model);
  }
}

/** What a built model comes to. `before` is `heldBytes()` from before it
 *  was built. The model is the caller's to release. */
export function reportScene(model: THREE.Group, before: number): CheckPassed {
  const info = sceneInfoOf(model);
  const report = shapeReportOf(model);
  const motion = info.motionWarnings ?? [];
  const kept = [
    ...motion.filter((each) => each.severity === "warning"),
    ...motion.filter((each) => each.severity !== "warning"),
  ].slice(0, MOST_MOTION_WARNINGS);
  // A motion warning is said once, as data: not among the sentences too.
  const rest = motion.length
    ? info.warnings.filter((each) => !isMotionWarning(each))
    : info.warnings;
  const omitted = (info.omittedWarnings ?? []).filter(
    (each) => !motion.length || !isMotionWarning(each.like),
  );
  const { usage } = info;
  const duration = animationOf(model)?.duration ?? 0;
  const { bytes: estimatedBytes, count: geometries } = geometriesOf(model);
  const measuredBuildBytes = Math.max(0, heldBytes() - before);
  return {
    ok: true,
    duration,
    size: report.size,
    counts: {
      meshes: report.meshes,
      paths: report.paths,
      triangles: report.triangles,
      geometries,
      ...(usage
        ? {
            objects: usage.objects.used,
            vertices: usage.vertices.used,
            drawnVertices: usage.drawnVertices.used,
          }
        : {}),
    },
    memory: { estimatedBytes, measuredBuildBytes },
    sound:
      info.jingle !== undefined ||
      !!info.sounds?.length ||
      (info.dialogue?.lines.some((line) => lineAudioOf(line) !== undefined) ??
        false),
    warnings: report.warnings,
    notRendered: rest.length ? describeWarnings(rest, { omitted }) : [],
    motionWarnings: kept,
    motionWarningsOmitted: motion.length - kept.length,
    ...(usage ? { usage } : {}),
    logs: info.logs,
  };
}

/** A failure as lines a person or an editor reads: `file:line:column`. */
export function describeFailure(file: string, failed: CheckFailed): string {
  const one = (each: LocatedDiagnostic): string => {
    const place =
      each.line === undefined
        ? file
        : `${file}:${each.line}${each.column === undefined ? "" : `:${each.column}`}`;
    return `${place}: ${each.code}: ${each.message}${each.source ? `\n    ${each.source.trim()}` : ""}`;
  };
  return [failed.error, ...failed.related].map(one).join("\n");
}

export const megabytes = (bytes: number): string =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** A passed check as lines for a person. */
export function describeCheck(file: string, passed: CheckPassed): string {
  const { counts } = passed;
  const size = passed.size
    ? passed.size.map((side) => Number(side.toFixed(3))).join(" × ")
    : "nothing drawn";
  return [
    `${file}: ok`,
    `size ${size}; ${counts.meshes} meshes, ${counts.paths} paths, ${counts.triangles} triangles`,
    `duration ${Number(passed.duration.toFixed(3))} s${passed.sound ? ", with sound" : ""}; about ${megabytes(passed.memory.estimatedBytes)} of geometry in ${counts.geometries} ${counts.geometries === 1 ? "geometry" : "geometries"}`,
    `memory: this process grew by ${megabytes(passed.memory.measuredBuildBytes)} building it (measured on this run: not a peak)`,
    ...(passed.vertexCache
      ? [
          `vertex cache ${JSON.stringify(passed.vertexCache.name)} · ${passed.vertexCache.frames} samples · ${passed.vertexCache.vertices} vertices · ${passed.vertexCache.positionBytes} position bytes`,
        ]
      : []),
    ...passed.warnings.map((each) => `warning: ${each}`),
    ...passed.notRendered.map((each) => `not rendered: ${each}`),
    ...passed.motionWarnings.map(
      (each) => `motion [${each.severity}]: ${each.message}`,
    ),
    ...(passed.motionWarningsOmitted
      ? [`motion: ${passed.motionWarningsOmitted} more not listed`]
      : []),
    ...passed.logs.map((each) => `print: ${each}`),
  ].join("\n");
}
