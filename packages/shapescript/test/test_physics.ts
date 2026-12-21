// `physics { ball { … } box { … } }`: what it works out against what is known
// of falling, bouncing and rolling, that it is the same however it is read,
// that it is refused before it costs anything, and that a script without one
// is what it was.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { defined } from "../src/shapescript/at";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import {
  MAX_PHYSICS_BALLS,
  MAX_PHYSICS_BOXES,
  MAX_PHYSICS_IMPACTS,
  MAX_PHYSICS_SECONDS,
  PHYSICS_RATE,
  describePhysics,
  physicsWork,
  simulatePhysics,
  type PhysicsBall,
  type PhysicsBox,
  type PhysicsRun,
  type PhysicsScene,
  type ScriptPhysics,
  type Triple,
} from "../src/shapescript/physics";
import {
  MAX_CLIP_SAMPLES,
  animationOf,
  orientationQuaternion,
  poseModel,
  samplePoseClip,
  seekPose,
} from "../src/shapescript/pose";
import { motionBounds } from "../src/display/playback";
import { shapeScriptToGlb } from "../src/export/glb";
import { samples } from "../src/core/samples";
import { executePresentShapeScript } from "../src/core/plugin";
import { TOOL_DEFINITION } from "../src/core/definition";

const G = 9.8;

/** A value the test is about, which is there or the test fails. */
const sure = <T>(value: T | undefined | null): T =>
  defined(value, "a value the test reads");

const convert = (script: string, options?: ConversionOptions): THREE.Group =>
  astToThreeJS(parseShapeScript(script), options);

const firstTrack = (model: THREE.Group) =>
  sure(sure(animationOf(model)).tracks[0]);

const physicsOf = (script: string): ScriptPhysics => {
  const { physics } = sceneInfoOf(convert(script));
  assert.ok(physics);
  return physics;
};

const STILL = [0, 0, 0, 1] as const;
const ball = (given: Partial<PhysicsBall> = {}): PhysicsBall => ({
  radius: 0.25,
  position: [0, 2, 0],
  velocity: [0, 0, 0],
  quaternion: STILL,
  friction: 0.5,
  restitution: 0.5,
  ...given,
});
const box = (given: Partial<PhysicsBox> = {}): PhysicsBox => ({
  size: [20, 1, 20],
  position: [0, -0.5, 0],
  quaternion: STILL,
  friction: 0.5,
  restitution: 0.5,
  ...given,
});
const scene = (given: Partial<PhysicsScene> = {}): PhysicsScene => ({
  duration: 2,
  gravity: [0, -G, 0],
  balls: [ball()],
  boxes: [box()],
  ...given,
});

/** A ball's place at the key nearest `time`. */
function placeAt(run: PhysicsRun, time: number, index = 0): Triple {
  const { times, positions } = sure(run.paths[index]);
  let nearest = 0;
  times.forEach((each, key) => {
    if (Math.abs(each - time) < Math.abs(sure(times[nearest]) - time))
      nearest = key;
  });
  return positions.slice(nearest * 3, nearest * 3 + 3) as unknown as Triple;
}
const endOf = (run: PhysicsRun, index = 0): Triple =>
  sure(run.paths[index]).positions.slice(-3) as unknown as Triple;

const near = (value: number, wanted: number, within: number, what = ""): void =>
  assert.ok(
    Math.abs(value - wanted) <= within,
    `${what} ${value} is not within ${within} of ${wanted}`,
  );

/** The tilt of a slope down toward +x, and its normal. */
const slope = (degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  const turn = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 0, 1),
    -angle,
  );
  return {
    angle,
    quaternion: turn.toArray(),
    normal: new THREE.Vector3(0, 1, 0).applyQuaternion(turn),
    down: new THREE.Vector3(1, 0, 0).applyQuaternion(turn),
  };
};

