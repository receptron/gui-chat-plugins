// A developer's study for the plan's step 8: does ShapeScript need a
// skeleton, skinning or physics beyond the `animate` hierarchy it has? Three
// small experiments, read at seconds 1 to 4. Node only: no browser, no new
// dependency, nothing the package ships.
//
//   yarn tsx scripts/motion-study.ts [--json]
//
// 1. An arm of two segments that folds at an elbow, as the hierarchy has it
//    (two rigid cylinders, the upper in an `animate` block): how far the two
//    rims at the elbow come apart, and what a seek costs.
// 2. The same arm as one continuous mesh, bent by the same joint's matrix
//    with linear blend skinning written here (two bones, weights across a
//    band at the elbow): the seam stays shut, and what it costs instead (the
//    cross-section and the volume lost at the bend, a pass over every vertex
//    a seek). Beside it, the cost of the continuous bend the language already
//    has (`bend`), rebuilt for each time.
// 3. A ball that falls and bounces: its closed form, a fixed-step simulation
//    run from time 0 for every seek, the same with the step a frame happens
//    to take, and the simulation baked into `animate` keys and read by the
//    pose evaluator.
//
// Everything but the timings is the same on every run and every machine. The
// script exits 1 if what the plan concludes from it stops being so.

import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import {
  animationOf,
  poseModel,
  samplePoseClip,
} from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";

const TIMES = [1, 2, 3, 4];
const DURATION = 4;

// ── The arm ────────────────────────────────────────────────────────────────

const RADIUS = 0.1;
const LENGTH = 1;
/** Half the band across the elbow where the two bones' weights are mixed. */
const BLEND = 0.2;
/** The elbow folds a quarter turn (0.5 half-turns) and back. */
const FOLD = 0.5;

const ARM_SCRIPT = `detail 32
cylinder {
    name "lower"
    position 0 ${LENGTH / 2} 0
    size ${RADIUS * 2} ${LENGTH} ${RADIUS * 2}
}
translate 0 ${LENGTH} 0
animate {
    key 0 orientation 0
    key ${DURATION / 2} orientation ${FOLD}
    key ${DURATION} orientation 0
    cylinder {
        name "upper"
        position 0 ${LENGTH / 2} 0
        size ${RADIUS * 2} ${LENGTH} ${RADIUS * 2}
    }
}
`;

function build(script: string): THREE.Group {
  const root = astToThreeJS(parseShapeScript(script));
  root.updateMatrixWorld(true);
  return root;
}

function meshNamed(root: THREE.Object3D, name: string): THREE.Mesh {
  const found = root.getObjectByName(name);
  if (!found || !(found as THREE.Mesh).isMesh)
    throw new Error(`no mesh named ${name}`);
  return found as THREE.Mesh;
}

function worldPoints(mesh: THREE.Mesh): THREE.Vector3[] {
  const position = mesh.geometry.getAttribute("position");
  const points: THREE.Vector3[] = [];
  for (let index = 0; index < position.count; index++)
    points.push(
      new THREE.Vector3()
        .fromBufferAttribute(position, index)
        .applyMatrix4(mesh.matrixWorld),
    );
  return points;
}

/** Times in an order no playback takes, the same on every run. */
function shuffledTimes(count: number, seed: number): number[] {
  let state = seed >>> 0;
  const times: number[] = [];
  for (let index = 0; index < count; index++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    times.push((state / 2 ** 32) * DURATION);
  }
  return times;
}

function microsecondsEach(count: number, run: (index: number) => void): number {
  const started = performance.now();
  for (let index = 0; index < count; index++) run(index);
  return ((performance.now() - started) * 1000) / count;
}

// 1. The hierarchy: rim vertices of the two cylinders that meet at the elbow
//    at time 0, and how far each pair is apart at a time.

