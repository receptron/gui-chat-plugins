import type { Publication } from "./publish";
// What the view is told to show, and whether it is already showing it. No
// DOM: the view's page (./view.ts) and its tests both load this.
import type { TextureAssets, Viewpoint } from "@gui-chat-plugin/shapescript";
import { sameTextures } from "../textures";

/** A model to show; `url` is its own page, once it is shared. `camera` is
 *  where to look at it from, in place of the fitted view: the server sends
 *  none, a host comparing pictures with another viewer's may. */
export type Shape = {
  stream?: import("../parts").StreamPlan;
  /** Private playback also when the View cannot offer publication. */
  draft?: string;
  mapsUrl?: string;
  partMaps?: Record<string, string>;
  mapAsset?: import("./mapFile").MapAsset;
  modelUrl?: string;
  models?: ReadonlyMap<string, import("three").Group>;
  title: string;
  script: string;
  source?: string;
  url?: string;
  publish?: Publication;
  camera?: Viewpoint;
  /** The pictures the script's `texture "name"` may draw: the server's, sent
   *  with the model. A shared page may carry its public surface map. */
  textures?: TextureAssets;
  /** Seconds into its motion to show a model that moves at: it opens
   *  standing there, paused, in place of playing from the start. The tool's
   *  `time`, when the call gave one. */
  time?: number;
};

const samePoint = (
  a: Viewpoint["position"],
  b: Viewpoint["position"],
): boolean => a.x === b.x && a.y === b.y && a.z === b.z;

/** True when two viewpoints are the same place and the same aim, or both are
 *  none: by their numbers, not by being one object. */
export const sameViewpoint = (
  a: Viewpoint | undefined,
  b: Viewpoint | undefined,
): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    samePoint(a.position, b.position) &&
    samePoint(a.target, b.target));

/** True when `b` would be drawn exactly as `a` was: the same script under the
 *  same title, seen from the same place, with the same pictures — every
 *  pixel of them — and opened at the same time. (Where it is shared, `url`,
 *  is not part of the drawing.) */
export const sameDrawing = (a: Shape, b: Shape): boolean =>
  a.modelUrl === b.modelUrl &&
  JSON.stringify(a.stream) === JSON.stringify(b.stream) &&
  a.script === b.script &&
  a.source === b.source &&
  a.title === b.title &&
  a.time === b.time &&
  sameViewpoint(a.camera, b.camera) &&
  sameTextures(a.textures, b.textures);
