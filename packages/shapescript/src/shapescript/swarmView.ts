// A swarm, drawn (WORLD-PLAN.md, stage J1): many of one static model, each
// where `swarm.ts` has it at a time. Not upstream's: an extension of this
// package. The parser and the pose call this; neither is here.
//
// - **One `THREE.InstancedMesh` for each mesh of the model**, with the
//   model's own geometry and material (shared, not copied), in one group.
//   An instance's matrix is the one's place and facing, times the mesh's
//   transform within the model: the model's +x is the way it goes and its
//   +y is up.
// - **A time's matrices are of that time alone.** Each step's places are
//   kept once computed, so a seek back, a loop and a still read them and
//   compute nothing; only a time not yet reached runs the simulation, from
//   the last step kept to that one.
// - **A tail** (`tail`, an object's name inside the model) swings about its
//   own +y: its angle is of the time and the distance swum (`swarmPhase`),
//   wider the faster the one swims, as the shoal's demo beat is.
// - **Nothing is quietly left out.** What cannot be drawn this way (a
//   skinned or instanced mesh, a line, a light, morph targets, a mirrored
//   part, too many triangles) is refused with a `SwarmViewError` as the
//   view is built.
// - **A model without a swarm pays nothing**: `seekSwarmView` returns at
//   once when no view is alive, and otherwise looks up from each view to
//   the root, never down through the root's tree.

import { LOCAL_SWARM_COUNT, MAX_MEMBER_SECONDS } from "./swarmScene";
import { withSteering, type Steering, type Track } from "./swarmSteering";
import * as THREE from "three";
import {
  createSwarm,
  swarmPhase,
  SWARM_STEPS_PER_SECOND,
  type Swarm,
  type SwarmBehavior,
  type SwarmSample,
} from "./swarm";

export interface SwarmViewSpec {
  /** What a message calls it, and the group's name. */
  name: string;
  count: number;
  /** An integer. The same seed is the same swarm. */
  seed: number;
  /** The sides of the box they start in, centred on the group's origin. */
  spawn: [number, number, number];
  /** Seconds the swarm is drawn for: a seek past it stands at its end. */
  duration: number;
  /** How far one sees another, in metres. */
  perception: number;
  /** Nearer than this, one pushes another away. Not over `perception`. */
  spacing: number;
  /** The weights of the three terms. */
  separation: number;
  alignment: number;
  cohesion: number;
  steer?: Steering[];
  colliders?: number[][];
  /** The name of the object inside the model that swings as a tail. */
  tail?: string | undefined;
}

/** What a view may ask. A swarm of 500 for 20 s is 1200 steps of up to
 *  250 000 pairs: seconds of work the first time its end is sought. */
export const SWARM_VIEW_LIMITS = {
  maxCount: 500,
  /** Seconds. */
  maxDuration: 20,
  /** Meshes in the model: a draw call each. */
  maxMeshes: 16,
  /** Triangles in the model, and in the model times the count. */
  maxModelTriangles: 20_000,
  maxTriangles: 2_000_000,
} as const;

/** The tail's beat: the shoal demo's cycle (0.5 Hz idle, 2 cycles a metre),
 *  and a swing in radians that widens with speed up to 1 m/s. */
export const SWARM_TAIL = {
  idleHz: 0.5,
  cyclesPerMeter: 2,
  restAngle: 0.14,
  speedAngle: 0.3,
} as const;

export class SwarmViewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SwarmViewError";
  }
}

/** Places and headings are kept as 32-bit floats (what the matrices are),
 *  the distance swum as 64: a tail's phase is of the distance. */
const ROW = 6;

/** A time this near a step (in steps) is that step, as `swarm.ts` has it. */
const STEP_SNAP = 1e-6;

/** Facing this nearly straight up or down, +x is the reference instead. */
const STEEP = 0.995;

interface Part {
  mesh: THREE.InstancedMesh;
  /** The mesh's transform within the model; within the tail for one of
   *  the tail's. */
  local: THREE.Matrix4;
  swings: boolean;
}

