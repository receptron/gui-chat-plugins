// A `gaze` of a `vrm "name"`: the eyes, neck and head turned towards a point, a
// named part of the scene or the camera. What it looks at may move, so this is
// not written as pose tracks: it is an effect, worked out at each seek after
// every track has been placed. Each seek starts again from the bones' own pose,
// so a time gives the same numbers however it is reached.
//
// A model whose `lookAt.type` is `expression` (painted eyes) has its eye bones
// left alone, and is shown its `lookLeft` … `lookDown` for the rest of the way.
//
// A VRM 1.0 faces +Z. A turn is added on top of what the motion, dance or
// gestures give the bones, about the axes of what holds them (the chest for the
// head, the head for the eyes).
import * as THREE from "three";
import type { PoseEffect, PoseTrack } from "./pose";
import type { VrmExpressionLookAt } from "./vrmFace";
import { weightAt } from "./vrmGesture";
import { vrmBones } from "./vrmPose";

/** The most the neck and head together are turned from the chest, in radians:
 *  to a side, and up or down. */
export const VRM_GAZE_HEAD_LIMIT = [Math.PI / 3, Math.PI / 6] as const;

/** The most an eye is turned from the head. */
export const VRM_GAZE_EYE_LIMIT = [Math.PI / 9, Math.PI / 15] as const;

/** How much of the way left to the target the head goes where there are eyes
 *  for the rest. */
const HEAD_SHARE = 0.7;
/** The neck's part of the head's turn. */
const NECK_SHARE = 0.35;

export interface VrmGazeTiming {
  lag?: number;
  start: number;
  duration: number;
  blend: number;
  weight: number;
}

/** Where to look at a time, in world coordinates, the scene's matrices being
 *  up to date. False where there is nothing to look at. */
export type VrmGazeLook = (time: number, into: THREE.Vector3) => boolean;

interface Bone {
  node: THREE.Object3D;
  /** Its turn in the model's space as its file has it. */
  rest: THREE.Quaternion;
}

/** One model's bones, read before it is placed or posed. */
export interface VrmGazeRig {
  /** The model's space: the group the VRM stands in. */
  space: THREE.Object3D;
  neck?: Bone;
  head?: Bone;
  /** What holds the neck (or the head): the frame the head turns in. */
  chest?: Bone;
  torso?: Bone;
  /** The eye bones turned: none where `painted` turns the eyes. */
  eyes: Bone[];
  painted?: VrmExpressionLookAt;
  /** The bones turned, with their own local turns. */
  own: Map<THREE.Object3D, THREE.Quaternion>;
  missing: string[];
  /** A `rig`'s alone (`animeGaze.ts`): for a turned bone a skin bends at, the
   *  joint beside it that goes half its way, and is turned half as far. */
  halves?: ReadonlyMap<THREE.Object3D, THREE.Object3D>;
}

/** `node`'s turn in the space of `space`, which is above it. */
export function turnIn(
  space: THREE.Object3D,
  node: THREE.Object3D,
): THREE.Quaternion {
  const turn = new THREE.Quaternion();
  for (let at = node; at !== space; at = at.parent as THREE.Object3D)
    turn.premultiply(at.quaternion);
  return turn;
}

export function vrmGazeRig(
  space: THREE.Object3D,
  painted?: VrmExpressionLookAt,
): VrmGazeRig {
  const nodes = vrmBones(space);
  const missing: string[] = [];
  const read = (node: THREE.Object3D): Bone => ({
    node,
    rest: turnIn(space, node),
  });
  const bone = (name: string): Bone | undefined => {
    const node = nodes.get(name);
    if (node) return read(node);
    missing.push(name);
    return undefined;
  };
  const neck = bone("neck");
  const head = bone("head");
  const eyes = painted
    ? []
    : [bone("leftEye"), bone("rightEye")].filter(
        (eye): eye is Bone => eye !== undefined,
      );
  const torsoNode = nodes.get("chest") ?? nodes.get("spine");
  const torso = torsoNode ? read(torsoNode) : undefined;
  const top = (neck ?? head)?.node.parent;
  return {
    space,
    ...(torso ? { torso } : {}),
    ...(neck ? { neck } : {}),
    ...(head ? { head } : {}),
    ...(top ? { chest: read(top) } : {}),
    eyes,
    ...(painted ? { painted } : {}),
    own: new Map(
      [torso, neck, head, ...eyes].flatMap((each) =>
        each ? [[each.node, each.node.quaternion.clone()] as const] : [],
      ),
    ),
    missing,
  };
}

const smooth = (share: number): number => {
  const t = Math.min(1, Math.max(0, share));
  return t * t * (3 - 2 * t);
};

/** 1 for what is ahead or beside, falling to 0 before straight behind, where
 *  the side to turn to would flip. `cosine` is of the angle from ahead. */