describe("physics: falling and bouncing", () => {
  it("falls as a closed form says, with nothing in the way", () => {
    const run = simulatePhysics(
      scene({ balls: [ball({ velocity: [1, 3, -2] })], boxes: [] }),
    );
    for (const time of [0.5, 1, 1.5, 2]) {
      const [x, y, z] = placeAt(run, time);
      near(x, time, 1e-9);
      near(y, 2 + 3 * time - (G * time * time) / 2, 1e-9);
      near(z, -2 * time, 1e-9);
    }
    assert.deepEqual(run.impacts, []);
  });

  it("lands when and as fast as a closed form says, and rebounds", () => {
    const run = simulatePhysics(scene());
    const drop = 1.75;
    const speed = Math.sqrt(2 * G * drop);
    const [first, second] = run.impacts;
    near(sure(first).time, speed / G, 1e-4, "time");
    near(sure(first).speed, speed, 1e-3, "speed");
    assert.deepEqual(sure(first).other, { kind: "box", index: 0 });
    near(sure(second).speed, speed / 2, 1e-2, "second speed");
    near(sure(second).time - sure(first).time, speed / G, 1e-3, "time between");
  });

  it("keeps its energy at restitution 1 and no friction", () => {
    const run = simulatePhysics(
      scene({
        duration: 20,
        balls: [ball({ restitution: 1, friction: 0 })],
        boxes: [box({ restitution: 1 })],
      }),
    );
    assert.ok(run.impacts.length > 15);
    const speed = Math.sqrt(2 * G * 1.75);
    for (const impact of run.impacts) near(impact.speed, speed, 0.01);
  });

  it("comes to rest, and says nothing more", () => {
    const run = simulatePhysics(scene({ duration: 10 }));
    const last = sure(run.impacts.at(-1));
    assert.ok(run.impacts.length < 12, `${run.impacts.length} impacts`);
    assert.ok(last.time < 3);
    // Every one counted is a real collision, slower each time.
    run.impacts.forEach((impact, index) => {
      assert.ok(impact.speed > 0.1);
      if (index > 0)
        assert.ok(impact.speed < sure(run.impacts[index - 1]).speed);
    });
    near(endOf(run)[1], 0.25, 1e-6);
    // At rest it takes no more keys.
    const { times } = sure(run.paths[0]);
    assert.ok(times.length < 60 * 4, `${times.length} keys`);
    assert.equal(times.at(-1), 10);
  });

  it("starts at rest without an impact", () => {
    const run = simulatePhysics(
      scene({ balls: [ball({ position: [0, 0.25, 0] })] }),
    );
    assert.deepEqual(run.impacts, []);
    assert.equal(sure(run.paths[0]).times.length, 2);
  });

  it("does not bounce at restitution 0, and is heard once", () => {
    const run = simulatePhysics(scene({ balls: [ball({ restitution: 0 })] }));
    assert.equal(run.impacts.length, 1);
    near(endOf(run)[1], 0.25, 1e-6);
  });
});

describe("physics: rolling", () => {
  it("rolls down a slope at 5/7 of what it would slide at", () => {
    const { angle, quaternion, normal, down } = slope(20);
    const run = simulatePhysics(
      scene({
        duration: 1.5,
        balls: [
          ball({ position: normal.clone().multiplyScalar(0.25).toArray() }),
        ],
        boxes: [
          box({
            size: [40, 1, 4],
            position: normal.clone().multiplyScalar(-0.5).toArray(),
            quaternion,
          }),
        ],
      }),
    );
    assert.deepEqual(run.impacts, []);
    const way = new THREE.Vector3(...endOf(run)).sub(
      normal.clone().multiplyScalar(0.25),
    );
    const wanted = ((5 / 7) * G * Math.sin(angle) * 1.5 ** 2) / 2;
    near(way.dot(down), wanted, wanted * 1e-3, "way");
    near(way.dot(normal), 0, 1e-6, "height over the slope");
  });

  it("slides where the friction is too little to roll it", () => {
    const { angle, quaternion, normal, down } = slope(45);
    const friction = 0.1;
    const run = simulatePhysics(
      scene({
        duration: 1,
        balls: [
          ball({
            position: normal.clone().multiplyScalar(0.25).toArray(),
            friction,
          }),
        ],
        boxes: [
          box({
            size: [40, 1, 4],
            position: normal.clone().multiplyScalar(-0.5).toArray(),
            quaternion,
            friction,
          }),
        ],
      }),
    );
    const way = new THREE.Vector3(...endOf(run)).dot(down);
    const wanted = (G * (Math.sin(angle) - friction * Math.cos(angle))) / 2;
    near(way, wanted, wanted * 1e-3);
  });

  it("turns as far as it goes, the way it goes", () => {
    // Sliding at first: friction takes 2/7 of the speed, and then it rolls.
    const run = simulatePhysics(
      scene({
        duration: 3,
        balls: [ball({ position: [0, 0.25, 0], velocity: [2, 0, 0] })],
      }),
    );
    const before = new THREE.Vector3(...placeAt(run, 2.5));
    const end = new THREE.Vector3(...endOf(run));
    near(end.distanceTo(before) / 0.5, (2 * 5) / 7, 1e-3, "speed");
    const { times, quaternions } = sure(run.paths[0]);
    const [one, two] = [times.length - 2, times.length - 1].map((key) =>
      new THREE.Quaternion().fromArray(quaternions, key * 4),
    );
    const step = sure(two).clone().multiply(sure(one).clone().invert());
    const turned = 2 * Math.acos(Math.min(1, Math.abs(step.w)));
    const went = (sure(times.at(-1)) - sure(times.at(-2))) * ((2 * 5) / 7);
    near(turned * 0.25, went, went * 1e-3, "turn");
    // Toward +x, it turns about -z.
    assert.ok(step.z * Math.sign(step.w) < 0);
  });

  it("crosses from one box to another at the same height quietly", () => {
    const run = simulatePhysics(
      scene({
        duration: 3,
        balls: [ball({ position: [-2, 0.25, 0], velocity: [3, 0, 0] })],
        boxes: [0, 1, 2, 3].map((index) =>
          box({ size: [2, 1, 2], position: [index * 2 - 2, -0.5, 0] }),
        ),
      }),
    );
    assert.deepEqual(run.impacts, []);
    near(placeAt(run, 2)[1], 0.25, 1e-5);
  });
});

