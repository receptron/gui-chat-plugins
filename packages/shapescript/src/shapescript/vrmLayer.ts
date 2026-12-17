// A `layer` of a `vrm "name"`: part of a second VRM Animation laid over the
// upper body of its `motion`, for a stretch of it. The hips and legs are never
// touched, so the base clip's travel and `plant` stay.
//
// The layer's clip is first put onto the model as a `motion` is, and only each
// masked bone's turn on its parent is kept: it sits on whatever the base does
// below it.
import * as THREE from "three";
import type { PoseTrack } from "./pose";
import type { VrmMotion } from "./vrm";
import { EDGE, underAt, weightAt } from "./vrmGesture";
import { vrmBones, vrmPoseTracks } from "./vrmPose";

/** The most `layer` lines one `vrm` takes. */
export const MAX_VRM_LAYERS = 16;

/** The poses a second a layer's clip is read at. */
const RATE = 60;

export const VRM_LAYER_MASKS = [
  "upper",
  "arms",
  "leftArm",
  "rightArm",
  "head",
] as const;
export type VrmLayerMask = (typeof VRM_LAYER_MASKS)[number];

const ARM =
  /^(left|right)(Shoulder|UpperArm|LowerArm|Hand|(Thumb|Index|Middle|Ring|Little)[A-Za-z]+)$/;
const HEAD = /^(neck|head|jaw|leftEye|rightEye)$/;
const TRUNK = /^(spine|chest|upperChest)$/;

/** Whether `mask` takes the humanoid bone. */
const MASKS: Record<VrmLayerMask, (bone: string) => boolean> = {
  upper: (bone) => TRUNK.test(bone) || HEAD.test(bone) || ARM.test(bone),
  arms: (bone) => ARM.test(bone),
  leftArm: (bone) => ARM.test(bone) && bone.startsWith("left"),
  rightArm: (bone) => ARM.test(bone) && bone.startsWith("right"),
  head: (bone) => HEAD.test(bone),
};

export interface VrmLayer {
  motion: VrmMotion;
  mask: VrmLayerMask;
  /** Seconds of the base motion as played. */
  start: number;
  duration: number;
  /** Seconds of fade in, and of fade out. */
  blend: number;
  weight: number;
  /** How many times as fast as its file has it. */
  speed: number;
  mode: "override" | "add";
  line?: number | undefined;
}

/** When a layer's clip is read: the model's grid inside the window, its
 *  edges and fades, where its clip runs out, and the base's own keys. */
function windowTimes(
  { motion, start, duration, blend, speed }: VrmLayer,
  base: readonly number[],
  end: number,
): number[] {
  const stop = Math.min(end, start + duration);
  const times = new Set([start, stop]);
  for (let step = Math.ceil(start * RATE); step < stop * RATE; step++)
    times.add(step / RATE);
  for (const time of base) if (time > start && time < stop) times.add(time);
  const held = start + motion.duration / speed;
  if (held < stop) times.add(held);
  if (blend > 0) {
    times.add(start + blend);
    times.add(stop - blend);
  } else {
    // A linear track needs a key on both sides of a hard cut.
    times.add(Math.max(0, start - EDGE));
    times.add(Math.min(end, stop + EDGE));
  }
  return [...times].sort((a, b) => a - b);
}

/** `base` (the tracks of the model's `motion`) with `layers` laid over it, in
 *  order. `model` stands as its file has it, not placed. */
export function vrmLayerTracks(
  model: THREE.Object3D,
  base: readonly PoseTrack[],
  layers: readonly VrmLayer[],
  refuse: (why: string) => Error,
  line?: number,
): PoseTrack[] {
  model.updateMatrixWorld(true);
  const nodes = vrmBones(model);
  const hips = (nodes.get("hips") as THREE.Object3D).getWorldPosition(
    new THREE.Vector3(),
  );
  const baseTimes = base.find((track) => track.turn)?.turn?.times ?? [0];
  const end = baseTimes.at(-1) as number;

  interface Over {
    layer: VrmLayer;
    times: number[];
    track: PoseTrack;
  }
  const bones = new Map<THREE.Object3D, Over[]>();
  for (const layer of layers) {
    const { motion, mask, start, duration, speed } = layer;
    if (start + duration > end + EDGE)
      throw refuse(
        `needs its \`layer\` on line ${layer.line} to end by its \`motion\`'s ${Number(end.toFixed(3))} seconds, not at ${Number((start + duration).toFixed(3))}`,
      );
    if (layer.weight === 0) continue;
    const times = windowTimes(layer, baseTimes, end);
    const posed = vrmPoseTracks(model, nodes, times, (time) => {
      const local = Math.max(0, time - start) * speed;
      const sampled = motion.sample(Math.min(local, motion.duration));
      const turns = new Map<THREE.Object3D, THREE.Quaternion>();
      for (const [bone, turn] of sampled.turns) {
        const node = nodes.get(bone);
        if (node) turns.set(node, turn);
      }
      return { turns, hips: hips.clone() };
    });
    const masked = new Set(
      [...nodes].filter(([bone]) => MASKS[mask](bone)).map(([, node]) => node),
    );
    for (const track of posed) {
      if (!masked.has(track.target)) continue;
      let list = bones.get(track.target);
      if (!list) bones.set(track.target, (list = []));
      list.push({ layer, times, track });
    }
  }

  const tracks = [...base];
  for (const [node, list] of bones) {
    const index = tracks.findIndex((track) => track.target === node);
    const under = tracks[index];
    const unrest = node.quaternion.clone().invert();
    const samples = new Set([0, end, ...(under?.turn?.times ?? [])]);
    for (const over of list) for (const time of over.times) samples.add(time);
    const times = [...samples].sort((a, b) => a - b);
    const values: number[] = [];
    for (const time of times) {
      const turn = underAt(under, node.quaternion, time);
      for (const { layer, track } of list) {
        const weight = layer.weight * weightAt(layer, time - layer.start);
        if (!(weight > 0)) continue;
        const own = underAt(track, node.quaternion, time);
        if (layer.mode === "override") turn.slerp(own, weight);
        else
          turn.multiply(
            new THREE.Quaternion().slerp(own.premultiply(unrest), weight),
          );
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
