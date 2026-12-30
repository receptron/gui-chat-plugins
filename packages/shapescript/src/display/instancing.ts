// What a viewer draws for a model: the model itself, or, where shapes repeat,
// a tree beside it in which each run of repeats is one `InstancedMesh` (one
// draw call for them all, with a matrix an instance). The plugin's View and
// the MCP view share it.
//
// Display only. The model (the "source") is never changed and never drawn in
// two places: its report, its size, the camera's fit, the ground under it and
// every export read the source, as they did. The tree made here borrows the
// source's geometries and materials. It owns its objects, instance matrices
// and geometry carrying per-instance seeds. Dispose of the source as before.
// `dispose` here gives back only what this made.
//
// What repeats: meshes with the same geometry and the same material, by
// object (a `scatter`'s copies) or by content (a loop that builds the same
// box again: `export/share.ts`, which an export shares by too). What is left
// as it is, each a mesh of its own: anything drawn in an order (a material
// that is not opaque), a material with a shader of its own (a projected
// texture, wood grain, noise: they measure the mesh's own matrix), a
// mirrored or skewed placement (an instance cannot
// flip its faces, and a skew bends its normals), and anything not placed
// by finite numbers.
//
// Moving meshes keep a stand-in updated by sync. The WebGPU stage can
// also move a whole run with a translation-only animation track.
import * as THREE from "three";
import { LeafLOD, ScreenLOD } from "../shapescript/screenLod";
export { setLodViewport } from "../shapescript/screenLod";
import { ProjectedGroup } from "./projected";
import { instanceSurface } from "../shapescript/glslMaterial";
import { windBatch } from "../shapescript/scatterWind";
import { createSharer } from "../export/share";
import { refractionOf } from "../shapescript/refraction";
import { forgetBounds } from "../shapescript/pose";
import { outlinesOf } from "./outline";
import { skyOf } from "../shapescript/sky";
import { particlesOf } from "../shapescript/particles";
import { skinsOf } from "../shapescript/skin";
import { animationOf } from "../shapescript/pose";
import { swarmObjectsOf } from "../shapescript/swarmScene";
import { movedRoots } from "./playback";

/** The fewest meshes that are drawn as one. */
export const MIN_INSTANCES = 2;

/** The name of the tree drawn in a model's place, and of each run in it. */
export const DISPLAY_NAME = "shapescript-display";
export const INSTANCES_NAME = "shapescript-instances";

/** How far from square two axes of a placement may be, as the cosine of the
 *  angle between them, and still be drawn as an instance. */
const SKEW = 1e-6;

export interface ModelDisplayOptions {
  /** False draws the model itself, whatever repeats in it. */
  instancing?: boolean;
  /** In place of `MIN_INSTANCES`. */
  minInstances?: number;
  /** The WGSL stage can also shade instanced Surface materials. */
  webgpu?: boolean;
}

export interface ModelDisplayStats {
  /** The objects of the model that are drawn: a draw call each (and one
   *  more for each further material of a mesh), drawn as they are. */
  drawables: number;
  /** The objects drawn in their place: the runs, and the rest one by one. */
  drawn: number;
  /** The runs, and the meshes drawn in them. */
  batches: number;
  instances: number;
}

export interface ModelDisplay {
  /** The model, as it was handed in. */
  readonly source: THREE.Object3D;
  /** What goes in the scene: the source itself where nothing repeats (or
   *  nothing could be drawn another way), else the tree made beside it. */
  readonly object: THREE.Object3D;
  readonly stats: ModelDisplayStats;
  /** The object of the source that a hit on `object` is a hit on: for what
   *  a `Raycaster` answered from `object`, pass its `object` and its
   *  `instanceId`. Null for an object that is not this display's. */
  sourceOf(object: THREE.Object3D, instanceId?: number): THREE.Object3D | null;
  /** Brings what is drawn up to the model's pose, after a `seekPose` of the
   *  source: only what an `animate` block moves is touched. Nothing to do for
   *  a model that does not move. */
  sync(): void;
  /** Frees instance buffers and any seeded geometry. Remove `object` from
   *  the scene first. The caller still owns the source and its resources. */
  dispose(): void;
}

