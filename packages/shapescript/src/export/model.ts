// What every "export the model as X" shares: parse and evaluate one
// ShapeScript source the way `presentShapeScript` validates it (same converter,
// same limits), solid rather than wireframe, hand the tree to a serialiser, and
// release it once serialised — the CSG buffers are the expensive part and
// nothing keeps them after this. The USDZ, GLB and STL exporters differ only
// in the serialiser.

import type * as THREE from "three";
import { parseShapeScript } from "../shapescript/parser";
import {
  astToThreeJS,
  ensureCsgEngine,
  type ConversionOptions,
} from "../shapescript/toThreeJS";
import { disposeObject3D } from "../shapescript/dispose";
import {
  poseModelAt,
  samplePoseClip,
  type PoseAt,
  type PoseClip,
} from "../shapescript/pose";
import type { SerialiseOptions } from "./clip";

/** The conversion knobs an export accepts — everything but `wireframe`, which
 *  an export always turns off, and `drawTextures`, likewise: no export
 *  carries a picture, and a textured shape is written in its plain colour. */
export type ExportOptions = Omit<
  ConversionOptions,
  "wireframe" | "drawTextures" | "vrm"
> & {
  /** Seconds into the model's motion to export it at, as a still model: the
   *  pose `poseModel` gives, kept within 0 and the model's duration. Absent,
   *  the model is exported as built (time 0), by the path it always took. */
  time?: number;
  /** Told where the model was stood, when a `time` was given: for what is
   *  said beside the file. */
  onPosed?: (pose: PoseAt) => void;
};

/** What a format that can play takes as well: GLB and USDZ. */
export type ClipExportOptions = ExportOptions & {
  /** `true` to write the model's whole motion into the file as one
   *  animation, sampled by `samplePoseClip`. The file's own pose is still
   *  the one `time` names (or the first): what a viewer that plays nothing
   *  shows. Absent or false, the file is a still model, as it always was. A
   *  model that does not move is written still either way. */
  animation?: boolean;
  /** Opt in to a static GLSL colour map per shader mesh (GLB and USDZ only). */
  bakeTextureSize?: 64 | 128 | 256 | 512 | 1024;
  /** Told what was sampled, when `animation` was asked for: undefined for a
   *  model that does not move. */
  onClip?: (clip: PoseClip | undefined) => void;
};

/** Turn a serialiser of Three.js trees into a serialiser of ShapeScript.
 *
 *  The model is built here, from the script, and is nobody else's: an export
 *  at a `time` poses this one and never a model that is on screen, so a
 *  viewer goes on playing while its download is made. */
export async function exportShapeScript(
  script: string,
  serialise: (
    object: THREE.Object3D,
    options?: SerialiseOptions,
  ) => Promise<Uint8Array<ArrayBuffer>>,
  options: ClipExportOptions = {},
  /** `"mapped"` for a writer that carries the pictures a shape's own texture
   *  coordinates lay (GLB); every other draws none. */
  drawTextures: false | "mapped" = false,
  bakedWriter?: (root: THREE.Object3D) => Promise<Uint8Array<ArrayBuffer>>,
): Promise<Uint8Array<ArrayBuffer>> {
  const { time, onPosed, animation, onClip, bakeTextureSize, ...conversion } =
    options;
  if (bakeTextureSize !== undefined) {
    if (!bakedWriter || animation || time !== undefined)
      throw Error(
        "Texture bake requires a static GLB or USDZ export without time or animation",
      );
    if (new TextEncoder().encode(script).length > 2097152)
      throw Error("Maximum source size is 2 MiB");
  }
  await ensureCsgEngine(conversion.csgEngine);
  const group = astToThreeJS(parseShapeScript(script), {
    ...conversion,
    wireframe: false,
    drawTextures,
  });
  try {
    if (bakeTextureSize !== undefined && bakedWriter) {
      const { withBakedColours } = await import("./bake");
      return await withBakedColours(group, bakeTextureSize, () =>
        bakedWriter(group),
      );
    }
    // The motion is read first, and leaves the model as built: the pose the
    // file itself stands in is the same with or without it.
    const clip = animation ? samplePoseClip(group) : undefined;
    if (animation) onClip?.(clip);
    const pose = poseModelAt(group, time);
    if (pose) onPosed?.(pose);
    // (No motion, no second argument: the serialiser is called as it was.)
    return await (clip ? serialise(group, { clip }) : serialise(group));
  } finally {
    disposeObject3D(group);
  }
}
