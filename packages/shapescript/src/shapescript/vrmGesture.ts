// A `gesture` of a `vrm "name"`: a short act laid over whatever else moves the
// model (a `motion`, a `dance`, or nothing). Only the bones a gesture uses are
// rewritten; every other track, the hips' place included, is left as it was.
//
// A VRM 1.0 faces +Z, its left is +X, and it rests in a T pose, palms down.
// Arms are posed by where their segments point, measured from where the model
// has them at rest, so the elbow bends as a hinge whatever the bones' own axes.
import * as THREE from "three";
import { orientationQuaternion, type PoseEase, type PoseTrack } from "./pose";
import { vrmBones } from "./vrmPose";

/** The most `gesture` lines one `vrm` takes. */
export const MAX_VRM_GESTURES = 32;

/** The poses a second a gesture is written at. */
const RATE = 60;

/** How near a gesture's end its hard edge is, in seconds. */
export const EDGE = 1e-6;

export interface VrmGesture {
  kind: import("./types").VrmGestureNode["kind"];
  weight?: number;
  relax?: boolean;
  /** The character's own side, of a `wave` or a `point`. */
  side?: "left" | "right";
  /** The humanoid bone of a `gesture bone`. */
  bone?: string;
  start: number;
  duration: number;
  /** Seconds of fade in, and of fade out. */
  blend: number;
  ease?: PoseEase;
  /** A `gesture bone`'s keys, in seconds from its start: `roll yaw pitch`. */
  keys?: { time: number; turn: [number, number, number] }[];
}

/** What a gesture makes of one bone's local turn, at `local` seconds into it,
 *  given what the bone has without it. */
type Act = (local: number, under: THREE.Quaternion) => THREE.Quaternion;

const v = (x: number, y: number, z: number): THREE.Vector3 =>
  new THREE.Vector3(x, y, z).normalize();

/** The turn that takes the direction `a` to `toA`, and what of `b` is square
 *  to it to what of `toB` is. */
function aim(
  a: THREE.Vector3,
  b: THREE.Vector3,
  toA: THREE.Vector3,
  toB: THREE.Vector3,
): THREE.Quaternion {
  const basis = (x: THREE.Vector3, hint: THREE.Vector3): THREE.Quaternion => {
    const y = hint.clone().addScaledVector(x, -hint.dot(x)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    return new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(x, y, z),
    );
  };
  return basis(toA, toB).multiply(basis(a, b).invert());
}

interface Rest {
  world: THREE.Quaternion;
  parent: THREE.Quaternion;
  place: THREE.Vector3;
}

/** A bone's local turn when it is turned `own` from rest, in the model's
 *  space, and the bone above it `above`. */
function localTurn(
  rest: Rest,
  own: THREE.Quaternion,
  above = new THREE.Quaternion(),
): THREE.Quaternion {
  return rest.parent
    .clone()
    .invert()
    .multiply(above.clone().invert())
    .multiply(own)
    .multiply(rest.world)
    .normalize();
}