describe("physics: balls and boxes", () => {
  it("passes a ball's speed on to another, and no momentum is lost", () => {
    const run = simulatePhysics(
      scene({
        duration: 1,
        gravity: [0, 0, 0],
        boxes: [],
        balls: [
          ball({
            position: [-1, 0, 0],
            velocity: [4, 0, 0],
            restitution: 1,
            friction: 0,
          }),
          ball({ position: [0, 0, 0], restitution: 1, friction: 0 }),
        ],
      }),
    );
    assert.equal(run.impacts.length, 1);
    const [impact] = run.impacts;
    near(sure(impact).time, 0.125, 1e-6);
    near(sure(impact).speed, 4, 1e-9);
    assert.deepEqual(sure(impact).other, { kind: "ball", index: 1 });
    near(endOf(run, 0)[0], -0.5, 1e-5);
    near(endOf(run, 1)[0], 3.5, 1e-5);
  });

  it("keeps the energy of many elastic collisions", () => {
    const run = simulatePhysics(
      scene({
        duration: 6,
        gravity: [0, 0, 0],
        balls: Array.from({ length: 8 }, (_, index) =>
          ball({
            position: [
              (index % 2) - 0.5,
              (index >> 2) - 0.5,
              ((index >> 1) % 2) - 0.5,
            ],
            velocity: [1 + index / 8, 2 - index / 3, index / 5 - 1],
            restitution: 1,
            friction: 0,
          }),
        ),
        boxes: [-1, 1].flatMap((side) => [
          box({
            size: [0.1, 3, 3],
            position: [side * 1.05, 0, 0],
            restitution: 1,
          }),
          box({
            size: [3, 0.1, 3],
            position: [0, side * 1.05, 0],
            restitution: 1,
          }),
          box({
            size: [3, 3, 0.1],
            position: [0, 0, side * 1.05],
            restitution: 1,
          }),
        ]),
      }),
    );
    const energy = (from: number): number =>
      run.paths.reduce((sum, { times, positions }) => {
        const key = from === 0 ? 0 : times.length - 2;
        const step = sure(times[key + 1]) - sure(times[key]);
        const speed = [0, 1, 2].map(
          (axis) =>
            (sure(positions[key * 3 + 3 + axis]) -
              sure(positions[key * 3 + axis])) /
            step,
        );
        return sum + speed.reduce((all, each) => all + each * each, 0);
      }, 0);
    assert.ok(run.impacts.length > 100);
    near(energy(1) / energy(0), 1, 0.02);
  });

  it("weighs a ball by its size", () => {
    const run = simulatePhysics(
      scene({
        duration: 1,
        gravity: [0, 0, 0],
        boxes: [],
        balls: [
          ball({ radius: 0.5, velocity: [2, 0, 0], position: [0, 0, 0] }),
          ball({ radius: 0.25, position: [1, 0, 0], velocity: [0, 0, 0] }),
        ],
      }),
    );
    const speed = (index: number): number => {
      const { times, positions } = sure(run.paths[index]);
      const last = times.length - 1;
      return (
        (sure(positions[last * 3]) - sure(positions[last * 3 - 3])) /
        (sure(times[last]) - sure(times[last - 1]))
      );
    };
    near(8 * speed(0) + speed(1), 16, 1e-6, "momentum");
    near(speed(1) - speed(0), 1, 1e-6, "half the speed they met at");
  });

  it("hands a knock down a row of touching balls", () => {
    const row = [0, 1, 2, 3].map((index) =>
      ball({ position: [index * 0.5, 0, 0], restitution: 1, friction: 0 }),
    );
    const run = simulatePhysics(
      scene({
        duration: 1,
        gravity: [0, 0, 0],
        boxes: [],
        balls: [
          ball({
            position: [-1, 0, 0],
            velocity: [2, 0, 0],
            restitution: 1,
            friction: 0,
          }),
          ...row,
        ],
      }),
    );
    near(endOf(run, 4)[0], 1.5 + 2 * 0.75, 1e-4);
    for (const index of [1, 2, 3])
      near(endOf(run, index)[0], (index - 1) * 0.5, 1e-4);
    assert.equal(run.impacts.length, 4);
  });

  it("meets a tilted box on its face, its edge and its corner", () => {
    const down: Triple = [0, -5, 0];
    const meet = (
      position: Triple,
      turn: THREE.Quaternion,
    ): { time: number; run: PhysicsRun } => {
      const run = simulatePhysics(
        scene({
          duration: 1,
          gravity: [0, 0, 0],
          balls: [ball({ position, velocity: down })],
          boxes: [
            box({
              size: [1, 1, 1],
              position: [0, 0, 0],
              quaternion: turn.toArray(),
            }),
          ],
        }),
      );
      return { time: sure(run.impacts[0]).time, run };
    };
    const face = meet([0.2, 3, 0.1], new THREE.Quaternion());
    near(face.time, (3 - 0.75) / 5, 1e-6, "face");
    // On its edge, which is then √½ up.
    const edge = meet([0, 3, 0], orientationQuaternion(0.25, 0, 0));
    near(edge.time, (3 - Math.SQRT1_2 - 0.25) / 5, 1e-6, "edge");
    // On its corner, √¾ up.
    const corner = meet(
      [0, 3, 0],
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(1, 1, 1).normalize(),
        new THREE.Vector3(0, 1, 0),
      ),
    );
    near(corner.time, (3 - Math.sqrt(0.75) - 0.25) / 5, 1e-6, "corner");
    // Past the side of it, beyond the ball's reach.
    const past = simulatePhysics(
      scene({
        duration: 1,
        gravity: [0, 0, 0],
        balls: [ball({ position: [0.76, 3, 0], velocity: down })],
        boxes: [box({ size: [1, 1, 1], position: [0, 0, 0] })],
      }),
    );
    assert.deepEqual(past.impacts, []);
  });

  it("does not go through a thin box, at any speed or angle", () => {
    const thin = 0.001;
    for (const speed of [10, 100, 1000])
      for (const radius of [0.01, 0.25])
        for (const degrees of [0, 33, 80]) {
          const { quaternion, normal } = slope(degrees);
          const run = simulatePhysics(
            scene({
              duration: 0.5,
              gravity: [0, 0, 0],
              balls: [
                ball({
                  radius,
                  position: normal.clone().multiplyScalar(3).toArray(),
                  velocity: normal.clone().multiplyScalar(-speed).toArray(),
                }),
              ],
              boxes: [
                box({
                  size: [4, thin, 4],
                  position: [0, 0, 0],
                  quaternion,
                }),
              ],
            }),
          );
          const { positions } = sure(run.paths[0]);
          for (let key = 0; key < positions.length; key += 3)
            assert.ok(
              normal.dot(new THREE.Vector3(...positions.slice(key, key + 3))) >
                radius,
              `${speed} ${radius} ${degrees}`,
            );
          assert.equal(run.impacts.length, 1);
          near(
            sure(run.impacts[0]).time,
            (3 - radius - thin / 2) / speed,
            1e-7,
            "time",
          );
        }
  });

  it("keeps a heap of balls in its walls and out of one another", () => {
    const walls = [
      box({ size: [2.2, 0.02, 2.2], position: [0, -0.01, 0] }),
      ...[-1, 1].flatMap((side) => [
        box({ size: [0.02, 12, 2.2], position: [side * 1.01, 6, 0] }),
        box({ size: [2.2, 12, 0.02], position: [0, 6, side * 1.01] }),
      ]),
    ];
    const balls = Array.from({ length: MAX_PHYSICS_BALLS }, (_, index) =>
      ball({
        position: [
          ((index % 3) - 1) * 0.6 + index * 0.001,
          0.5 + index * 0.3,
          ((index % 2) - 0.5) * 0.8,
        ],
      }),
    );
    const run = simulatePhysics(scene({ duration: 6, balls, boxes: walls }));
    const ends = balls.map(
      (_, index) => new THREE.Vector3(...endOf(run, index)),
    );
    ends.forEach((end, index) => {
      assert.ok(end.y > 0.249, `ball ${index} at ${end.y}`);
      assert.ok(Math.max(Math.abs(end.x), Math.abs(end.z)) < 0.751);
      for (const other of ends.slice(index + 1))
        assert.ok(end.distanceTo(other) > 0.498);
    });
    // It settles: the last second has no impact.
    assert.ok(run.impacts.every(({ time }) => time < 5));
  });

  it("holds a small ball under a heavy one without losing either", () => {
    const run = simulatePhysics(
      scene({
        duration: 3,
        balls: [
          ball({ radius: 0.05, position: [0, 0.05, 0] }),
          ball({ radius: 1, position: [0, 3, 0] }),
        ],
        boxes: [box({ size: [20, 0.001, 20], position: [0, -0.0005, 0] })],
      }),
    );
    for (const { positions } of run.paths)
      for (let key = 1; key < positions.length; key += 3)
        assert.ok(sure(positions[key]) > 0.04, `${positions[key]}`);
  });
});

