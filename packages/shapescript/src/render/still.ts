// One still of a model as the viewers draw it, for `renderShapeScript` with
// `quality: "viewer"`: the script's `camera` and `light` blocks, the viewers'
// own rigs, wood grain and noise. The sheet (`./renderer`) is for what is
// where; this is for how it looks.
//
// The same optional headless Chromium as the sheet, and nothing new to
// install. What differs is the page: the sheet's draws triangles handed to it
// as JSON, this one runs the engine itself (`./stillPage`, built into
// `dist/still-page.js`), because the shaders and the lights are code and do
// not cross as JSON. A host where that file cannot be found, or whose browser
// cannot draw it, gets `StillUnavailableError`, and the tool falls back to
// the sheet.
//
// SERVER-ONLY, as `./renderer` is.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { Object3D } from "three";
import { isRecord } from "../core/contract";
import type { LightingMode } from "../display/lighting";
import { disposeObject3D } from "../shapescript/dispose";
import { parseShapeScript } from "../shapescript/parser";
import { poseModelAt } from "../shapescript/pose";
import {
  astToThreeJS,
  ensureCsgEngine,
  type CsgEngine,
} from "../shapescript/toThreeJS";
import { checkedFontFaces, type FontFaces, type FontLoader } from "./fonts";
import { scriptJson } from "./page";
import {
  THREE_URL,
  moduleUrl,
  packageRequire,
  pngOf,
  requireLauncher,
  runRenderPage,
  type RenderAssets,
} from "./renderer";
import type { StillDrawn, StillRequest } from "./stillScene";

/** The page's script, as the package's build names it. */
export const STILL_PAGE_FILE = "still-page.js";

export interface RenderShapeScriptStillOptions {
  script: string;
  width: number;
  height: number;
  lighting: LightingMode;
  /** See `StillRequest`: a side to look from, in place of the script's
   *  camera and the fitted view. */
  azimuth?: number;
  elevation?: number;
  zoom: number;
  /** See `StillRequest`: seconds into the model's motion to draw it at. */
  time?: number;
  /** The engine the model is checked with here. The page draws with
   *  three-bvh-csg whichever this is: manifold's WebAssembly is not in it. */
  csgEngine?: CsgEngine;
  /** Opt-in faces for `text { font "Noto Sans JP" … }`: asked once for the
   *  faces this script needs, which are then built with here and handed to
   *  the page as data. Absent (the default) nothing is loaded and a named
   *  face is not drawn, as before. This module reads nothing itself:
   *  `fontDirectoryLoader` (`./fonts`) is a loader over a local directory. */
  loadFonts?: FontLoader;
  /** Handed the model as built here (without its pictures), before the page
   *  draws its own: for the report that goes with the still. It is disposed
   *  of when this returns. */
  onBuilt?: (model: Object3D) => void;
  onWarning?: (message: string) => void;
}

/** Thrown when this host has a browser but the still cannot be drawn in it:
 *  the page's script is not where the package's build puts it, or the page
 *  failed. Not a fault of the script; the sheet may still be drawn. */
export class StillUnavailableError extends Error {}

/** Where the page's script may be: in the package's `dist`, found by the
 *  package's own name (a host that bundled this module is somewhere else),
 *  then beside this module (the built `render.js`). */
function stillPageCandidates(): string[] {
  const candidates: string[] = [];
  try {
    candidates.push(
      path.join(
        path.dirname(
          packageRequire().resolve("@gui-chat-plugin/shapescript/package.json"),
        ),
        "dist",
        STILL_PAGE_FILE,
      ),
    );
  } catch {
    // Not installed under its name: only beside this module, then.
  }
  try {
    candidates.push(
      path.join(path.dirname(fileURLToPath(moduleUrl())), STILL_PAGE_FILE),
    );
  } catch {
    // Nowhere to look from.
  }
  return candidates;
}

async function readStillPage(): Promise<string> {
  for (const candidate of stillPageCandidates()) {
    try {
      return await readFile(candidate, "utf-8");
    } catch {
      // The next place.
    }
  }
  throw new StillUnavailableError(
    `the still's page (dist/${STILL_PAGE_FILE} of @gui-chat-plugin/shapescript) was not found`,
  );
}

/** The page: an import map that names the one three, and the page's script.
 *  Nothing from the caller is in it; the request is fetched as data. */
