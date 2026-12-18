// A `motion` of a `vrm "name"`: a VRM Animation (`.vrma`) the host loaded, put
// onto the model's humanoid bones. Both a VRMA and a VRM 1.0 face +Z and rest
// in a T pose, so a bone's turn from rest is used as it is, and the hips'
// place is scaled by how high each has its hips.
import * as THREE from "three";
import type { PoseTrack } from "./pose";
import { plantVrmFeet } from "./vrmPlant";
import { MAX_VRM_MOTION_SECONDS, type VrmMotion } from "./vrm";
import { vrmBones, vrmPoseTracks } from "./vrmPose";

/** The poses a second a motion is read at. */
export const VRM_MOTION_RATE = 60;

/** A file's timestamps are float32: an end this near a whole step (as a share
 *  of it) is that step. */
const TIMESTAMP_PRECISION = 2 ** -23;

/** When a motion of `duration` seconds is read: every `1 / VRM_MOTION_RATE`
 *  before its end, and at its end. */
function readingTimes(duration: number): number[] {
  const frames = duration * VRM_MOTION_RATE;
  const whole = Math.round(frames);
  const steps =
    Math.abs(frames - whole) <= frames * TIMESTAMP_PRECISION
      ? whole
      : Math.ceil(frames);
  return Array.from({ length: steps + 1 }, (_, key) =>
    key === steps ? duration : key / VRM_MOTION_RATE,
  );
}

export interface VrmMotionAsked {
  transitions?: { motion: VrmMotion; speed: number; blend: number }[];
  motion: VrmMotion;
  /** How many times as fast as the file has it. */
  speed: number;
  /** How many times over. */
  repeat: number;
  /** Playback seconds each time through overlaps the one before, 0 to half
   *  of one. */
  loopBlend?: number;
  /** How firmly the standing feet are held, 0 to 1. */
  plant: number;
}

/** The pose tracks that move `model` (an instance as the library made it, in
 *  a group not yet placed) through the motion. */