const ahead = (cosine: number): number => smooth((cosine + 0.87) / 0.7);

/** `yaw` (to the model's left) and `pitch` (up) of a direction from +Z. */
function anglesOf({ x, y, z }: THREE.Vector3): [number, number] {
  return [Math.atan2(x, z), Math.atan2(y, Math.hypot(x, z))];
}

/** How much of a turn towards a direction is made, in yaw and pitch: less
 *  where it would jump, behind, and straight above or below. */
function fadesOf(direction: THREE.Vector3): [number, number] {
  const { x, z } = direction.clone().normalize();
  const level = Math.hypot(x, z);
  const yaw = level > 1e-9 ? smooth(level / 0.3) * ahead(z / level) : 0;
  return [yaw, ahead(z)];
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/** `yaw` then `pitch` as one turn. */
const turnOf = (yaw: number, pitch: number): THREE.Quaternion =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, yaw, 0, "YXZ"));

/** Turn `node` by `asked`, a turn about the axes of `frame` (itself a turn in
 *  the model's space). */
function turnBy(
  space: THREE.Object3D,
  node: THREE.Object3D,
  frame: THREE.Quaternion,
  asked: THREE.Quaternion,
): void {
  const turn = frame.clone().multiply(asked).multiply(frame.clone().invert());
  const above = turnIn(space, node.parent as THREE.Object3D);
  node.quaternion
    .premultiply(above)
    .premultiply(turn)
    .premultiply(above.invert())
    .normalize();
}

/** How far a bone's frame has turned from where the file has it. */
const frameOf = (space: THREE.Object3D, bone: Bone): THREE.Quaternion =>
  turnIn(space, bone.node).multiply(bone.rest.clone().invert());

/** The way from `eye` (in the world) to `target` (in the model's space), as
 *  `frame` sees it. */
function directionFrom(
  space: THREE.Object3D,
  frame: THREE.Quaternion,
  eye: THREE.Vector3,
  target: THREE.Vector3,
): THREE.Vector3 {
  space.worldToLocal(eye);
  return target.clone().sub(eye).applyQuaternion(frame.clone().invert());
}

/** The middle of `bones`, in the world. */
function middleOf(bones: readonly Bone[]): THREE.Vector3 {
  const middle = new THREE.Vector3();
  for (const { node } of bones)
    middle.add(node.getWorldPosition(new THREE.Vector3()));
  return middle.divideScalar(bones.length);
}

/** Where painted eyes look from, in the world. */
const paintedEye = (
  head: Bone,
  { offset }: VrmExpressionLookAt,
): THREE.Vector3 => head.node.localToWorld(offset.clone());

/** The turn, about the axes of `frame`, that takes `bone` `share` of the way
 *  from where it already faces to `direction`, adding nothing past `limits`. */
function turnTowards(
  space: THREE.Object3D,
  frame: THREE.Quaternion,
  bone: Bone,
  direction: THREE.Vector3,
  limits: readonly [number, number],
  share: number,
  weight: number,
): THREE.Quaternion {
  const facing = new THREE.Vector3(0, 0, 1)
    .applyQuaternion(frameOf(space, bone))
    .applyQuaternion(frame.clone().invert());
  const has = anglesOf(facing);
  const wanted = anglesOf(direction);
  const fades = fadesOf(direction);
  // (A bone facing straight up or down has no yaw to speak of.)
  fades[0] *= smooth(Math.hypot(facing.x, facing.z) / 0.3);
  const [yaw, pitch] = has.map((own, i) => {
    const limit = limits[i] as number;
    // The difference is not wrapped: the way round is by the front.
    const turn = clamp(
      ((wanted[i] as number) - own) * share,
      Math.min(0, -limit - own),
      Math.max(0, limit - own),
    );
    return own + turn * (fades[i] as number) * weight;
  }) as [number, number];
  return turnOf(yaw, pitch).multiply(turnOf(...has).invert());
}

/** Turn one model's neck and head, the scene's matrices being up to date. */
function lookWithHead(
  { space, neck, head, chest, eyes, painted }: VrmGazeRig,
  target: THREE.Vector3,
  weight: number,
): void {
  if (!head || !chest) return;
  const frame = frameOf(space, chest);
  const from = painted
    ? paintedEye(head, painted)
    : middleOf(eyes.length > 0 ? eyes : [head]);
  const direction = directionFrom(space, frame, from, target);
  if (direction.lengthSq() < 1e-12) return;
  // Neck and head take parts of one turn, so that together they make it.
  const whole = turnTowards(
    space,
    frame,
    head,
    direction,
    VRM_GAZE_HEAD_LIMIT,
    painted || eyes.length > 0 ? HEAD_SHARE : 1,
    weight,
  );
  const part = neck ? NECK_SHARE : 0;
  const some = (share: number) => new THREE.Quaternion().slerp(whole, share);
  if (neck) turnBy(space, neck.node, frame, some(part));
  turnBy(space, head.node, frame, some(1 - part));
  (neck ?? head).node.updateWorldMatrix(true, true);
}