export function buildStillPage(threeUrl: string): string {
  return `<!doctype html>
<meta charset="utf-8">
<script type="importmap">${scriptJson({ imports: { three: threeUrl } })}</script>
<script type="module" src="./${STILL_PAGE_FILE}"></script>`;
}

/** What the still's page has beside it: the request and its own script. */
export function stillAssets(
  request: StillRequest,
  pageScript: string,
): RenderAssets {
  return (pathname) => {
    if (pathname === "/still.json")
      return {
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify(request),
      };
    if (pathname === `/${STILL_PAGE_FILE}`)
      return {
        contentType: "text/javascript; charset=utf-8",
        body: pageScript,
      };
    return null;
  };
}

/** The faces a call draws with: none without a loader, or where the loader
 *  found the script needs none. A loader that fails is the caller's fonts
 *  missing, not a still that cannot be drawn: it throws a plain Error, and no
 *  sheet stands in for it. */
export async function stillFontsOf(
  script: string,
  loadFonts: FontLoader | undefined,
): Promise<FontFaces | undefined> {
  if (!loadFonts) return undefined;
  let answer: unknown;
  try {
    answer = await loadFonts(script);
  } catch (error) {
    throw new Error(
      `The still's fonts could not be loaded: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  const faces = checkedFontFaces(answer);
  return Object.keys(faces).length ? faces : undefined;
}

/** What the page is asked for one call: the options that are the page's,
 *  and the faces only where there are some. */
export function stillRequestOf(
  options: RenderShapeScriptStillOptions,
  fonts?: FontFaces,
): StillRequest {
  const { script, width, height, lighting, azimuth, elevation, zoom, time } =
    options;
  return {
    script,
    width,
    height,
    lighting,
    zoom,
    ...(azimuth === undefined ? {} : { azimuth }),
    ...(elevation === undefined ? {} : { elevation }),
    ...(time === undefined ? {} : { time }),
    ...(fonts ? { fonts } : {}),
  };
}

function drawnOf(value: unknown): StillDrawn | null {
  if (!isRecord(value)) return null;
  const { camera, fov, lighting, scriptLights, grain, noise } = value;
  const count = (n: unknown): n is number =>
    typeof n === "number" && Number.isFinite(n);
  if (camera !== "script" && camera !== "angle" && camera !== "fitted")
    return null;
  if (lighting !== "default" && lighting !== "studio") return null;
  if (!count(fov) || !count(scriptLights) || !count(grain) || !count(noise))
    return null;
  const reflections = value.reflections === true;
  return { camera, fov, lighting, scriptLights, grain, noise, reflections };
}

/**
 * Render `script` to one PNG as the viewers draw it, base64-encoded, with
 * what the page says it drew.
 *
 * Throws `RenderUnavailableError` when no browser is installed,
 * `StillUnavailableError` when the browser cannot draw the still, and a plain
 * Error when the script fails to parse or build, or the page never answers.
 */
export async function renderShapeScriptStill(
  options: RenderShapeScriptStillOptions,
): Promise<{ png: string; drawn: StillDrawn }> {
  await requireLauncher();
  const pageScript = await readStillPage();

  // Built here first, as the sheet is: a bad script costs a parse, not a
  // browser, and the report is the one every other tool gives.
  await ensureCsgEngine(options.csgEngine);
  // The same faces here and in the page, so the report is of the lettering
  // the picture has.
  const fonts = await stillFontsOf(options.script, options.loadFonts);
  const model = astToThreeJS(parseShapeScript(options.script), {
    drawTextures: false,
    ...(fonts ? { fonts } : {}),
    ...(options.csgEngine ? { csgEngine: options.csgEngine } : {}),
  });
  try {
    // The report is of the pose the page draws: the same time, by the same
    // evaluator.
    poseModelAt(model, options.time);
    options.onBuilt?.(model);
  } finally {
    disposeObject3D(model);
  }

  const answer = await runRenderPage({
    html: buildStillPage(THREE_URL),
    beside: stillAssets(stillRequestOf(options, fonts), pageScript),
    result: "__shapeStill",
    ...(options.onWarning ? { onWarning: options.onWarning } : {}),
  });
  if (isRecord(answer) && typeof answer.error === "string")
    throw new StillUnavailableError(answer.error);
  const drawn = isRecord(answer) ? drawnOf(answer.drawn) : null;
  if (!isRecord(answer) || !drawn)
    throw new StillUnavailableError("the still's page gave no answer");
  return { png: pngOf(answer.png), drawn };
}
