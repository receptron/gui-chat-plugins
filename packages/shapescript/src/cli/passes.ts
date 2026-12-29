// The frames of `mulmo3d render --pass` and what `mulmo3d inspect` reads:
// the scene as its depths, its normals, its objects' ids, its shadows or
// its light alone.
//
// The model is drawn with its own materials, not with one in their place:
// what a material's vertex shader does (grass in the wind, a sea's swell,
// bones, instances) is what the pass shows, and what its fragment shader
// cuts away is cut away. Each material is given, the first time a pass is
// asked for, a few lines after its own `main` that write the pass's value
// in place of the colour when a uniform says so. Until a pass is asked for
// nothing is touched, and a frame drawn after one is the frame it was: the
// uniform is back at 0, and so is everything else a pass changes for its
// length (blending, what is hidden, layers, the background, the target).
//
// Depth, normals, ids and shadows are data, a pixel a surface: drawn with no
// antialiasing and no blending, the nearest surface of any opacity, without
// what is no surface (the sky, glows, the ground that only shows shadow) and
// without overlays. The lighting pass is the frame itself, `postprocess` and
// all, with every lit surface white and not metal.
import * as THREE from "three";
import { forgetBounds } from "../shapescript/pose";
import { MOST_OBJECTS, type ObjectEntry } from "./passData";

const NONE = 0;
const ID = 1;
const NORMALS = 2;
const SHADOWS = 3;
const LIGHTING = 4;
const DEPTH = 5;
/** What is drawn off the screen, a pixel a surface. */
export type DataPass = "depth" | "normals" | "shadows";
const DATA: Record<DataPass, number> = {
  depth: DEPTH,
  normals: NORMALS,
  shadows: SHADOWS,
};

const MAIN = /void\s+main\s*\(\s*(?:void)?\s*\)/;
const LIGHTS = "#include <lights_fragment_begin>";
const SURFACE = /#include <lights_(physical|phong|toon|lambert)_fragment>/;
const SHADOW_MAPS = "#include <shadowmap_pars_fragment>";
const SHADOW_MASK = "#include <shadowmask_pars_fragment>";

const HEAD = `uniform int mulmoPass;
uniform vec4 mulmoId;
uniform vec4 mulmoLens;
vec3 mulmoNormal;
`;

// `1 / gl_FragCoord.w` is the distance in front of a perspective camera,
// exactly as the vertex shader placed the surface: it is written as the bits
// of the float it is, a byte a channel. A surface with no normal of its own
// (an unlit one) has its face's, from how its place changes across the
// pixel.
const TAIL = `
void main() {
  mulmoMain();
  if (mulmoPass == ${NONE} || mulmoPass == ${LIGHTING}) return;
  float mulmoDepth = 1.0 / gl_FragCoord.w;
  if (mulmoPass == ${ID}) {
    gl_FragColor = mulmoId;
  } else if (mulmoPass == ${DEPTH}) {
    highp uint bits = floatBitsToUint(mulmoDepth);
    gl_FragColor = vec4(
      float(bits & 255u),
      float((bits >> 8) & 255u),
      float((bits >> 16) & 255u),
      float(bits >> 24)
    ) / 255.0;
  } else if (mulmoPass == ${SHADOWS}) {
    #ifdef MULMO_SHADOW
      gl_FragColor = vec4(vec3(getShadowMask()), 1.0);
    #else
      gl_FragColor = vec4(1.0);
    #endif
  } else {
    #ifdef MULMO_LIT
      vec3 facing = mulmoNormal;
    #else
      vec3 place = vec3(
        (gl_FragCoord.xy * mulmoLens.xy - 1.0) * mulmoLens.zw * mulmoDepth,
        -mulmoDepth
      );
      vec3 facing = cross(dFdx(place), dFdy(place));
    #endif
    facing = dot(facing, facing) > 0.0 ? normalize(facing) : vec3(0.0, 0.0, 1.0);
    gl_FragColor = vec4(facing * 0.5 + 0.5, 1.0);
  }
}
`;

/** A material's fragment shader (as `onBeforeCompile` has it, its chunks
 *  still named) with the passes after its `main`, or null for one this
 *  cannot be added to. */