function hierarchyStudy() {
  const root = build(ARM_SCRIPT);
  const lower = meshNamed(root, "lower");
  const upper = meshNamed(root, "upper");
  const onRim = (point: THREE.Vector3) =>
    Math.abs(point.y - LENGTH) < 1e-6 &&
    Math.hypot(point.x, point.z) > RADIUS / 2;
  poseModel(root, 0);
  const lowerRim = worldPoints(lower).filter(onRim);
  const upperAtStart = worldPoints(upper);
  const pairs = lowerRim.map((point) => {
    const index = upperAtStart.findIndex(
      (other) => onRim(other) && other.distanceTo(point) < 1e-6,
    );
    if (index < 0) throw new Error("the rims do not meet at time 0");
    return { point, index };
  });
  const bind = upper.matrixWorld.clone().invert();

  const at = (time: number) => {
    poseModel(root, time);
    const moved = worldPoints(upper);
    const opening = Math.max(
      ...pairs.map(({ point, index }) => point.distanceTo(moved[index])),
    );
    return { opening, bone: upper.matrixWorld.clone().multiply(bind) };
  };
  const rows = TIMES.map((time) => ({ time, ...at(time) }));

  // A seek writes the keyed groups only: its cost does not grow with the
  // meshes' vertices. The same time gives the same matrices in any order.
  const times = shuffledTimes(20_000, 1);
  const seek = microsecondsEach(times.length, (index) =>
    poseModel(root, times[index]),
  );
  const fresh = build(ARM_SCRIPT);
  const sameInAnyOrder = TIMES.every((time) => {
    poseModel(root, time);
    poseModel(fresh, time);
    return meshNamed(fresh, "upper").matrixWorld.equals(upper.matrixWorld);
  });
  const vertices =
    lower.geometry.getAttribute("position").count +
    upper.geometry.getAttribute("position").count;
  disposeObject3D(fresh);
  disposeObject3D(root);
  return { rows, seek, sameInAnyOrder, vertices, pairs: pairs.length };
}

// 2. One mesh for the whole arm, and linear blend skinning by two bones: the
//    lower one stays, the upper one is the hierarchy's own joint matrix.

interface Tube {
  rest: Float64Array;
  weight: Float64Array;
  triangles: Uint32Array;
  rings: number;
  sides: number;
}

function tube(rings: number, sides: number): Tube {
  const count = (rings + 1) * sides + 2;
  const rest = new Float64Array(count * 3);
  const weight = new Float64Array(count);
  const put = (index: number, x: number, y: number, z: number) => {
    rest.set([x, y, z], index * 3);
    weight[index] = Math.min(
      1,
      Math.max(0, (y - (LENGTH - BLEND)) / (2 * BLEND)),
    );
  };
  for (let ring = 0; ring <= rings; ring++)
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * 2 * Math.PI;
      put(
        ring * sides + side,
        RADIUS * Math.cos(angle),
        (ring / rings) * 2 * LENGTH,
        RADIUS * Math.sin(angle),
      );
    }
  const bottom = count - 2;
  const top = count - 1;
  put(bottom, 0, 0, 0);
  put(top, 0, 2 * LENGTH, 0);
  const triangles: number[] = [];
  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    for (let ring = 0; ring < rings; ring++) {
      const a = ring * sides + side;
      const b = ring * sides + next;
      const c = a + sides;
      const d = b + sides;
      triangles.push(a, c, d, a, d, b);
    }
    triangles.push(bottom, side, next);
    triangles.push(top, rings * sides + next, rings * sides + side);
  }
  return { rest, weight, triangles: Uint32Array.from(triangles), rings, sides };
}

/** Every vertex between where it rests and where the upper bone takes it. */
function skin(shape: Tube, bone: THREE.Matrix4, out: Float64Array): void {
  const m = bone.elements;
  const { rest, weight } = shape;
  for (let index = 0, at = 0; index < weight.length; index++, at += 3) {
    const x = rest[at];
    const y = rest[at + 1];
    const z = rest[at + 2];
    const w = weight[index];
    out[at] = x + w * (m[0] * x + m[4] * y + m[8] * z + m[12] - x);
    out[at + 1] = y + w * (m[1] * x + m[5] * y + m[9] * z + m[13] - y);
    out[at + 2] = z + w * (m[2] * x + m[6] * y + m[10] * z + m[14] - z);
  }
}

function volumeOf(points: Float64Array, triangles: Uint32Array): number {
  let six = 0;
  for (let index = 0; index < triangles.length; index += 3) {
    const a = triangles[index] * 3;
    const b = triangles[index + 1] * 3;
    const c = triangles[index + 2] * 3;
    six +=
      points[a] *
        (points[b + 1] * points[c + 2] - points[b + 2] * points[c + 1]) +
      points[a + 1] * (points[b + 2] * points[c] - points[b] * points[c + 2]) +
      points[a + 2] * (points[b] * points[c + 1] - points[b + 1] * points[c]);
  }
  return six / 6;
}

