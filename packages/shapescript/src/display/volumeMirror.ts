import type * as THREE from "three";

// Reflector uses an oblique projection. Volumes must start at the mirror
// plane, not at the reflected eye, and stop at reflected scene depth.
export const mirrorVolumes = new WeakMap<
  THREE.Scene,
  (
    camera: THREE.Camera,
    target: THREE.WebGLRenderTarget,
    transmissionPlane?: THREE.Plane,
  ) => THREE.Texture
>();
