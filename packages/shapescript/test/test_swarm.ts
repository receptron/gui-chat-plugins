// The swarm simulation (WORLD-PLAN.md, J1), before the language has it. What
// must hold: a swarm is of its seed; a time's state is the same played at 30
// or 60 frames a second, sought directly, after a rewind and from saved
// checkpoints, down to the tail's phase; a time between steps is a blend that
// changes nothing; the grid finds the neighbours the brute search does; one
// faces the way it goes and keeps facing it when stopped; and every ceiling
// says so when it is reached.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createSwarm,
  SWARM_LIMITS,
  SwarmError,
  swarmPhase,
  type Swarm,
  type SwarmBehavior,
  type SwarmErrorCode,
  type SwarmNeighbor,
  type SwarmOptions,
  type SwarmSample,
} from "../src/shapescript/swarm";

/** The reference boids (WORLD-PLAN.md): the three terms are each averaged
 *  over every neighbour seen, and nothing is wanted with none. */
function boids(
  radius = 1.2,
  separation = 0.35,
  weights = { separate: 4, align: 1.2, cohere: 0.8 },
): SwarmBehavior {
  return {
    key: "test/boids@1.0",
    radius,
    accelerate(self, neighbors) {
      const count = neighbors.length;
      if (count === 0) return [0, 0, 0];
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (const n of neighbors) {
        // Away from one too near, more the nearer it is.
        const near = n.distance < separation && n.distance > 0;
        const push = near
          ? (weights.separate * (separation - n.distance)) /
            separation /
            n.distance
          : 0;
        const pull = weights.cohere - push;
        ax += pull * n.dx + weights.align * (n.vx - self.vx);
        ay += pull * n.dy + weights.align * (n.vy - self.vy);
        az += pull * n.dz + weights.align * (n.vz - self.vz);
      }
      return [ax / count, ay / count, az / count];
    },
  };
}

const at = (from: ArrayLike<number>, index: number): number =>
  from[index] as number;

const still: SwarmBehavior = {
  key: "test/still@1.0",
  radius: 1,
  accelerate: () => [0, 0, 0],
};

const shoal = (more: Partial<SwarmOptions> = {}): SwarmOptions => ({
  name: "Shoal",
  count: 500,
  seed: 42,
  spawn: { size: [4, 4, 4] },
  behavior: boids(),
  ...more,
});

const refuses = (code: SwarmErrorCode, run: () => unknown): string => {
  let message = "";
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof SwarmError);
    assert.equal(error.code, code);
    message = error.message;
    return true;
  });
  return message;
};

const TAIL = { idleHz: 0.5, cyclesPerMeter: 2 };
const tailPhases = (swarm: Swarm, sample: SwarmSample): number[] =>
  Array.from(sample.distance, (distance, id) =>
    swarmPhase(
      at(swarm.initialPhase, id),
      TAIL.idleHz,
      TAIL.cyclesPerMeter,
      sample.time,
      distance,
    ),
  );

describe("a swarm's start", () => {
  it("is of its seed: in the box, 1 m/s, facing the way it goes", () => {
    const first = createSwarm(shoal()).sample(0);
    assert.deepEqual(createSwarm(shoal()).sample(0), first);
    assert.notDeepEqual(
      createSwarm(shoal({ seed: 43 })).sample(0).position,
      first.position,
    );
    const mean = [0, 0, 0];
    for (let id = 0; id < 500; id++) {
      const place = [0, 1, 2].map((axis) => at(first.position, id * 3 + axis));
      const velocity = [0, 1, 2].map((axis) =>
        at(first.velocity, id * 3 + axis),
      );
      assert.ok(place.every((c) => Math.abs(c) <= 2));
      assert.ok(Math.abs(Math.hypot(...velocity) - 1) < 1e-12);
      velocity.forEach((v, axis) => {
        assert.ok(Math.abs(v - at(first.heading, id * 3 + axis)) < 1e-12);
        mean[axis] = at(mean, axis) + v / 500;
      });
    }
    // Every direction as likely as another.
    assert.ok(Math.hypot(...mean) < 0.15, `mean direction ${mean}`);
    assert.ok(first.distance.every((d) => d === 0));
  });

  it("does not move the ones it had when more are asked for", () => {
    const few = createSwarm(shoal({ count: 100 })).sample(0);
    const many = createSwarm(shoal()).sample(0);
    assert.deepEqual(many.position.slice(0, 300), few.position);
    assert.deepEqual(many.velocity.slice(0, 300), few.velocity);
  });

  it("says how many found no free place", () => {
    const message = refuses("spawn", () =>
      createSwarm(shoal({ count: 3, spawn: { size: [0, 0, 0] } })),
    );
    assert.match(
      message,
      /"Shoal": 2 of 3 found no free place in box\(0, 0, 0\)/,
    );
  });
});