const isMesh = (object: THREE.Object3D): object is THREE.Mesh =>
  (object as THREE.Mesh).isMesh === true;

/** Duck-typed, as everywhere here: a bundle may hold a three of its own. */
function isDrawable(object: THREE.Object3D): boolean {
  const one = object as Partial<THREE.Mesh & THREE.Line & THREE.Points> & {
    isSprite?: boolean;
  };
  return (
    one.isMesh === true ||
    one.isLine === true ||
    one.isPoints === true ||
    one.isSprite === true
  );
}

/** Something that only holds others, and is nothing on the screen itself. */
const isHolder = (object: THREE.Object3D): boolean =>
  object.type === "Group" || object.type === "Object3D";

const hooked = (object: object): boolean =>
  Object.hasOwn(object, "onBeforeRender") ||
  Object.hasOwn(object, "onAfterRender") ||
  Object.hasOwn(object, "onBeforeShadow") ||
  Object.hasOwn(object, "onAfterShadow");

/** The model's drawn objects, in the order they are met, or null where
 *  something in it is not for this to redraw: an object of a kind unknown
 *  here, a group drawn in an order of its own, or a callback on an object. */
function drawablesOf(
  source: THREE.Object3D,
  levels: Map<THREE.Object3D, THREE.Object3D>,
  projected: Set<ScreenLOD>,
): THREE.Object3D[] | null {
  const drawables: THREE.Object3D[] = [];
  const animation = animationOf(source);
  const toggled = new Set<THREE.Object3D>();
  if (animation?.duration)
    for (const track of animation.tracks)
      if (track.visibility) toggled.add(track.target);
  let known = true;
  const walk = (object: THREE.Object3D, level?: THREE.Object3D): void => {
    // As the renderer does: nothing under an object out of sight is drawn.
    if (!known || (!object.visible && object !== level && !toggled.has(object)))
      return;
    if (object instanceof ScreenLOD) {
      if (level && !(object instanceof LeafLOD)) {
        known = false;
        return;
      }
      projected.add(object);
      for (const entry of object.levels) walk(entry.object, entry.object);
      return;
    }
    if (level) levels.set(object, level);
    if (isDrawable(object)) {
      if (hooked(object)) known = false;
      drawables.push(object);
    } else if (!isHolder(object) || object.renderOrder !== 0) known = false;
    for (const child of object.children) walk(child, level);
  };
  walk(source);
  return known ? drawables : null;
}

/** True for a material every instance can be drawn with at once: opaque
 *  (what is not is drawn back to front, object by object), and with no
 *  shader of its own. */
function plainMaterial(
  material: THREE.Material | THREE.Material[],
  webgpu: boolean,
): boolean {
  // (A boolean's result: a material for each part of the one geometry.)
  if (Array.isArray(material))
    return (
      material.length > 0 && material.every((m) => plainMaterial(m, webgpu))
    );
  if (!material?.isMaterial) return false;
  return (
    material.visible &&
    !material.transparent &&
    !refractionOf(material) &&
    material.opacity >= 1 &&
    material.blending === THREE.NormalBlending &&
    material.depthTest &&
    material.depthWrite &&
    material.colorWrite &&
    !material.alphaHash &&
    !material.alphaToCoverage &&
    (material.userData.impostor === true ||
      windBatch(material) !== undefined ||
      instanceSurface(material, webgpu) ||
      (!Object.hasOwn(material, "onBeforeCompile") &&
        !Object.hasOwn(material, "customProgramCacheKey")))
  );
}

function plainGeometry(geometry: THREE.BufferGeometry): boolean {
  if (geometry?.isBufferGeometry !== true) return false;
  const position = geometry.getAttribute("position");
  if (!position || Object.keys(geometry.morphAttributes).length > 0)
    return false;
  // Drawn whole (a boolean's result says so with the count itself).
  const { start, count } = geometry.drawRange;
  return start === 0 && count >= (geometry.index?.count ?? position.count);
}

