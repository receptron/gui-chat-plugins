// A `reach` of a `vrm "name"`: one arm solved so that the wrist (the origin of
// the hand bone) comes to a point or a named part of the scene. Like a gaze it
// is an effect, worked out at each seek from the bones' own pose, the motion's
// or the gestures', and from nothing of the seek before. The upper and lower
// arm are turned; nothing stretches, and the hand keeps its local turn.
//
// A VRM 1.0 faces +Z with its left at +X.
import * as THREE from "three";
import type { PoseEffect, PoseTrack } from "./pose";
import { turnIn, type VrmGazeLook, type VrmGazeTiming } from "./vrmGaze";
import { weightAt } from "./vrmGesture";
import { vrmBones } from "./vrmPose";

export type VrmArmSide = "left" | "right";

/** The nearest the wrist is brought to the shoulder, as a share of the arm. */
const NEAREST = 0.2;
/** The farthest: just short of straight. */
const FARTHEST = 0.9999;

export interface VrmReachRig {
  /** The model's space: the group the VRM stands in. */
  space: THREE.Object3D;
  side: VrmArmSide;
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  /** What the elbow's side is judged by, and its turn as the file has it. */
  torso: THREE.Object3D;
  torsoRest: THREE.Quaternion;
  /** The lengths of the upper and lower arm, in the model's space. */
  lengths: readonly [number, number];
  /** For each of the two, what takes its frame (along the bone, across the
   *  plane of the elbow) at rest to its turn at rest. */
  offsets: readonly [THREE.Quaternion, THREE.Quaternion];
  /** The bones turned, with their own local turns. */
  own: Map<THREE.Object3D, THREE.Quaternion>;
}

const smooth = (share: number): number => {
  const t = Math.min(1, Math.max(0, share));
  return t * t * (3 - 2 * t);
};

const positionIn = (
  space: THREE.Object3D,
  node: THREE.Object3D,
): THREE.Vector3 =>
  space.worldToLocal(node.getWorldPosition(new THREE.Vector3()));

/** The turn whose x is `along` and whose y is `across`, made square to it. */
function basisOf(
  along: THREE.Vector3,
  across: THREE.Vector3,
): THREE.Quaternion {
  const x = along.clone().normalize();
  const y = across.clone().addScaledVector(x, -across.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, y, z),
  );
}

/** One arm's bones, read before the model is placed or posed: undefined where
 *  the model has not the three of them, apart from each other. */