describe("500 at a time", () => {
  const TIME = 17.3;
  const played60 = createSwarm(shoal());
  const played30 = createSwarm(shoal());
  let at60: SwarmSample;
  let at30: SwarmSample;

  it("is the same played at 60 and at 30 frames a second", () => {
    for (let frame = 0; frame <= 1038; frame++)
      at60 = played60.sample(frame / 60, at60);
    for (let frame = 0; frame <= 519; frame++)
      at30 = played30.sample(frame / 30, at30);
    assert.equal(at60.step, 1038);
    assert.deepEqual(at30, at60);
    assert.deepEqual(tailPhases(played30, at30), tailPhases(played60, at60));
    // They have swum: a speed from 0 to 2 m/s for 17.3 s.
    assert.ok(at60.distance.every((d) => d > 0 && d <= 2 * TIME + 1e-9));
    assert.equal(played60.stats().steps, 1038);
  });

  it("is the same sought directly, and after a rewind", () => {
    const sought = createSwarm(shoal());
    assert.deepEqual(sought.sample(TIME), at60);
    assert.equal(sought.stats().steps, 1038);
    assert.deepEqual(
      sought.checkpointSteps(),
      [0, 120, 240, 360, 480, 600, 720, 840, 960],
    );

    const early = sought.sample(5.5);
    assert.deepEqual(played60.sample(5.5), early);
    assert.deepEqual(played60.sample(TIME), at60);
    // From the checkpoint at 16 s, 78 steps.
    assert.equal(played60.stats().steps, 1038 + 90 + 78);
  });

  it("is the same from saved checkpoints, 78 steps on from 16 s", () => {
    const save = played60.save();
    const text = JSON.stringify({
      ...save,
      checkpoints: save.checkpoints.map(({ step, state }) => ({
        step,
        state: Array.from(state),
      })),
    });
    const restarted = createSwarm(shoal(), JSON.parse(text));
    assert.deepEqual(restarted.sample(TIME), at60);
    assert.equal(restarted.stats().steps, 78);
    assert.deepEqual(
      tailPhases(restarted, restarted.sample(TIME)),
      tailPhases(played60, at60),
    );
  });

  it("blends the steps either side of a time between them, and keeps neither", () => {
    const swarm = createSwarm(shoal());
    const two = swarm.sample(2 / 60);
    const three = swarm.sample(3 / 60);
    const between = createSwarm(shoal()).sample(1 / 24);
    assert.equal(between.step, 2);
    for (let i = 0; i < 1500; i++) {
      const middle = (at(two.position, i) + at(three.position, i)) / 2;
      assert.ok(Math.abs(at(between.position, i) - middle) < 1e-12);
    }
    for (let id = 0; id < 500; id++) {
      const middle = (at(two.distance, id) + at(three.distance, id)) / 2;
      assert.ok(Math.abs(at(between.distance, id) - middle) < 1e-12);
      const heading = [0, 1, 2].map((axis) =>
        at(between.heading, id * 3 + axis),
      );
      assert.ok(Math.abs(Math.hypot(...heading) - 1) < 1e-12);
    }
    // Reading between steps, and writing to what was read, moves nothing.
    assert.deepEqual(swarm.sample(1 / 24), between);
    between.position.fill(99);
    assert.deepEqual(swarm.sample(3 / 60), three);
    assert.deepEqual(swarm.sample(2 / 60), two);
  });

  it("refuses saved checkpoints of another swarm, or damaged ones", () => {
    const save = played60.save();
    refuses("restore", () => createSwarm(shoal({ seed: 7 }), save));
    refuses("restore", () =>
      createSwarm(
        shoal({ behavior: { ...boids(), key: "test/boids@1.1" } }),
        save,
      ),
    );
    const damaged = structuredClone(save);
    (damaged.checkpoints.at(3)?.state as Float64Array)[5] = NaN;
    refuses("restore", () => createSwarm(shoal(), damaged));
    refuses("restore", () => createSwarm(shoal(), { ...save, version: 99 }));
  });
});