/** Turn one model's eyes, after its head. */
function lookWithEyes(
  { space, head, eyes }: VrmGazeRig,
  target: THREE.Vector3,
  weight: number,
): void {
  if (!head) return;
  const frame = frameOf(space, head);
  for (const eye of eyes) {
    const direction = directionFrom(space, frame, middleOf([eye]), target);
    if (direction.lengthSq() < 1e-12) continue;
    const turn = turnTowards(
      space,
      frame,
      eye,
      direction,
      VRM_GAZE_EYE_LIMIT,
      1,
      weight,
    );
    turnBy(space, eye.node, frame, turn);
  }
}

/** Show one model's painted eyes what its head, already turned, has left. */
function lookWithPaint(
  { space, head, painted }: VrmGazeRig,
  target: THREE.Vector3,
  weight: number,
): void {
  if (!head || !painted) return;
  const frame = frameOf(space, head);
  const from = paintedEye(head, painted);
  const direction = directionFrom(space, frame, from, target);
  if (direction.lengthSq() < 1e-12) return;
  const [yaw, pitch] = anglesOf(direction);
  const [yawFade, pitchFade] = fadesOf(direction);
  painted.set(yaw, pitch, yawFade * weight, pitchFade * weight);
}

export interface VrmGazeAim {
  rig: VrmGazeRig;
  timing: VrmGazeTiming;
  look: VrmGazeLook;
}

/** Every gaze of a scene as one effect: all the bones are first put back, so
 *  that none reads what another left of the seek before. */
export function vrmGazeEffect(
  root: THREE.Object3D,
  aims: readonly VrmGazeAim[],
  tracks: readonly PoseTrack[],
): PoseEffect {
  // (A bone a track turns has been written again before this is called.)
  const tracked = new Set(
    tracks.flatMap((track) =>
      track.turn || track.orientation ? [track.target] : [],
    ),
  );
  const at = new THREE.Vector3();
  return {
    end: Math.max(...aims.map(({ timing }) => timing.start + timing.duration)),
    seek(time) {
      for (const { rig } of aims) {
        for (const [node, turn] of rig.own)
          if (!tracked.has(node)) node.quaternion.copy(turn);
        rig.painted?.set(0, 0, 0, 0);
      }
      root.updateMatrixWorld(true);
      for (const { rig, timing, look } of aims) {
        const weight = timing.weight * weightAt(timing, time - timing.start);
        if (!(weight > 0) || !look(time, at)) continue;
        const target = rig.space.worldToLocal(at.clone());
        // (Its tracks have just written these: nothing of a seek before.)
        const before = [...(rig.halves ?? [])].map(
          ([node, half]) => [node, half, node.quaternion.clone()] as const,
        );
        // Evaluate directly from scene time so a seek gives the same pose as playback.
        const lag = timing.lag ?? 0;
        const progress = lag
          ? Math.min(
              1,
              Math.max(
                0,
                (time - timing.start - lag) /
                  Math.min(0.18, (timing.duration - lag) / 2),
              ),
            )
          : 1;
        if (progress > 0) {
          const headTarget =
            lag && look(time - lag, at)
              ? rig.space.worldToLocal(at.clone())
              : target;
          // Eyes lead, followed by the head and a smaller torso turn.
          if (lag && rig.torso) {
            const delay = 2 * lag;
            const amount = THREE.MathUtils.smoothstep(
              time - timing.start,
              delay,
              delay + 0.32,
            );
            const torso = rig.torso;
            const frame = frameOf(rig.space, torso);
            const dir = directionFrom(
              rig.space,
              frame,
              middleOf([torso]),
              headTarget,
            );
            if (amount > 0 && dir.lengthSq() > 1e-12) {
              const yaw = Math.atan2(dir.x, dir.z);
              const turn = turnOf(
                THREE.MathUtils.clamp(yaw, -1, 1) * 0.18 * weight * amount,
                0,
              );
              turnBy(rig.space, torso.node, frame, turn);
              torso.node.updateWorldMatrix(true, true);
            }
          }
          lookWithHead(
            rig,
            headTarget,
            weight * progress * progress * (3 - 2 * progress),
          );
        }
        lookWithEyes(rig, target, weight);
        lookWithPaint(rig, target, weight);
        for (const [node, half, was] of before) {
          const turned = node.quaternion.clone().multiply(was.invert());
          half.quaternion
            .premultiply(new THREE.Quaternion().slerp(turned, 0.5))
            .normalize();
        }
        rig.space.updateMatrixWorld(true);
      }
    },
  };
}