interface View {
  compute?: (step: number, blend: number, time: number) => void;
  spec: SwarmViewSpec;
  swarm: Swarm;
  sample: SwarmSample;
  parts: Part[];
  /** The tail's transform within the model, when there is a tail. */
  pivot: THREE.Matrix4 | null;
  /** The last step there is, and the last one kept so far. */
  lastStep: number;
  kept: number;
  poses: Float32Array;
  distances: Float64Array;
  /** The time the matrices stand at. */
  time: number;
}

// The views alive. Weakly, both ways: a view that is dropped takes its
// simulation and its steps with it.
const VIEWS = new WeakMap<THREE.Object3D, View>();
export function swarmDraftOf(node: THREE.Object3D) {
  return VIEWS.get(node);
}
const ALIVE = new Set<WeakRef<THREE.Group>>();

const refuse = (name: string, what: string): never => {
  throw new SwarmViewError(`swarm "${name}": ${what}`);
};

// ── The behaviour ───────────────────────────────────────────────────────

/** The reference boids (WORLD-PLAN.md), as `test_swarm.ts` has it: the three
 *  terms are each averaged over every neighbour seen, and nothing is wanted
 *  with none. */
export function boids(spec: SwarmViewSpec): SwarmBehavior {
  const { spacing, separation, alignment, cohesion } = spec;
  return {
    key: `shapescript/boids@1.0(${[spec.perception, spacing, separation, alignment, cohesion].join(",")})`,
    radius: spec.perception,
    accelerate(self, neighbors) {
      const count = neighbors.length;
      if (count === 0) return [0, 0, 0];
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (const n of neighbors) {
        // Away from one too near, more the nearer it is.
        const near = n.distance < spacing && n.distance > 0;
        const push = near
          ? (separation * (spacing - n.distance)) / spacing / n.distance
          : 0;
        const pull = cohesion - push;
        ax += pull * n.dx + alignment * (n.vx - self.vx);
        ay += pull * n.dy + alignment * (n.vy - self.vy);
        az += pull * n.dz + alignment * (n.vz - self.vz);
      }
      return [ax / count, ay / count, az / count];
    },
  };
}

// ── The spec ────────────────────────────────────────────────────────────

function checkSpec(spec: SwarmViewSpec, localCrowd: boolean): string {
  const name = typeof spec.name === "string" ? spec.name : "";
  const no = (what: string): never => refuse(name, what);
  if (name === "") no("a swarm needs a name");
  const maxCount = localCrowd ? LOCAL_SWARM_COUNT : SWARM_VIEW_LIMITS.maxCount;
  const maxDuration = localCrowd
    ? Math.min(SWARM_VIEW_LIMITS.maxDuration, MAX_MEMBER_SECONDS / spec.count)
    : SWARM_VIEW_LIMITS.maxDuration;
  if (!Number.isInteger(spec.count) || spec.count < 1)
    no("count must be a whole number of 1 or more");
  if (spec.count > maxCount)
    no(`count ${spec.count} is over the most, ${maxCount}`);
  if (!Number.isSafeInteger(spec.seed)) no("seed must be a whole number");
  if (
    !Array.isArray(spec.spawn) ||
    spec.spawn.length !== 3 ||
    !spec.spawn.every((side) => Number.isFinite(side) && side >= 0)
  )
    no("spawn must be three sides of 0 or more");
  if (!Number.isFinite(spec.duration) || spec.duration < 0)
    no("duration must be 0 or more seconds");
  if (spec.duration > maxDuration)
    no(`duration ${spec.duration} s is over the most, ${maxDuration} s`);
  for (const key of [
    "perception",
    "spacing",
    "separation",
    "alignment",
    "cohesion",
  ] as const) {
    if (!Number.isFinite(spec[key])) no(`${key} must be a finite number`);
  }
  if (spec.perception <= 0) no("perception must be more than 0");
  if (spec.spacing < 0) no("spacing must be 0 or more");
  if (spec.spacing > spec.perception)
    no(
      `spacing ${spec.spacing} is over perception ${spec.perception}: ` +
        "one cannot keep away from another it does not see",
    );
  if (spec.tail !== undefined && (typeof spec.tail !== "string" || !spec.tail))
    no("tail must be the name of an object in the model");
  return name;
}

