// The `renderShapeScript` TOOL: its schema, its defaults, and what it does with
// them — everything about the tool except where the PNG goes and who logs.
//
// It lives in the package for the same reason the renderer does. Two hosts offer
// this tool, and the parts a model actually sees — the argument descriptions, the
// four-view default, the clamps, the sentence naming the saved file — are exactly
// the parts that would drift silently if each host kept its own copy. What stays
// host-side is genuinely host-shaped: reading a `.shape` through that host's file
// capability, and saving an image where that host keeps images.

import {
  renderShapeScriptSheet,
  RenderUnavailableError,
  RENDER_BUDGET_MS,
  safeWarn,
} from "./renderer";
import type { ViewAngle } from "./page";
import { renderShapeScriptStill, StillUnavailableError } from "./still";
import type { StillDrawn } from "./stillScene";
import type { Object3D } from "three";
import {
  describeOmissions,
  sceneEffectsOf,
  type DrawnEffects,
  type SceneEffects,
} from "../display/effects";
import type { LightingMode } from "../display/lighting";
import { describeShapeReport, shapeReportOf } from "../shapescript/report";
import { describeWarnings } from "../shapescript/diagnostics";
import { TEST_PATTERN_TEXTURE } from "../shapescript/textures";
import { sceneInfoOf } from "../shapescript/toThreeJS";
import { describePoseAt, poseModelAt, poseTimeOf } from "../shapescript/pose";

const DEFAULT_AZIMUTH = 30;
const DEFAULT_ELEVATION = 25;
const DEFAULT_ZOOM = 1;
const DEFAULT_TILE = 480;
// A tile bigger than this buys the model nothing and costs render time; the
// sheet is up to 2x2 of these.
const MAX_TILE = 900;
const MIN_TILE = 160;
// Not a true 90: a hair off vertical keeps a little of the sides visible, which
// is what tells the reader how tall the model is.
const TOP_ELEVATION = 85;
// The still is one picture, so it gets the pixels the sheet spends on four.
const DEFAULT_STILL_WIDTH = 960;
const DEFAULT_STILL_HEIGHT = 540;
const MAX_STILL = 1600;

/** What the sheet's page draws of a model's effects (`./page`): the scene as
 *  JSON under a headlight, so the colours, a see-through material, a
 *  background and bare paths, and nothing that is the viewers' own code. */
export const SHEET_DRAWS: DrawnEffects = {
  camera: false,
  lights: false,
  background: true,
  grain: false,
  noise: false,
  textures: false,
  blended: true,
  refraction: true,
  reflections: false,
  paths: true,
};

/** Milliseconds a host must allow this tool before its own transport gives up.
 *  Covers whatever RENDER_BUDGET_MS covers — launch, page load and render — plus
 *  room for the work either side, serialising the scene and writing the PNG. It
 *  names the constant rather than the phases so that a phase added to the budget
 *  cannot leave this sentence describing a smaller one. A transport sized to the
 *  render alone aborts a call that was about to succeed. */
export const RENDER_TOOL_TIMEOUT_MS = RENDER_BUDGET_MS + 30_000;

/** Milliseconds a host must allow `manageShapeScript` (publish / update): the thumbnail render
 *  above, plus the two Storage uploads — the script may be 10 MiB on a slow
 *  link. A transport sized to the render alone aborts the caller while the
 *  uploads and the document write go on, so the post lands after the user was
 *  told it failed. */
export const MANAGE_TOOL_TIMEOUT_MS = RENDER_TOOL_TIMEOUT_MS + 60_000;

export const RENDER_SHAPE_SCRIPT_TOOL_NAME = "renderShapeScript";

export const RENDER_SHAPE_SCRIPT_DESCRIPTION =
  "Render a Mulmo3D model to a PNG image and save it, so you can LOOK at the model you wrote and check it before showing it to the user. Returns the image path — read that file to see the result. By default it renders four camera angles onto one sheet, because a single view cannot settle what is in front of what; the sheet is for shape and layout, and its message names what of the model it leaves out. `quality: 'viewer'` renders one still as the user's viewer draws it (the script's camera and lights, wood grain, noise) with the model's report, for judging materials, lighting and composition. Takes the same source as presentShapeScript: inline `script`, or `path` to a saved .shape file.";