describe("neighbours", () => {
  /** The ids each one was given at each step, and the swarm's last state. */
  const run = (
    search: "grid" | "brute",
    options: Partial<SwarmOptions>,
    steps: number,
  ) => {
    const inner = options.behavior ?? boids();
    const seen: string[] = [];
    const swarm = createSwarm(
      shoal({
        ...options,
        neighborSearch: search,
        behavior: {
          ...inner,
          accelerate(self, neighbors) {
            seen.push(`${self.id}: ${neighbors.map((n) => n.id).join(" ")}`);
            return inner.accelerate(self, neighbors);
          },
        },
      }),
    );
    return { sample: swarm.sample(steps / 60), seen, stats: swarm.stats() };
  };

  it("are the same from the grid as from looking at every other one", () => {
    const thin = {
      count: 200,
      spawn: { size: [30, 3, 12] as const, center: [-7, 0.5, 2] as const },
    };
    assert.ok(
      run("grid", thin, 1).stats.visits * 5 <
        run("brute", thin, 1).stats.visits,
    );
    for (const options of [
      { count: 500 },
      // Spread thin, across many cells, and on both sides of zero.
      thin,
      // A radius the box is many of, and one it is a part of.
      { count: 150, behavior: boids(0.3, 0.1) },
      { count: 150, behavior: boids(9, 0.35) },
    ]) {
      const grid = run("grid", options, 40);
      const brute = run("brute", options, 40);
      assert.deepEqual(grid.seen, brute.seen);
      assert.deepEqual(grid.sample, brute.sample);
      assert.equal(grid.stats.pairs, brute.stats.pairs);
      assert.ok(grid.stats.pairs > 0);
    }
  });

  it("are given in id order, without the one itself, none past the radius", () => {
    let calls = 0;
    createSwarm(
      shoal({
        behavior: {
          key: "test/watch@1.0",
          radius: 1.2,
          accelerate(self, neighbors) {
            calls++;
            const ids = neighbors.map((n) => n.id);
            neighbors.forEach((n, i) => {
              assert.notEqual(n.id, self.id);
              assert.ok(i === 0 || at(ids, i - 1) < n.id);
              assert.ok(n.distance <= 1.2);
              assert.equal(
                n.distance,
                Math.sqrt(n.dx ** 2 + n.dy ** 2 + n.dz ** 2),
              );
            });
            return [0, 0, 0];
          },
        },
      }),
    ).sample(3 / 60);
    assert.equal(calls, 1500);
  });

  it("are seen as the step began, whoever has been moved since", () => {
    // Each wants to go where the others are going: an early one's new
    // velocity must not be what a later one sees.
    const follow: SwarmBehavior = {
      key: "test/follow@1.0",
      radius: 50,
      accelerate: (_self, neighbors) => {
        const sum = [0, 0, 0];
        for (const n of neighbors) {
          sum[0] = at(sum, 0) + n.vx;
          sum[1] = at(sum, 1) + n.vy;
          sum[2] = at(sum, 2) + n.vz;
        }
        return [at(sum, 0), at(sum, 1), at(sum, 2)];
      },
    };
    const swarm = createSwarm(
      shoal({ count: 3, behavior: follow, maxAcceleration: 1000 }),
    );
    const start = swarm.sample(0);
    const next = swarm.sample(1 / 60);
    for (let id = 0; id < 3; id++)
      for (let axis = 0; axis < 3; axis++) {
        const others = [0, 1, 2]
          .filter((other) => other !== id)
          .reduce((sum, o) => sum + at(start.velocity, o * 3 + axis), 0);
        const expected = at(start.velocity, id * 3 + axis) + others / 60;
        assert.equal(at(next.velocity, id * 3 + axis), expected);
      }
  });

  it("cannot be written to: a behaviour's edits reach nobody", () => {
    const meddling: SwarmBehavior = {
      key: "test/meddle@1.0",
      radius: 1.2,
      accelerate(self, neighbors) {
        for (const n of neighbors as SwarmNeighbor[]) {
          n.vx = 1e6;
          n.dx = 1e6;
        }
        (self as { x: number }).x = 1e6;
        return [0, 0, 0];
      },
    };
    const meddled = createSwarm(shoal({ behavior: meddling })).sample(1);
    const left = createSwarm(shoal({ behavior: still })).sample(1);
    assert.deepEqual(meddled.position, left.position);
    assert.deepEqual(meddled.velocity, left.velocity);
  });

  it("when all 500 see each other are 249,500 pairs a step, and counted", () => {
    const swarm = createSwarm(
      shoal({
        spawn: { size: [0.5, 0.5, 0.5] },
        behavior: { ...still, radius: 50 },
      }),
    );
    swarm.sample(2 / 60);
    const stats = swarm.stats();
    assert.equal(stats.maxStepPairs, 249_500);
    assert.equal(stats.maxNeighbors, 499);
    assert.equal(stats.pairs, 2 * 249_500);
    assert.ok(stats.maxStepVisits >= 249_500);
  });

  it("past the ceiling are refused as too crowded, not thinned", () => {
    const swarm = createSwarm(
      shoal({
        spawn: { size: [0.5, 0.5, 0.5] },
        behavior: { ...still, radius: 50 },
        limits: { maxNeighborVisits: 100_000 },
      }),
    );
    const start = swarm.sample(0);
    const message = refuses("crowded", () => swarm.sample(1 / 60));
    assert.match(
      message,
      /"Shoal": step 1 looks at more than 100000 neighbours/,
    );
    // What it had is still there.
    assert.deepEqual(swarm.sample(0), start);
    assert.equal(swarm.stats().steps, 0);
  });
});