export function passFragment(source: string): string | null {
  if (!MAIN.test(source) || source.includes("mulmoMain")) return null;
  let text = source.replace(MAIN, "void mulmoMain()");
  const lit = text.includes(LIGHTS);
  // The normal the lights are about to read: with its normal map, facing
  // the camera, in the camera's space.
  if (lit) text = text.replace(LIGHTS, `mulmoNormal = normal;\n${LIGHTS}`);
  // What the lights fall on: white and not metal, for the lighting pass.
  text = text.replace(
    SURFACE,
    (include, kind: string) =>
      `if (mulmoPass == ${LIGHTING}) { diffuseColor.rgb = vec3(1.0);${
        kind === "physical" ? " metalnessFactor = 0.0;" : ""
      } }\n${include}`,
  );
  let shadow = text.includes(SHADOW_MASK);
  if (!shadow && text.includes(SHADOW_MAPS)) {
    text = text.replace(SHADOW_MAPS, `${SHADOW_MAPS}\n${SHADOW_MASK}`);
    shadow = true;
  }
  return `${HEAD}${lit ? "#define MULMO_LIT\n" : ""}${
    shadow ? "#define MULMO_SHADOW\n" : ""
  }${text}\n${TAIL}`;
}

const isDrawable = (object: THREE.Object3D): boolean => {
  const one = object as Partial<THREE.Mesh & THREE.Line & THREE.Points> & {
    isSprite?: boolean;
  };
  return (
    one.isMesh === true ||
    one.isLine === true ||
    one.isPoints === true ||
    one.isSprite === true
  );
};

/** The objects of a model: every shape and group with a `name`, in the
 *  model's order, seen or not, and one more (named null, the last) for what
 *  is drawn under no name. `owner` says which object each drawn thing is:
 *  the nearest with a name, from itself up. What is switched off, or under
 *  something that is, is nobody's: it is not drawn. */
export function objectsOf(source: THREE.Object3D): {
  entries: ObjectEntry[];
  owner: Map<THREE.Object3D, number>;
} {
  const entries: ObjectEntry[] = [];
  const owner = new Map<THREE.Object3D, number>();
  const unnamed: THREE.Object3D[] = [];
  const walk = (
    object: THREE.Object3D,
    parent: number | null,
    shown: boolean,
  ): void => {
    let id = parent;
    if (object.name !== "") {
      id = entries.length + 1;
      entries.push({ id, name: object.name, parent, drawables: 0 });
    }
    const drawn = shown && object.visible;
    if (drawn && isDrawable(object)) {
      const entry = id === null ? undefined : entries[id - 1];
      if (entry) {
        entry.drawables++;
        owner.set(object, entry.id);
      } else unnamed.push(object);
    }
    for (const child of object.children) walk(child, id, drawn);
  };
  walk(source, null, true);
  if (unnamed.length) {
    const id = entries.length + 1;
    entries.push({ id, name: null, parent: null, drawables: unnamed.length });
    for (const object of unnamed) owner.set(object, id);
  }
  if (entries.length > MOST_OBJECTS)
    throw new Error(
      `${entries.length} objects are more than an id buffer's ${MOST_OBJECTS}`,
    );
  return { entries, owner };
}

/** What `createPasses` draws with. */
export interface PassStage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** The model: in the scene, or drawn there by a tree made beside it
   *  (`createModelDisplay`). */
  source: THREE.Object3D;
}

export interface Passes {
  /** The frame the stage now stands at, as a data pass: RGBA bytes, the top
   *  row first. `depth` is a float a pixel in those bytes (the distance in
   *  front of the camera; 0 for nothing), `normals` the camera-space normal
   *  as `n / 2 + 0.5` (alpha 0 for nothing), `shadows` grey: white in the
   *  light, black in every shadow. */
  data(pass: DataPass): Uint8Array;
  /** Which object is the nearest surface in each pixel (the top row first; 0
   *  for none), and the objects. */
  ids(probe?: boolean): { entries: ObjectEntry[]; ids: Uint32Array };
  /** Runs `draw` (the frame, as it is always drawn) with every lit surface
   *  white. */
  lighting(draw: () => void): void;
  dispose(): void;
}

const PARKED = 31;
const DRAWN = 1;

/** The passes of a stage. Nothing is made, and no material touched, until
 *  one is asked for. */