describe("physics: the same each time", () => {
  const busy = scene({
    duration: 4,
    balls: Array.from({ length: 6 }, (_, index) =>
      ball({
        position: [index * 0.4 - 1, 1 + index * 0.7, index * 0.05],
        velocity: [0.3 * index, 0, 0.1],
        restitution: 0.7,
      }),
    ),
    boxes: [
      box(),
      box({ ...slope(25), size: [3, 0.2, 3], position: [0, 1, 0] }),
    ]
      .slice(0, 1)
      .concat(
        box({
          size: [3, 0.1, 3],
          position: [-1, 0.3, 0],
          quaternion: slope(25).quaternion,
        }),
      ),
  });

  it("is the same to the last bit", () => {
    assert.deepEqual(simulatePhysics(busy), simulatePhysics(busy));
  });

  it("is the same when an engine's `sin` differs in its last digit", () => {
    const shaken = {
      ...busy,
      boxes: busy.boxes.map((each) => ({
        ...each,
        quaternion: each.quaternion.map(
          (value) => value * (1 + Number.EPSILON),
        ) as unknown as PhysicsBox["quaternion"],
      })),
    };
    assert.deepEqual(simulatePhysics(shaken), simulatePhysics(busy));
  });

  it("comes nearer one answer in shorter steps", () => {
    const at = (rate: number): Triple =>
      endOf(simulatePhysics(scene({ duration: 1.3 }), { rate }));
    const exact = at(PHYSICS_RATE * 16)[1];
    near(at(PHYSICS_RATE)[1], exact, 2e-3);
    near(at(PHYSICS_RATE * 4)[1], exact, 5e-4);
  });

  it("keeps the first impacts of very many, and counts the others", () => {
    const run = simulatePhysics(
      scene({
        duration: 10,
        gravity: [0, 0, 0],
        balls: [
          ball({ position: [0, 0, 0], velocity: [0, 100, 0], restitution: 1 }),
        ],
        boxes: [-1, 1].map((side) =>
          box({ position: [0, side, 0], restitution: 1 }),
        ),
      }),
    );
    // One every half a unit, at 100 a second, for 10 seconds.
    assert.equal(run.impacts.length, MAX_PHYSICS_IMPACTS);
    near(run.dropped + run.impacts.length, 2000, 1);
  });
});

