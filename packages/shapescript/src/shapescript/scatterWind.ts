import { instanceSurface, inheritInstanceGlsl } from "./glslMaterial";
import * as THREE from "three";

export type ScatterWind = {
  direction: [number, number, number];
  amplitude: number;
  period: number;
  wavelength: number;
  stiffness: number;
  gust?: number;
  /** Validated vertex program from the ShapeScript GLSL checker. */
  deform?: string;
  params?: [number, number, number, number];
};

// Only the wind wrapper on an otherwise plain material is instance-aware.
// Its prototype-space uniforms must never be merged by material appearance.
// Seeded copies still carry a uniform for drawing the source directly.
// Only copies made by the same installer from the same prototype mesh can
// share all remaining uniforms, including the root and the scene clock.
type WindBatch = {
  amplitude: number;
  prototype: THREE.Matrix4;
  seed: number | undefined;
};
const batchable = new WeakMap<THREE.Material, WindBatch>();
export function windBatch(material: THREE.Material) {
  return batchable.get(material);
}

const header = `
#ifdef USE_INSTANCING
  attribute float groveSeed;
#else
  uniform float groveSeed;
#endif
uniform vec3 groveDirection;
uniform vec4 groveBend; // amplitude, period, wavelength, stiffness
uniform float groveTime;
uniform vec3 groveOrigin;
uniform vec4 groveHeight;
`;

// One phase per plant, including all meshes in the crown. Compute motion in
// world units and map it back before projection so lighting, shadow coords,
// clipping and the shadow maps themselves all read the bent position.
const placement = `
mat4 groveWorld = modelMatrix;
#ifdef USE_INSTANCING
  groveWorld *= instanceMatrix;
#endif
vec3 groveRoot = (groveWorld * vec4(groveOrigin, 1.0)).xyz;
`;

// Analytical equivalent of vegetation.ts's sampled root field. Evaluate
// only on opted-in programs, including their depth and distance passes.
const gustWave = `
  vec3 side = vec3(-groveDirection.z, 0., groveDirection.x);
  float z = dot(groveRoot, side);
  float phase = grovePhase * 6.28318530718 + .52 * sin(.91 * z)
      + .28 * sin(1.7 * z + .55 * dot(groveRoot, groveDirection));
  float front = pow(max(0., .5 + .5 * cos(phase)), 5.);
  float speed = .88 * (.14 + .92 * front + .07 * sin(4. * phase + 2. * z));
  vec3 flow = normalize(groveDirection + side * (.35 * sin(2. * phase + z))) * speed;
  sway = mix(sway, flow, groveGust);
`;

const bend = (gust: boolean) => `
float grovePhase = fract(groveTime / groveBend.y) - dot(groveRoot, groveDirection) / groveBend.z;
float groveH = clamp(dot(groveHeight, vec4(position, 1.0)), 0.0, 1.0);
vec3 groveOffset = vec3(0.0);
if (groveH > 0.0 && determinant(mat3(groveWorld)) != 0.0) {
  vec3 sway = groveDirection * sin(6.28318530718 * grovePhase);
  ${gust ? gustWave : ""}
  groveOffset = inverse(mat3(groveWorld)) * sway
              * (groveBend.x * pow(groveH, groveBend.w));
}
`;

// A vertex program returns a world-space displacement. Bound it before
// converting to mesh space, including when length(offset) would overflow.
const boundedOffset = `
vec3 groveDelta(vec3 pointAt, vec3 originAt, vec3 normalAt, float idAt) {
  vec3 delta = deform(pointAt, originAt, normalAt, groveParams, groveTime, idAt);
  if (any(isnan(delta)) || any(isinf(delta))) return vec3(0.0);
  float peak = max(max(abs(delta.x),abs(delta.y)),abs(delta.z));
  if (peak == 0.0) return vec3(0.0);
  vec3 scaled = delta / peak;
  return scaled * min(peak, groveBend.x / length(scaled));
}
`;

// Sample the same bounded field along two orthogonal world tangents. Keep
// the root, input normal, seed and clock fixed. Work with differences of
// offsets so distant roots don't lose small bends to float cancellation.
const normalProbe = `
  vec3 axis = abs(groveNormal.y) < 0.9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.);
  vec3 u = normalize(cross(axis, groveNormal));
  vec3 v = cross(groveNormal, u);
  float stepSize = max(0.00001, 0.0001 * max(length(grovePoint), min(1., groveBend.x)));
  vec3 du = u + (groveDelta(grovePoint + stepSize*u, groveRoot, groveNormal, groveSeed) - offsetAt) / stepSize;
  vec3 dv = v + (groveDelta(grovePoint + stepSize*v, groveRoot, groveNormal, groveSeed) - offsetAt) / stepSize;
  vec3 bent = transpose(mat3(groveWorld)) * cross(du, dv);
  float magnitude = length(bent);
  if (magnitude > 0.0 && !isinf(magnitude)) groveObjectNormal = bent / magnitude;
`;

