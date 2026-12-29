// Portable, pose-only replay. The script supplies the expected scene and the
// order of moving bodies (balls, then boxes with positive mass).
import { at } from "./at";
import type { BallPath, PhysicsRun } from "./physics";
import type { RigidScene } from "./rigid";

export const MAX_BAKE_BYTES = 20 * 1024 * 1024;
export const MAX_BAKE_BODY_FRAMES = 100_000;

function check(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(`Invalid physics bake: ${why}`);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Ignore JSON member order, but include every solver input, even joints and
// static obstacles. Recursion is bounded by the script's scene structure.
function sameScene(expected: unknown, value: unknown): boolean {
  if (typeof expected === "number")
    return Number.isFinite(expected) && expected === value;
  if (!record(expected)) return expected === value;
  if (!record(value) || Array.isArray(expected) !== Array.isArray(value))
    return false;
  if (Array.isArray(expected) && Array.isArray(value))
    return (
      expected.length === value.length &&
      expected.every((item, i) => sameScene(item, value[i]))
    );
  const keys = Object.keys(expected);
  return (
    keys.length === Object.keys(value).length &&
    keys.every(
      (key) =>
        Object.hasOwn(value, key) && sameScene(expected[key], value[key]),
    )
  );
}

function numbers(value: unknown, count: number): value is number[] {
  if (!Array.isArray(value) || value.length !== count) return false;
  for (const n of value)
    if (typeof n !== "number" || !Number.isFinite(Math.fround(n))) return false;
  return true;
}

export function bakeTimes(scene: RigidScene, fps: unknown): number[] {
  check(
    typeof fps === "number" && Number.isInteger(fps) && fps >= 1 && fps <= 60,
    "fps must be an integer from 1 to 60",
  );
  const bodies =
    scene.balls.length + scene.boxes.filter((box) => box.mass > 0).length;
  check(bodies > 0, "wrong number of moving bodies");
  const last = Math.max(1, Math.ceil(scene.duration * fps - 1e-9));
  const frames = last + 1;
  check(
    scene.duration > 0 && bodies * frames <= MAX_BAKE_BODY_FRAMES,
    "invalid duration or more than 100000 body frames",
  );
  return Array.from({ length: frames }, (_, i) =>
    i === last ? scene.duration : i / fps,
  );
}

function checkedPaths(
  scene: RigidScene,
  fps: unknown,
  paths: unknown,
): BallPath[] {
  const expected = bakeTimes(scene, fps);
  const frames = expected.length;
  check(
    Array.isArray(paths) &&
      paths.length ===
        scene.balls.length + scene.boxes.filter((box) => box.mass > 0).length,
    "wrong number of moving bodies",
  );
  const result: BallPath[] = [];
  for (const path of paths) {
    check(record(path), "missing path");
    const { times, positions, quaternions } = path;
    check(
      numbers(times, frames) &&
        numbers(positions, frames * 3) &&
        numbers(quaternions, frames * 4),
      "wrong frame count or non-finite sample",
    );
    for (let i = 0; i < frames; i++) {
      check(times[i] === expected[i], "unexpected frame time");
      const q = i * 4;
      const length = Math.hypot(
        at(quaternions, q),
        at(quaternions, q + 1),
        at(quaternions, q + 2),
        at(quaternions, q + 3),
      );
      check(Math.abs(length - 1) <= 1e-5, "expected a unit quaternion");
    }
    result.push({ times, positions, quaternions });
  }
  return result;
}

function bounded(text: string): string {
  check(
    typeof text === "string" &&
      text.length <= MAX_BAKE_BYTES &&
      new TextEncoder().encode(text).length <= MAX_BAKE_BYTES,
    "file exceeds 20 MiB",
  );
  return text;
}

export function encodePhysicsBake(
  scene: RigidScene,
  paths: BallPath[],
  fps: number,
): string {
  check(sameScene(scene, scene), "non-finite scene input");
  return bounded(
    JSON.stringify({
      version: 1,
      scene,
      fps,
      paths: checkedPaths(scene, fps, paths),
    }),
  );
}

export function decodePhysicsBake(scene: RigidScene, text: string): PhysicsRun {
  const bake: unknown = JSON.parse(bounded(text));
  check(record(bake) && bake.version === 1, "unsupported version");
  check(sameScene(scene, bake.scene), "scene does not match the script");
  return {
    paths: checkedPaths(scene, bake.fps, bake.paths),
    impacts: [],
    dropped: 0,
  };
}