export const RENDER_SHAPE_SCRIPT_PROMPT =
  "Use renderShapeScript to CHECK a 3D model you wrote before presenting it — it saves a PNG and returns the path, which you then read to see what the model actually looks like. Fix what you see and re-render. Get the shape right on the default sheet first; then, where materials, lights or the camera matter, render with `quality: 'viewer'` and correct those from the still. Rendering needs a local headless browser; if it reports one is missing, say so and continue with presentShapeScript rather than retrying.";

/** The tool's JSON schema, in the shape both a gui-chat-protocol `ToolDefinition`
 *  (`parameters`) and an MCP tool (`inputSchema`) take. */
export const RENDER_SHAPE_SCRIPT_SCHEMA = {
  type: "object" as const,
  properties: {
    script: {
      type: "string",
      description:
        "Mulmo3DScript source to render. Provide either this or `path`, not both.",
    },
    path: {
      type: "string",
      description:
        "Path to an existing .shape file to render (e.g. one presentShapeScript saved under artifacts/shapes/).",
    },
    azimuth: {
      type: "number",
      description: `Camera rotation around the model in degrees, 0 = looking from +Z. Default ${DEFAULT_AZIMUTH}. In the default four-view sheet this is the FIRST view's angle; the others are offset from it.`,
    },
    elevation: {
      type: "number",
      description: `Camera height in degrees above the horizon, 90 = straight down. Default ${DEFAULT_ELEVATION}. Avoid 0 and 90 for the main view — an axis-aligned shot flattens depth.`,
    },
    time: {
      type: "number",
      description:
        "Optional, for a model that moves (`animate`, `skeleton`, `rig` or `physics`): seconds into its motion to render it at (0 to its latest key; a later time is the last pose). Leave it out for the model as built, its first pose. Render a few times to check a motion: the start, the end and where parts come closest. With quality 'viewer' the still is then framed as the viewer frames the playback, to the whole motion, so stills at different times are seen from one place.",
    },
    zoom: {
      type: "number",
      description: `Multiplier on the automatic framing, which fits the whole model. 1 = fit (default), 2 = twice as close, 0.5 = further out. Prefer this over guessing a camera distance: it means the same thing at any model scale.`,
    },
    quality: {
      type: "string",
      enum: ["sheet", "viewer"],
      description:
        "`sheet` (default) is the plain sheet: colours under a light of its own, without the script's `camera`, `light`s, wood grain or noise — its message lists what it left out of this model. `viewer` is ONE still drawn by the viewer's own code: the script's `camera` (or the fitted view the viewer opens with), its `light`s, grain, noise and opacity, returned with the model's report. Use it once the shape is right, to check and correct materials, lighting and composition. Where the still cannot be drawn the sheet is returned instead, and the message says so. With `viewer`, `views` and `projection` are not used; `azimuth` or `elevation`, if given, looks at the whole model from that side instead of from the script's camera.",
    },
    lighting: {
      type: "string",
      enum: ["default", "studio"],
      description:
        "Only with `quality: 'viewer'`. `default` is the lights the viewer opens with, where the script's own `light` blocks are lit. `studio` is the viewer's Studio Lighting: a room to reflect, tone mapping and a shadow on the ground, with the script's lights off — use it to judge metal and gloss.",
    },
    views: {
      type: "string",
      enum: ["quad", "single"],
      description:
        "`quad` (default) renders four angles on one sheet — use it to judge shape and layout. `single` renders only `azimuth`/`elevation`, for a close look at one detail.",
    },
    projection: {
      type: "string",
      enum: ["perspective", "orthographic"],
      description:
        "`perspective` (default) looks natural; `orthographic` keeps parallel edges parallel, which is better for comparing proportions.",
    },
    width: {
      type: "number",
      description: `Pixel width of ONE view. Default ${DEFAULT_TILE}, clamped to ${MIN_TILE}–${MAX_TILE}. With quality 'viewer', of the still: default ${DEFAULT_STILL_WIDTH}, up to ${MAX_STILL}.`,
    },
    height: {
      type: "number",
      description: `Pixel height of ONE view. Default ${DEFAULT_TILE}, clamped to ${MIN_TILE}–${MAX_TILE}. With quality 'viewer', of the still: default ${DEFAULT_STILL_HEIGHT}, up to ${MAX_STILL}.`,
    },
  },
  required: [] as string[],
};

function clampTile(value: unknown, fallback: number, most = MAX_TILE): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(most, Math.max(MIN_TILE, Math.round(value)));
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Round for a caption — an azimuth of `30.000000000000004` helps nobody. */
const deg = (value: number): string => `${Math.round(value)}°`;

