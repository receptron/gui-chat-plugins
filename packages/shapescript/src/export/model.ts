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
import { poseModelAt, type PoseAt } from "../shapescript/pose";

/** The conversion knobs an export accepts — everything but `wireframe`, which
 *  an export always turns off, and `drawTextures`, likewise: no export
 *  carries a picture, and a textured shape is written in its plain colour. */
export type ExportOptions = Omit<
  ConversionOptions,
  "wireframe" | "drawTextures"
> & {
  /** Seconds into the model's motion to export it at, as a still model: the
   *  pose `poseModel` gives, kept within 0 and the model's duration. Absent,
   *  the model is exported as built (time 0), by the path it always took. */
  time?: number;
  /** Told where the model was stood, when a `time` was given: for what is
   *  said beside the file. */
  onPosed?: (pose: PoseAt) => void;
};

/** Turn a serialiser of Three.js trees into a serialiser of ShapeScript.
 *
 *  The model is built here, from the script, and is nobody else's: an export
 *  at a `time` poses this one and never a model that is on screen, so a
 *  viewer goes on playing while its download is made. */
export async function exportShapeScript(
  script: string,
  serialise: (object: THREE.Object3D) => Promise<Uint8Array<ArrayBuffer>>,
  options: ExportOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const { time, onPosed, ...conversion } = options;
  await ensureCsgEngine(conversion.csgEngine);
  const group = astToThreeJS(parseShapeScript(script), {
    ...conversion,
    wireframe: false,
    drawTextures: false,
  });
  try {
    const pose = poseModelAt(group, time);
    if (pose) onPosed?.(pose);
    return await serialise(group);
  } finally {
    disposeObject3D(group);
  }
}
