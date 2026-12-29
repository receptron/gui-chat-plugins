// Portable, pose-only replay. The script supplies the expected scene and the
// order of moving bodies (balls, then boxes with positive mass).
import { at } from "./at";
import {
  MAX_PHYSICS_SECONDS,
  MAX_PHYSICS_BALLS,
  MAX_PHYSICS_BOXES,
  type BallPath,
  type PhysicsRun,
} from "./physics";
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
  indices?: number[],
): BallPath[] {
  const grid = bakeTimes(scene, fps);
  const expected =
    indices === undefined
      ? grid
      : indices.map((index, i) => {
          check(
            Number.isInteger(index) &&
              index >= 0 &&
              index < grid.length &&
              (!i || index > at(indices, i - 1)),
            "invalid local sample order",
          );
          return at(grid, index);
        });
  check(
    expected[0] === 0 && expected.at(-1) === scene.duration,
    "missing endpoints",
  );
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

// Local CLI transport only. Never accept sparse tracks in the upload decoder.
export function decodePhysicsWindow(
  scene: RigidScene,
  text: string,
): PhysicsRun {
  const bake: unknown = JSON.parse(bounded(text));
  check(
    record(bake) &&
      bake.version === "window" &&
      Array.isArray(bake.indices) &&
      bake.indices.length <= MAX_BAKE_BODY_FRAMES,
    "invalid local window",
  );
  check(sameScene(scene, bake.scene), "scene does not match the script");
  return {
    paths: checkedPaths(scene, bake.fps, bake.paths, bake.indices),
    impacts: [],
    dropped: 0,
  };
}

// Before a private upload there is no script to compare against. Bound the
// scene schema here and recheck every input against the actual script on use.
export function validatePhysicsUpload(text: string): void {
  const take: unknown = JSON.parse(bounded(text));
  function fields(
    v: unknown,
    keys: string,
  ): asserts v is Record<string, unknown> {
    check(
      record(v) &&
        !Array.isArray(v) &&
        Object.keys(v).sort().join(" ") === keys.split(" ").sort().join(" ") &&
        keys.split(" ").every((k) => Object.hasOwn(v, k)),
      "unexpected fields",
    );
  }
  fields(take, "version scene fps paths");
  check(take.version === 1, "unsupported version");
  const scene = take.scene;
  fields(scene, "duration gravity balls boxes");
  check(
    typeof scene.duration === "number" &&
      scene.duration > 0 &&
      scene.duration <= MAX_PHYSICS_SECONDS &&
      numbers(scene.gravity, 3),
    "invalid gravity or duration",
  );
  const { balls, boxes } = scene;
  check(
    Array.isArray(balls) &&
      balls.length <= MAX_PHYSICS_BALLS &&
      Array.isArray(boxes) &&
      boxes.length <= MAX_PHYSICS_BOXES,
    "invalid body counts",
  );
  for (const [i, body] of [...balls, ...boxes].entries()) {
    const ball = i < balls.length;
    const joint = !ball && record(body) && Object.hasOwn(body, "joint");
    fields(
      body,
      "position quaternion velocity angularVelocity friction restitution " +
        (ball ? "radius" : "size mass") +
        (joint ? " joint" : ""),
    );
    check(
      numbers(body.position, 3) &&
        numbers(body.velocity, 3) &&
        numbers(body.angularVelocity, 3) &&
        numbers(body.quaternion, 4) &&
        numbers([body.friction, body.restitution], 2),
      "invalid body",
    );
    check(
      ball
        ? numbers([body.radius], 1)
        : numbers(body.size, 3) && numbers([body.mass], 1),
      "invalid collider",
    );
    if (joint) {
      const j = body.joint;
      check(record(j), "invalid joint");
      if (j.kind === "hinge") {
        fields(
          j,
          "kind axis pivot" + (Object.hasOwn(j, "motor") ? " motor" : ""),
        );
        check(
          numbers(j.axis, 3) &&
            numbers(j.pivot, 3) &&
            numbers([j.motor ?? 0], 1),
          "invalid hinge",
        );
      } else {
        fields(j, "kind anchor stiffness damping restLength");
        check(
          j.kind === "spring" &&
            numbers(j.anchor, 3) &&
            numbers([j.stiffness, j.damping, j.restLength], 3),
          "invalid spring",
        );
      }
    }
  }
  check(
    Array.isArray(take.paths) &&
      take.paths.length <= balls.length + boxes.length,
    "invalid paths",
  );
  for (const path of take.paths) fields(path, "times positions quaternions");
  checkedPaths(scene as unknown as RigidScene, take.fps, take.paths);
}
