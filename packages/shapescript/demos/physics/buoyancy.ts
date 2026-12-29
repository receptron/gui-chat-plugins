// From packages/shapescript run tsx demos/physics/buoyancy.ts board.physics
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Euler, Quaternion, Raycaster, Vector3 } from "three";
import { buildScene, sceneOf } from "../../src/cli/check";
import { disposeObject3D } from "../../src/shapescript/dispose";
import { poseModel } from "../../src/shapescript/pose";
import { waterLayers } from "../../src/shapescript/sea";
import {
  bakeTimes,
  decodePhysicsBake,
  encodePhysicsBake,
} from "../../src/shapescript/physicsBake";

export const script = readFileSync(
  new URL("./buoyancy.shape", import.meta.url),
  "utf8",
);
const g = 9.81,
  density = 1000,
  mass = 21,
  width = 0.75,
  height = 0.14,
  depth = 0.4;
const moment = (span: number) => (mass * (span ** 2 + height ** 2)) / 12;
// Two-point Gaussian quadrature per axis reproduces the waterplane's
// area and second moments for small angles without sampling its edges.
const probes = [-1, 1].flatMap((i) =>
  [-1, 1].map((j) => ({
    x: (i * width) / Math.sqrt(12),
    z: (j * depth) / Math.sqrt(12),
  })),
);
const area = (width * depth) / 4;
const fps = 30,
  substeps = 3,
  dt = 1 / (fps * substeps);

export function boardMotion(
  times: number[],
  sample: (t: number) => (x: number, z: number) => number,
) {
  const positions: number[] = [],
    quaternions: number[] = [];
  let y = 0.21,
    pitch = 0.08,
    roll = -0.09,
    vy = 0,
    wx = 0,
    wz = 0;
  const previous = probes.map(() => 0);
  for (const [i] of times.entries()) {
    if (i > 0)
      for (let step = 0; step < substeps; step++) {
        const tick = (i - 1) * substeps + step;
        const water = sample(tick * dt);
        let force = -mass * g,
          tx = 0,
          tz = 0;
        for (const [k, { x, z }] of probes.entries()) {
          const level = water(x, z);
          const speed = tick ? (level - Number(previous[k])) / dt : 0;
          previous[k] = level;
          // Linearized vertical displacement and velocity at each probe.
          const draft = Math.min(
            height,
            Math.max(0, level - y - x * roll + z * pitch + height / 2),
          );
          const relative = vy + x * wz - z * wx - speed;
          const lift = area * density * (g * draft - 7 * draft * relative);
          force += lift;
          tx -= z * lift;
          tz += x * lift;
        }
        vy += (dt * force) / mass;
        wx += (dt * tx) / moment(depth);
        wz += (dt * tz) / moment(width);
        y += dt * vy;
        pitch += dt * wx;
        roll += dt * wz;
      }
    positions.push(0, y, 0);
    quaternions.push(
      ...new Quaternion().setFromEuler(new Euler(pitch, 0, roll)).toArray(),
    );
  }
  return { times, positions, quaternions };
}

export function buoyancyTake() {
  const surface = buildScene(script.slice(0, script.indexOf("physics {")));
  try {
    const water = surface.children.find((c) => waterLayers.has(c));
    if (!water) throw Error("Missing water");
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    let text = "";
    sceneOf(script, undefined, undefined, undefined, (scene) => {
      const track = boardMotion(bakeTimes(scene, fps), (t) => {
        poseModel(surface, t);
        return (x, z) => {
          ray.ray.origin.set(x, 2, z);
          const [hit] = ray.intersectObject(water);
          if (!hit) throw Error("No water under board");
          return hit.point.y;
        };
      });
      text = encodePhysicsBake(scene, [track], fps);
      return decodePhysicsBake(scene, text);
    });
    return text;
  } finally {
    disposeObject3D(surface);
  }
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  if (!process.argv[2]) throw Error("Supply an output .physics file");
  writeFileSync(process.argv[2], buoyancyTake(), { flag: "wx" });
}
