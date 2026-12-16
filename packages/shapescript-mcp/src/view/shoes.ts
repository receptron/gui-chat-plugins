// An avatar's shoes: the skinned vertices that move mostly with a foot.
import type { Object3D, SkinnedMesh } from "three";

/** The engine's mark on a loaded model's humanoid bones (`VRM_BONE_KEY`). */
export const BONE_KEY = "shapescriptVrmBone";
const FOOT = /^(left|right)(Foot|Toes)$/;

/** Each mesh's shoe vertices, by index. */
export function shoesOf(root: Object3D): [SkinnedMesh, number[]][] {
  const found: [SkinnedMesh, number[]][] = [];
  root.traverse((object) => {
    const mesh = object as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const onFoot = mesh.skeleton.bones.map((bone) => {
      for (let at: Object3D | null = bone; at; at = at.parent) {
        const name = at.userData[BONE_KEY] as string | undefined;
        if (name) return FOOT.test(name);
      }
      return false;
    });
    const skin = mesh.geometry.getAttribute("skinIndex");
    const weight = mesh.geometry.getAttribute("skinWeight");
    const vertices: number[] = [];
    for (let at = 0; at < skin.count; at++) {
      let share = 0;
      for (let k = 0; k < 4; k++)
        if (onFoot[skin.getComponent(at, k)])
          share += weight.getComponent(at, k);
      if (share > 0.5) vertices.push(at);
    }
    if (vertices.length) found.push([mesh, vertices]);
  });
  return found;
}
