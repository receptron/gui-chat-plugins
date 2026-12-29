import * as THREE from "three";
import { ScreenLOD } from "../shapescript/screenLod";

// A leaf level can also belong to the near side of an impostor.
function shown(level: THREE.Object3D | undefined) {
  if (!level) return false;
  for (let node: THREE.Object3D | null = level; node; node = node.parent)
    if (!node.visible && node.parent instanceof ScreenLOD) return false;
  return true;
}

// Three calls update(camera) on LOD nodes before projecting children. This
// keeps shadow and colour passes on exactly the same compacted instance lists.
export class ProjectedGroup extends THREE.LOD {
  private readonly refresh: (() => void)[] = [];
  private readonly choices = new WeakMap<ScreenLOD, number>();

  constructor(private readonly roots: Set<ScreenLOD> = new Set()) {
    super();
  }

  override update(camera: THREE.Camera) {
    let changed = false;
    for (const lod of this.roots) {
      lod.update(camera);
      const choice = lod.getCurrentLevel();
      if (this.choices.get(lod) !== choice) {
        this.choices.set(lod, choice);
        changed = true;
      }
    }
    if (changed) for (const update of this.refresh) update();
  }

  single(copy: THREE.Object3D, level: THREE.Object3D) {
    // The stand-in must also follow fractional changes within one level.
    if (
      copy instanceof THREE.Mesh &&
      level instanceof THREE.Mesh &&
      level.morphTargetInfluences
    )
      copy.morphTargetInfluences = level.morphTargetInfluences;
    this.refresh.push(() => {
      copy.visible = shown(level);
    });
  }

  // Preserve immutable bind matrices, seeds and hit-test identities across
  // arbitrary camera seeks. Compact only on a level change.
  run(
    batch: THREE.InstancedMesh,
    meshes: THREE.Mesh[],
    levels: ReadonlyMap<THREE.Object3D, THREE.Object3D>,
  ) {
    const visible: THREE.Mesh[] = [];
    const matrices = batch.instanceMatrix.array.slice();
    const attribute = batch.geometry.getAttribute("groveSeed");
    const seeds = attribute?.array.slice();
    const owners = meshes.map((m) => levels.get(m));
    this.refresh.push(() => {
      let count = 0;
      let dirty = false;
      for (const [i, mesh] of meshes.entries()) {
        if (!shown(owners[i])) continue;
        if (visible[count] !== mesh) {
          visible[count] = mesh;
          batch.instanceMatrix.array.set(
            matrices.subarray(i * 16, i * 16 + 16),
            count * 16,
          );
          if (seeds && attribute) attribute.setX(count, seeds[i] ?? 0);
          dirty = true;
        }
        count++;
      }
      visible.length = batch.count = count;
      batch.visible = count > 0;
      if (dirty) {
        batch.instanceMatrix.needsUpdate = true;
        if (attribute) attribute.needsUpdate = true;
      }
    });
    return visible;
  }

  release() {
    this.refresh.length = 0;
    this.roots.clear();
  }
}