// ── The model ───────────────────────────────────────────────────────────

interface Found {
  source: THREE.Mesh;
  local: THREE.Matrix4;
  swings: boolean;
}

const isKind = (object: THREE.Object3D, flag: string): boolean =>
  (object as unknown as Record<string, unknown>)[flag] === true;

function trianglesOf(geometry: THREE.BufferGeometry): number {
  const corners =
    geometry.index?.count ?? geometry.getAttribute("position")?.count ?? 0;
  return Math.floor(corners / 3);
}

/** What stops an object being drawn as one static mesh an instance, or "". */
function unfit(object: THREE.Object3D): string {
  if (isKind(object, "isInstancedMesh") || isKind(object, "isBatchedMesh"))
    return "is already instanced (a swarm of swarms is not drawn)";
  if (isKind(object, "isSkinnedMesh")) return "is skinned";
  if (isKind(object, "isMesh")) {
    const { geometry, morphTargetInfluences } = object as THREE.Mesh;
    if (
      (morphTargetInfluences?.length ?? 0) > 0 ||
      Object.keys(geometry.morphAttributes).length > 0
    )
      return "has morph targets";
    if (!geometry.getAttribute("position")) return "has no vertices";
    return "";
  }
  for (const flag of [
    "isLine",
    "isPoints",
    "isSprite",
    "isLight",
    "isCamera",
    "isBone",
    "isLOD",
  ]) {
    if (isKind(object, flag))
      return `is a ${flag.slice(2).toLowerCase()}, which a swarm does not draw`;
  }
  // A group, or the plain object a group is.
  return object.type === "Group" || object.type === "Object3D"
    ? ""
    : `is a ${object.type}, which a swarm does not draw`;
}

/** The model's meshes, each with its transform within the model (the
 *  model's own position, rotation and scale included; where the model's
 *  parent stands it is not). */
function meshesOf(
  name: string,
  prototype: THREE.Group,
  tailName: string | undefined,
): { found: Found[]; pivot: THREE.Matrix4 | null } {
  const found: Found[] = [];
  let pivot: THREE.Matrix4 | null = null;
  let tails = 0;

  const walk = (
    object: THREE.Object3D,
    above: THREE.Matrix4,
    swings: boolean,
  ): void => {
    // What is hidden is not drawn, here either.
    if (!object.visible) return;
    const label = object.name ? `"${object.name}"` : `a ${object.type}`;
    const why = unfit(object);
    if (why) refuse(name, `the model's ${label} ${why}`);
    if (object.matrixAutoUpdate) object.updateMatrix();
    let local = above.clone().multiply(object.matrix);
    if (
      tailName !== undefined &&
      object !== prototype &&
      object.name === tailName
    ) {
      tails++;
      if (swings) refuse(name, `the tail "${tailName}" is inside another`);
      pivot = local;
      local = new THREE.Matrix4();
      swings = true;
    }
    if (isKind(object, "isMesh"))
      found.push({ source: object as THREE.Mesh, local, swings });
    for (const child of object.children) walk(child, local, swings);
  };
  walk(prototype, new THREE.Matrix4(), false);

  if (tailName !== undefined) {
    if (tails === 0)
      refuse(name, `the model has no object named "${tailName}" for a tail`);
    if (tails > 1)
      refuse(name, `the model has ${tails} objects named "${tailName}"`);
    if (!found.some((part) => part.swings))
      refuse(name, `the tail "${tailName}" has no mesh to swing`);
  }
  return { found, pivot };
}

