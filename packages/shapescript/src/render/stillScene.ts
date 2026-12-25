// What the still's page is asked and what it answers, and where its camera
// stands: the parts of the viewer-quality still that are neither the browser
// driver's (`./still`) nor the page's own drawing (`./stillPage`). No DOM and
// no Node, so the driver, the page and the tests all read the same thing.
import * as THREE from "three";
import {
  SCRIPT_CAMERA_FOV,
  fitFraming,
  framingOf,
  scriptFraming,
  type Framed,
  type Framing,
} from "../display/camera";
import { VIEWER_FOV, type LightingMode } from "../display/lighting";
import type { Glyph } from "../shapescript/text";
import type { ScriptCamera } from "../shapescript/toThreeJS";

/** What the page fetches (`./still.json`): the script as data, never markup. */
export interface StillRequest {
  script: string;
  width: number;
  height: number;
  /** The viewers' rig to draw under: the one they open with, or the studio. */
  lighting: LightingMode;
  /** A side to see the whole model from, in place of the script's camera and
   *  the fitted view: degrees, as the sheet's views are. Either one given
   *  names a side; the other is then its default. */
  azimuth?: number;
  elevation?: number;
  /** Multiplier on a fitted view's distance. A script camera stands where
   *  the script put it. */
  zoom: number;
  /** Seconds into the model's motion to draw it at: a frame of what the
   *  viewers play, so the camera, the ground and the shadow are fitted to the
   *  room the whole motion takes (`motionBounds`), as theirs are, and stills
   *  at different times are seen from one place. Absent, the model is drawn
   *  as built and fitted to its own box, as before there was a time. */
  time?: number;
  /** Faces for `text { font "…" }`, when the caller's loader gave some
   *  (`renderShapeScriptStill`'s `loadFonts`): glyph outlines as data, which
   *  the page hands to the engine. Absent, a named face is not drawn, as
   *  before. The page fetches none itself. */
  fonts?: Record<string, Record<string, Glyph>>;
}

/** What the page says it drew: read off the scene it made, not assumed. */
export interface StillDrawn {
  /** Where the camera stood: the script's `camera`, the side asked for, or
   *  the view both viewers open with. */
  camera: "script" | "angle" | "fitted";
  /** The vertical angle of view, in degrees. */
  fov: number;
  /** The rig drawn under: "default" where the studio could not be entered. */
  lighting: LightingMode;
  /** The script's lights that were lit: none under the studio rig. */
  scriptLights: number;
  /** Materials whose shader drew a wood grain, and a noise. */
  grain: number;
  noise: number;
  /** Whether a metal had a room to reflect (`ViewerLighting.reflections`). */
  reflections: boolean;
}

/** What the page leaves in `window.__shapeStill`. */
export type StillAnswer =
  { png: string; drawn: StillDrawn } | { error: string };

/** The side a still is seen from when only one of the two angles is given:
 *  the sheet's first view. */
export const STILL_AZIMUTH = 30;
export const STILL_ELEVATION = 25;
/** As near straight up or down as a camera whose up is +Y can look. */
const MOST_ELEVATION = 89;

/** Where the still's camera stands, first to last: the side the caller
 *  named, the script's own `camera`, the view both viewers open with. */
export function stillCamera(
  /** What is fitted: the model, or the room its motion takes. */
  model: Framed,
  script: ScriptCamera | undefined,
  request: Pick<StillRequest, "azimuth" | "elevation" | "zoom">,
  aspect: number,
): { from: StillDrawn["camera"]; fov: number; framing: Framing } {
  const zoomed = (framing: Framing): Framing => {
    const zoom = Math.max(request.zoom, 0.01);
    if (zoom === 1) return framing;
    const target = new THREE.Vector3().copy(framing.target);
    const position = new THREE.Vector3()
      .copy(framing.position)
      .sub(target)
      .divideScalar(zoom)
      .add(target);
    return framingOf({
      position: { x: position.x, y: position.y, z: position.z },
      target: framing.target,
    });
  };
  if (request.azimuth !== undefined || request.elevation !== undefined) {
    const rise = THREE.MathUtils.degToRad(
      THREE.MathUtils.clamp(
        request.elevation ?? STILL_ELEVATION,
        -MOST_ELEVATION,
        MOST_ELEVATION,
      ),
    );
    const turn = THREE.MathUtils.degToRad(request.azimuth ?? STILL_AZIMUTH);
    const side = {
      x: Math.sin(turn) * Math.cos(rise),
      y: Math.sin(rise),
      z: Math.cos(turn) * Math.cos(rise),
    };
    return {
      from: "angle",
      fov: VIEWER_FOV,
      framing: zoomed(fitFraming(model, VIEWER_FOV, aspect, side)),
    };
  }
  if (script) {
    const fov = script.fov ?? SCRIPT_CAMERA_FOV;
    return {
      from: "script",
      fov,
      framing: scriptFraming(script, model, fov, aspect),
    };
  }
  return {
    from: "fitted",
    fov: VIEWER_FOV,
    framing: zoomed(fitFraming(model, VIEWER_FOV, aspect)),
  };
}
