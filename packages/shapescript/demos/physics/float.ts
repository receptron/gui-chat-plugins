// From packages/shapescript run tsx demos/physics/float.ts float.physics
// then mulmo3d render demos/physics/float.shape --physics float.physics --time 1 -o float.png
// Kinematic contact with the CPU swell only. No drag, feedback or fluid solver.
import { readFileSync, writeFileSync } from "node:fs";
import { Quaternion, Raycaster, Vector3 } from "three";
import { buildScene, sceneOf } from "../../src/cli/check";
import { disposeObject3D } from "../../src/shapescript/dispose";
import { poseModel } from "../../src/shapescript/pose";
import {
  bakeTimes,
  encodePhysicsBake,
  decodePhysicsBake,
} from "../../src/shapescript/physicsBake";

import { pathToFileURL } from "node:url";
export const script = readFileSync(
  new URL("./float.shape", import.meta.url),
  "utf8",
);
export function floatTake() {
  let bake = "";
  const surface = buildScene(script.slice(0, script.indexOf("physics {")));
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  function height(x: number, z: number) {
    ray.ray.origin.set(x, 2, z);
    const hit = ray
      .intersectObject(surface)
      .find((h) => h.object.type === "Mesh");
    if (!hit) throw Error("No water under probe");
    return hit.point.y;
  }
  try {
    sceneOf(script, undefined, undefined, undefined, (scene) => {
      const times = bakeTimes(scene, 30);
      const positions: number[] = [],
        quaternions: number[] = [];
      const up = new Vector3(0, 1, 0);
      for (const t of times) {
        poseModel(surface, t);
        const n = new Vector3(
          (height(-0.24, 0) - height(0.24, 0)) / 0.48,
          1,
          (height(0, -0.16) - height(0, 0.16)) / 0.32,
        ).normalize();
        positions.push(0, height(0, 0), 0);
        quaternions.push(
          ...new Quaternion().setFromUnitVectors(up, n).toArray(),
        );
      }
      const text = encodePhysicsBake(
        scene,
        [{ times, positions, quaternions }],
        30,
      );
      const replay = decodePhysicsBake(scene, text);
      bake = text;
      return replay;
    });
  } finally {
    disposeObject3D(surface);
  }

  return bake;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  if (!process.argv[2]) throw Error("Supply an output .physics file");
  writeFileSync(process.argv[2], floatTake(), { flag: "wx" });
}