/** The bones one gesture moves, and what it makes of each. */
function actsOf(
  gesture: Omit<VrmGesture, "kind"> & { kind: VrmGesture["kind"] | "lap" },
  restOf: (bone: string) => Rest | undefined,
  refuse: (why: string) => Error,
): Map<string, Act> {
  const need = (bone: string): Rest => {
    const rest = restOf(bone);
    if (!rest)
      throw refuse(
        `cannot \`gesture\`: the model has no humanoid bone \`${bone}\``,
      );
    return rest;
  };
  const acts = new Map<string, Act>();
  const { kind, duration } = gesture;
  const lap = kind === "lap";

  // Small additive turns in model space. Their phases depend only on time,
  // so preview, seeking and movie export agree even across dropped frames.
  const addTurn = (
    bone: string,
    axis: THREE.Vector3,
    angle: (t: number) => number,
  ) => {
    const rest = restOf(bone);
    if (!rest) return;
    const localAxis = axis.applyQuaternion(rest.world.clone().invert());
    acts.set(bone, (t, under) =>
      under
        .clone()
        .multiply(new THREE.Quaternion().setFromAxisAngle(localAxis, angle(t))),
    );
  };
  const pulse = (t: number) => Math.sin((Math.PI * t) / duration) ** 2;
  if (kind === "idle") {
    const breath = (t: number) =>
      Math.sin(1.75 * t + 0.19 * Math.sin(1.13 * t));
    addTurn("spine", v(0, 0, 1), (t) => 0.032 * Math.sin(t * 1.17));
    addTurn("chest", v(1, 0, 0), (t) => -0.04 * breath(t));
    addTurn("neck", v(1, 0, 0), (t) => 0.026 * breath(t - 0.12));
    addTurn(
      "head",
      v(0, 1, 0),
      (t) => 0.037 * Math.sin(1.31 * t) + 0.013 * Math.sin(2.9 * t),
    );
    for (const side of ["left", "right"]) {
      const sign = side === "left" ? 1 : -1;
      addTurn(
        side + "Shoulder",
        v(0, 0, 1),
        (t) => sign * 0.025 * breath(t - 0.08),
      );
      if (gesture.relax) {
        const upper = restOf(side + "UpperArm");
        const lower = restOf(side + "LowerArm");
        if (upper && lower) {
          const axis = lower.place.clone().sub(upper.place).normalize();
          acts.set(side + "UpperArm", (t) => {
            const relaxed = v(
              sign * (0.19 - 0.016 * breath(t - 0.25) * (gesture.weight ?? 1)),
              -1,
              0.025,
            );
            return localTurn(
              upper,
              new THREE.Quaternion().setFromUnitVectors(axis, relaxed),
            );
          });
        }
        addTurn(
          side + "LowerArm",
          v(0, sign * -1, 0),
          (t) => 0.25 + 0.04 * breath(t),
        );
        for (const finger of ["Index", "Middle", "Ring", "Little"])
          for (const joint of ["Proximal", "Intermediate"])
            addTurn(
              side + finger + joint,
              v(0, 0, -sign),
              (t) => 0.52 + 0.08 * breath(t - 0.35),
            );
      }
    }
    return acts;
  }
  if (kind === "bow" || kind === "surprise") {
    const depth = kind === "bow" ? 0.46 : -0.17;
    addTurn("spine", v(1, 0, 0), (t) => depth * pulse(t));
    addTurn("head", v(1, 0, 0), (t) => 0.35 * depth * pulse(t));
    if (kind === "bow") return acts;
  }
  if (kind === "clap" && !gesture.side) {
    for (const side of ["left", "right"] as const) {
      for (const [name, act] of actsOf({ ...gesture, side }, restOf, refuse))
        acts.set(name, act);
    }
    return acts;
  }
  if (kind === "open" || kind === "shrug" || kind === "surprise") {
    for (const side of ["left", "right"] as const) {
      for (const [bone, act] of actsOf(
        { ...gesture, kind: "present", side },
        restOf,
        refuse,
      ))
        acts.set(bone, act);
      const sign = side === "left" ? 1 : -1;
      addTurn(
        side + "Shoulder",
        v(0, 0, sign),
        (t) => (kind === "open" ? 0.08 : 0.22) * pulse(t),
      );
      if (kind === "open") {
        const name = side + "UpperArm";
        const act = acts.get(name) as Act;
        const axis = v(0, 0, sign).applyQuaternion(
          need(name).parent.clone().invert(),
        );
        acts.set(name, (t, q) =>
          act(t, q).premultiply(
            new THREE.Quaternion().setFromAxisAngle(axis, 0.42 * pulse(t)),
          ),
        );
      }
    }
    return acts;
  }
  if (kind === "bone") {
    const rest = need(gesture.bone as string);
    const keys = gesture.keys ?? [];
    acts.set(gesture.bone as string, (local) => {
      let low = 0;
      let next = keys.length;
      while (low < next) {
        const middle = (low + next) >> 1;
        if ((keys[middle] as (typeof keys)[number]).time <= local + 1e-10)
          low = middle + 1;
        else next = middle;
      }
      const from = keys[Math.max(0, next - 1)] as (typeof keys)[number];
      const to = keys[Math.min(keys.length - 1, next)] as typeof from;
      let share =
        to.time > from.time ? (local - from.time) / (to.time - from.time) : 0;
      share = Math.min(1, Math.max(0, share));
      if (gesture.ease === "hold") share = 0;
      else if (gesture.ease !== "linear")
        share = share * share * (3 - 2 * share);
      const [roll, yaw, pitch] = from.turn.map(
        (each, i) => each + ((to.turn[i] as number) - each) * share,
      ) as [number, number, number];
      return localTurn(rest, orientationQuaternion(roll, yaw, pitch));
    });
    return acts;
  }

  if (kind === "nod" || kind === "shake") {
    const cycles = Math.max(
      1,
      Math.round(duration * (kind === "nod" ? 1.5 : 2)),
    );
    const neck = restOf("neck");
    const add = (bone: string, rest: Rest, part: number): void => {
      acts.set(bone, (local, under) => {
        const at = (local / duration) * cycles * 2 * Math.PI;
        const angle =
          kind === "nod" ? 0.15 * (1 - Math.cos(at)) : 0.4 * Math.sin(at);
        const axis = kind === "nod" ? v(1, 0, 0) : v(0, 1, 0);
        // Added to what the bone does already, about the model's own axes.
        const turn = rest.world
          .clone()
          .invert()
          .multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle * part))
          .multiply(rest.world);
        return under.clone().multiply(turn);
      });
    };
    add("head", need("head"), neck ? 0.65 : 1);
    if (neck) add("neck", neck, 0.35);
    return acts;
  }

  const side = gesture.side as "left" | "right";
  const s = side === "left" ? 1 : -1;
  const [upper, lower, hand] = ["UpperArm", "LowerArm", "Hand"].map((part) =>
    need(`${side}${part}`),
  ) as [Rest, Rest, Rest];
  const along = lower.place.clone().sub(upper.place).normalize();
  const fore = hand.place.clone().sub(lower.place).normalize();
  // Palm down and elbow bending forward, carried to where the file has the arm.
  const carried = new THREE.Quaternion().setFromUnitVectors(v(s, 0, 0), along);
  const palm = v(0, -1, 0).applyQuaternion(carried);
  const flex = v(0, 0, 1).applyQuaternion(carried);

  const arm = (local: number) => {
    const wave = kind === "wave";
    const beat = local * 2 * Math.PI * 1.6;
    let u = wave ? v(s, -0.3, 0.25) : v(0.3 * s, -0.08, 1);
    let f = wave
      ? v(0.1 * s + 0.33 * Math.sin(beat), 1, 0.25)
      : v(0.18 * s, -0.02, 1);
    let facing = wave ? v(0, 0, 1) : v(0, -1, 0);
    if (kind === "present" || kind === "explain" || kind === "beckon") {
      const lift = kind === "explain" ? 0.18 * Math.sin(beat * 0.7) : 0;
      u = v(s * 0.37, -1, 0.32 + lift);
      f = v(s * 0.31, 0.34 + lift, 1);
      facing = v(0, 1, 0);
    } else if (kind === "chest" || kind === "think") {
      u = v(s * 0.2, -1, kind === "think" ? 0.75 : 0.35);
      f = kind === "think" ? v(-s * 0.46, 1, -0.06) : v(-s * 0.7, 0.8, 0.21);
      facing = v(0, 0, -1);
    }
    if (lap || kind === "clap") {
      // Two-link IK for wrist placement with an outward elbow pole.
      const a = upper.place.distanceTo(lower.place);
      const b = lower.place.distanceTo(hand.place);
      const axis = new THREE.Vector3();
      if (lap) {
        // Rest the wrist above the middle of the thigh. Keep the elbow
        // outside the ribs and direct the fingertips toward the knee.
        const hip = need(side + "UpperLeg").place;
        const knee = need(side + "LowerLeg").place;
        const length = hip.distanceTo(knee);
        axis
          .copy(hip)
          .lerp(knee, 0.54)
          .add(new THREE.Vector3(s * 0.045, 0.317, 0).multiplyScalar(length))
          .sub(upper.place);
      } else {
        const center = need("leftUpperArm")
          .place.clone()
          .lerp(need("rightUpperArm").place, 0.5);
        const cycles = Math.max(1, Math.round(duration * 2));
        const gap =
          0.04 +
          0.14 * (1 + Math.cos((2 * Math.PI * cycles * local) / duration));
        axis
          .copy(center)
          .addScaledVector(new THREE.Vector3(s * gap, -0.2, 0.64), a + b)
          .sub(upper.place);
      }
      const d = THREE.MathUtils.clamp(
        axis.length(),
        Math.max(1e-6, Math.abs(a - b)),
        a + b,
      );
      axis.normalize();
      const alongArm = (a * a - b * b + d * d) / (2 * d);
      const pole = lap ? v(s * 0.55, -1, -0.8) : v(s * 0.5, -1, 0);
      pole.addScaledVector(axis, -pole.dot(axis)).normalize();
      u = axis
        .clone()
        .multiplyScalar(alongArm)
        .addScaledVector(
          pole,
          Math.sqrt(Math.max(0, a * a - alongArm * alongArm)),
        );
      f = axis.multiplyScalar(d).sub(u);
      facing = lap ? v(0, -1, 0) : v(-s, 0, 0);
    }
    u.normalize();
    f.normalize();
    const upperTurn = aim(
      along,
      flex,
      u,
      f.clone().addScaledVector(u, -f.dot(u)).normalize(),
    );
    const lowerTurn = new THREE.Quaternion()
      .setFromUnitVectors(fore.clone().applyQuaternion(upperTurn), f)
      .multiply(upperTurn);
    // The forearm takes half of the palm's roll, and the wrist the rest.
    const now = palm.clone().applyQuaternion(lowerTurn);
    now.addScaledVector(f, -now.dot(f)).normalize();
    const want = facing.clone().addScaledVector(f, -facing.dot(f)).normalize();
    const roll = Math.atan2(now.clone().cross(want).dot(f), now.dot(want));
    lowerTurn.premultiply(new THREE.Quaternion().setFromAxisAngle(f, roll / 2));
    const fingers = lap ? v(-s * 0.17, -0.19, 1) : f.clone();
    if (kind === "beckon")
      fingers.applyAxisAngle(
        f.clone().cross(want).normalize(),
        0.45 * (1 - Math.cos(beat)),
      );
    if (wave) fingers.applyAxisAngle(want, 0.3 * Math.sin(beat - 0.8));
    return {
      upper: upperTurn,
      lower: lowerTurn,
      hand:
        kind === "clap"
          ? aim(fore, palm, v(0, 0.7, 1).normalize(), facing)
          : aim(fore, palm, fingers, want),
    };
  };
  acts.set(`${side}UpperArm`, (local) => localTurn(upper, arm(local).upper));
  acts.set(`${side}LowerArm`, (local) => {
    const turns = arm(local);
    return localTurn(lower, turns.lower, turns.upper);
  });
  acts.set(`${side}Hand`, (local) => {
    const turns = arm(local);
    return localTurn(hand, turns.hand, turns.lower);
  });

  // A pointing hand keeps its index finger out; a waving one is open.
  const curl = new THREE.Vector3().crossVectors(fore, palm).normalize();
  for (const finger of ["Index", "Middle", "Ring", "Little"])
    for (const joint of ["Proximal", "Intermediate", "Distal"]) {
      const bone = `${side}${finger}${joint}`;
      const rest = restOf(bone);
      if (!rest) continue;
      const bend = lap
        ? 0.09
        : kind === "point" && finger !== "Index"
          ? 1.25
          : 0;
      const turn = localTurn(
        rest,
        new THREE.Quaternion().setFromAxisAngle(curl, bend),
      );
      acts.set(bone, () => turn);
    }
  return acts;
}

