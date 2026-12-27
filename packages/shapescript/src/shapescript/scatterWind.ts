import * as THREE from "three";

export type ScatterWind = {
  direction: [number, number, number];
  amplitude: number;
  period: number;
  wavelength: number;
  stiffness: number;
  /** Validated vertex program from the ShapeScript GLSL checker. */
  deform?: string;
  params?: [number, number, number, number];
};

// Only the wind wrapper on an otherwise plain material is instance-aware.
// Its prototype-space uniforms must never be merged by material appearance.
const batchable = new WeakMap<THREE.Material, number>();
export function batchedWindAmplitude(material: THREE.Material) {
  return batchable.get(material);
}

const header = `
uniform float groveSeed;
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

const bend = `
float grovePhase = fract(groveTime / groveBend.y) - dot(groveRoot, groveDirection) / groveBend.z;
float groveH = clamp(dot(groveHeight, vec4(position, 1.0)), 0.0, 1.0);
vec3 groveOffset = vec3(0.0);
if (groveH > 0.0 && determinant(mat3(groveWorld)) != 0.0) {
  float wave = sin(6.28318530718 * grovePhase);
  groveOffset = inverse(mat3(groveWorld)) * groveDirection
              * (groveBend.x * wave * pow(groveH, groveBend.w));
}
`;

// A vertex program returns a world-space displacement. Bound it before
// converting to mesh space, including when length(offset) would overflow.
const deformVertex = `
vec3 groveOffset = vec3(0.0);
if (determinant(mat3(groveWorld)) != 0.0) {
  mat3 backToGrove = inverse(mat3(groveWorld));
  vec3 groveNormal = transpose(backToGrove) * normal;
  float normalLength = length(groveNormal);
  groveNormal = normalLength > 0.0 ? groveNormal / normalLength : vec3(0.0,1.0,0.0);
  vec3 grovePoint = mat3(groveWorld) * (position - groveOrigin);
  vec3 delta = deform(grovePoint, groveRoot, groveNormal, groveParams, groveTime, groveSeed);
  if (!any(isnan(delta)) && !any(isinf(delta))) {
    float peak = max(max(abs(delta.x),abs(delta.y)),abs(delta.z));
    if (peak > 0.0) {
      vec3 scaled = delta / peak;
      groveOffset = backToGrove * (scaled * min(peak, groveBend.x / length(scaled)));
    }
  }
}
`;

// Share a wrapped material and shadow pair across all copies of one mesh.
// Other surfaces may still need the original material without wind.
function wrap(
  original: THREE.Material,
  uniforms: Record<string, THREE.IUniform>,
  lit: boolean,
  deform?: string,
) {
  const material = original.clone();
  const key = original.customProgramCacheKey();
  material.customProgramCacheKey = () =>
    key + ":scatter-wind-1:" + (deform ?? "");
  material.onBeforeCompile = (shader, renderer) => {
    original.onBeforeCompile.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      header +
      (deform ? "uniform vec4 groveParams;\n" + deform + "\n" : "") +
      shader.vertexShader
        .replace(
          "void main() {",
          "void main() {\n" + placement + (deform ? deformVertex : bend),
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ntransformed += groveOffset;",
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
) {
  const height = new THREE.Box3().setFromObject(source).max.y;
  const common = {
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
    wind.deform?.lastIndexOf("seed") !== wind.deform?.indexOf("seed");
  const shared: ((mesh: THREE.Mesh) => void)[] = [];
  return (copy: THREE.Object3D) => {
    if ((!wind.deform && !(height > 0)) || !wind.amplitude) return;
    const wrappers = seeded ? [] : shared;
    const pos = copy.position;
    const hash =
      Math.sin(pos.x * 12.9898 + pos.y * 78.233 + pos.z * 37.719) * 43758.5453;
    let i = 0;
    copy.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const local = prototype[i];
      if (!local) throw Error("Wind needs a static scatter prototype");
      let apply = wrappers[i++];
      if (!apply) {
        const e = local.elements;
        const uniforms = {
          ...common,
          groveSeed: { value: hash - Math.floor(hash) },
          groveOrigin: {
            value: new THREE.Vector3().applyMatrix4(local.clone().invert()),
          },
          groveHeight: {
            value: new THREE.Vector4(e[1], e[5], e[9], e[13]).divideScalar(
              height || 1,
            ),
          },
        };
        const attach = (m: THREE.Material) =>
          wrap(m, uniforms, true, wind.deform);
        const material = Array.isArray(o.material)
          ? o.material.map(attach)
          : attach(o.material);
        if (
          !Array.isArray(material) &&
          !Object.hasOwn(o.material, "onBeforeCompile") &&
          !Object.hasOwn(o.material, "customProgramCacheKey") &&
          !o.customDepthMaterial &&
          !o.customDistanceMaterial
        )
          batchable.set(material, wind.amplitude);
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