export function vrmMotionTracks(
  model: THREE.Object3D,
  {
    motion,
    speed,
    repeat,
    loopBlend = 0,
    plant,
    transitions = [],
  }: VrmMotionAsked,
  refuse: (why: string) => Error,
  line?: number,
): PoseTrack[] {
  const length = motion.duration / speed;
  let duration = length * repeat - loopBlend * (repeat - 1);
  /** From one time through's start to the next's. */
  const stride = length - loopBlend;
  if (duration > MAX_VRM_MOTION_SECONDS)
    throw refuse(
      `has a \`motion\` of ${Number(duration.toFixed(3))} seconds, and the most is ${MAX_VRM_MOTION_SECONDS} — raise \`speed\` or lower \`repeat\``,
    );
  model.updateMatrixWorld(true);
  const nodes = vrmBones(model);
  const hips = nodes.get("hips");
  const height = hips?.getWorldPosition(new THREE.Vector3()).y ?? 0;
  if (!(height > 0 && Number.isFinite(height)))
    throw refuse("cannot take a `motion`: the model has no hips above y 0");
  const scale = height / motion.hipsHeight;

  // Each time through goes on from where the one before was on the ground,
  // half way through their overlap (with none: from where it ended).
  const travel = motion
    .sample(motion.duration - (loopBlend / 2) * speed)
    .hips.sub(motion.sample((loopBlend / 2) * speed).hips)
    .setY(0);

  /** The clip `local` playback seconds into the `cycle`th time through. */
  const read = (cycle: number, local: number) => {
    const pose = motion.sample(local * speed);
    pose.hips.addScaledVector(travel, cycle);
    return pose;
  };
  /** The same, faded in from the time before where they overlap. */
  const blended = (cycle: number, local: number) => {
    const pose = read(cycle, local);
    if (cycle === 0 || !(local < loopBlend)) return pose;
    const before = read(cycle - 1, local + stride);
    const weight = THREE.MathUtils.smoothstep(local / loopBlend, 0, 1);
    for (const [bone, turn] of pose.turns) {
      const from = before.turns.get(bone);
      if (from) turn.slerpQuaternions(from, turn.clone(), weight);
    }
    pose.hips.lerpVectors(before.hips, pose.hips.clone(), weight);
    return pose;
  };

  // Match the horizontal position at the middle of each dissolve. Keep the
  // native vertical displacement and run foot planting once on the result.
  // Keep a full set of keys even when the next file omits some bones.
  // A missing joint keeps its local rest pose, inheriting its parent's turn.
  const names = new Map([...nodes].map(([name, node]) => [node, name]));
  const animated = new Set<string>();
  if (transitions.length) {
    for (const clip of [motion, ...transitions.map((t) => t.motion)]) {
      for (const key of clip.sample(0).turns.keys())
        if (nodes.has(key)) animated.add(key);
    }
  }
  const complete = (pose: ReturnType<VrmMotion["sample"]>) => {
    for (const key of animated) {
      if (pose.turns.has(key)) continue;
      let ancestor = nodes.get(key)?.parent;
      let inherited: THREE.Quaternion | undefined;
      while (ancestor && !inherited) {
        const parentName = names.get(ancestor);
        if (parentName) inherited = pose.turns.get(parentName);
        ancestor = ancestor.parent;
      }
      pose.turns.set(key, inherited?.clone() ?? new THREE.Quaternion());
    }
    return pose;
  };
  let sample = (time: number) => {
    const cycle = Math.min(
      repeat - 1,
      stride > 0 ? Math.floor(time / stride + 1e-9) : 0,
    );
    return complete(blended(cycle, time - cycle * stride));
  };
  let previous = length;
  for (const clip of transitions) {
    const { blend, speed: rate, motion: next } = clip;
    if (!(rate >= 0.1 && rate <= 10))
      throw refuse("then speed must be from 0.1 to 10");
    const seconds = next.duration / rate;
    if (!(blend > 0 && blend <= Math.min(previous, seconds) / 2))
      throw refuse(
        "then blend must be positive and at most half of either clip",
      );
    const before = sample;
    const start = duration - blend;
    duration = start + seconds;
    if (duration > MAX_VRM_MOTION_SECONDS)
      throw refuse("motion sequence exceeds 300 seconds");
    const ratio = motion.hipsHeight / next.hipsHeight;
    const shift = before(start + blend / 2)
      .hips.addScaledVector(next.sample((rate * blend) / 2).hips, -ratio)
      .setY(0);
    sample = (time) => {
      if (time <= start) return before(time);
      const local = time - start;
      const pose = complete(next.sample(Math.min(next.duration, local * rate)));
      pose.hips.multiplyScalar(ratio).add(shift);
      if (local >= blend) return pose;
      const from = before(time);
      const weight = THREE.MathUtils.smoothstep(local, 0, blend);
      pose.hips.lerp(from.hips, 1 - weight);
      for (const bone of new Set([
        ...from.turns.keys(),
        ...pose.turns.keys(),
      ])) {
        const turn = from.turns.get(bone) ?? new THREE.Quaternion();
        pose.turns.set(
          bone,
          turn.slerp(pose.turns.get(bone) ?? new THREE.Quaternion(), weight),
        );
      }
      return pose;
    };
    previous = seconds;
  }
  const tracks = vrmPoseTracks(
    model,
    nodes,
    readingTimes(duration),
    (time) => {
      const pose = sample(time);
      const turns = new Map<THREE.Object3D, THREE.Quaternion>();
      for (const [bone, turn] of pose.turns) {
        const node = nodes.get(bone);
        // (A bone the model lacks: its turn is in those below it already.)
        if (node) turns.set(node, turn);
      }
      return {
        turns,
        hips: pose.hips.multiplyScalar(scale),
      };
    },
    line,
  );
  return plantVrmFeet(model, nodes, tracks, plant, speed, line);
}
