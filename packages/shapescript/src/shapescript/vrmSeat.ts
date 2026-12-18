import * as THREE from "three";
import { vrmBones } from "./vrmPose";

// Place the hip joints one thigh radius above the seat. The ankle keeps
// its original clearance and the foot keeps its original world rotation.
export function seatVrm(group: THREE.Group, height: number): void {
  const bones = vrmBones(group);
  const need = (key: string) => {
    const bone = bones.get(key);
    if (!bone) throw new Error("seat needs " + key);
    return bone;
  };
  const pos = (bone: THREE.Object3D) =>
    bone.getWorldPosition(new THREE.Vector3());
  const rot = (bone: THREE.Object3D) =>
    bone.getWorldQuaternion(new THREE.Quaternion());
  const set = (bone: THREE.Object3D, q: THREE.Quaternion) => {
    bone.quaternion.copy(
      rot(bone.parent as THREE.Object3D)
        .invert()
        .multiply(q),
    );
    bone.updateWorldMatrix(true, true);
  };
  const hips = need("hips");
  const legs = ["left", "right"].map((side) => {
    const thigh = need(side + "UpperLeg"),
      shin = need(side + "LowerLeg"),
      foot = need(side + "Foot");
    const a = pos(thigh),
      b = pos(shin),
      c = pos(foot);
    return {
      thigh,
      shin,
      foot,
      ankle: c.y,
      footTurn: rot(foot),
      upper: a.distanceTo(b),
      lower: b.distanceTo(c),
    };
  });
  const first = legs[0];
  if (!first) return;
  const length = first.upper;
  if (!(height > 0 && height < 2 * length))
    throw new Error("seat height is out of reach for this model");
  const p = pos(hips);
  p.y += height + 0.19 * length - pos(first.thigh).y;
  hips.position.copy((hips.parent as THREE.Object3D).worldToLocal(p));
  hips.updateWorldMatrix(true, true);
  for (const { thigh, shin, foot, ankle, footTurn, upper, lower } of legs) {
    const rise = ankle + lower - pos(thigh).y;
    if (Math.abs(rise) >= upper || lower <= 0)
      throw new Error("seat cannot plant both feet at this height");
    const align = (
      joint: THREE.Object3D,
      child: THREE.Object3D,
      direction: THREE.Vector3,
    ) => {
      const delta = new THREE.Quaternion().setFromUnitVectors(
        pos(child).sub(pos(joint)).normalize(),
        direction.normalize(),
      );
      set(joint, delta.multiply(rot(joint)));
    };
    align(
      thigh,
      shin,
      new THREE.Vector3(0, rise, Math.sqrt(upper * upper - rise * rise)),
    );
    align(shin, foot, new THREE.Vector3(0, -1, 0));
    set(foot, footTurn);
  }
}