const deformVertex = (lit: boolean) => `
vec3 groveOffset = vec3(0.0);
${lit ? "vec3 groveObjectNormal = normal;" : ""}
if (determinant(mat3(groveWorld)) != 0.0) {
  mat3 backToGrove = inverse(mat3(groveWorld));
  vec3 groveNormal = transpose(backToGrove) * normal;
  float normalLength = length(groveNormal);
  groveNormal = normalLength > 0.0 ? groveNormal / normalLength : vec3(0.0,1.0,0.0);
  vec3 grovePoint = mat3(groveWorld) * (position - groveOrigin);
  vec3 offsetAt = groveDelta(grovePoint, groveRoot, groveNormal, groveSeed);
  groveOffset = backToGrove * offsetAt;
  ${lit ? normalProbe : ""}
}
`;

// Three already broadens highlights from derivatives of nonPerturbedNormal.
// That cannot see disconnected subpixel leaves. For screen LOD also filter
// toward a smoothly bending canopy axis as one pixel covers more of a plant.
// The axis is in the mesh's own coordinates before instance and model scaling.
const canopyVertex = `
vec3 groveAxis = mat3(groveWorld) * groveUp;
vCanopy = vec4(mat3(viewMatrix) * (groveAxis + mat3(groveWorld) * groveOffset), length(groveAxis));
`;

// Screen-space ray slope gives scene units per pixel without the extra
// foreshortening that differentiating surface depth would add on edge-on leaves.
// Evaluate before clip/alpha discard and never differentiate a bumped normal.
const footprint = `
float groveDepth = isOrthographic ? 1.0 : max(abs(vViewPosition.z), 1e-6);
float grovePixel = abs(dFdy(vViewPosition.y / groveDepth)) * groveDepth;
float groveFilter = smoothstep(1.0/180.0, 1.0/35.0, grovePixel / max(vCanopy.w, 1e-6));
float groveVariance = 0.0;
#ifndef FLAT_SHADED
  vec3 groveDx = dFdx(vNormal), groveDy = dFdy(vNormal);
  groveVariance = min(0.15, 0.25 * (dot(groveDx, groveDx) + dot(groveDy, groveDy)));
#endif
`;

const canopyLighting = `
float groveLength = length(vCanopy.xyz);
if (groveLength > 0.0 && groveFilter > 0.0) {
  normal = normalize(mix(normal, vCanopy.xyz / groveLength, 0.4 * groveFilter));
}
roughnessFactor = sqrt(min(1.0, roughnessFactor * roughnessFactor + groveFilter * (0.25 + groveVariance)));
`;

