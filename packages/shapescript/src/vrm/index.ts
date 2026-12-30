// The `./vrm` entry: VRM 1.0 files a host already holds, loaded with
// `@pixiv/three-vrm` into the library `vrm "name"` places models from, and VRM
// Animation 1.0 files (named `*.vrma`) its `motion "name"` moves them by. For
// a page: textures are decoded by the browser. Nothing is fetched — the bytes
// are the caller's, and a file that refers elsewhere is refused.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  MToonMaterialLoaderPlugin,
  VRMExpression,
  VRMExpressionManager,
  VRMExpressionMaterialColorBind,
  VRMExpressionMorphTargetBind,
  VRMExpressionTextureTransformBind,
  VRMLoaderPlugin,
  VRMLookAtExpressionApplier,
  VRMSpringBoneCollider,
  VRMSpringBoneManager,
  VRMSpringBoneJoint,
  VRMUtils,
  type VRM,
  type VRMLookAt,
} from "@pixiv/three-vrm";
import {
  VRM_BONE_KEY,
  secondaryRigs,
  type VrmLibrary,
  type VrmMotion,
} from "../shapescript/vrm";
import {
  setVrmExpressions,
  VRM_FACE_PRESETS,
  type VrmExpressionLookAt,
} from "../shapescript/vrmFace";
import { checkVrm } from "./check";
import { loadVrma } from "./vrma";

export type { VrmLibrary, VrmMotion } from "../shapescript/vrm";

/** The files of a library, by the name a script asks for each by. A name
 *  ending `.vrma` is a VRM Animation; any other is a VRM model. */
export type VrmFiles =
  | Readonly<Record<string, ArrayBuffer | Uint8Array>>
  | ReadonlyMap<string, ArrayBuffer | Uint8Array>;

export interface VrmLoadOptions {
  /** Experimental local preview only. Keep disabled when publishing or reading shared files. */
  experimentalVrm0?: boolean;
  /** A WebGPU host can supply MToonNodeMaterial from @pixiv/three-vrm/nodes. */
  mtoonMaterialType?: typeof THREE.Material;
  /** The largest file taken. Default 64 MiB. */
  maxFileBytes?: number;
  /** The largest `.vrma` taken. Default 16 MiB. */
  maxMotionBytes?: number;
  /** The most all the files may hold together. Default 256 MiB. */
  maxTotalBytes?: number;
}

export interface LoadedVrmLibrary extends VrmLibrary {
  readonly motionNames: readonly string[];
  motion(name: string): VrmMotion;
  /** Frees the loaded files and their textures, which every instance draws:
   *  dispose of the models first (`disposeObject3D`). */
  dispose(): void;
}

export const DEFAULT_MAX_VRM_BYTES = 64 * 1024 * 1024;
export const DEFAULT_MAX_VRM_TOTAL_BYTES = 256 * 1024 * 1024;
export const DEFAULT_MAX_VRMA_BYTES = 16 * 1024 * 1024;
const MAX_VRM_FILES = 16;
const MAX_VRMA_FILES = 32;

const isMotion = (name: string): boolean => /\.vrma$/i.test(name);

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

async function loadOne(
  name: string,
  bytes: ArrayBuffer,
  { mtoonMaterialType: materialType, experimentalVrm0 }: VrmLoadOptions,
): Promise<VRM> {
  checkVrm(name, bytes, experimentalVrm0);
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
  loader.register(
    (parser) =>
      new VRMLoaderPlugin(
        parser,
        materialType
          ? {
              mtoonMaterialPlugin: new MToonMaterialLoaderPlugin(parser, {
                materialType,
              }),
            }
          : {},
      ),
  );
  const gltf = await loader.parseAsync(bytes, "");
  const vrm = gltf.userData.vrm as VRM | undefined;
  // (GLTFLoader goes on without a texture it could not load.)
  if (!vrm || failed.length > 0) {
    disposeTemplate(gltf.scene);
    throw new Error(
      `VRM "${name}" was not loaded: ${failed[0] ?? "no VRM model was found in it"}`,
    );
  }
  if (experimentalVrm0) VRMUtils.rotateVRM0(vrm);
  removeColliders(vrm.scene);
  // Marked on the nodes themselves, so every clone has the marks.
  for (const [bone, { node }] of Object.entries(vrm.humanoid.rawHumanBones))
    node.userData[VRM_BONE_KEY] = bone;
  return vrm;
}

/** Spring bone colliders are objects among the bones that draw nothing, and
 *  only a simulation reads them. A static model runs none, and a clone of one
 *  has no shape and throws when the scene is measured. */
const mounts = new WeakMap<THREE.Object3D, THREE.Object3D>();
function removeColliders(root: THREE.Object3D): void {
  const colliders: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (object instanceof VRMSpringBoneCollider) colliders.push(object);
  });
  colliders.forEach((collider) => {
    if (collider.parent) mounts.set(collider, collider.parent);
    collider.removeFromParent();
  });
}

type Updatable = THREE.Material & { update?: (delta: number) => void };

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
}