/**
 * The angles one call renders.
 *
 * The default is FOUR views, not one, and that is the point of the tool: a
 * single projection is ambiguous about depth and occlusion, and a model asked
 * to judge one confidently gets "which of these is in front" wrong. Three
 * quarters around the model plus a top-down resolves it.
 */
export function viewAngles(
  azimuth: number,
  elevation: number,
  single: boolean,
): ViewAngle[] {
  const view = (turn: number, rise: number, name: string): ViewAngle => ({
    azimuth: turn,
    elevation: rise,
    label: `${name} — az ${deg(turn)}, el ${deg(rise)}`,
  });
  if (single) return [view(azimuth, elevation, "view")];
  return [
    view(azimuth, elevation, "front-right"),
    view(azimuth + 90, elevation, "back-right"),
    view(azimuth + 180, elevation, "back-left"),
    view(azimuth, TOP_ELEVATION, "top"),
  ];
}

/** What a host has to supply: the two things that are actually its own. */
export interface RenderToolDeps {
  /** Read the `.shape` a `path` argument names, through this host's file layer.
   *  Throws — with a message the agent can act on — when the path is not one it
   *  will open. */
  readShape: (path: string) => Promise<string>;
  /** Persist the PNG (base64) and answer with the path the AGENT should read.
   *  Absolute or relative is the host's call: it depends on where its sessions
   *  run, and only the host knows that. */
  saveImage: (base64: string) => Promise<string>;
  /** Optional host logger for anything the host should record but the model does
   *  not need as an error — a browser that would not close, and the unavailable
   *  browser below. */
  onWarning?: (message: string) => void;
}

async function resolveScript(
  deps: RenderToolDeps,
  args: Record<string, unknown>,
): Promise<string> {
  const script =
    typeof args.script === "string" && args.script.trim() !== ""
      ? args.script
      : undefined;
  const filePath =
    typeof args.path === "string" && args.path.trim() !== ""
      ? args.path
      : undefined;
  if (script && filePath)
    throw new Error("Provide either `script` or `path`, not both");
  if (script) return script;
  if (filePath) return deps.readShape(filePath);
  throw new Error(
    "Provide either `script` (inline source) or `path` (an existing .shape file)",
  );
}

/** What one call did. `rendered: false` means the tool answered without an image
 *  — today only a host with no usable browser. `quality` is the picture that
 *  was saved: the sheet where a still was asked for and could not be drawn,
 *  and `fallback` is then why.
 *
 *  The flag exists because the two outcomes look identical from the outside: both
 *  return a sentence for the model. Before the extraction the host logged
 *  `unavailable` on this path and `ok` on the other; collapsing them to a string
 *  made a missing Chromium invisible to host monitoring while the host went on
 *  logging success (codex on #3060). A host that ignores the flag still behaves
 *  correctly — it just cannot tell the two apart, which is the caller's choice
 *  to make rather than this function's. */
export interface RenderToolResult {
  /** The sentence the agent reads — the saved path, or why there is none. */
  message: string;
  rendered: boolean;
  quality?: "sheet" | "viewer";
  fallback?: string;
}

/**
 * Run one `renderShapeScript` call.
 *
 * A missing browser comes back as a message rather than a throw: the model can
 * do nothing about it, and the useful response is the install hint plus "carry
 * on without me". Everything else throws, so a host's own error path reports it.
 */
/** The renderer's options for one call: every model-supplied number defaulted and
 *  clamped, so nothing downstream has to wonder whether it was checked. */
export function renderOptionsFrom(
  args: Record<string, unknown>,
  script: string,
  views: readonly ViewAngle[],
  onWarning?: (message: string) => void,
) {
  return {
    script,
    views,
    width: clampTile(args.width, DEFAULT_TILE),
    height: clampTile(args.height, DEFAULT_TILE),
    zoom: Math.max(num(args.zoom, DEFAULT_ZOOM), 0.01),
    projection:
      args.projection === "orthographic"
        ? ("orthographic" as const)
        : ("perspective" as const),
    ...timeOption(args),
    ...(onWarning ? { onWarning } : {}),
  };
}

/** A call's `time` as the renderers take it: nothing for a call without one,
 *  which is then exactly the call it was before there was a time. */
function timeOption(args: Record<string, unknown>): { time?: number } {
  const time = poseTimeOf(args.time);
  return time === undefined ? {} : { time };
}