export function vrmReachRig(
  space: THREE.Object3D,
  side: VrmArmSide,
): VrmReachRig | undefined {
  const nodes = vrmBones(space);
  const upper = nodes.get(`${side}UpperArm`);
  const lower = nodes.get(`${side}LowerArm`);
  const hand = nodes.get(`${side}Hand`);
  if (!upper || !lower || !hand) return undefined;
  space.updateMatrixWorld(true);
  const [shoulder, elbow, wrist] = [upper, lower, hand].map((node) =>
    positionIn(space, node),
  ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const first = elbow.clone().sub(shoulder);
  const second = wrist.sub(elbow);
  const lengths = [first.length(), second.length()] as const;
  if (!(lengths[0] > 1e-6 && lengths[1] > 1e-6)) return undefined;
  // At rest an elbow points back (down, for an arm that points back or ahead).
  const back = new THREE.Vector3(0, 0, -1);
  if (Math.abs(first.dot(back)) > 0.9 * lengths[0]) back.set(0, -1, 0);
  const across = new THREE.Vector3().crossVectors(first, back);
  const offset = (node: THREE.Object3D, along: THREE.Vector3) =>
    basisOf(along, across).invert().multiply(turnIn(space, node));
  const torso =
    ["upperChest", "chest", "spine", "hips"]
      .map((name) => nodes.get(name))
      .find((node) => node !== undefined) ?? (upper.parent as THREE.Object3D);
  return {
    space,
    side,
    upper,
    lower,
    torso,
    torsoRest: turnIn(space, torso),
    lengths,
    offsets: [offset(upper, first), offset(lower, second)],
    own: new Map(
      [upper, lower].map((node) => [node, node.quaternion.clone()] as const),
    ),
  };
}

/** A turn about `ahead` then a swing away from it, each as numbers that can
 *  be gone between evenly: the swing as an axis times its angle. That is
 *  continuous for every turn that does not take `ahead` straight back. */
function partsOf(
  turn: THREE.Quaternion,
  ahead: THREE.Vector3,
): { swing: THREE.Vector3; twist: number } {
  const to = ahead.clone().applyQuaternion(turn);
  const swing = new THREE.Quaternion().setFromUnitVectors(ahead, to);
  const rest = swing.clone().invert().multiply(turn);
  if (rest.w < 0) rest.set(-rest.x, -rest.y, -rest.z, -rest.w);
  const axis = new THREE.Vector3().crossVectors(ahead, to);
  if (axis.lengthSq() > 0) axis.setLength(ahead.angleTo(to));
  return {
    swing: axis,
    twist:
      2 *
      Math.atan2(ahead.dot(new THREE.Vector3(rest.x, rest.y, rest.z)), rest.w),
  };
}

/** `share` of the way from the turn `from` to the turn `to`. Not the shortest
 *  turn between them, which changes sides as the two come to be opposite and
 *  would make a part of the way jump. */
function between(
  from: THREE.Quaternion,
  to: THREE.Quaternion,
  share: number,
  home: THREE.Quaternion,
  ahead: THREE.Vector3,
): THREE.Quaternion {
  if (share >= 1) return to.clone();
  // (From `home`, the frame of a bone that points `ahead`.)
  const back = home.clone().invert();
  const a = partsOf(from.clone().multiply(back), ahead);
  const b = partsOf(to.clone().multiply(back), ahead);
  const swing = a.swing.lerp(b.swing, share);
  const angle = swing.length();
  return new THREE.Quaternion()
    .setFromAxisAngle(angle > 0 ? swing.divideScalar(angle) : ahead, angle)
    .multiply(
      new THREE.Quaternion().setFromAxisAngle(
        ahead,
        THREE.MathUtils.lerp(a.twist, b.twist, share),
      ),
    )
    .multiply(home);
}

/** Turn one arm towards `target` (in the model's space), `weight` of the way,
 *  the scene's matrices being up to date. */
function reachWith(
  rig: VrmReachRig,
  target: THREE.Vector3,
  weight: number,
): void {
  const { space, side, upper, lower, lengths, offsets } = rig;
  const [a, b] = lengths;
  const frame = turnIn(space, rig.torso).multiply(
    rig.torsoRest.clone().invert(),
  );
  const toward = target
    .clone()
    .sub(positionIn(space, upper))
    .applyQuaternion(frame.clone().invert());
  const distance = toward.length();
  if (!(distance > 1e-9 && Number.isFinite(distance))) return;
  toward.divideScalar(distance);

  // The elbow's side: down, out and a little back for an arm ahead, carried
  // along with the arm by the shortest turn. That has one direction with no
  // answer, behind and across the body, and the reach is let go towards it, as
  // it is for a target at the shoulder, where no direction is the right one.
  const out = side === "left" ? 1 : -1;
  const ahead = new THREE.Vector3(0.6 * out, -0.3, 0.75).normalize();
  const least = Math.max(Math.abs(a - b), NEAREST * (a + b));
  const elbow = new THREE.Vector3(0.5 * out, -1, -0.35);
  elbow.addScaledVector(ahead, -elbow.dot(ahead)).normalize();
  const home = basisOf(ahead, new THREE.Vector3().crossVectors(ahead, elbow));
  elbow.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(ahead, toward),
  );

  const reach = THREE.MathUtils.clamp(distance, least, FARTHEST * (a + b));
  const cosine = THREE.MathUtils.clamp(
    (a * a + reach * reach - b * b) / (2 * a * reach),
    -1,
    1,
  );
  const first = toward
    .clone()
    .multiplyScalar(cosine)
    .addScaledVector(elbow, Math.sqrt(1 - cosine * cosine));
  const second = toward
    .clone()
    .multiplyScalar(reach)
    .addScaledVector(first, -a);
  second.normalize();
  const share = [toward, first, second].reduce(
    (kept, each) => kept * smooth((1 + each.dot(ahead)) / 0.1),
    weight * smooth(distance / (least / 2)),
  );
  if (!(share > 0)) return;
  const across = new THREE.Vector3().crossVectors(toward, elbow);
  // Both turns are of the bone's frame, in the torso's.
  const solved = (
    node: THREE.Object3D,
    along: THREE.Vector3,
    offset: THREE.Quaternion,
  ) => {
    const has = frame
      .clone()
      .invert()
      .multiply(turnIn(space, node))
      .multiply(offset.clone().invert());
    return frame
      .clone()
      .multiply(between(has, basisOf(along, across), share, home, ahead))
      .multiply(offset);
  };
  const upperTurn = solved(upper, first, offsets[0]);
  const lowerTurn = solved(lower, second, offsets[1]);

  const above = turnIn(space, upper.parent as THREE.Object3D);
  // (What is between the two arm bones, if anything, turns with the upper.)
  const middle = turnIn(upper, lower.parent as THREE.Object3D);
  const upperLocal = above.invert().multiply(upperTurn);
  const lowerLocal = upperTurn.multiply(middle).invert().multiply(lowerTurn);
  upper.quaternion.copy(upperLocal).normalize();
  lower.quaternion.copy(lowerLocal).normalize();
}

export interface VrmReachAim {
  rig: VrmReachRig;
  timing: VrmGazeTiming;
  look: VrmGazeLook;
}

/** Every reach of a scene as one effect: all the arms are first put back, and
 *  so are `others`, bones turned after this that a reach may read (a gaze's),
 *  so that a target on them is not where the seek before left it. */
export function vrmReachEffect(
  root: THREE.Object3D,
  aims: readonly VrmReachAim[],
  tracks: readonly PoseTrack[],
  others: readonly Pick<VrmReachRig, "own">[] = [],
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
      for (const { own } of [...aims.map(({ rig }) => rig), ...others])
        for (const [node, turn] of own)
          if (!tracked.has(node)) node.quaternion.copy(turn);
      root.updateMatrixWorld(true);
      for (const { rig, timing, look } of aims) {
        const weight = timing.weight * weightAt(timing, time - timing.start);
        if (!(weight > 0) || !look(time, at)) continue;
        // (A model squashed flat has no space to solve in.)
        if (rig.space.matrixWorld.determinant() === 0) continue;
        reachWith(rig, rig.space.worldToLocal(at.clone()), weight);
        rig.space.updateMatrixWorld(true);
      }
    },
  };
}