/** The smallest cross-section among the rings (each stays flat: a weight is
 *  one number a ring). */
function narrowestRing(shape: Tube, points: Float64Array): number {
  let least = Infinity;
  for (let ring = 0; ring <= shape.rings; ring++) {
    const area = new THREE.Vector3();
    const first = new THREE.Vector3().fromArray(points, ring * shape.sides * 3);
    for (let side = 1; side + 1 < shape.sides; side++) {
      const at = (ring * shape.sides + side) * 3;
      const one = new THREE.Vector3().fromArray(points, at).sub(first);
      const two = new THREE.Vector3().fromArray(points, at + 3).sub(first);
      area.addScaledVector(one.cross(two), 0.5);
    }
    least = Math.min(least, area.length());
  }
  return least;
}

function skinningStudy(bones: { time: number; bone: THREE.Matrix4 }[]) {
  const shape = tube(64, 32);
  const posed = new Float64Array(shape.rest.length);
  const restVolume = volumeOf(shape.rest, shape.triangles);
  const restRing = narrowestRing(shape, shape.rest);
  const rows = bones.map(({ time, bone }) => {
    skin(shape, bone, posed);
    return {
      time,
      volume: volumeOf(posed, shape.triangles) / restVolume,
      section: narrowestRing(shape, posed) / restRing,
    };
  });

  // A skinned pose is a function of the bone alone, so of the time alone.
  const again = new Float64Array(shape.rest.length);
  let sameInAnyOrder = true;
  for (const { bone } of [...bones].reverse()) {
    skin(shape, bone, again);
    skin(shape, bones[0].bone, posed);
    skin(shape, bone, posed);
    sameInAnyOrder &&= again.every((value, index) => value === posed[index]);
  }

  const costs = [
    [32, 32],
    [100, 100],
    [316, 316],
  ].map(([rings, sides]) => {
    const large = tube(rings, sides);
    const out = new Float64Array(large.rest.length);
    const each = microsecondsEach(
      Math.ceil(2_000_000 / large.weight.length),
      (index) => skin(large, bones[index % bones.length].bone, out),
    );
    return { vertices: large.weight.length, each };
  });
  return { rows, sameInAnyOrder, costs, vertices: shape.weight.length };
}

/** The bend the language has: a new model for each angle. */
function rebuildStudy() {
  const script = (angle: number) => `detail 32
bend {
    angle ${angle}
    axis y
    toward x
    segments 32
    cylinder {
        position 0 ${LENGTH} 0
        size ${RADIUS * 2} ${LENGTH * 2} ${RADIUS * 2}
    }
}
`;
  let vertices = 0;
  const angles = [0.125, 0.25, 0.375, 0.5];
  const each = microsecondsEach(40, (index) => {
    const root = build(script(angles[index % angles.length]));
    vertices = 0;
    root.traverse((object) => {
      if ((object as THREE.Mesh).isMesh)
        vertices += (object as THREE.Mesh).geometry.getAttribute(
          "position",
        ).count;
    });
    disposeObject3D(root);
  });
  return { each, vertices };
}

// ── The ball ───────────────────────────────────────────────────────────────

const GRAVITY = 9.8;
const DROP = 2;
const BOUNCE = 0.8;

/** The height at `time`, bounce by bounce: no step, so no step's error. */
function closedForm(time: number): number {
  const fall = Math.sqrt((2 * DROP) / GRAVITY);
  if (time <= fall) return DROP - 0.5 * GRAVITY * time * time;
  let speed = BOUNCE * GRAVITY * fall;
  let left = time - fall;
  for (let bounce = 0; bounce < 10_000; bounce++) {
    const flight = (2 * speed) / GRAVITY;
    if (left <= flight) return speed * left - 0.5 * GRAVITY * left * left;
    left -= flight;
    speed *= BOUNCE;
  }
  return 0;
}

interface Ball {
  height: number;
  speed: number;
}