export function createPasses(stage: PassStage): Passes {
  const { renderer, scene, camera, source } = stage;
  const uniforms = {
    mulmoPass: { value: NONE },
    mulmoId: { value: new THREE.Vector4(0, 0, 0, 1) },
    mulmoLens: { value: new THREE.Vector4() },
  };
  /** True for a material that carries the passes. */
  const prepared = new WeakMap<THREE.Material, boolean>();
  let buffer: THREE.WebGLRenderTarget | undefined;
  const size = new THREE.Vector2();

  const prepare = (material: THREE.Material): boolean => {
    const known = prepared.get(material);
    if (known !== undefined) return known;
    const raw = material as Partial<THREE.RawShaderMaterial>;
    // (One that names its own output is not written to by another name.)
    const can = !raw.isRawShaderMaterial && raw.glslVersion !== THREE.GLSL3;
    if (can) {
      const compile = material.onBeforeCompile;
      const key = material.customProgramCacheKey;
      material.onBeforeCompile = function (shader, with_) {
        compile.call(this, shader, with_);
        const made = passFragment(shader.fragmentShader);
        if (!made) return;
        shader.fragmentShader = made;
        Object.assign(shader.uniforms, uniforms);
      };
      // Two materials alike but for what their own hooks do stay two
      // programs: three tells hooks apart by their text, and this one's is
      // the same on every material.
      material.customProgramCacheKey = function () {
        return `${key.call(this)}|mulmo-pass-1|${compile.toString()}`;
      };
      material.needsUpdate = true;
    }
    prepared.set(material, can);
    return can;
  };

  /** Every material that may be drawn, each with the passes if it can be. */
  const materials = (): THREE.Material[] => {
    const found = new Set<THREE.Material>();
    const gather = (object: THREE.Object3D): void => {
      const { material } = object as Partial<THREE.Mesh>;
      if (!material) return;
      for (const one of Array.isArray(material) ? material : [material])
        if (one?.isMaterial) found.add(one);
    };
    scene.traverse(gather);
    source.traverse(gather);
    for (const material of found) prepare(material);
    return [...found];
  };

  /** A surface: what writes depth and is not added as light is. The ground
   *  that only shows shadow is one in the shadow pass and nowhere else. */
  const isSurface = (material: THREE.Material, pass: number): boolean => {
    if (!prepared.get(material) || !material.visible) return false;
    if ((material as Partial<THREE.ShadowMaterial>).isShadowMaterial)
      return pass === SHADOWS;
    return (
      material.depthWrite &&
      (material.blending === THREE.NormalBlending ||
        material.blending === THREE.NoBlending)
    );
  };

  /** Draws surfaces only, as `pass`, into the buffer for as long as `body`
   *  runs, and answers what it left there (the top row first). */
  const surfaces = (pass: number, body: () => void): Uint8Array => {
    const all = materials();
    renderer.getDrawingBufferSize(size);
    if (!buffer || buffer.width !== size.x || buffer.height !== size.y) {
      buffer?.dispose();
      buffer = new THREE.WebGLRenderTarget(size.x, size.y, {
        depthBuffer: true,
      });
    }
    const kept = all.map((material) => ({
      material,
      blending: material.blending,
      visible: material.visible,
    }));
    const target = renderer.getRenderTarget();
    const clears = renderer.autoClear;
    const shadowed = renderer.shadowMap.autoUpdate;
    const colour = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    const { background } = scene;
    const bytes = new Uint8Array(size.x * size.y * 4);
    try {
      renderer.setRenderTarget(buffer);
      // The shadows as the lights now cast them, by everything that casts
      // one: before anything is hidden, and not again while it is.
      if (pass === SHADOWS) renderer.render(scene, camera);
      renderer.shadowMap.autoUpdate = false;
      for (const material of all)
        if (isSurface(material, pass)) material.blending = THREE.NoBlending;
        else material.visible = false;
      const { elements } = camera.projectionMatrix;
      uniforms.mulmoLens.value.set(
        2 / size.x,
        2 / size.y,
        1 / (elements[0] as number),
        1 / (elements[5] as number),
      );
      uniforms.mulmoPass.value = pass;
      scene.background = null;
      // Nothing is 0 in every pass but the shadows': no shadow is white.
      if (pass === SHADOWS) renderer.setClearColor(0xffffff, 1);
      else renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.autoClear = false;
      body();
      renderer.readRenderTargetPixels(buffer, 0, 0, size.x, size.y, bytes);
    } finally {
      uniforms.mulmoPass.value = NONE;
      for (const { material, blending, visible } of kept) {
        material.blending = blending;
        material.visible = visible;
      }
      scene.background = background;
      renderer.setClearColor(colour, alpha);
      renderer.autoClear = clears;
      renderer.shadowMap.autoUpdate = shadowed;
      renderer.setRenderTarget(target);
    }
    // (Read from the bottom row up.)
    const row = size.x * 4;
    const flipped = new Uint8Array(bytes.length);
    for (let y = 0; y < size.y; y++)
      flipped.set(
        bytes.subarray((size.y - 1 - y) * row, (size.y - y) * row),
        y * row,
      );
    return flipped;
  };

  return {
    data(pass) {
      return surfaces(DATA[pass], () => renderer.render(scene, camera));
    },
    ids(probe = false) {
      const { entries, owner } = objectsOf(source);
      const members = new Map<number, THREE.Object3D[]>();
      for (const [object, id] of owner) {
        const group = members.get(id);
        if (group) group.push(object);
        else members.set(id, [object]);
      }
      // The model itself is drawn, object by object, whatever stands in for
      // it in the scene: a run of instances may be many objects' meshes.
      const borrowed = source.parent === null;
      const masks = new Map<THREE.Object3D, number>();
      const park = (object: THREE.Object3D, layer: number): void => {
        if (!masks.has(object)) masks.set(object, object.layers.mask);
        object.layers.set(layer);
      };
      const eye = camera.layers.mask;
      let bytes: Uint8Array;
      try {
        if (borrowed) scene.add(source);
        source.updateMatrixWorld(true);
        // Only the object being drawn is on the layer the camera sees; the
        // lights are on every layer, so no program is built again for a
        // scene without them.
        scene.traverse((object) => {
          if (!(object as Partial<THREE.Light>).isLight) return;
          masks.set(object, object.layers.mask);
          object.layers.enableAll();
        });
        for (const object of owner.keys()) {
          park(object, PARKED);
          // (A bent mesh of the model was last measured at another pose.)
          if (borrowed && (object as Partial<THREE.SkinnedMesh>).isSkinnedMesh)
            forgetBounds(object as THREE.SkinnedMesh);
        }
        camera.layers.set(DRAWN);
        const drawIds = (skip?: Set<number>) =>
          surfaces(ID, () => {
            for (const [id, group] of members) {
              if (skip?.has(id)) continue;
              uniforms.mulmoId.value.set(
                (id >> 16) / 255,
                ((id >> 8) & 0xff) / 255,
                (id & 0xff) / 255,
                1,
              );
              for (const object of group) object.layers.set(DRAWN);
              renderer.render(scene, camera);
              for (const object of group) object.layers.set(PARKED);
            }
          });
        bytes = drawIds();
        if (probe) {
          // A zero ID count alone cannot distinguish occlusion from a tiny object.
          // Only mark a group outside if every culled drawable misses the frustum.
          const frustum = new THREE.Frustum().setFromProjectionMatrix(
            new THREE.Matrix4().multiplyMatrices(
              camera.projectionMatrix,
              camera.matrixWorldInverse,
            ),
          );
          for (const [id, group] of members) {
            const entry = entries[id - 1];
            if (entry)
              entry.outsideFrustum = group.every(
                (obj) => obj.frustumCulled && !frustum.intersectsObject(obj),
              );
          }

          // Remove all visible owners in one extra pass. Only a previously
          // unseen object now covering pixels is proven occluded. Deeper
          // layers can still be inconclusive.
          const visible = new Set<number>();
          const pixel = (data: Uint8Array, i: number) =>
            ((data[i] as number) << 16) |
            ((data[i + 1] as number) << 8) |
            (data[i + 2] as number);
          for (let i = 0; i < bytes.length; i += 4)
            visible.add(pixel(bytes, i));
          if (
            entries.some(
              (e) => e.drawables && !e.outsideFrustum && !visible.has(e.id),
            )
          ) {
            const uncovered = drawIds(visible);
            for (let i = 0; i < uncovered.length; i += 4) {
              const id = pixel(uncovered, i);
              const entry = entries[id - 1];
              if (entry && !entry.occluded && !visible.has(id)) {
                const frontId = pixel(bytes, i);
                if (!frontId) continue;
                entry.occluded = true;
                entry.occlusionSample = {
                  frontId,
                  x: (i / 4) % size.x,
                  y: Math.floor(i / 4 / size.x),
                };
              }
            }
          }
        }
      } finally {
        camera.layers.mask = eye;
        for (const [object, mask] of masks) object.layers.mask = mask;
        if (borrowed) scene.remove(source);
      }
      const ids = new Uint32Array(bytes.length / 4);
      for (let i = 0; i < ids.length; i++)
        ids[i] =
          ((bytes[i * 4] as number) << 16) |
          ((bytes[i * 4 + 1] as number) << 8) |
          (bytes[i * 4 + 2] as number);
      return { entries, ids };
    },
    lighting(draw) {
      materials();
      uniforms.mulmoPass.value = LIGHTING;
      try {
        draw();
      } finally {
        uniforms.mulmoPass.value = NONE;
      }
    },
    dispose() {
      buffer?.dispose();
      buffer = undefined;
    },
  };
}