function checkModel(
  name: string,
  count: number,
  found: Found[],
  pivot: THREE.Matrix4 | null,
): void {
  const limits = SWARM_VIEW_LIMITS;
  if (found.length === 0) refuse(name, "the model has no mesh to draw");
  if (found.length > limits.maxMeshes)
    refuse(
      name,
      `the model has ${found.length} meshes, over the most, ${limits.maxMeshes}`,
    );
  let triangles = 0;
  const whole = new THREE.Matrix4();
  for (const { source, local, swings } of found) {
    triangles += trianglesOf(source.geometry);
    // Instances are all drawn with one winding: a mirrored part would be
    // drawn inside out.
    if (swings && pivot) whole.multiplyMatrices(pivot, local);
    else whole.copy(local);
    if (whole.determinant() < 0)
      refuse(
        name,
        `the model's ${source.name ? `"${source.name}"` : "mesh"} is mirrored ` +
          "(a negative scale), which instances cannot be",
      );
  }
  if (triangles > limits.maxModelTriangles)
    refuse(
      name,
      `the model has ${triangles} triangles, over the most, ` +
        `${limits.maxModelTriangles}`,
    );
  if (triangles * count > limits.maxTriangles)
    refuse(
      name,
      `${count} of a model of ${triangles} triangles is ` +
        `${triangles * count}, over the most, ${limits.maxTriangles}`,
    );
}

function instanced(source: THREE.Mesh, count: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(source.geometry, source.material, count);
  mesh.name = source.name;
  mesh.castShadow = source.castShadow;
  mesh.receiveShadow = source.receiveShadow;
  mesh.renderOrder = source.renderOrder;
  mesh.layers.mask = source.layers.mask;
  mesh.userData = { ...source.userData };
  if (Object.hasOwn(source, "onBeforeRender"))
    mesh.onBeforeRender = source.onBeforeRender;
  if (Object.hasOwn(source, "onAfterRender"))
    mesh.onAfterRender = source.onAfterRender;
  if (source.customDepthMaterial)
    mesh.customDepthMaterial = source.customDepthMaterial;
  if (source.customDistanceMaterial)
    mesh.customDistanceMaterial = source.customDistanceMaterial;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}

// ── The steps ───────────────────────────────────────────────────────────

/** Computes and keeps every step up to `step`. */
function keepTo(view: View, step: number): void {
  const { swarm, sample, poses, distances } = view;
  const count = swarm.count;
  while (view.kept < step) {
    const next = view.kept + 1;
    swarm.sample(next / SWARM_STEPS_PER_SECOND, sample);
    const at = next * count * ROW;
    for (let id = 0; id < count; id++) {
      const from = id * 3;
      const to = at + id * ROW;
      for (let axis = 0; axis < 3; axis++) {
        poses[to + axis] = sample.position[from + axis] as number;
        poses[to + 3 + axis] = sample.heading[from + axis] as number;
      }
    }
    distances.set(sample.distance, next * count);
    view.kept = next;
  }
}

// Earlier groups only. Read cached simulation poses, never display matrices.
// Each referenced group is reduced in stable member order once per step.
function centroid(view: View): Track {
  let previous = -1;
  const state = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  const n = view.swarm.count;
  const mean = (step: number, axis: number) => {
    let sum = 0;
    const start = step * n * ROW + axis;
    for (let i = 0; i < n; i++) sum += view.poses[start + i * ROW] as number;
    return sum / n;
  };
  return (time) => {
    if (time === previous) return state;
    const t = Math.min(time, view.spec.duration) * SWARM_STEPS_PER_SECOND;
    const step = Math.min(view.lastStep - 1, Math.floor(t + STEP_SNAP));
    keepTo(view, step + 1);
    const blend = Math.min(1, Math.max(0, t - step));
    for (const [axis, key, v] of [
      [0, "x", "vx"],
      [1, "y", "vy"],
      [2, "z", "vz"],
    ] as const) {
      const a = mean(step, axis),
        b = mean(step + 1, axis);
      state[key] = a + (b - a) * blend;
      state[v] =
        time >= view.spec.duration ? 0 : (b - a) * SWARM_STEPS_PER_SECOND;
    }
    previous = time;
    return state;
  };
}