function step(ball: Ball, seconds: number): void {
  ball.speed -= GRAVITY * seconds;
  ball.height += ball.speed * seconds;
  if (ball.height < 0) {
    ball.height = -ball.height * BOUNCE;
    ball.speed = -ball.speed * BOUNCE;
  }
}

/** The height at `time`, stepped from time 0 at `rate` steps a second: a
 *  simulation keeps no pose for a time it has not walked to. */
function stepped(time: number, rate: number): number {
  const ball = { height: DROP, speed: 0 };
  const steps = Math.round(time * rate);
  for (let index = 0; index < steps; index++) step(ball, 1 / rate);
  return ball.height;
}

/** The same, with each step as long as a frame happened to take (between a
 *  50th and a 75th of a second), as a simulation stepped by a playback is. */
function steppedByFrames(time: number, seed: number): number {
  const ball = { height: DROP, speed: 0 };
  let state = seed >>> 0;
  let now = 0;
  while (now < time) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const frame = 1 / (50 + (state / 2 ** 32) * 25);
    const seconds = Math.min(frame, time - now);
    step(ball, seconds);
    now += seconds;
  }
  return ball.height;
}

const SIMULATION_RATE = 600;
const KEY_RATE = 60;

/** The simulation at 600 steps a second, written as 60 keys a second. */
function bakedScript(): string {
  const ball = { height: DROP, speed: 0 };
  const keys: string[] = [];
  const every = SIMULATION_RATE / KEY_RATE;
  for (let tick = 0; tick <= DURATION * SIMULATION_RATE; tick++) {
    if (tick % every === 0)
      keys.push(
        `    key ${(tick / SIMULATION_RATE).toFixed(6)} position 0 ${ball.height.toFixed(6)} 0`,
      );
    step(ball, 1 / SIMULATION_RATE);
  }
  return `animate {\n${keys.join("\n")}\n    sphere {\n        name "ball"\n        size 0.2\n    }\n}\n`;
}

function physicsStudy() {
  const script = bakedScript();
  const root = build(script);
  const ball = meshNamed(root, "ball");
  const where = new THREE.Vector3();
  const baked = (time: number) => {
    poseModel(root, time);
    return ball.getWorldPosition(where).y;
  };
  const seeds = [1, 2, 3, 4, 5];
  const rows = TIMES.map((time) => {
    const frames = seeds.map((seed) => steppedByFrames(time, seed));
    return {
      time,
      exact: closedForm(time),
      at60: stepped(time, 60),
      at600: stepped(time, SIMULATION_RATE),
      frames: Math.max(...frames) - Math.min(...frames),
      baked: baked(time),
    };
  });

  let bakedError = 0;
  for (let tick = 0; tick <= DURATION * SIMULATION_RATE; tick++) {
    const time = tick / SIMULATION_RATE;
    bakedError = Math.max(
      bakedError,
      Math.abs(baked(time) - stepped(time, SIMULATION_RATE)),
    );
  }

  const times = shuffledTimes(2_000, 2);
  const seekBaked = microsecondsEach(times.length, (index) =>
    baked(times[index]),
  );
  const seekStepped = microsecondsEach(times.length, (index) =>
    stepped(times[index], SIMULATION_RATE),
  );
  const seekExact = microsecondsEach(times.length, (index) =>
    closedForm(times[index]),
  );
  const fresh = build(script);
  const freshBall = meshNamed(fresh, "ball");
  const sameInAnyOrder = [...times.slice(0, 200), ...TIMES].every((time) => {
    const one = baked(time);
    poseModel(fresh, time);
    return freshBall.getWorldPosition(new THREE.Vector3()).y === one;
  });
  const result = {
    rows,
    bakedError,
    keys: script.split("\n").filter((line) => line.includes("key ")).length,
    clipSamples: samplePoseClip(root)?.samples ?? 0,
    duration: animationOf(root)?.duration ?? 0,
    seekBaked,
    seekStepped,
    seekExact,
    stepsAtEnd: DURATION * SIMULATION_RATE,
    sameInAnyOrder,
  };
  disposeObject3D(fresh);
  disposeObject3D(root);
  return result;
}

// ── The report ─────────────────────────────────────────────────────────────

const fixed = (value: number, digits = 4) => value.toFixed(digits);

