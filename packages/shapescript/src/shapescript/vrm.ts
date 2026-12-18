// What the converter knows of `vrm "name"`: the models a host has loaded
// beforehand, and the mark left on each one placed. Loading them is the
// `./vrm` entry's, so nothing here (and nothing the core entry reaches) needs
// `@pixiv/three-vrm`.
import type * as THREE from "three";

/** The VRM models a script may place, loaded before the conversion, which is
 *  synchronous. `loadVrmLibrary` (the `./vrm` entry) makes one. */
export interface VrmLibrary {
  /** The names a script may ask for. */
  readonly names: readonly string[];
  /** A new instance of the model of that name, at the origin, in metres, as
   *  its file has it: its own nodes, bones, materials and morph weights. */
  create(name: string): THREE.Object3D;
  /** The names a `motion` may ask for. Absent for a library with none. */
  readonly motionNames?: readonly string[];
  /** The motion of that name. */
  motion?(name: string): VrmMotion;
}

/** One clip of a VRM Animation (`.vrma`), ready to be put onto any humanoid:
 *  its own space faces +Z, with the ground at y 0. */
export interface VrmMotion {
  /** In seconds. */
  readonly duration: number;
  /** How high its own skeleton has its hips at rest: what its places are
   *  scaled from. */
  readonly hipsHeight: number;
  /** The pose at a time of the clip: how far each humanoid bone it has is
   *  turned from the T pose, in the clip's space, and where its hips are.
   *  The values are the caller's to keep. */
  sample(time: number): {
    turns: Map<string, THREE.Quaternion>;
    hips: THREE.Vector3;
  };
}

/** How many VRM models one script may place. */
export const MAX_VRM_INSTANCES = 16;

/** The longest a `motion` may be, as its file has it and as a script plays
 *  it (with its `speed` and `repeat`). */
export const MAX_VRM_MOTION_SECONDS = 300;

/** The `userData` key of a placed model: the name it was asked for by. */
export const VRM_KEY = "shapescriptVrm";

/** The `userData` key of a humanoid bone of a loaded model: its VRM name
 *  (`hips`, `leftUpperArm`). What a `dance` or a `motion` moves a model by. */
export const VRM_BONE_KEY = "shapescriptVrmBone";

/** A writer of another format would drop a VRM's toon materials and rig, so
 *  it says so instead of writing a file without them. */
export function refuseVrm(root: THREE.Object3D, format: string): void {
  root.traverse((object) => {
    const name: unknown = object.userData[VRM_KEY];
    if (typeof name === "string")
      throw new Error(
        `${format} export does not support \`vrm "${name}"\` — remove it from the script, or show the model in a viewer that loads VRM`,
      );
  });
}

// A fresh solver per placed avatar. Keep the optional loader out of core.
export interface SecondaryRig {
  bones: THREE.Object3D[];
  start(): void;
  step(delta: number): void;
  dispose(): void;
}
export const secondaryRigs = new WeakMap<THREE.Object3D, () => SecondaryRig>();