describe("what a behaviour's answer does", () => {
  const one = (behavior: SwarmBehavior, more: Partial<SwarmOptions> = {}) =>
    createSwarm(shoal({ count: 1, behavior, ...more }));
  const push = (
    acceleration: readonly [number, number, number],
  ): SwarmBehavior => ({
    key: "test/push@1.0",
    radius: 1,
    accelerate: () => acceleration,
  });

  it("is limited to 3 m/s², and the speed to 2 m/s", () => {
    const swarm = one(push([1e300, 0, 0]), { initialSpeed: 0 });
    const first = swarm.sample(1 / 60);
    assert.ok(Math.abs(at(first.velocity, 0) - 3 / 60) < 1e-15);
    assert.deepEqual([...first.velocity.slice(1)], [0, 0]);
    const later = swarm.sample(5);
    assert.ok(Math.abs(at(later.velocity, 0) - 2) < 1e-12);
    // 2 m/s is reached after 40 steps: 3/60 m/s more each.
    const ramp = ((3 / 60) * (40 * 41)) / 2 / 60;
    assert.ok(Math.abs(at(later.distance, 0) - (ramp + (2 * 260) / 60)) < 1e-9);
    assert.ok(
      Math.abs(
        at(later.position, 0) -
          at(swarm.sample(0).position, 0) -
          at(later.distance, 0),
      ) < 1e-9,
    );
  });

  it("turns the heading with the velocity, and a stop keeps the last one", () => {
    // Brakes against its own velocity, then stays stopped.
    const brake: SwarmBehavior = {
      key: "test/brake@1.0",
      radius: 1,
      accelerate: (self) => [-self.vx * 60, -self.vy * 60, -self.vz * 60],
    };
    const swarm = one(brake, { maxAcceleration: 1000 });
    const start = swarm.sample(0);
    const stopped = swarm.sample(1);
    assert.deepEqual([...stopped.velocity], [0, 0, 0]);
    assert.deepEqual(stopped.heading, start.heading);
    assert.equal(stopped.distance[0], 0);
    swarm
      .sample(1.5 / 60)
      .heading.forEach((h, axis) =>
        assert.ok(Math.abs(h - at(start.heading, axis)) < 1e-12),
      );

    const turned = one(push([0, 3, 0])).sample(10);
    assert.ok(at(turned.heading, 1) > 0.9);
    const speed = Math.hypot(...turned.velocity);
    turned.velocity.forEach((v, axis) =>
      assert.ok(Math.abs(v / speed - at(turned.heading, axis)) < 1e-12),
    );
  });

  it("must be a finite vector", () => {
    for (const answer of [[NaN, 0, 0], [0, Infinity, 0], [0, 0], undefined]) {
      const swarm = one(push(answer as never));
      const message = refuses("behavior", () => swarm.sample(1));
      assert.match(
        message,
        /behavior test\/push@1\.0 gave no finite acceleration for 0 at step 1/,
      );
    }
  });
});