/** How much of a gesture (or a `layer`) there is at `local` seconds into it,
 *  0 to 1. */
export function weightAt(
  { duration, blend }: { duration: number; blend: number },
  local: number,
): number {
  // (A time added to `start` and taken from it again may be a little off.)
  if (local < -EDGE / 2 || local > duration + EDGE / 2) return 0;
  if (!(blend > 0)) return 1;
  const share = Math.max(
    0,
    Math.min(1, local / blend, (duration - local) / blend),
  );
  return share * share * (3 - 2 * share);
}

/** A bone's local turn at a time, as its track has it. */
export function underAt(
  track: PoseTrack | undefined,
  rest: THREE.Quaternion,
  time: number,
): THREE.Quaternion {
  const turn = track?.turn;
  if (!turn) return rest.clone();
  const { times, values } = turn;
  let low = 0;
  let high = times.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((times[middle] as number) <= time) low = middle;
    else high = middle - 1;
  }
  const out = new THREE.Quaternion().fromArray(values as number[], low * 4);
  const start = times[low] as number;
  const end = times[low + 1];
  if (end !== undefined && time > start)
    out.slerp(
      new THREE.Quaternion().fromArray(values as number[], low * 4 + 4),
      (time - start) / (end - start),
    );
  return out;
}

/** `base` (the tracks of the model's `motion` or `dance`, if it has one) with
 *  `gestures` laid over it. `model` stands as its file has it, not placed. */
