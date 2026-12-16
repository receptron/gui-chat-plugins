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
}

/** How many VRM models one script may place. */
export const MAX_VRM_INSTANCES = 16;

/** The `userData` key of a placed model: the name it was asked for by. */
export const VRM_KEY = "shapescriptVrm";

/** The `userData` key of a humanoid bone of a loaded model: its VRM name
 *  (`hips`, `leftUpperArm`). What a `dance` moves a model by. */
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
