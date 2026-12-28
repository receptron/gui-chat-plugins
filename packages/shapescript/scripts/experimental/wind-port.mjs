import {
  attribute,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  normalLocal,
  positionGeometry,
  positionLocal,
  referenceAttribute,
  transpose,
  uniform,
  vec4,
  wgslFn,
  Fn,
} from "three/tsl";
import { deformWGSL } from "./wgsl-shade.mjs";

const bounded = wgslFn(`fn boundedWind(d:vec3f, limit:f32)->vec3f {
 if(any((bitcast<vec3u>(d)&vec3u(0x7f800000u))==vec3u(0x7f800000u))){return vec3f(0);}
 let peak=max(abs(d.x),max(abs(d.y),abs(d.z)));
 if(peak==0.0){return vec3f(0);}
 let unit=d/peak;
 return unit*min(peak,limit/length(unit));
}`);

// Three applies its instance transform before evaluating positionNode.
// Recover the root via the identical transform and apply offsets in world units.
export function prepareWind(object, material, gap) {
  const key = material.customProgramCacheKey();
  const match = /:scatter-(wind-2|canopy-1):/.exec(key);
  if (!match || !object.isMesh) return false;
  if (material.positionNode) return true;
  const shader = { vertexShader: "", fragmentShader: "", uniforms: {} };
  material.onBeforeCompile(shader, {});
  const u = shader.uniforms;
  if (!u.groveOrigin) return false;
  const source = key.slice(match.index + match[0].length);
  const deform = source ? wgslFn(deformWGSL(source)) : null;
  const clock = uniform(0).onRenderUpdate(() => u.groveTime.value);
  const bend = uniform(u.groveBend.value);
  const origin = uniform(u.groveOrigin.value);
  const direction = uniform(u.groveDirection.value);
  const params = uniform(u.groveParams.value);
  const seed = uniform(u.groveSeed.value);
  const height = uniform(u.groveHeight.value);
  material.positionNode = Fn((builder) => {
    const mesh = builder.object;
    const localRoot = mesh.isInstancedMesh
      ? referenceAttribute("instanceMatrix", "mat4").mul(vec4(origin, 1))
      : vec4(origin, 1);
    const root = modelWorldMatrix.mul(localRoot).xyz;
    let delta;
    if (deform) {
      const id = mesh.geometry.hasAttribute("groveSeed")
        ? attribute("groveSeed", "float")
        : seed;
      const p = modelWorldMatrix.mul(
        vec4(positionLocal.sub(localRoot.xyz), 0),
      ).xyz;
      const n = transpose(modelWorldMatrixInverse)
        .mul(vec4(normalLocal, 0))
        .xyz.normalize();
      delta = bounded(deform(p, root, n, params, clock, id), bend.x);
    } else {
      const h = height.dot(vec4(positionGeometry, 1)).clamp(0, 1);
      const phase = clock
        .div(bend.y)
        .fract()
        .sub(root.dot(direction).div(bend.z));
      delta = direction
        .mul(bend.x)
        .mul(phase.mul(Math.PI * 2).sin())
        .mul(h.pow(bend.w));
    }
    return positionLocal.add(modelWorldMatrixInverse.mul(vec4(delta, 0)).xyz);
  })();
  gap("scatter wind: original lighting normals and unfiltered canopy");
  return true;
}