describe("a swarm's ceilings", () => {
  it("refuse a time that is not there", () => {
    const swarm = createSwarm(shoal({ count: 10, limits: { maxSteps: 600 } }));
    for (const time of [-0.1, NaN, Infinity, 10.01])
      refuses("time", () => swarm.sample(time));
    assert.equal(swarm.sample(10).step, 600);
  });

  it("refuse a seek too far from a checkpoint, which stages reach", () => {
    const swarm = createSwarm(
      shoal({ count: 10, limits: { maxSeekSteps: 300 } }),
    );
    const message = refuses("seek", () => swarm.sample(12));
    assert.match(
      message,
      /step 720 is 720 steps past the nearest checkpoint \(step 0\)/,
    );
    swarm.sample(5);
    swarm.sample(10);
    const staged = swarm.sample(12);
    const direct = createSwarm(shoal({ count: 10 })).sample(12);
    assert.deepEqual(staged, direct);
  });

  it("drop the oldest checkpoints past the bytes allowed, never the start", () => {
    const each = 10 * 10 * 8;
    const swarm = createSwarm(
      shoal({ count: 10, limits: { maxCheckpointBytes: each * 3 } }),
    );
    const late = swarm.sample(11);
    assert.deepEqual(swarm.checkpointSteps(), [0, 480, 600]);
    // Before the ones kept, it is computed from the start again.
    const early = swarm.sample(3);
    assert.deepEqual(early, createSwarm(shoal({ count: 10 })).sample(3));
    assert.deepEqual(swarm.checkpointSteps(), [0, 120, 600]);
    assert.deepEqual(swarm.sample(11), late);
  });

  it("refuse options out of range, by name", () => {
    const bad: Partial<SwarmOptions>[] = [
      { count: 0 },
      { count: 2.5 },
      { count: SWARM_LIMITS.maxCount + 1 },
      { seed: 1.5 },
      { spawn: { size: [4, -1, 4] } },
      { spawn: { size: [4, 4, 4], center: [0, NaN, 0] } },
      { behavior: { ...still, radius: 0 } },
      { behavior: { ...still, radius: 1e-3 }, maxSpeed: 1000 },
      { maxSpeed: -1 },
      { initialSpeed: 3 },
      { maxAcceleration: Infinity },
      { neighborSearch: "fast" as never },
      { limits: { checkpointInterval: 0 } },
    ];
    for (const more of bad) {
      const message = refuses("options", () => createSwarm(shoal(more)));
      assert.match(message, /^swarm "Shoal": /);
    }
  });
});
