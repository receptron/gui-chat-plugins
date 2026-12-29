import { Quaternion } from "three";
import { at } from "../shapescript/at";
import { simulatePhysics, type BallPath } from "../shapescript/physics";
import { simulateRigid, type RigidScene } from "../shapescript/rigid";
import { simulatePhysika } from "./physika";

import { DEFAULT_BALL_DENSITY, floatBodies, type WaterFlow } from "./buoyancy";
import type { Swell } from "../shapescript/sea";
export type BakeEngine = "buoyancy" | "builtin" | "cannon" | "physika";

// Both native solvers keep their own time steps and collision keys. Sample
// those tracks once, including the exact end of a fractional last frame.
function sample(path: BallPath, times: number[]): BallPath {
  const positions: number[] = [],
    quaternions: number[] = [];
  let left = 0;
  for (const time of times) {
    while (left + 1 < path.times.length && at(path.times, left + 1) <= time)
      left++;
    const right = Math.min(left + 1, path.times.length - 1);
    const t0 = at(path.times, left);
    const alpha =
      right === left ? 0 : (time - t0) / (at(path.times, right) - t0);
    for (let k = 0; k < 3; k++) {
      const a = at(path.positions, left * 3 + k),
        b = at(path.positions, right * 3 + k);
      positions.push(a + (b - a) * alpha);
    }
    Quaternion.slerpFlat(
      quaternions,
      quaternions.length,
      path.quaternions,
      left * 4,
      path.quaternions,
      right * 4,
      alpha,
    );
  }
  return { times, positions, quaternions };
}

export async function bakeMotion(
  scene: RigidScene,
  engine: BakeEngine,
  fps: number,
  times: number[],
  swell?: Swell,
  ballDensity?: number,
  flow?: WaterFlow,
) {
  if (engine === "physika") return simulatePhysika(scene, fps);
  if (engine === "builtin" && scene.boxes.some((box) => box.mass > 0))
    throw Error(
      "The builtin engine needs fixed boxes. Use --engine cannon or --engine physika for moving boxes.",
    );
  const deadline = performance.now() + 120000;
  function checkBudget() {
    if (performance.now() > deadline)
      throw Error("Physics bake timed out after 120 seconds");
  }
  const run =
    engine === "builtin"
      ? simulatePhysics(scene, { checkBudget })
      : simulateRigid(
          scene,
          checkBudget,
          engine === "buoyancy" ? floatBodies(scene, swell, flow) : undefined,
          engine === "buoyancy"
            ? (ballDensity ?? DEFAULT_BALL_DENSITY)
            : undefined,
        );
  return run.paths.map((path) => sample(path, times));
}
