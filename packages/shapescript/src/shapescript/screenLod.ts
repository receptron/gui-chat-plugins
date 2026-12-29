import * as THREE from "three";

const center = new THREE.Vector3();
const heights = new WeakMap<THREE.Camera, number>();

/** Use framebuffer pixels, including pixel ratio. The fallback is a 1080p view. */
export function setLodViewport(camera: THREE.Camera, height: number) {
  if (height > 0 && Number.isFinite(height)) heights.set(camera, height);
}

// Store inverse thresholds so Three's ascending level order and clone() agree.
// Pixel thresholds refer to a unit of prototype length at its local origin.
export class ScreenLOD extends THREE.LOD {
  private selected = 0;
  override getCurrentLevel() {
    return this.selected;
  }

  override update(camera: THREE.Camera) {
    const m = this.matrixWorld.elements;
    const view = camera.matrixWorldInverse.elements;
    const proj = camera.projectionMatrix.elements;
    const origin = this.userData.impostorCenter;
    const depth = origin
      ? -center
          .fromArray(origin)
          .applyMatrix4(this.matrixWorld)
          .applyMatrix4(camera.matrixWorldInverse).z
      : -(view[2] * m[12] + view[6] * m[13] + view[10] * m[14] + view[14]);
    const scale = this.matrixWorld.getMaxScaleOnAxis();
    const pixels =
      ((heights.get(camera) ?? 1080) * Math.abs(proj[5]) * 0.5 * scale) /
      (proj[15] === 0 ? Math.max(1e-6, depth) : 1);
    // A fixed rank per placement spreads the transition without camera history.
    const p = this.position;
    const hash =
      Math.sin(p.x * 12.9898 + p.y * 78.233 + p.z * 37.719) * 43758.5453;
    const threshold = 1 + 0.24 * (hash - Math.floor(hash) - 0.5);
    let choice = 0;
    for (let i = 1; i < this.levels.length; i++) {
      if (pixels * (this.levels[i]?.distance ?? 0) >= threshold) break;
      choice = i;
    }
    this.selected = choice;
    if (this instanceof LeafLOD) {
      const current = this.levels[choice]?.object;
      const next = this.levels[choice + 1];
      if (
        next &&
        current instanceof THREE.Mesh &&
        current.morphTargetInfluences
      ) {
        // A full eighth of projected width leads into each switch.
        const ratio = (pixels * (this.levels[1]?.distance ?? 0)) / threshold;
        current.morphTargetInfluences[0] = THREE.MathUtils.smoothstep(
          9 - choice - 8 * ratio,
          0,
          1,
        );
      }
    }
    for (const [i, level] of this.levels.entries())
      level.object.visible = i === choice;
  }
}

// The first child is the full tree, including when a smaller level has
// already been selected by a camera. Baking must always use this child.
export class LeafLOD extends ScreenLOD {}
