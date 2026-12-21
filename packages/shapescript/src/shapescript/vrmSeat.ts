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
  drapeSkirt(
    group,
    hips,
    pos(first.thigh).lerp(pos(need("rightUpperLeg")), 0.5),
    length,
    height,
    first.ankle + first.lower,
  );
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

// Only primitives marked by the garment author participate. Lift the front
// over the thighs and fold the back outward at the seat. Work in bind space
// and attach the resulting panel to the pelvis so the bent legs do not
// rotate it a second time. The template and standing copies stay unchanged.
function drapeSkirt(
  group: THREE.Group,
  hips: THREE.Object3D,
  pivot: THREE.Vector3,
  length: number,
  height: number,
  kneeY: number,
) {
  group.traverse((mesh) => {
    if (
      !(mesh instanceof THREE.SkinnedMesh) ||
      mesh.geometry.userData.seatedSkirt !== true
    )
      return;
    const hipIndex = mesh.skeleton.bones.findIndex(
      (bone: THREE.Bone) => bone === hips,
    );
    if (
      hipIndex < 0 ||
      !mesh.geometry.attributes.skinWeight ||
      !mesh.geometry.attributes.skinIndex ||
      mesh.geometry.morphAttributes.position?.length
    )
      return;
    const g = (mesh.geometry = mesh.geometry.clone());
    const points = g.getAttribute("position"),
      joints = g.getAttribute("skinIndex"),
      weights = g.getAttribute("skinWeight");
    const point = new THREE.Vector3();
    const inverse = mesh.bindMatrix.clone().invert();
    const rise = (kneeY - height) / length - 0.19;
    for (let i = 0; i < points.count; i++) {
      point
        .fromBufferAttribute(points, i)
        .applyMatrix4(mesh.bindMatrix)
        .sub(pivot)
        .divideScalar(length);
      const { y, z } = point;
      const down = Math.max(0, 0.27 - y);
      const front = THREE.MathUtils.smoothstep(z, -0.05, 0.32);
      const back = THREE.MathUtils.smoothstep(-z, 0.02, 0.38);
      point.z += front * down * 0.66 - back * Math.max(0, -0.13 - y) * 0.5;
      // Let the front hem fall toward the knee underneath the fingers.
      const top =
        Math.max(0.27, y) +
        rise * down * 0.68 -
        0.05 * down +
        0.02 * Math.sin(5 * down) -
        0.055 * THREE.MathUtils.smoothstep(point.z, 0.68, 0.95);
      point.y = THREE.MathUtils.lerp(Math.max(-0.18, y), top, front);
      point.multiplyScalar(length).add(pivot).applyMatrix4(inverse);
      points.setXYZ(i, point.x, point.y, point.z);
      joints.setXYZW(i, hipIndex, 0, 0, 0);
      weights.setXYZW(i, 1, 0, 0, 0);
    }
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
  });
}
