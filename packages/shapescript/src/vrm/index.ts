// The `./vrm` entry: VRM 1.0 files a host already holds, loaded with
// `@pixiv/three-vrm` into the library `vrm "name"` places models from. For a
// page: textures are decoded by the browser. Nothing is fetched — the bytes
// are the caller's, and a file that refers elsewhere is refused.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  VRMLoaderPlugin,
  VRMSpringBoneCollider,
  VRMUtils,
  type VRM,
} from "@pixiv/three-vrm";
import { VRM_BONE_KEY, type VrmLibrary } from "../shapescript/vrm";
import { checkVrm } from "./check";

export type { VrmLibrary } from "../shapescript/vrm";

/** The files of a library, by the name a script asks for each by. */
export type VrmFiles =
  | Readonly<Record<string, ArrayBuffer | Uint8Array>>
  | ReadonlyMap<string, ArrayBuffer | Uint8Array>;

export interface VrmLoadOptions {
  /** The largest file taken. Default 64 MiB. */
  maxFileBytes?: number;
  /** The most all the files may hold together. Default 256 MiB. */
  maxTotalBytes?: number;
}

export interface LoadedVrmLibrary extends VrmLibrary {
  /** Frees the loaded files and their textures, which every instance draws:
   *  dispose of the models first (`disposeObject3D`). */
  dispose(): void;
}

export const DEFAULT_MAX_VRM_BYTES = 64 * 1024 * 1024;
export const DEFAULT_MAX_VRM_TOTAL_BYTES = 256 * 1024 * 1024;
const MAX_VRM_FILES = 16;

/** A copy of the bytes, all the loader and the caller each need to be free of
 *  the other. */
const copyOf = (data: ArrayBuffer | Uint8Array): ArrayBuffer =>
  new Uint8Array(data).slice().buffer;

function disposeTemplate(root: THREE.Object3D): void {
  const bitmaps = new Set<{ close(): void }>();
  root.traverse((object) => {
    for (const material of [(object as THREE.Mesh).material ?? []].flat()) {
      const uniforms = (material as THREE.ShaderMaterial).uniforms;
      for (const value of [
        ...Object.values(material),
        ...Object.values(uniforms ?? {}).map((uniform) => uniform.value),
      ]) {
        const image = (value as THREE.Texture | null)?.isTexture
          ? (value as THREE.Texture).image
          : null;
        if (image && typeof (image as ImageBitmap).close === "function")
          bitmaps.add(image as ImageBitmap);
      }
    }
  });
  VRMUtils.deepDispose(root);
  bitmaps.forEach((bitmap) => bitmap.close());
}

async function loadOne(name: string, bytes: ArrayBuffer): Promise<VRM> {
  checkVrm(name, bytes);
  const failed: string[] = [];
  const manager = new THREE.LoadingManager();
  // Only what is made from the file's own bytes: `checkVrm` has refused any
  // other address already, and this holds if the loader finds one elsewhere.
  manager.setURLModifier((url) => {
    if (url.startsWith("blob:") || url.startsWith("data:")) return url;
    failed.push("an address outside the file");
    return "data:,";
  });
  manager.onError = () => failed.push("a texture that could not be read");
  const loader = new GLTFLoader(manager);
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(bytes, "");
  const vrm = gltf.userData.vrm as VRM | undefined;
  // (GLTFLoader goes on without a texture it could not load.)
  if (!vrm || failed.length > 0) {
    disposeTemplate(gltf.scene);
    throw new Error(
      `VRM "${name}" was not loaded: ${failed[0] ?? "no VRM model was found in it"}`,
    );
  }
  removeColliders(vrm.scene);
  // Marked on the nodes themselves, so every clone has the marks.
  for (const [bone, { node }] of Object.entries(vrm.humanoid.rawHumanBones))
    node.userData[VRM_BONE_KEY] = bone;
  return vrm;
}

/** Spring bone colliders are objects among the bones that draw nothing, and
 *  only a simulation reads them. A static model runs none, and a clone of one
 *  has no shape and throws when the scene is measured. */
function removeColliders(root: THREE.Object3D): void {
  const colliders: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (object instanceof VRMSpringBoneCollider) colliders.push(object);
  });
  colliders.forEach((collider) => collider.removeFromParent());
}

/** An instance of its own: nodes, bones, morph weights and materials. The
 *  geometry and the textures are the template's. */
function instanceOf(template: THREE.Object3D): THREE.Object3D {
  const copy = cloneSkinned(template);
  const materials = new Map<THREE.Material, THREE.Material>();
  const own = (material: THREE.Material): THREE.Material => {
    let made = materials.get(material);
    if (!made) materials.set(material, (made = material.clone()));
    return made;
  };
  copy.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(own)
      : own(mesh.material);
  });
  // MToon puts its texture transforms in its shader when updated.
  for (const material of materials.values())
    (material as { update?: (delta: number) => void }).update?.(0);
  return copy;
}

/** Loads `files` into a library for `astToThreeJS(…, { vrm })`. */
export async function loadVrmLibrary(
  files: VrmFiles,
  options: VrmLoadOptions = {},
): Promise<LoadedVrmLibrary> {
  const {
    maxFileBytes = DEFAULT_MAX_VRM_BYTES,
    maxTotalBytes = DEFAULT_MAX_VRM_TOTAL_BYTES,
  } = options;
  const entries: [string, ArrayBuffer | Uint8Array][] =
    files instanceof Map
      ? [...(files as ReadonlyMap<string, ArrayBuffer | Uint8Array>)]
      : Object.entries(files);
  if (entries.length > MAX_VRM_FILES)
    throw new Error(`A VRM library holds at most ${MAX_VRM_FILES} files`);
  let total = 0;
  for (const [name, data] of entries) {
    total += data.byteLength;
    if (data.byteLength > maxFileBytes || total > maxTotalBytes)
      throw new Error(
        `VRM "${name}" was not loaded: it is too large (${data.byteLength} bytes; at most ${maxFileBytes} a file and ${maxTotalBytes} together)`,
      );
  }
  const templates = new Map<string, THREE.Object3D>();
  const dispose = (): void => {
    templates.forEach(disposeTemplate);
    templates.clear();
  };
  try {
    for (const [name, data] of entries)
      templates.set(name, (await loadOne(name, copyOf(data))).scene);
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    get names() {
      return [...templates.keys()];
    },
    create(name) {
      const template = templates.get(name);
      if (!template) throw new Error(`No VRM model "${name}" is loaded`);
      return instanceOf(template);
    },
    dispose,
  };
}