export function vrmGestureTracks(
  model: THREE.Object3D,
  base: readonly PoseTrack[],
  gestures: readonly VrmGesture[],
  refuse: (why: string) => Error,
  line?: number,
  seated = false,
): PoseTrack[] {
  model.updateMatrixWorld(true);
  const nodes = vrmBones(model);
  const restOf = (bone: string): Rest | undefined => {
    const node = nodes.get(bone);
    if (!node) return undefined;
    return {
      world: node.getWorldQuaternion(new THREE.Quaternion()),
      parent: (node.parent as THREE.Object3D).getWorldQuaternion(
        new THREE.Quaternion(),
      ),
      place: node.getWorldPosition(new THREE.Vector3()),
    };
  };
  const bones = new Map<string, { gesture: VrmGesture; act: Act }[]>();
  for (const gesture of [
    ...gestures.filter((g) => g.kind === "idle"),
    ...gestures.filter((g) => g.kind !== "idle"),
  ])
    for (const [bone, act] of actsOf(gesture, restOf, refuse)) {
      let list = bones.get(bone);
      if (!list) bones.set(bone, (list = []));
      list.push({ gesture, act });
    }

  // All gesture targets above were computed in the original T pose.
  // Change only the underlying rest so gestures fade back onto the lap.
  if (seated) {
    const turns = new Map<THREE.Object3D, THREE.Quaternion>();
    for (const side of ["left", "right"] as const) {
      if (
        !["UpperArm", "LowerArm", "Hand"].every((key) => nodes.has(side + key))
      )
        continue;
      const posture = {
        kind: "lap" as const,
        side,
        start: 0,
        duration: 1,
        blend: 0,
      };
      for (const [name, act] of actsOf(posture, restOf, refuse)) {
        const joint = nodes.get(name);
        if (joint) turns.set(joint, act(0, joint.quaternion));
      }
    }
    turns.forEach((q, joint) => joint.quaternion.copy(q));
    model.updateMatrixWorld(true);
  }

  const end = Math.max(
    0,
    ...base.map((track) => track.turn?.times.at(-1) ?? 0),
    ...gestures.map(({ start, duration }) => start + duration),
  );
  const tracks = [...base];
  for (const [bone, list] of bones) {
    const node = nodes.get(bone) as THREE.Object3D;
    const index = tracks.findIndex((track) => track.target === node);
    const under = tracks[index];
    // One common grid per bone even for many overlapping gestures. Preserve
    // the clip's timestamps and exact gesture boundaries between grid points.
    const samples = new Set([0, end, ...(under?.turn?.times ?? [])]);
    const edge = EDGE;
    for (const { gesture } of list) {
      const { start, duration, blend, keys, ease } = gesture;
      const stop = start + duration;
      for (let step = Math.ceil(start * RATE); step < stop * RATE; step++)
        samples.add(step / RATE);
      samples.add(start);
      samples.add(stop);
      // A linear track must have a sample on BOTH sides of a hard cut,
      // otherwise the gesture bleeds across the entire preceding gap.
      if (blend === 0) {
        samples.add(Math.max(0, start - edge));
        samples.add(Math.min(end, stop + edge));
      } else {
        samples.add(start + blend);
        samples.add(stop - blend);
      }
      for (const key of keys ?? []) {
        samples.add(start + key.time);
        if (ease === "hold")
          samples.add(Math.max(start, start + key.time - edge));
      }
    }
    const times = [...samples].sort((a, b) => a - b);
    const values: number[] = [];
    for (const time of times) {
      const turn = underAt(under, node.quaternion, time);
      for (const { gesture, act } of list) {
        const local = time - gesture.start;
        const weight =
          weightAt(gesture, local) *
          (gesture.relax && bone.endsWith("UpperArm")
            ? 1
            : (gesture.weight ?? 1));
        if (weight > 0) turn.slerp(act(local, turn), weight);
      }
      values.push(turn.x, turn.y, turn.z, turn.w);
    }
    const track: PoseTrack = {
      ...(under ?? {
        target: node,
        ...(line === undefined ? {} : { line }),
        ease: "linear",
        rest: {
          position: node.position.clone(),
          quaternion: node.quaternion.clone(),
          scale: node.scale.clone(),
        },
      }),
      turn: { times, values },
    };
    if (index < 0) tracks.push(track);
    else tracks[index] = track;
  }
  return tracks;
}