const LOOKS = ["lookLeft", "lookRight", "lookUp", "lookDown"] as const;

/** The gaze of a model whose `lookAt.type` is `expression`: undefined for one
 *  that turns eye bones, or has no look expression with anything to move. */
function expressionLookAt(
  lookAt: VRMLookAt | undefined,
  manager: VRMExpressionManager,
  apply: () => void,
): VrmExpressionLookAt | undefined {
  const applier = lookAt?.applier;
  if (!lookAt || !(applier instanceof VRMLookAtExpressionApplier))
    return undefined;
  const missing = LOOKS.filter(
    (name) => !manager.getExpression(name)?.binds.length,
  );
  if (missing.length === LOOKS.length) return undefined;
  const {
    rangeMapHorizontalOuter: side,
    rangeMapVerticalUp: up,
    rangeMapVerticalDown: down,
  } = applier;
  const degrees = (angle: number): number =>
    Math.abs(angle) * THREE.MathUtils.RAD2DEG;
  return {
    offset: lookAt.offsetFromHeadBone.clone(),
    missing,
    set(yaw, pitch, yawShare, pitchShare) {
      const across = side.map(degrees(yaw)) * yawShare;
      const along = (pitch > 0 ? up : down).map(degrees(pitch)) * pitchShare;
      manager.setValue("lookLeft", yaw > 0 ? across : 0);
      manager.setValue("lookRight", yaw < 0 ? across : 0);
      manager.setValue("lookUp", pitch > 0 ? along : 0);
      manager.setValue("lookDown", pitch < 0 ? along : 0);
      apply();
    },
  };
}

/** The template's expressions bound again to one instance's meshes and
 *  materials: the template's own binds would move the template. */
function bindExpressions(
  source: VRMExpressionManager,
  instance: THREE.Object3D,
  meshes: ReadonlyMap<THREE.Object3D, THREE.Mesh>,
  materials: ReadonlyMap<THREE.Material, THREE.Material>,
  lookAt: VRMLookAt | undefined,
): void {
  const manager = new VRMExpressionManager();
  manager.blinkExpressionNames = [...source.blinkExpressionNames];
  manager.mouthExpressionNames = [...source.mouthExpressionNames];
  manager.lookAtExpressionNames = [...source.lookAtExpressionNames];
  const textured = new Set<Updatable>();
  for (const from of source.expressions) {
    const expression = new VRMExpression(from.expressionName);
    expression.isBinary = from.isBinary;
    expression.overrideBlink = from.overrideBlink;
    expression.overrideMouth = from.overrideMouth;
    expression.overrideLookAt = from.overrideLookAt;
    for (const bind of from.binds) {
      if (bind instanceof VRMExpressionMorphTargetBind) {
        expression.addBind(
          new VRMExpressionMorphTargetBind({
            primitives: bind.primitives.flatMap(
              (mesh) => meshes.get(mesh) ?? [],
            ),
            index: bind.index,
            weight: bind.weight,
          }),
        );
      } else if (bind instanceof VRMExpressionMaterialColorBind) {
        const material = materials.get(bind.material);
        if (material)
          expression.addBind(
            new VRMExpressionMaterialColorBind({
              material,
              type: bind.type,
              targetValue: bind.targetValue,
              targetAlpha: bind.targetAlpha,
            }),
          );
      } else if (bind instanceof VRMExpressionTextureTransformBind) {
        const material = materials.get(bind.material) as Updatable | undefined;
        if (!material) continue;
        // The bind gives the material textures of its own to move; they go
        // when the material does.
        const before = new Set<unknown>(Object.values(material));
        expression.addBind(
          new VRMExpressionTextureTransformBind({
            material,
            offset: bind.offset,
            scale: bind.scale,
          }),
        );
        const own = Object.values(material).filter(
          (value) =>
            !before.has(value) && !!(value as THREE.Texture | null)?.isTexture,
        ) as THREE.Texture[];
        material.addEventListener("dispose", () =>
          own.forEach((texture) => texture.dispose()),
        );
        textured.add(material);
      }
    }
    manager.registerExpression(expression);
  }
  const apply = (): void => {
    manager.update();
    // MToon reads a texture's transform when updated.
    textured.forEach((material) => material.update?.(0));
  };
  const look = expressionLookAt(lookAt, manager, apply);
  setVrmExpressions(instance, {
    ...(look ? { lookAt: look } : {}),
    has: (name) => (manager.getExpression(name)?.binds.length ?? 0) > 0,
    isBinary: (name) => manager.getExpression(name)?.isBinary ?? false,
    set(weights) {
      for (const name of VRM_FACE_PRESETS)
        manager.setValue(name, weights.get(name) ?? 0);
      apply();
    },
  });
}

/** An instance of its own: nodes, bones, morph weights and materials. The
 *  geometry and the textures are the template's. */