/** True for a placement an instance can have: finite, not mirrored, not
 *  flattened, and with its three axes square to each other. (An instance's
 *  normals are turned by its axes, each divided by its length squared: right
 *  for a turn and a scale along the shape's own axes, wrong for a skew. And
 *  which side of a triangle is its front is told once for all instances.) */
export function instanceable(matrix: THREE.Matrix4): boolean {
  const e = matrix.elements;
  for (const value of e) if (!Number.isFinite(Math.fround(value))) return false;
  if (e[3] !== 0 || e[7] !== 0 || e[11] !== 0 || e[15] !== 1) return false;
  const [xx, xy, xz] = [e[0], e[1], e[2]] as [number, number, number];
  const [yx, yy, yz] = [e[4], e[5], e[6]] as [number, number, number];
  const [zx, zy, zz] = [e[8], e[9], e[10]] as [number, number, number];
  const x = Math.hypot(xx, xy, xz);
  const y = Math.hypot(yx, yy, yz);
  const z = Math.hypot(zx, zy, zz);
  // (In the 32-bit numbers an instance's matrix is kept in.)
  if (!(Math.fround(x * x) > 0 && Math.fround(y * y) > 0)) return false;
  if (!(Math.fround(z * z) > 0)) return false;
  if (!(matrix.determinant() > 0)) return false;
  return (
    Math.abs(xx * yx + xy * yy + xz * yz) <= SKEW * x * y &&
    Math.abs(yx * zx + yy * zy + yz * zz) <= SKEW * y * z &&
    Math.abs(zx * xx + zy * xy + zz * xz) <= SKEW * z * x
  );
}

/** True for a mesh that may be one of a run. */
function batchable(
  object: THREE.Object3D,
  webgpu: boolean,
): object is THREE.Mesh {
  if (!isMesh(object)) return false;
  const kind = object as Partial<
    THREE.InstancedMesh & THREE.SkinnedMesh & THREE.BatchedMesh
  >;
  return (
    kind.isInstancedMesh !== true &&
    kind.isSkinnedMesh !== true &&
    kind.isBatchedMesh !== true &&
    object.children.length === 0 &&
    object.layers.mask === 1 &&
    object.renderOrder === 0 &&
    object.morphTargetInfluences === undefined &&
    ((object.customDepthMaterial === undefined &&
      object.customDistanceMaterial === undefined) ||
      (!Array.isArray(object.material) &&
        (object.material.userData.impostor === true ||
          windBatch(object.material) !== undefined))) &&
    plainGeometry(object.geometry) &&
    plainMaterial(object.material, webgpu) &&
    instanceable(object.matrixWorld)
  );
}

/** The meshes that may be drawn as one, in runs: the same geometry and the
 *  same material (by object, or by content), casting and taking shadow alike.
 *  Only a geometry as long as another is read through, so a model of shapes
 *  that are each their own is not read at all. */
function runsOf(
  drawables: readonly THREE.Object3D[],
  moving: ReadonlySet<THREE.Object3D>,
  levels: ReadonlyMap<THREE.Object3D, THREE.Object3D>,
  translated: ReadonlyMap<THREE.Object3D, THREE.Object3D>,
  webgpu: boolean,
): THREE.Mesh[][] {
  const candidates = drawables
    .filter((m): m is THREE.Mesh => batchable(m, webgpu))
    .filter((mesh) => !moving.has(mesh) || translated.has(mesh));
  const sized = new Map<string, Set<THREE.BufferGeometry>>();
  const sizeOf = (geometry: THREE.BufferGeometry): string =>
    `${geometry.getAttribute("position").count}/${geometry.index?.count ?? -1}`;
  for (const { geometry } of candidates) {
    const size = sizeOf(geometry);
    sized.set(size, (sized.get(size) ?? new Set()).add(geometry));
  }
  const sharer = createSharer();
  const ids = new Map<object, number>();
  const idOf = (one: object): number => {
    const id = ids.get(one) ?? ids.size;
    ids.set(one, id);
    return id;
  };
  const runs = new Map<string, THREE.Mesh[]>();
  for (const mesh of candidates) {
    const { geometry } = mesh;
    const alone = (sized.get(sizeOf(geometry))?.size ?? 1) === 1;
    const shape = alone ? geometry : sharer.geometry(geometry);
    const materials = [mesh.material].flat().map((material) =>
      idOf(
        // Shared shader instances must retain the very same uniforms.
        material.userData.impostor === true || instanceSurface(material, webgpu)
          ? material
          : (windBatch(material)?.prototype ?? sharer.material(material)),
      ),
    );
    const key = `${translated.get(mesh)?.id}/${levels.has(mesh)}/${idOf(shape)}/${materials.join(",")}/${mesh.castShadow}/${mesh.receiveShadow}/${mesh.frustumCulled}`;
    const run = runs.get(key);
    if (run) run.push(mesh);
    else runs.set(key, [mesh]);
  }
  return [...runs.values()];
}