/** What the model is told about a sheet that WAS produced. The captions are
 *  repeated here rather than left to the image alone: a model that has not opened
 *  the file yet still knows which angles it is about to see. */
export function savedMessage(
  imagePath: string,
  views: readonly ViewAngle[],
): string {
  const captions = views.map((angle) => angle.label).join("; ");
  const count = views.length === 1 ? "1 view" : `${views.length} views`;
  return `Saved render to ${imagePath} (${count}: ${captions}). Read that file to see the model.`;
}

/** The still's options for one call, defaulted and clamped as the sheet's
 *  are. An angle the caller did not give stays absent: that is what says
 *  "look from the script's camera". */
export function stillOptionsFrom(
  args: Record<string, unknown>,
  script: string,
  onWarning?: (message: string) => void,
) {
  const lighting: LightingMode =
    args.lighting === "studio" ? "studio" : "default";
  const angle = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;
  const azimuth = angle(args.azimuth);
  const elevation = angle(args.elevation);
  return {
    script,
    width: clampTile(args.width, DEFAULT_STILL_WIDTH, MAX_STILL),
    height: clampTile(args.height, DEFAULT_STILL_HEIGHT, MAX_STILL),
    lighting,
    zoom: Math.max(num(args.zoom, DEFAULT_ZOOM), 0.01),
    ...(azimuth === undefined ? {} : { azimuth }),
    ...(elevation === undefined ? {} : { elevation }),
    ...timeOption(args),
    ...(onWarning ? { onWarning } : {}),
  };
}

/** What is known of a model once it is built: what it asks of a renderer,
 *  and the report every other tool gives of it. */
export interface Diagnosis {
  effects: SceneEffects;
  report: string;
  /** Where the model stands for the picture and the report, in a sentence:
   *  absent for a call that gave no `time`. */
  pose?: string;
}

/** `time` is the call's: the renderers stood the model there before handing
 *  it over, and standing it there again changes nothing and says where. */
function diagnose(model: Object3D, time: number | undefined): Diagnosis {
  const pose = poseModelAt(model, time);
  const info = sceneInfoOf(model);
  const lines = [describeShapeReport(shapeReportOf(model))];
  if (info.warnings.length)
    lines.push(
      `Not rendered: ${describeWarnings(info.warnings, {
        ...(info.omittedWarnings ? { omitted: info.omittedWarnings } : {}),
      }).join("; ")}`,
    );
  if (info.logs.length) lines.push(`Output:\n${info.logs.join("\n")}`);
  return {
    effects: sceneEffectsOf(model),
    report: lines.join("\n"),
    ...(pose ? { pose: describePoseAt(pose) } : {}),
  };
}

/** What the sheet left out of this model, and where to see it: "" for a
 *  model the sheet shows whole. */
export function sheetOmissions(effects: SceneEffects): string {
  const omitted = describeOmissions(effects, SHEET_DRAWS);
  return omitted
    ? `${omitted} The sheet is for shape and layout; render with quality "viewer" to see those.`
    : "";
}

const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** What the model is told about a still that was drawn: what the page says
 *  is in it, what is not, and the model's report. */
export function stillMessage(
  imagePath: string,
  size: { width: number; height: number },
  drawn: StillDrawn,
  asked: LightingMode,
  diagnosis: Diagnosis,
): string {
  const camera = {
    script: `the script's \`camera\` (fov ${Math.round(drawn.fov)}°)`,
    angle: "the whole model from the side asked for",
    fitted: "the fitted view the viewer opens with",
  }[drawn.camera];
  const shown = [
    camera,
    drawn.lighting === "studio"
      ? "studio lighting"
      : drawn.scriptLights > 0
        ? `the script's ${counted(drawn.scriptLights, "light", "lights")}`
        : "the viewer's default lights",
    ...(drawn.grain
      ? [`wood grain on ${counted(drawn.grain, "material", "materials")}`]
      : []),
    ...(drawn.noise
      ? [`noise on ${counted(drawn.noise, "material", "materials")}`]
      : []),
  ];
  const { effects } = diagnosis;
  const omitted = describeOmissions(
    {
      ...effects,
      // The page has the generated pattern and no other picture.
      textures: effects.textures.filter(
        (name) => name !== TEST_PATTERN_TEXTURE,
      ),
    },
    {
      camera: drawn.camera === "script",
      lights: drawn.lighting === "default",
      background: true,
      grain: true,
      noise: true,
      textures: false,
      blended: true,
      refraction: true,
      reflections: drawn.reflections,
      paths: true,
    },
  );
  const lines = [
    `Saved viewer still to ${imagePath} (${size.width} x ${size.height}, drawn as the user's viewer draws it: ${shown.join("; ")}). Read that file to see the model, then correct its materials, lights or camera in the script and render again.`,
  ];
  if (asked === "studio" && drawn.lighting !== "studio")
    lines.push(
      "The studio lighting could not be made in this browser: this is under the default lights.",
    );
  if (omitted)
    lines.push(
      effects.metal > 0 && drawn.lighting === "default"
        ? `${omitted} lighting "studio" gives metal a room to reflect.`
        : omitted,
    );
  if (diagnosis.pose) lines.push(diagnosis.pose);
  lines.push(diagnosis.report);
  return lines.join("\n");
}

