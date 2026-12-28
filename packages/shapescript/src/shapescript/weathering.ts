import * as THREE from "three";
import type { Evaluator } from "./evaluator";
import type { SceneField } from "./types";

const MAX_SOURCES = 8;

export interface Weathering {
  sources: string[];
  color: number[];
  length: number;
  reach: number;
  strength: number;
  roughness: number;
  seed: number;
}

export function evaluateWeathering(
  fields: SceneField[],
  evaluator: Evaluator,
): Weathering {
  const result: Weathering = {
    sources: [],
    color: [0.31, 0.067, 0.016],
    length: 1,
    reach: 0.1,
    strength: 0.85,
    roughness: 0.88,
    seed: 0,
  };
  const seen = new Set<string>();
  for (const { name, value } of fields) {
    if (name === "source") {
      const source = evaluator.evaluate(value);
      if (
        typeof source !== "string" ||
        !source.trim() ||
        result.sources.includes(source)
      )
        throw Error("weathering source needs a unique nonempty name");
      if (result.sources.length >= MAX_SOURCES)
        throw Error("weathering takes at most eight sources");
      result.sources.push(source);
      continue;
    }
    if (seen.has(name)) throw Error("duplicate weathering " + name);
    seen.add(name);
    if (name === "color") {
      result.color = evaluator.evaluateToRGBA(value).slice(0, 3);
      if (
        !result.color.every(
          (v) => Number.isFinite(Math.fround(v)) && v >= 0 && v <= 1,
        )
      )
        throw Error("weathering color needs channels in 0..1");
    } else if (
      name === "length" ||
      name === "reach" ||
      name === "strength" ||
      name === "roughness" ||
      name === "seed"
    ) {
      const n = evaluator.evaluateToNumber(value);
      if (
        !Number.isFinite(Math.fround(n)) ||
        (name === "seed"
          ? !Number.isInteger(n) || n < 0 || n > 0xffffffff
          : name === "length" || name === "reach"
            ? Math.fround(n) <= 0
            : n < 0 || n > 1)
      )
        throw Error("invalid weathering " + name);
      result[name] = n;
    } else throw Error("unknown weathering field " + name);
  }
  if (!result.sources.length) throw Error("weathering needs a source");
  return result;
}

// Runoff from the underside of each static source. A shared continuous noise
// field keeps the streaks aligned across neighbouring meshes and UV seams.
const functions = `
varying vec3 weatherWorld;
uniform vec3 weatherLow[${MAX_SOURCES}], weatherHigh[${MAX_SOURCES}];
uniform int weatherCount;
uniform vec4 weatherStyle;
uniform vec4 weatherTint;
float weatherHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973) + weatherTint.w);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x+q.y)*q.z);
}
float weatherNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(weatherHash(i),weatherHash(i+vec2(1,0)),f.x),
             mix(weatherHash(i+vec2(0,1)),weatherHash(i+1.),f.x),f.y);
}
float weatherRunoff(vec3 pos) {
  float reach = weatherStyle.y;
  vec2 uv = pos.xz / reach;
  float footprint = max(length(dFdx(uv)),length(dFdy(uv)));
  float drip = 0.;
  for (int i=0;i<${MAX_SOURCES};i++){
    if(i>=weatherCount) break;
    vec3 lo=weatherLow[i], hi=weatherHigh[i];
    float drop=(lo.y-pos.y)/weatherStyle.x;
    float gap=length(max(max(lo.xz-pos.xz,pos.xz-hi.xz),vec2(0.)))/reach;
    if(drop < 0. || drop >= 1. || gap >= 1.) continue;
    vec2 at = uv + .11*weatherNoise(uv*.7 + drop*5.);
    float streak = mix(weatherNoise(at*4.), .5, smoothstep(.05,.35,footprint));
    float path = mix(weatherNoise(at*1.2), .5, smoothstep(.25,1.,footprint));
    float fleck = mix(weatherNoise(at*8.+pos.y*7./reach), .5, smoothstep(.02,.2,footprint));
    float extent = .09+.91*mix(path,streak,.45);
    float coat = 1.-smoothstep(.0,extent,drop);
    float line = 1.-smoothstep(.65*extent,extent,drop);
    drip=max(drip,(1.-smoothstep(.0,1.,gap))*(.6*coat+.4*line*streak)*(.7+.3*fleck));
  }
  return drip*weatherStyle.z;
}
`;

function patch(
  material: THREE.Material,
  spec: Weathering,
  boxes: THREE.Box3[],
) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const corners = (side: "min" | "max") =>
    Array.from(
      { length: MAX_SOURCES },
      (_, i) => boxes[i]?.[side] ?? new THREE.Vector3(),
    );
  material.customProgramCacheKey = () => key + ":runoff1";
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, {
      weatherLow: { value: corners("min") },
      weatherHigh: { value: corners("max") },
      weatherCount: { value: boxes.length },
      weatherStyle: {
        value: new THREE.Vector4(
          spec.length,
          spec.reach,
          spec.strength,
          spec.roughness,
        ),
      },
      weatherTint: {
        value: new THREE.Vector4().fromArray([
          ...spec.color,
          (Math.imul(spec.seed, 0x9e3779b1) >>> 0) / 4294967296,
        ]),
      },
    });
    shader.vertexShader =
      "varying vec3 weatherWorld;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        `
      #include <project_vertex>
      vec4 runoffVertex = vec4(transformed,1.);
      #ifdef USE_BATCHING
        runoffVertex = batchingMatrix * runoffVertex;
      #endif
      #ifdef USE_INSTANCING
        runoffVertex = instanceMatrix * runoffVertex;
      #endif
      weatherWorld = (modelMatrix * runoffVertex).xyz;
    `,
      );
    shader.fragmentShader =
      functions +
      shader.fragmentShader.replace(
        "#include <lights_physical_fragment>",
        `
      float runoff = weatherRunoff(weatherWorld);
      diffuseColor.rgb = mix(diffuseColor.rgb,weatherTint.rgb,runoff);
      roughnessFactor = mix(roughnessFactor,weatherStyle.w,runoff);
      #include <lights_physical_fragment>
    `,
      );
  };
}

// Resolve forward references after construction. No per-frame scene search,
// no history or render target, and no shader variants for individual sources.
export function installWeathering(root: THREE.Group, draw: boolean) {
  const targets = new Map<THREE.Material, Weathering>();
  const names = new Map<string, THREE.Object3D | null>();
  root.traverse((object) => {
    if (object.name)
      names.set(object.name, names.has(object.name) ? null : object);
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material])
      if (material.userData.weathering)
        targets.set(material, material.userData.weathering);
  });
  root.updateMatrixWorld(true);
  const resolved = new Map<string, THREE.Box3>();
  for (const [material, spec] of targets) {
    const boxes = spec.sources.map((name) => {
      const prior = resolved.get(name);
      if (prior) return prior;
      const object = names.get(name);
      if (!object)
        throw Error(
          `weathering source "${name}" ${object === null ? "is ambiguous" : "was not found"}`,
        );
      const box = new THREE.Box3().setFromObject(object);
      if (
        box.isEmpty() ||
        ![...box.min, ...box.max].every((v) => Number.isFinite(Math.fround(v)))
      )
        throw Error(`weathering source "${name}" has no finite bounds`);
      resolved.set(name, box);
      return box;
    });
    if (draw) patch(material, spec, boxes);
  }
}