/** One run as the mesh that draws it. It stands at the middle of its
 *  instances, and each matrix is told from there: the matrices are 32-bit,
 *  and a run far from the origin would otherwise lose its small places. */
function instancesOf(run: readonly THREE.Mesh[]): THREE.InstancedMesh {
  const first = run[0] as THREE.Mesh;
  const wind = Array.isArray(first.material)
    ? undefined
    : windBatch(first.material);
  // The display owns the extra attribute. Never attach it to the source,
  // which may also be drawn directly or used in another run.
  let geometry = first.geometry;
  if (wind?.seed !== undefined) {
    geometry = first.geometry.clone();
    const seeds = Float32Array.from(
      run,
      (mesh) => windBatch(mesh.material as THREE.Material)?.seed ?? 0,
    );
    geometry.setAttribute(
      "groveSeed",
      new THREE.InstancedBufferAttribute(seeds, 1),
    );
  }
  const drawn = new THREE.InstancedMesh(geometry, first.material, run.length);
  if (geometry !== first.geometry)
    drawn.addEventListener("dispose", () => geometry.dispose());
  const middle = new THREE.Vector3();
  const place = new THREE.Vector3();
  for (const mesh of run)
    middle.add(place.setFromMatrixPosition(mesh.matrixWorld));
  middle.divideScalar(run.length);
  const back = new THREE.Matrix4().makeTranslation(
    -middle.x,
    -middle.y,
    -middle.z,
  );
  const matrix = new THREE.Matrix4();
  run.forEach((mesh, index) => {
    drawn.setMatrixAt(index, matrix.multiplyMatrices(back, mesh.matrixWorld));
  });
  drawn.name = INSTANCES_NAME;
  drawn.position.copy(middle);
  drawn.castShadow = first.castShadow;
  drawn.receiveShadow = first.receiveShadow;
  drawn.frustumCulled = first.frustumCulled;
  drawn.matrixAutoUpdate = false;
  drawn.updateMatrix();
  // What the renderer leaves out of sight by, and a ray is tried against.
  drawn.computeBoundingBox();
  drawn.computeBoundingSphere();
  if (!Array.isArray(first.material) && first.material.userData.impostor) {
    drawn.customDepthMaterial = first.customDepthMaterial;
    drawn.customDistanceMaterial = first.customDistanceMaterial;
  }
  if (wind && drawn.boundingSphere) {
    drawn.customDepthMaterial = first.customDepthMaterial;
    drawn.customDistanceMaterial = first.customDistanceMaterial;
    drawn.boundingSphere.radius += wind.amplitude;
    drawn.frustumCulled = true;
  }
  return drawn;
}

/** An object of the model again, alone, where the model has it. */
function standIn(object: THREE.Object3D): THREE.Object3D {
  const copy = object.clone(false);
  copy.customDepthMaterial = object.customDepthMaterial;
  copy.customDistanceMaterial = object.customDistanceMaterial;
  copy.matrixAutoUpdate = false;
  copy.matrix.copy(object.matrixWorld);
  return copy;
}