const BODY = new THREE.Matrix4();
const SWING = new THREE.Matrix4();
const TAIL = new THREE.Matrix4();
const WHOLE = new THREE.Matrix4();

/** Writes every instance's matrix for `time`, and the bounds they make. */
function stand(view: View, time: number): void {
  const { spec, swarm, parts, pivot, poses, distances } = view;
  const count = swarm.count;
  const at = time * SWARM_STEPS_PER_SECOND;
  // The step before and the step after, and how far between: the last
  // step is the end of the one before it.
  const step = Math.min(Math.floor(at + STEP_SNAP), view.lastStep - 1);
  const blend = Math.min(Math.max(at - step, 0), 1);
  keepTo(view, step + 1);
  if (view.compute) {
    view.compute(step, blend, time);
    view.time = time;
    return;
  }
  const a = step * count * ROW;
  const b = a + count * ROW;
  const p = (index: number): number => poses[index] as number;
  const mix = (index: number): number =>
    p(a + index) + (p(b + index) - p(a + index)) * blend;

  for (let id = 0; id < count; id++) {
    const row = id * ROW;
    // Forward: the blend of the two headings, or the earlier one when they
    // are opposite and blend to nothing.
    let fx = mix(row + 3);
    let fy = mix(row + 4);
    let fz = mix(row + 5);
    let length = Math.hypot(fx, fy, fz);
    if (length < 1e-6) {
      fx = p(a + row + 3);
      fy = p(a + row + 4);
      fz = p(a + row + 5);
      length = Math.hypot(fx, fy, fz);
    }
    if (length < 1e-6) {
      fx = 1;
      fy = 0;
      fz = 0;
      length = 1;
    }
    fx /= length;
    fy /= length;
    fz /= length;
    // Right is forward × up (the world's, or +x when facing straight up or
    // down), and the one's own up is right × forward.
    const steep = Math.abs(fy) > STEEP;
    const ux = steep ? 1 : 0;
    const uy = steep ? 0 : 1;
    let rx = -fz * uy;
    let ry = fz * ux;
    let rz = fx * uy - fy * ux;
    const across = Math.hypot(rx, ry, rz);
    rx /= across;
    ry /= across;
    rz /= across;
    BODY.set(
      fx,
      ry * fz - rz * fy,
      rx,
      mix(row),
      fy,
      rz * fx - rx * fz,
      ry,
      mix(row + 1),
      fz,
      rx * fy - ry * fx,
      rz,
      mix(row + 2),
      0,
      0,
      0,
      1,
    );

    if (pivot) {
      const d0 = distances[step * count + id] as number;
      const d1 = distances[(step + 1) * count + id] as number;
      const phase = swarmPhase(
        swarm.initialPhase[id] as number,
        SWARM_TAIL.idleHz,
        SWARM_TAIL.cyclesPerMeter,
        time,
        d0 + (d1 - d0) * blend,
      );
      // A wider beat the faster it swims (m/s, from the two steps).
      const speed = (d1 - d0) * SWARM_STEPS_PER_SECOND;
      const angle =
        (SWARM_TAIL.restAngle + SWARM_TAIL.speedAngle * Math.min(1, speed)) *
        Math.sin(phase);
      TAIL.multiplyMatrices(BODY, pivot).multiply(SWING.makeRotationY(angle));
    }
    for (const part of parts) {
      WHOLE.multiplyMatrices(part.swings ? TAIL : BODY, part.local);
      WHOLE.toArray(part.mesh.instanceMatrix.array, id * 16);
    }
  }

  for (const { mesh } of parts) {
    mesh.instanceMatrix.needsUpdate = true;
    // What a camera culls by and what a size is read from: of the matrices,
    // and so of the time.
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }
  view.time = time;
  void spec;
}