/** The two renderers a call may use. A test gives its own: the real ones
 *  need a browser. */
export interface RenderToolRenderers {
  sheet: typeof renderShapeScriptSheet;
  still: typeof renderShapeScriptStill;
}

const RENDERERS: RenderToolRenderers = {
  sheet: renderShapeScriptSheet,
  still: renderShapeScriptStill,
};

export async function executeRenderShapeScript(
  deps: RenderToolDeps,
  args: Record<string, unknown>,
  renderers: RenderToolRenderers = RENDERERS,
): Promise<RenderToolResult> {
  // Before anything is read or built: a `time` that is not one is the
  // caller's mistake, whatever the script.
  const time = poseTimeOf(args.time);
  const script = await resolveScript(deps, args);
  let diagnosis: Diagnosis | undefined;
  const onBuilt = (model: Object3D): void => {
    diagnosis = diagnose(model, time);
  };
  /** The sheet and what goes with it; after `lead`, and with the report,
   *  when it stands in for a still that could not be drawn. */
  const sheet = async (lead?: string): Promise<string> => {
    const views = viewAngles(
      num(args.azimuth, DEFAULT_AZIMUTH),
      num(args.elevation, DEFAULT_ELEVATION),
      args.views === "single",
    );
    const base64 = await renderers.sheet({
      ...renderOptionsFrom(args, script, views, deps.onWarning),
      onBuilt,
    });
    const lines = [savedMessage(await deps.saveImage(base64), views)];
    if (lead) lines.unshift(lead);
    const omitted = diagnosis ? sheetOmissions(diagnosis.effects) : "";
    if (omitted) lines.push(omitted);
    if (diagnosis?.pose) lines.push(diagnosis.pose);
    if (lead && diagnosis) lines.push(diagnosis.report);
    return lines.join("\n");
  };
  try {
    if (args.quality !== "viewer")
      return { message: await sheet(), rendered: true, quality: "sheet" };
    const options = stillOptionsFrom(args, script, deps.onWarning);
    let still: Awaited<ReturnType<RenderToolRenderers["still"]>>;
    try {
      still = await renderers.still({ ...options, onBuilt });
    } catch (err) {
      // The still is the extra: a host that cannot draw it keeps what it
      // always had. A script that does not build, a host with no browser and
      // a page that timed out are not this, and go the way they always went.
      if (!(err instanceof StillUnavailableError)) throw err;
      safeWarn(
        deps.onWarning,
        `renderShapeScript: no viewer still, the sheet instead — ${err.message}`,
      );
      return {
        message: await sheet(
          `The viewer still could not be drawn here (${err.message}), so this is the plain sheet instead.`,
        ),
        rendered: true,
        quality: "sheet",
        fallback: err.message,
      };
    }
    if (!diagnosis) throw new Error("the still came with no report");
    return {
      message: stillMessage(
        await deps.saveImage(still.png),
        options,
        still.drawn,
        options.lighting,
        diagnosis,
      ),
      rendered: true,
      quality: "viewer",
    };
  } catch (err) {
    if (err instanceof RenderUnavailableError) {
      // Told to the host as well as the model: to the operator this is a
      // degraded service, not a normal completion.
      // Guarded: this branch exists to answer gracefully, and a host logger that
      // throws must not turn the install guidance into a rejection (codex on #3060).
      safeWarn(
        deps.onWarning,
        `renderShapeScript: unavailable — ${err.message}`,
      );
      return { message: err.message, rendered: false };
    }
    throw err;
  }
}