function main(): void {
  const hierarchy = hierarchyStudy();
  const skinning = skinningStudy(hierarchy.rows);
  const rebuild = rebuildStudy();
  const physics = physicsStudy();

  if (process.argv.includes("--json")) {
    const bare = hierarchy.rows.map(({ time, opening }) => ({ time, opening }));
    console.log(
      JSON.stringify(
        { hierarchy: { ...hierarchy, rows: bare }, skinning, rebuild, physics },
        null,
        2,
      ),
    );
  } else {
    console.log(
      `Arm: two segments of radius ${RADIUS} and length ${LENGTH}, folding ${FOLD * 180}° at the elbow and back in ${DURATION} s`,
    );
    console.log(
      "  time  rims apart (hierarchy)  volume (skinned)  narrowest section (skinned)",
    );
    hierarchy.rows.forEach((row, index) => {
      const skinned = skinning.rows[index];
      console.log(
        `  ${row.time} s   ${fixed(row.opening)}                  ${fixed(skinned.volume)}            ${fixed(skinned.section)}`,
      );
    });
    console.log(
      `  a seek of the hierarchy (${hierarchy.vertices} vertices, none read): ${fixed(hierarchy.seek, 2)} µs`,
    );
    for (const cost of skinning.costs)
      console.log(
        `  a seek of the skinned mesh, ${cost.vertices} vertices: ${fixed(cost.each, 1)} µs`,
      );
    console.log(
      `  the language's own bend, rebuilt for a time (${rebuild.vertices} vertices): ${fixed(rebuild.each, 0)} µs`,
    );
    console.log(
      `  the same pose in any order: hierarchy ${hierarchy.sameInAnyOrder}, skinned ${skinning.sameInAnyOrder}`,
    );
    console.log(
      `\nBall: dropped from ${DROP}, gravity ${GRAVITY}, keeping ${BOUNCE} of its speed at a bounce`,
    );
    console.log(
      "  time  closed form  60 steps/s  600 steps/s  spread over 5 frame timings  baked keys",
    );
    for (const row of physics.rows)
      console.log(
        `  ${row.time} s   ${fixed(row.exact)}       ${fixed(row.at60)}      ${fixed(row.at600)}       ${fixed(row.frames)}                       ${fixed(row.baked)}`,
      );
    console.log(
      `  baked: ${physics.keys} keys (${KEY_RATE} a second), ${physics.clipSamples} samples in a GLB or USDZ clip, at most ${fixed(physics.bakedError)} from the simulation between keys`,
    );
    console.log(
      `  a seek: baked ${fixed(physics.seekBaked, 2)} µs, closed form ${fixed(physics.seekExact, 2)} µs, stepped from 0 ${fixed(physics.seekStepped, 1)} µs on average (${physics.stepsAtEnd} steps to reach ${DURATION} s)`,
    );
    console.log(
      `  the same pose in any order, baked: ${physics.sameInAnyOrder}`,
    );
  }

  // What the plan concludes, held to.
  const failures: string[] = [];
  const check = (holds: boolean, what: string) => {
    if (!holds) failures.push(what);
  };
  const widest = Math.max(...hierarchy.rows.map((row) => row.opening));
  check(
    Math.abs(widest - 2 * RADIUS * Math.SQRT1_2) < 1e-4,
    "the rims are 2 r sin(fold / 2) apart at the widest",
  );
  check(hierarchy.rows[3].opening < 1e-6, "the rims meet again at the end");
  check(
    hierarchy.sameInAnyOrder,
    "the hierarchy's pose depends on the time only",
  );
  check(skinning.sameInAnyOrder, "the skinned pose depends on the time only");
  check(
    Math.min(...skinning.rows.map((row) => row.section)) < 0.75,
    "linear blend skinning narrows the bend",
  );
  check(
    physics.rows.some((row) => row.frames > 0.01),
    "a simulation stepped by frames differs from run to run",
  );
  // The most is at a bounce, which falls between two keys: the corner is cut.
  check(physics.bakedError < 0.05, "baked keys stay near the simulation");
  check(physics.sameInAnyOrder, "the baked pose depends on the time only");
  check(
    physics.duration === DURATION,
    "the baked model is as long as the motion",
  );
  for (const failure of failures) console.error(`NOT SO: ${failure}`);
  if (failures.length > 0) process.exitCode = 1;
}

main();
