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
  kind: "wave" | "point" | "nod" | "shake" | "bone";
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
  gesture: VrmGesture,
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
    const u = wave ? v(s, -0.3, 0.25) : v(0.3 * s, -0.08, 1);
    const f = wave
      ? v(0.1 * s + 0.33 * Math.sin(beat), 1, 0.25)
      : v(0.18 * s, -0.02, 1);
    const facing = wave ? v(0, 0, 1) : v(0, -1, 0);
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
    const fingers = f.clone();
    if (wave) fingers.applyAxisAngle(want, 0.3 * Math.sin(beat - 0.8));
    return {
      upper: upperTurn,
      lower: lowerTurn,
      hand: aim(fore, palm, fingers, want),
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
      const bend = kind === "point" && finger !== "Index" ? 1.25 : 0;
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
  for (const gesture of gestures)
    for (const [bone, act] of actsOf(gesture, restOf, refuse)) {
      let list = bones.get(bone);
      if (!list) bones.set(bone, (list = []));
      list.push({ gesture, act });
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
        const weight = weightAt(gesture, local);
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
