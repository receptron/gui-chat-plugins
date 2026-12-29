import assert from "node:assert/strict";
import { it } from "node:test";
import { createSwarm, type SwarmOptions } from "../src/shapescript/swarm";
import { sceneOf } from "../src/cli/check";

const options: SwarmOptions = {
  name: "Sweep",
  count: 1,
  seed: 17,
  spawn: { size: [0, 0, 0] },
  initialSpeed: 0,
  maxSpeed: 60,
  maxAcceleration: 3600,
  behavior: {
    key: "burst",
    radius: 1,
    accelerate: (_self, _neighbors, t) => [t === 0 ? 3600 : 0, 0, 0],
  },
  colliders: [
    [0.8, 0, 0, 0.01, 1],
    [0.4, 0, 0, 0.001, 0.5],
  ],
};
it("clips a metre-long step against the first millimetre obstacle even between frames", () => {
  const s = createSwarm(options);
  const hit = s.sample(1 / 60);
  assert.ok(Math.abs(Number(hit.position[0]) - 0.399) < 1e-7);
  assert.ok(Math.abs(Number(hit.velocity[0]) + 30) < 1e-7);
  assert.equal(hit.distance[0], hit.position[0]);
  assert.ok(Number(s.sample(1 / 120).position[0]) < 0.2);
  assert.ok(Number(s.sample(2 / 60).position[0]) < 0);
  assert.deepEqual(s.sample(1 / 60), hit);
});
it("rests at a zero-bounce contact, slides on a glancing hit and restores checkpoints", () => {
  const flat = { ...options, colliders: [[0.5, 0, 0, 0.1, 0]] };
  const s = createSwarm(flat);
  assert.ok(Math.abs(Number(s.sample(2).position[0]) - 0.4) < 1e-7);
  const save = s.save();
  assert.deepEqual(createSwarm(flat, save).sample(2.3), s.sample(2.3));
  assert.throws(() => createSwarm(options, save), /checkpoint/);
  const v = createSwarm({
    ...options,
    colliders: [[0.5, 0.1, 0, 0.2, 0]],
  }).sample(1 / 60);
  assert.ok(Number(v.velocity[0]) > 0 && Number(v.velocity[1]) < 0);
});
it("supports bounded static swarm colliders and rejects invalid or blocked spawns", () => {
  const run = (lines: string) =>
    sceneOf(
      "define Dart { cube {} }\nswarm Flight {\n model Dart\n" + lines + "\n}",
    );
  run("collider 5 0 0 1 0\n collider -5 0 0 1 1");
  for (const line of [
    "collider 0 0 0 5 1",
    "collider 0 0 0 1 1.1",
    "collider 5 0 0 -2 1",
    "collider 0 0 0 1",
    Array(9).fill("collider 5 0 0 1 1").join("\n"),
  ])
    assert.throws(() => run(line), /collider|free place/);
});

it("sweeps a moving sphere past a resting member and restores it at the saved time", () => {
  const moving: SwarmOptions = {
    ...options,
    behavior: { ...options.behavior, accelerate: () => [0, 0, 0] },
    colliders: [[-0.5, 0, 0, 0.01, 0, 60, 0, 0]],
  };
  const s = createSwarm(moving);
  const first = s.sample(1 / 60);
  assert.ok(Math.abs(Number(first.position[0]) - 0.51) < 1e-7);
  assert.equal(first.velocity[0], 60);
  assert.equal(first.distance[0], first.position[0]);
  const later = s.sample(2.5);
  const saved = s.save();
  assert.deepEqual(createSwarm(moving, saved).sample(2.5), later);
  assert.deepEqual(s.sample(1 / 60), first);
  assert.deepEqual(s.sample(2.5), later);
  assert.throws(
    () =>
      createSwarm(
        { ...moving, colliders: [[-0.5, 0, 0, 0.01, 0, 59, 0, 0]] },
        saved,
      ),
    /checkpoint/,
  );
  assert.throws(
    () =>
      createSwarm({
        ...moving,
        colliders: [
          [-0.5, 0, 0, 0.01, 0, 60, 0, 0],
          [0.25, 0, 0, 0.01, 0],
        ],
      }).sample(1 / 60),
    /conflicting/,
  );
});

it("supports constant local velocities and validates their components and speed", () => {
  const run = (tail: string) =>
    sceneOf(
      "define Dart { cube {} }\nswarm Flight {\n model Dart\n collider 5 0 0 1 1 " +
        tail +
        "\n}",
    );
  run("-1 0 0");
  for (const tail of ["1", "1 0", "1 0 0 0", "2 1 0"])
    assert.throws(() => run(tail), /collider/);
});