/** What to draw for `source`. See the top of this file. */
export function createModelDisplay(
  source: THREE.Object3D,
  options: ModelDisplayOptions = {},
): ModelDisplay {
  const display = displayOf(source, options);
  // A model's `particles` are drawn beside it (`particles.ts`), each block
  // one instanced mesh whose matrices its seeks write: in one group with
  // what is drawn of the model, which is the model itself or the tree here.
  // So are the ink lines of its `toon` shapes (`outline.ts`).
  const particles = particlesOf(source)?.object;
  const outlines = outlinesOf(display.object);
  const sky = skyOf(source);
  if (!particles && !outlines && !sky) return display;
  const stage = new THREE.Group();
  stage.name = STAGE_NAME;
  stage.add(display.object);
  if (particles) stage.add(particles);
  if (sky) stage.add(sky.object);
  if (outlines) stage.add(outlines.group);
  return {
    source,
    object: stage,
    stats: display.stats,
    sourceOf: (object, instanceId) => display.sourceOf(object, instanceId),
    sync: () => display.sync(),
    dispose() {
      stage.removeFromParent();
      stage.clear();
      outlines?.dispose();
      sky?.dispose();
      display.dispose();
    },
  };
}

/** The name of the group a model with `particles` is drawn in. */
export const STAGE_NAME = "shapescript-stage";