const FLOOR = 'box {\n name "floor"\n position 0 -0.1 0\n size 8 0.2 8\n}';
const DROP = `physics {
  duration 3
  ${FLOOR}
  ball {
    name "red"
    radius 0.2
    position -1 2 0
    velocity 1 0 0
    restitution 0.8
    color 1 0 0
  }
}`;

describe("physics: in a script", () => {
  it("moves a ball, drawn as one, and leaves a box where it is", () => {
    const model = convert(DROP);
    const { tracks, duration } = sure(animationOf(model));
    assert.equal(duration, 3);
    assert.equal(tracks.length, 1);
    const red = sure(tracks[0]).target;
    assert.equal(red.name, "red");
    model.updateMatrixWorld(true);
    const size = new THREE.Box3()
      .setFromObject(red)
      .getSize(new THREE.Vector3());
    near(size.y, 0.4, 1e-6);
    assert.deepEqual(red.position.toArray(), [-1, 2, 0]);
    poseModel(model, 3);
    assert.ok(red.position.x > 1);
    near(
      new THREE.Box3().setFromObject(sure(model.getObjectByName("floor"))).max
        .y,
      0,
      1e-6,
    );
    assert.deepEqual(sceneInfoOf(model).warnings, []);
  });

  it("says what struck what, when and how fast", () => {
    const physics = physicsOf(DROP);
    const [first] = physics.impacts;
    near(sure(first).time, Math.sqrt((2 * 1.8) / G), 1e-4);
    near(sure(first).speed, Math.sqrt(2 * G * 1.8), 1e-3);
    assert.deepEqual(sure(first).ball, {
      kind: "ball",
      index: 1,
      name: "red",
      line: 8,
    });
    assert.deepEqual(sure(first).other, {
      kind: "box",
      index: 1,
      name: "floor",
      line: 3,
    });
    assert.match(
      describePhysics(physics),
      /^Physics: 3 s, 1 ball, 1 box, \d+ impacts? \(0\.61 s ball "red" on box "floor" at 5\.94;/,
    );
  });

  it("takes friction and restitution from the physics, and one number of gravity as down", () => {
    const bounce = (lines: string): number =>
      physicsOf(
        `physics {\n duration 1\n ${lines}\n ${FLOOR}\n ball {\n position 0 1 0\n }\n}`,
      ).impacts.length;
    assert.equal(bounce("restitution 0"), 1);
    assert.ok(bounce("restitution 0.9") > 1);
    assert.deepEqual(
      physicsOf(
        DROP.replace("duration 3", "duration 3\n gravity 9.8"),
      ).impacts.map(({ time, speed }) => [time, speed]),
      physicsOf(DROP).impacts.map(({ time, speed }) => [time, speed]),
    );
    assert.equal(bounce("gravity 0"), 0);
    assert.equal(bounce("gravity 0 1 0"), 0);
  });

  it("draws a body as what its block builds, carried as it rolls", () => {
    const model = convert(`physics {
  duration 2
  ${FLOOR}
  ball {
    radius 0.25
    position 0 0.25 0
    velocity 2 0 0
    sphere { size 0.5 }
    cube {
      name "spot"
      position 0 0.25 0
      size 0.05
    }
  }
}`);
    const spot = sure(model.getObjectByName("spot"));
    const red = firstTrack(model).target;
    let low = Infinity;
    for (let time = 0; time <= 2; time += 0.02) {
      poseModel(model, time);
      const at = spot.getWorldPosition(new THREE.Vector3());
      near(at.distanceTo(red.position), 0.25, 1e-9);
      low = Math.min(low, at.y);
    }
    assert.ok(low < 0.02, "the spot goes under the ball");
  });

  it("reads bodies from a loop, a group, a turn and a block defined before", () => {
    const model = convert(`define step {
  option up 0
  box {
    size 1 0.1 1
    position 0 up 0
  }
}
physics {
  duration 1
  for i in 1 to 3 {
    step {
      position i 0 0
      up i / 10
    }
  }
  translate 0 5 0
  group {
    rotate 0 0.5
    ball {
      radius 0.2
      position 1 0 0
      velocity 1 0 0
    }
  }
}`);
    const { physics } = sceneInfoOf(model);
    assert.equal(sure(physics).boxes.length, 3);
    const { target } = firstTrack(model);
    // A quarter turn about y, clockwise from above: +x is +z.
    const [x, y, z] = target.position.toArray();
    near(x, 0, 1e-9);
    near(y, 5, 1e-9);
    near(Math.abs(z), 1, 1e-9);
    poseModel(model, 0.5);
    near(target.position.z, z * 1.5, 1e-6);
  });

  it("is placed, turned and scaled whole by what is around it", () => {
    const placed = convert(`translate 10 0 0\nrotate 0.5\nscale 2\n${DROP}`);
    const plain = convert(DROP);
    assert.deepEqual(
      sure(sceneInfoOf(placed).physics).impacts.map(({ time }) => time),
      sure(sceneInfoOf(plain).physics).impacts.map(({ time }) => time),
    );
    for (const time of [0, 0.7, 3]) {
      const world = [placed, plain].map((model) => {
        poseModel(model, time);
        return firstTrack(model).target.getWorldPosition(new THREE.Vector3());
      });
      // A half-turn roll of 0.5 is a quarter turn, clockwise.
      const [there, here] = [sure(world[0]), sure(world[1])];
      near(there.x, 10 + 2 * here.y, 1e-9);
      near(there.y, -2 * here.x, 1e-9);
    }
  });

  it("warns of a ball that leaves everything behind", () => {
    const fallen = convert(
      "physics {\n duration 5\n ball {\n position 0 1 0\n }\n box {\n position 3 0 0\n }\n}",
    );
    const [warning] = sceneInfoOf(fallen).warnings;
    assert.match(sure(warning), /ball 1 ends at 0 -121\.5 0.*add a floor/);
  });

  it("stands still, and says so, in what makes one shape of it", () => {
    const model = convert(`difference {\n ${DROP}\n cube\n}`);
    assert.equal(animationOf(model), undefined);
    assert.equal(sceneInfoOf(model).physics, undefined);
    assert.match(
      sure(sceneInfoOf(model).warnings[0]),
      /`ball` \(line 9\) does not move/,
    );
  });

  it("tells the agent, through the tool", async () => {
    const result = await executePresentShapeScript(
      {} as Parameters<typeof executePresentShapeScript>[0],
      { title: "Drop", script: DROP },
    );
    assert.match(String(result.message), /Physics: 3 s, 1 ball, 1 box/);
  });
});

describe("physics: what is refused", () => {
  const refuses = (script: string, why: RegExp): void =>
    assert.throws(() => convert(script), why);
  const inside = (lines: string): string =>
    `physics {\n duration 1\n ${lines}\n}`;
  const A_BALL = "ball {\n position 0 5 0\n }";

  it("a block that cannot be worked out", () => {
    refuses("physics {\n ball { radius 1 }\n}", /needs a `duration`/);
    refuses(inside(""), /has no `ball`/);
    assert.equal(MAX_PHYSICS_SECONDS, 300);
    refuses(
      `physics {\n duration 300.01\n ${A_BALL}\n}`,
      /from 0\.01 to 300 seconds/,
    );
    refuses(`physics {\n duration 0\n ${A_BALL}\n}`, /from 0\.01 to 300/);
    // The longest, on a floor: worked out, and its cost is the limit's own.
    assert.ok(
      physicsOf(
        `physics {\n duration 300\n ${FLOOR}\n ball {\n position 0 0.5 0\n }\n}`,
      ),
    );
    refuses(`${inside(A_BALL)}\n${inside(A_BALL)}`, /script has one.*line 1/);
    refuses(inside(`gravity 1 2\n ${A_BALL}`), /one number.*or three/);
    refuses(inside(`friction -1\n ${A_BALL}`), /`friction` from 0 to 10/);
    refuses(inside(`restitution 1.1\n ${A_BALL}`), /from 0 to 1, not 1\.1/);
    refuses(`physics {\n duration 1\n duration 2\n}`, /takes one `duration`/);
  });

  it("numbers that are not numbers, or too large", () => {
    const given = (line: string): string => inside(`ball {\n ${line}\n }`);
    refuses(given("velocity 1 0 0 0"), /one to three numbers/);
    refuses(given('velocity "fast"'), /one to three numbers/);
    refuses(given("velocity 1 / 0 0 0"), /./);
    refuses(given("velocity 0 2000 0"), /within 1000/);
    refuses(given("position 0 1e9 0"), /within 10000/);
    refuses(given("radius 0"), /`radius` from 0\.001/);
    refuses(given("radius -1"), /`radius` from 0\.001/);
    refuses(given("size 1"), /takes a `radius`, not a `size`/);
    refuses(inside(`${A_BALL}\n box {\n size 1 0 1\n }`), /`size` from 0\.001/);
    refuses(inside("box {\n velocity 1 0 0\n }"), /takes no `velocity`/);
  });

  it("bodies where there is no physics for them", () => {
    refuses(A_BALL, /goes inside one/);
    refuses("box {\n size 1\n}", /goes inside one/);
    refuses(inside(`ball {\n ${A_BALL}\n }`), /inside another body/);
    refuses(
      inside(`animate {\n key 0 position 0\n ${A_BALL}\n }`),
      /inside an `animate`/,
    );
    refuses(
      `animate {\n key 0 position 0\n key 1 position 1\n ${inside(A_BALL)}\n}`,
      /`physics` \(line 4\) is inside an `animate`/,
    );
    refuses(inside(`union {\n ${A_BALL}\n cube\n }`), /./);
    refuses(inside(`scale 2\n ${A_BALL}`), /is scaled or mirrored/);
  });

  it("a ball that starts inside something, with how far", () => {
    refuses(
      inside(`${FLOOR}\n ball {\n radius 0.5\n position 0 0.4 0\n }`),
      /`ball` \(line 8\) starts 0\.1 inside `box` \(line 3\): ball 1 and box "floor"/,
    );
  });

  it("more than its cost allows, before it is worked out", () => {
    const many = (balls: number, boxes: number, duration: number): string =>
      `physics {\n duration ${duration}\n for i in 1 to ${balls} {\n ball {\n position i * 2 1 0\n }\n }\n if ${boxes} > 0 {\n for i in 1 to ${Math.max(1, boxes)} {\n box {\n position i * 2 -5 0\n }\n }\n }\n}`;
    refuses(many(MAX_PHYSICS_BALLS + 1, 0, 1), /32 balls at most/);
    refuses(many(1, MAX_PHYSICS_BOXES + 1, 1), /64 boxes at most/);
    assert.ok(physicsWork(30, 32, 64) > 12_000_000);
    const before = performance.now();
    refuses(many(32, 64, 30), /32 balls and 64 boxes over 30 seconds are/);
    // The cost, not the seconds, is what is limited: a long run of that many
    // bodies is refused as well, as quickly.
    assert.ok(physicsWork(300, 32, 64) > 12_000_000);
    refuses(many(32, 64, 300), /32 balls and 64 boxes over 300 seconds are/);
    assert.ok(performance.now() - before < 1000);
  });
});

describe("physics: seeking, playing and files", () => {
  it("is one pose at a time, in whatever order it is asked for", () => {
    const model = convert(DROP);
    const { target } = firstTrack(model);
    const read = (time: number): number[] => {
      seekPose(model, time);
      return [...target.position.toArray(), ...target.quaternion.toArray()];
    };
    const times = Array.from({ length: 200 }, (_, index) => (index * 3) / 199);
    const forward = times.map(read);
    const backward = [...times].reverse().map(read).reverse();
    const shuffled = times
      .map((_, index) => (index * 77) % 200)
      .map((index) => [index, read(sure(times[index]))] as const);
    assert.deepEqual(backward, forward);
    for (const [index, pose] of shuffled)
      assert.deepEqual(pose, forward[index]);
    const again = convert(DROP);
    const other = firstTrack(again).target;
    seekPose(again, sure(times[123]));
    assert.deepEqual(
      [...other.position.toArray(), ...other.quaternion.toArray()],
      forward[123],
    );
  });

  it("touches what it strikes at the time of the impact", () => {
    const model = convert(DROP);
    const { target } = firstTrack(model);
    for (const { time } of sure(sceneInfoOf(model).physics).impacts) {
      seekPose(model, time);
      near(target.position.y, 0.2, 1e-5);
    }
  });

  it("is in the room a viewer frames", () => {
    const room = sure(motionBounds(convert(DROP)));
    assert.ok(room.max.y >= 2.2 - 1e-9);
  });

  it("writes the motion to a GLB that plays it", async () => {
    const bytes = await shapeScriptToGlb(DROP, { animation: true });
    const { animations, scene: read } = await new Promise<{
      animations: THREE.AnimationClip[];
      scene: THREE.Group;
    }>((done, fail) =>
      new GLTFLoader().parse(
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer,
        "",
        done,
        fail,
      ),
    );
    const model = convert(DROP);
    const target = firstTrack(model).target;
    const played = sure(read.getObjectByName("red"));
    const mixer = new THREE.AnimationMixer(read);
    mixer.clipAction(sure(animations[0])).play();
    for (const time of [0, 0.25, 0.9, 1.7, 2.6]) {
      mixer.setTime(time);
      read.updateMatrixWorld(true);
      poseModel(model, time);
      const place = played.getWorldPosition(new THREE.Vector3());
      near(
        place.distanceTo(target.getWorldPosition(new THREE.Vector3())),
        0,
        // An impact is written at the nearest 1/600 s.
        6e-3,
      );
      assert.ok(
        played
          .getWorldQuaternion(new THREE.Quaternion())
          .angleTo(target.getWorldQuaternion(new THREE.Quaternion())) < 0.02,
      );
    }
  });

  it("fits a clip at the most balls for the longest time", () => {
    const model = convert(
      `physics {\n duration 30\n gravity 0\n restitution 1\n for i in 1 to ${MAX_PHYSICS_BALLS / 2} {\n ball {\n position i * 2 0 0\n velocity 0 0.1 0\n }\n }\n}`,
    );
    const clip = sure(samplePoseClip(model));
    assert.ok(clip.samples * 2 < MAX_CLIP_SAMPLES, `${clip.samples}`);
  });
});

describe("physics: scripts without one", () => {
  it("keep a `ball`, a `box` and a `physics` of their own", () => {
    const model = convert(`define ball {\n sphere\n}
define box {\n option duration 1\n cube { size duration }\n}
define physics {\n cone\n}
define restitution 2
ball {\n position 1 0 0\n}
box {\n duration restitution\n}
physics {\n position 4 0 0\n}`);
    assert.equal(animationOf(model), undefined);
    assert.equal("physics" in sceneInfoOf(model), false);
    let meshes = 0;
    model.traverse(
      (object) => (meshes += object instanceof THREE.Mesh ? 1 : 0),
    );
    assert.equal(meshes, 3);
  });
});

describe("physics: the sample", () => {
  it("the one in the tool's instructions builds as it says", () => {
    const said = JSON.stringify(TOOL_DEFINITION);
    const from = said.indexOf("physics {\\n      duration 4");
    assert.ok(from >= 0);
    const script = JSON.parse(
      `"${said.slice(from, said.indexOf("\\n- jingle", from))}"`,
    ) as string;
    const info = sceneInfoOf(convert(script));
    assert.deepEqual(info.warnings, []);
    assert.equal(sure(info.physics).balls[2]?.name, "ball 3");
    assert.ok(
      sure(info.physics).impacts.some(({ other }) => other.name === "floor"),
    );
  });

  it("runs, strikes every chime it should and stays in view", () => {
    const script = (
      sure(samples.find(({ name }) => name === "Physics")).args as {
        script: string;
      }
    ).script;
    const model = convert(script);
    const info = sceneInfoOf(model);
    assert.deepEqual(info.warnings, []);
    const { impacts, dropped, balls } = sure(info.physics);
    assert.equal(dropped, 0);
    assert.ok(balls.length >= 3);
    const chimes = new Set(
      impacts
        .map(({ other }) => other.name ?? "")
        .filter((name) => name.startsWith("bar")),
    );
    assert.equal(chimes.size, 8, [...chimes].join());
    // One of them plays the whole stair, evenly: what the next step is to
    // sound.
    const scale = impacts.filter(
      ({ ball, other }) =>
        ball.name === "marble 3" && other.name?.startsWith("bar"),
    );
    assert.deepEqual(
      scale.map(({ other }) => other.name),
      [1, 2, 3, 4, 5, 6, 7, 8].map((each) => `bar ${each}`),
    );
    // And every marble ends in the tray.
    poseModel(model, sure(info.physics).duration);
    for (const { target } of sure(animationOf(model)).tracks) {
      near(target.position.x, 6.5, 0.8);
      assert.ok(target.position.y < 0.6);
    }
  });
});

it("holds the initial pose until start and reports impacts in model time", () => {
  const delayed = DROP.replace("duration 3", "start 23.75\n duration 3");
  const model = convert(delayed);
  const physics = sure(sceneInfoOf(model).physics);
  assert.equal(physics.start, 23.75);
  assert.equal(physics.duration, 3);
  assert.match(describePhysics(physics), /start 23.75 s/);
  assert.equal(animationOf(model)?.duration, 26.75);
  assert.deepEqual(
    physics.impacts.map((i) => i.time),
    physicsOf(DROP).impacts.map((i) => i.time + 23.75),
  );
  const reference = convert(DROP);
  const red = sure(model.getObjectByName("red"));
  for (const t of [0, 23, 23.75, 24, 27, 20]) {
    poseModel(model, t);
    poseModel(reference, Math.min(3, Math.max(0, t - 23.75)));
    const original = sure(reference.getObjectByName("red"));
    near(red.position.distanceTo(original.position), 0, 1e-8);
    near(red.quaternion.angleTo(original.quaternion), 0, 1e-6);
  }
  assert.throws(() => convert(delayed.replace("23.75", "-1")), /start/);
  assert.throws(() => convert(delayed.replace("23.75", "298")), /300/);
  assert.throws(
    () => convert(delayed.replace("23.75", "1\n start 2")),
    /one .start/,
  );
});
