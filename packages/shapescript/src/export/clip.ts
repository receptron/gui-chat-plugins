// A model's motion as the one animation clip an exporter writes: the GLB
// exporter as an `animations` entry, the USDZ exporter as time samples on
// each moving prim's translate, orient and scale. Both read the same clip,
// made from the same samples (`samplePoseClip`): what differs is the file.

import * as THREE from "three";
import type { PoseClip } from "../shapescript/pose";

/** What a serialiser may be given beside the tree. */
export interface SerialiseOptions {
  /** The motion of the tree handed in, to write as one animation: its
   *  tracks' targets are objects of that tree. Absent, the file is still. */
  clip?: PoseClip;
}

/** The time codes a second a USDZ's samples are written at. A clip's ticks
 *  are whole numbers or tenths of these. */
export const USDZ_TIME_CODES_PER_SECOND = 60;

/** The name the animation has in a file. */
export const CLIP_NAME = "motion";

/** Where `object` is under `root`: the child to take at each step down. */
function pathTo(root: THREE.Object3D, object: THREE.Object3D): number[] {
  const path: number[] = [];
  for (let at = object; at !== root; at = at.parent) {
    if (!at.parent) throw new Error("A moving part is not in the model");
    path.unshift(at.parent.children.indexOf(at));
  }
  return path;
}

/** `clip` as a three.js clip over `copy`, a tree of the same shape as the one
 *  the clip was sampled from (`root`; the two may be one). An exporter writes
 *  from a copy of the model, and a track finds its object by `uuid`, which a
 *  copy does not keep: each target is found again by where it is. */
export function animationClipOf(
  clip: PoseClip,
  root: THREE.Object3D,
  copy: THREE.Object3D,
): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    let node = copy;
    for (const index of pathTo(root, track.target))
      node = node.children[index] as THREE.Object3D;
    const { times, position, quaternion, scale } = track;
    if (position)
      tracks.push(
        new THREE.VectorKeyframeTrack(`${node.uuid}.position`, times, position),
      );
    if (quaternion)
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${node.uuid}.quaternion`,
          times,
          quaternion,
        ),
      );
    if (scale)
      tracks.push(
        new THREE.VectorKeyframeTrack(`${node.uuid}.scale`, times, scale),
      );
  }
  return new THREE.AnimationClip(CLIP_NAME, clip.duration, tracks);
}