function displayOf(
  source: THREE.Object3D,
  options: ModelDisplayOptions,
): ModelDisplay {
  const least = Math.max(2, options.minInstances ?? MIN_INSTANCES);
  const sources = new Map<THREE.Object3D, THREE.Object3D | THREE.Mesh[]>();
  const made: THREE.InstancedMesh[] = [];
  // clone(false) snapshots instance buffers. A swarm keeps writing to the
  // originals, even when no ordinary animation track moves its parent.
  const live: [THREE.InstancedMesh, THREE.InstancedMesh][] = [];
  function syncInstances(): void {
    for (const [copy, original] of live) {
      copy.instanceMatrix = original.instanceMatrix;
      copy.instanceColor = original.instanceColor;
      copy.count = original.count;
      copy.boundingBox = original.boundingBox;
      copy.boundingSphere = original.boundingSphere;
    }
  }

  const asItIs = (drawables: number): ModelDisplay => ({
    source,
    object: source,
    stats: { drawables, drawn: drawables, batches: 0, instances: 0 },
    sourceOf(object) {
      for (let at: THREE.Object3D | null = object; at; at = at.parent)
        if (at === source) return object;
      return null;
    },
    // (The model itself is in the scene: the renderer reads its pose.)
    sync() {},
    dispose() {},
  });

  // (Where each object is, whether or not the model is in a scene.)
  source.updateMatrixWorld(true);
  const levels = new Map<THREE.Object3D, THREE.Object3D>();
  const projected = new Set<ScreenLOD>();
  const drawables =
    options.instancing === false
      ? null
      : drawablesOf(source, levels, projected);
  if (!drawables) {
    let count = 0;
    source.traverseVisible((object) => {
      if (isDrawable(object)) count++;
    });
    return asItIs(count);
  }
  const roots = movedRoots(source);
  const moving = new Set<THREE.Object3D>();
  for (const moved of roots) moved.traverse((object) => moving.add(object));
  if (
    [...projected].some((lod) => moving.has(lod)) ||
    [...moving].some((m) => levels.has(m))
  )
    return asItIs(drawables.length);
  // A translation leaves every instance matrix relative to the batch
  // unchanged. Keep independently animated descendants out of the run.
  const translated = new Map<THREE.Object3D, THREE.Object3D>();
  if (options.webgpu && roots.length) {
    const tracks = animationOf(source)?.tracks ?? [];
    const targets = new Set(swarmObjectsOf(source));
    const eligible = new Set(roots);
    for (const { target } of tracks) {
      if (targets.has(target)) eligible.delete(target);
      targets.add(target);
    }
    for (const track of tracks) {
      const { target, position, orientation, size, turn, visibility } = track;
      if (
        !position ||
        orientation ||
        size ||
        turn ||
        visibility ||
        !eligible.has(target)
      )
        continue;
      const visit = (node: THREE.Object3D) => {
        if (targets.has(node)) return;
        if (isMesh(node)) translated.set(node, target);
        node.children.forEach(visit);
      };
      target.children.forEach(visit);
    }
  }
  const runs = runsOf(
    drawables,
    moving,
    levels,
    translated,
    !!options.webgpu,
  ).filter((run) => run.length >= least);
  if (runs.length === 0) return asItIs(drawables.length);

  const screen = projected.size ? new ProjectedGroup(projected) : undefined;
  const root = screen ?? new THREE.Group();
  root.name = DISPLAY_NAME;
  root.matrixAutoUpdate = false;
  // Flattened copies need to inherit their moving ancestors' visibility.
  const switches = animationOf(source)?.tracks.some((t) => t.visibility);
  function shown(obj: THREE.Object3D | null) {
    for (; obj; obj = obj.parent) if (!obj.visible) return false;
    return true;
  }
  const translatedRuns: [THREE.Object3D, THREE.Object3D, THREE.Vector3][] = [];
  const followers: [THREE.Object3D, THREE.Object3D][] = [];
  /** The stand-ins that bend: each reads the model's own bones, which move
   *  whether or not the mesh itself does. */
  const skins: THREE.SkinnedMesh[] = [];
  try {
    const runOf = new Map<THREE.Object3D, THREE.Mesh[]>();
    for (const run of runs) for (const mesh of run) runOf.set(mesh, run);
    const done = new Set<THREE.Mesh[]>();
    // In the model's own order: what is drawn first of two as far away.
    for (const object of drawables) {
      const run = runOf.get(object);
      if (run && done.has(run)) continue;
      const drawn = run ? instancesOf(run) : standIn(object);
      if (run) {
        done.add(run);
        made.push(drawn as THREE.InstancedMesh);
      }
      if (!run && (object as THREE.InstancedMesh).isInstancedMesh) {
        live.push([
          drawn as THREE.InstancedMesh,
          object as THREE.InstancedMesh,
        ]);
        made.push(drawn as THREE.InstancedMesh);
      }
      const level = levels.get(object);
      if (screen && level && run)
        sources.set(
          drawn,
          screen.run(drawn as THREE.InstancedMesh, run, levels),
        );
      else {
        if (screen && level) screen.single(drawn, level);
        sources.set(drawn, run ?? object);
      }
      const target = run && translated.get(object);
      if (target) {
        const offset = drawn.position
          .clone()
          .sub(new THREE.Vector3().setFromMatrixPosition(target.matrixWorld));
        translatedRuns.push([drawn, target, offset]);
      } else if (moving.has(object)) {
        if (switches) drawn.visible = shown(object);
        followers.push([drawn, object]);
      }
      root.add(drawn);
    }
    syncInstances();
    root.updateMatrixWorld(true);
    skins.push(...skinsOf(root));
  } catch {
    // (An object that cannot be copied.) Nothing of the model was changed.
    for (const drawn of made) drawn.dispose();
    return asItIs(drawables.length);
  }

  return {
    source,
    object: root,
    stats: {
      drawables: drawables.length,
      drawn: root.children.length,
      batches: runs.length,
      instances: runs.reduce((sum, run) => sum + run.length, 0),
    },
    sourceOf(object, instanceId) {
      const from = sources.get(object);
      if (!Array.isArray(from)) return from ?? null;
      return (instanceId === undefined ? undefined : from[instanceId]) ?? null;
    },
    sync() {
      syncInstances();
      if (roots.length === 0) return;
      // The model is not in the scene, so nothing else reads its pose.
      for (const moved of roots) moved.updateWorldMatrix(false, true);
      for (const [drawn, target, offset] of translatedRuns) {
        drawn.position.setFromMatrixPosition(target.matrixWorld).add(offset);
        drawn.updateMatrix();
      }
      for (const [drawn, object] of followers) {
        if (switches) drawn.visible = shown(object);
        drawn.matrix.copy(object.matrixWorld);
        drawn.matrixWorldNeedsUpdate = true;
      }
      for (const skin of skins) forgetBounds(skin);
    },
    dispose() {
      root.removeFromParent();
      root.clear();
      for (const drawn of made) drawn.dispose();
      made.length = 0;
      live.length = 0;
      followers.length = 0;
      translatedRuns.length = 0;
      skins.length = 0;
      screen?.release();
      sources.clear();
    },
  };
}