// Share a wrapped material and shadow pair across all copies of one mesh.
// Other surfaces may still need the original material without wind.
function wrap(
  original: THREE.Material,
  uniforms: Record<string, THREE.IUniform>,
  lit: boolean,
  deform?: string,
  screenLod = false,
) {
  const filter =
    screenLod && lit && original instanceof THREE.MeshStandardMaterial;
  const material = original.clone();
  if (lit) inheritInstanceGlsl(original, material);
  const gust = !!uniforms.groveGust;
  const key = original.customProgramCacheKey() + (gust ? ":gust-1" : "");
  material.customProgramCacheKey = () =>
    key + (filter ? ":scatter-canopy-1:" : ":scatter-wind-2:") + (deform ?? "");
  material.onBeforeCompile = (shader, renderer) => {
    original.onBeforeCompile.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      header +
      (gust ? "uniform float groveGust;\n" : "") +
      (deform
        ? "uniform vec4 groveParams;\n" + deform + "\n" + boundedOffset
        : "") +
      shader.vertexShader
        .replace(
          "void main() {",
          "void main() {\n" +
            placement +
            (deform ? deformVertex(lit) : bend(gust)),
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ntransformed += groveOffset;",
        );
    if (filter) {
      shader.vertexShader =
        "uniform vec3 groveUp;\nvarying vec4 vCanopy;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          canopyVertex + "#include <begin_vertex>",
        );
      shader.fragmentShader =
        "varying vec4 vCanopy;\n" +
        shader.fragmentShader
          .replace("void main() {", "void main() {" + footprint)
          .replace(
            "#include <lights_physical_fragment>",
            canopyLighting + "#include <lights_physical_fragment>",
          );
    }
    if (lit && deform)
      shader.vertexShader = shader.vertexShader.replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\nobjectNormal = groveObjectNormal;",
      );
    // Cofactor of the rank-one bend Jacobian, before Three transforms the normal.
    if (lit && !deform)
      shader.vertexShader = shader.vertexShader.replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
      if (groveH > 0.0) {
        vec3 slope = groveOffset * (groveBend.w / groveH);
        vec3 bent = objectNormal * (1.0 + dot(slope, groveHeight.xyz))
                  - groveHeight.xyz * dot(slope, objectNormal);
        if (dot(bent,bent) > 0.0) objectNormal = normalize(bent);
      }`,
      );
  };
  return material;
}

export function createScatterWind(
  source: THREE.Group,
  wind: ScatterWind,
  clock: { value: number },
  screenLod = false,
) {
  const height = new THREE.Box3().setFromObject(source).max.y;
  const common = {
    ...(wind.gust ? { groveGust: { value: wind.gust } } : {}),
    groveDirection: { value: new THREE.Vector3(...wind.direction).normalize() },
    groveBend: {
      value: new THREE.Vector4(
        wind.amplitude,
        wind.period,
        wind.wavelength,
        wind.stiffness,
      ),
    },
    groveTime: wind.deform
      ? clock
      : {
          get value() {
            return clock.value % wind.period;
          },
        },
    groveParams: { value: new THREE.Vector4(...(wind.params ?? [0, 0, 0, 0])) },
  };
  const prototype: THREE.Matrix4[] = [];
  source.traverse((o) => {
    if (o instanceof THREE.Mesh) prototype.push(o.matrixWorld.clone());
  });
  // Only a function reading seed needs distinct uniforms per placement.
  // Hash its bind position once. Seeking, parent motion and LOD selection
  // must leave the seed identical for all meshes of the same individual.
  const seeded =
    wind.deform && /\bseed\b/.test(wind.deform.slice(wind.deform.indexOf("{")));
  const shared: ((mesh: THREE.Mesh) => void)[] = [];
  return (copy: THREE.Object3D) => {
    if ((!wind.deform && !(height > 0)) || (!wind.amplitude && !screenLod))
      return;
    const wrappers = seeded ? [] : shared;
    const pos = copy.position;
    const hash =
      Math.sin(pos.x * 12.9898 + pos.y * 78.233 + pos.z * 37.719) * 43758.5453;
    // The largest random fractions round up to 1 in a float32 attribute.
    const seed = Math.min(1 - 2 ** -24, Math.fround(hash - Math.floor(hash)));
    let i = 0;
    copy.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const local = prototype[i];
      if (!local) throw Error("Wind needs a static scatter prototype");
      let apply = wrappers[i++];
      if (!Array.isArray(o.material) && o.material.userData.impostor) return;
      if (!apply) {
        const e = local.elements;
        const inverse = local.clone().invert();
        const uniforms = {
          ...common,
          groveSeed: { value: seed },
          groveOrigin: {
            value: new THREE.Vector3().applyMatrix4(inverse),
          },
          ...(screenLod && {
            groveUp: {
              value: new THREE.Vector3()
                .setFromMatrixColumn(inverse, 1)
                .multiplyScalar(height || 1),
            },
          }),
          groveHeight: {
            value: new THREE.Vector4(e[1], e[5], e[9], e[13]).divideScalar(
              height || 1,
            ),
          },
        };
        const attach = (m: THREE.Material) =>
          wrap(m, uniforms, true, wind.deform, screenLod);
        const material = Array.isArray(o.material)
          ? o.material.map(attach)
          : attach(o.material);
        if (
          !Array.isArray(material) &&
          (instanceSurface(o.material) ||
            (!Object.hasOwn(o.material, "onBeforeCompile") &&
              !Object.hasOwn(o.material, "customProgramCacheKey"))) &&
          !o.customDepthMaterial &&
          !o.customDistanceMaterial
        )
          batchable.set(material, {
            amplitude: wind.amplitude,
            prototype: local,
            seed: seeded ? seed : undefined,
          });
        const depth = wrap(
          o.customDepthMaterial ??
            new THREE.MeshDepthMaterial({
              depthPacking: THREE.RGBADepthPacking,
            }),
          uniforms,
          false,
          wind.deform,
        );
        const distance = wrap(
          o.customDistanceMaterial ?? new THREE.MeshDistanceMaterial(),
          uniforms,
          false,
          wind.deform,
        );
        const owner = Array.isArray(material) ? material[0] : material;
        owner?.addEventListener("dispose", () => {
          depth.dispose();
          distance.dispose();
        });
        apply = (mesh) => {
          mesh.material = material;
          mesh.customDepthMaterial = depth;
          mesh.customDistanceMaterial = distance;
          // Static geometry bounds are shared with still meshes. Batches
          // regain culling with a padded world-space sphere.
          mesh.frustumCulled = false;
        };
        wrappers[i - 1] = apply;
      }
      apply(o);
    });
  };
}