// ── What is called ──────────────────────────────────────────────────────

/** A group of `spec.count` of `prototype`, stood at time 0. The prototype is
 *  read and not changed, and its geometry and materials are drawn with, not
 *  copied: it need not be in a scene, and must not be disposed of while the
 *  view is drawn. Throws a `SwarmViewError` for what a view cannot be, and
 *  the simulation's `SwarmError` for what a swarm cannot (no free place in
 *  the box). */
export function buildSwarmView(
  prototype: THREE.Group,
  spec: SwarmViewSpec,
  earlier: readonly THREE.Object3D[] = [],
  localCrowd = false,
): THREE.Group {
  const name = checkSpec(spec, localCrowd);
  const { found, pivot } = meshesOf(name, prototype, spec.tail);
  checkModel(name, spec.count, found, pivot);

  // Always a step after the first: a speed is of two steps.
  const lastStep = Math.max(
    1,
    Math.ceil(spec.duration * SWARM_STEPS_PER_SECOND - STEP_SNAP),
  );
  const sources = earlier.flatMap((group) => VIEWS.get(group) ?? []);
  const targets = spec.steer?.some((rule) => rule.source !== undefined)
    ? {
        key: JSON.stringify(sources.map((s) => s.spec)),
        tracks: new Map(
          sources.map((s) => [s.spec.name, centroid(s)] as const),
        ),
      }
    : undefined;
  const swarm = createSwarm({
    name,
    count: spec.count,
    seed: spec.seed,
    spawn: { size: [spec.spawn[0], spec.spawn[1], spec.spawn[2]] },
    ...(spec.colliders ? { colliders: spec.colliders } : {}),
    behavior: withSteering(boids(spec), spec.steer, targets),
    limits: {
      maxCount: localCrowd ? LOCAL_SWARM_COUNT : SWARM_VIEW_LIMITS.maxCount,
      maxSteps: lastStep + 1,
    },
  });

  const group = new THREE.Group();
  group.name = name;
  const parts = found.map(({ source, local, swings }): Part => {
    const mesh = instanced(source, spec.count);
    group.add(mesh);
    return { mesh, local, swings };
  });

  const sample = swarm.sample(0);
  const view: View = {
    spec: { ...spec, spawn: [spec.spawn[0], spec.spawn[1], spec.spawn[2]] },
    swarm,
    sample,
    parts,
    pivot,
    lastStep,
    kept: 0,
    poses: new Float32Array((lastStep + 1) * spec.count * ROW),
    distances: new Float64Array((lastStep + 1) * spec.count),
    time: 0,
  };
  for (let id = 0; id < spec.count; id++) {
    for (let axis = 0; axis < 3; axis++) {
      view.poses[id * ROW + axis] = sample.position[id * 3 + axis] as number;
      view.poses[id * ROW + 3 + axis] = sample.heading[id * 3 + axis] as number;
    }
  }
  stand(view, 0);

  VIEWS.set(group, view);
  ALIVE.add(new WeakRef(group));
  return group;
}

/** Stands every swarm view at or under `root` at `time` (seconds: below 0
 *  is 0, past a view's duration is its end, and what is not a number is 0).
 *  With no view alive it does nothing, and with some it does not walk
 *  `root`'s tree: each view looks up its own parents for `root`. */
export function seekSwarmView(root: THREE.Object3D, time: number): void {
  if (ALIVE.size === 0) return;
  for (const ref of ALIVE) {
    const group = ref.deref();
    if (!group) {
      ALIVE.delete(ref);
      continue;
    }
    let above: THREE.Object3D | null = group;
    while (above && above !== root) above = above.parent;
    if (!above) continue;
    const view = VIEWS.get(group);
    if (!view) continue;
    const at = Number.isFinite(time)
      ? Math.min(Math.max(time, 0), view.spec.duration)
      : 0;
    if (at !== view.time) stand(view, at);
  }
}
