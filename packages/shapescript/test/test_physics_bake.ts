import assert from "node:assert/strict";
import { it } from "node:test";
import {
  decodePhysicsBake,
  encodePhysicsBake,
  MAX_BAKE_BYTES,
  validatePhysicsUpload,
} from "../src/shapescript/physicsBake";
import type { BallPath } from "../src/shapescript/physics";
import type { RigidScene } from "../src/shapescript/rigid";

const box = {
  mass: 1,
  size: [1, 1, 1],
  position: [0, 2, 0],
  quaternion: [0, 0, 0, 1],
  velocity: [0, 0, 0],
  angularVelocity: [0, 0, 0],
  friction: 0.4,
  restitution: 0.5,
} as const;
const scene: RigidScene = {
  duration: 0.75,
  gravity: [0, -9, 0],
  balls: [],
  boxes: [box, { ...box, mass: 0, position: [0, -1, 0] }],
};
const path: BallPath = {
  times: [0, 0.5, 0.75],
  positions: [0, 2, 0, 0, 1, 0, 0, 0, 0],
  quaternions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
};
const encode = () => encodePhysicsBake(scene, [path], 2);

it("replays moving bodies through a fractional final frame, without impacts", () => {
  assert.deepEqual(decodePhysicsBake(scene, encode()), {
    paths: [path],
    impacts: [],
    dropped: 0,
  });
});
it("rejects stale gravity, stationary obstacles and joint settings", () => {
  const text = encode();
  assert.throws(
    () => decodePhysicsBake({ ...scene, gravity: [0, -8, 0] }, text),
    /scene/,
  );
  assert.throws(
    () => decodePhysicsBake({ ...scene, boxes: [box] }, text),
    /scene/,
  );
  assert.throws(
    () =>
      decodePhysicsBake(
        {
          ...scene,
          boxes: [
            {
              ...box,
              joint: { kind: "hinge", axis: [0, 1, 0], pivot: [0, 0, 0] },
            },
            ...scene.boxes.slice(1),
          ],
        },
        text,
      ),
    /scene/,
  );
});
it("checks the version, fps, body count and every sample on read", () => {
  const bake = JSON.parse(encode());
  const read = (change: object) =>
    decodePhysicsBake(scene, JSON.stringify({ ...bake, ...change }));
  assert.throws(() => read({ version: 2 }), /version/);
  for (const fps of [0, 1.5, 61, "2"])
    assert.throws(() => read({ fps }), /fps/);
  assert.throws(() => read({ paths: [] }), /bodies/);
  for (const change of [
    { times: [0, 0.4, 0.75] },
    { times: [0, 0.5, 1] },
    { times: [0, 0.5] },
    { positions: path.positions.slice(1) },
    { positions: [null, ...path.positions.slice(1)] },
    { quaternions: [...path.quaternions.slice(0, -1), 0] },
    { quaternions: [1, ...path.quaternions.slice(1)] },
  ])
    assert.throws(
      () => read({ paths: [{ ...path, ...change }] }),
      /physics bake/,
    );
});
it("rejects non-finite values before JSON can turn them into null", () => {
  assert.throws(
    () =>
      encodePhysicsBake(
        scene,
        [{ ...path, positions: [NaN, ...path.positions.slice(1)] }],
        2,
      ),
    /non-finite/,
  );
  assert.throws(
    () => encodePhysicsBake({ ...scene, gravity: [0, Infinity, 0] }, [path], 2),
    /non-finite/,
  );
});
it("bounds file size before parsing and body frames before inspecting samples", () => {
  assert.throws(
    () => decodePhysicsBake(scene, " ".repeat(MAX_BAKE_BYTES + 1)),
    /20 MiB/,
  );
  const many = { ...scene, duration: 300, boxes: Array(6).fill(box) };
  assert.throws(
    () => encodePhysicsBake(many, Array(6).fill(path), 60),
    /100000/,
  );
});

it("validates an upload before the script is available", () => {
  validatePhysicsUpload(encode());
  const take = JSON.parse(encode());
  for (const invalid of [
    { ...take, hidden: "unused data" },
    { ...take, scene: { ...scene, boxes: [{ ...box, size: [1] }] } },
    { ...take, scene: { ...scene, balls: [null] } },
    { ...take, paths: [{ ...path, positions: [1] }] },
    { ...take, paths: [{ ...path, times: [0, 0.5, 0.8] }] },
  ])
    assert.throws(
      () => validatePhysicsUpload(JSON.stringify(invalid)),
      /Invalid physics bake/,
    );
});