function instanceOf({
  scene: template,
  springBoneManager,
  expressionManager,
  lookAt,
}: VRM): THREE.Object3D {
  const copy = cloneSkinned(template);
  const materials = new Map<THREE.Material, THREE.Material>();
  const own = (material: THREE.Material): THREE.Material => {
    let made = materials.get(material);
    if (!made) {
      made = material.clone();
      materials.set(material, made);
      // Compress only bright MToon highlights before display conversion.
      // One scale for all channels keeps skin hues under strong key lights.
      if ("isMToonMaterial" in made && made.isMToonMaterial) {
        const compile = made.onBeforeCompile.bind(made);
        const key = made.customProgramCacheKey.bind(made);
        made.customProgramCacheKey = () => key() + ":highlight-rolloff";
        made.onBeforeCompile = (shader, renderer) => {
          compile(shader, renderer);
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <tonemapping_fragment>",
            `#ifndef TONE_MAPPING
              float peak = max(max(gl_FragColor.r, gl_FragColor.g), gl_FragColor.b);
              if (peak > 0.55) {
                float excess = peak - 0.55;
                gl_FragColor.rgb *= (0.55 + 0.45 * excess / (0.45 + excess)) / peak;
              }
            #endif
            #include <tonemapping_fragment>`,
          );
        };
      }
    }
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
    (material as Updatable).update?.(0);
  if (expressionManager) {
    const copies = meshesOf(copy);
    const meshes = new Map(
      meshesOf(template).map((mesh, at) => [mesh, copies[at] as THREE.Mesh]),
    );
    bindExpressions(expressionManager, copy, meshes, materials, lookAt);
  }
  if (springBoneManager?.joints.size)
    secondaryRigs.set(copy, () => {
      // SkeletonUtils clones in traversal order. Rebind each joint and collider
      // to this instance and keep the shared template completely untouched.
      const originals: THREE.Object3D[] = [];
      template.traverse((n) => originals.push(n));
      const clones = new Map<THREE.Object3D, THREE.Object3D>();
      let index = 0;
      copy.traverse((n) => clones.set(originals[index++] as THREE.Object3D, n));
      const solver = new VRMSpringBoneManager();
      const colliders = new Map<VRMSpringBoneCollider, VRMSpringBoneCollider>();
      for (const joint of springBoneManager.joints) {
        const bone = clones.get(joint.bone);
        if (!bone || bone.userData[VRM_BONE_KEY]) continue;
        const groups = joint.colliderGroups.map((g) => ({
          colliders: g.colliders.flatMap((c) => {
            const mount = mounts.get(c);
            const parent = mount && clones.get(mount);
            if (!parent) return [];
            let own = colliders.get(c);
            if (!own) {
              own = new VRMSpringBoneCollider(c.shape);
              own.position.copy(c.position);
              own.quaternion.copy(c.quaternion);
              own.scale.copy(c.scale);
              parent.add(own);
              colliders.set(c, own);
            }
            return [own];
          }),
        }));
        const made = new VRMSpringBoneJoint(
          bone,
          joint.child ? (clones.get(joint.child) ?? null) : null,
          { ...joint.settings },
          groups,
        );
        if (joint.center) made.center = clones.get(joint.center) ?? null;
        solver.addJoint(made);
      }
      return {
        bones: [...solver.joints].map((j) => j.bone),
        start: () => solver.setInitState(),
        step: (dt) => solver.update(dt),
        dispose: () => colliders.forEach((c) => c.removeFromParent()),
      };
    });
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
    maxMotionBytes = DEFAULT_MAX_VRMA_BYTES,
  } = options;
  const entries: [string, ArrayBuffer | Uint8Array][] =
    files instanceof Map
      ? [...(files as ReadonlyMap<string, ArrayBuffer | Uint8Array>)]
      : Object.entries(files);
  const motionCount = entries.filter(([name]) => isMotion(name)).length;
  if (entries.length - motionCount > MAX_VRM_FILES)
    throw new Error(`A VRM library holds at most ${MAX_VRM_FILES} models`);
  if (motionCount > MAX_VRMA_FILES)
    throw new Error(`A VRM library holds at most ${MAX_VRMA_FILES} motions`);
  let total = 0;
  for (const [name, data] of entries) {
    total += data.byteLength;
    const most = isMotion(name) ? maxMotionBytes : maxFileBytes;
    if (data.byteLength > most || total > maxTotalBytes)
      throw new Error(
        `VRM "${name}" was not loaded: it is too large (${data.byteLength} bytes; at most ${most} a file and ${maxTotalBytes} together)`,
      );
  }
  const templates = new Map<string, VRM>();
  const motions = new Map<string, VrmMotion>();
  const dispose = (): void => {
    templates.forEach(({ scene }) => disposeTemplate(scene));
    templates.clear();
    motions.clear();
  };
  try {
    for (const [name, data] of entries)
      if (isMotion(name)) motions.set(name, loadVrma(name, copyOf(data)));
      else templates.set(name, await loadOne(name, copyOf(data), options));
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
    get motionNames() {
      return [...motions.keys()];
    },
    motion(name) {
      const motion = motions.get(name);
      if (!motion) throw new Error(`No VRM Animation "${name}" is loaded`);
      return motion;
    },
    dispose,
  };
}
