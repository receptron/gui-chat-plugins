import {
  attribute,
  mix,
  mat3,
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

// Same root field as scatterWind.ts (including shadow and depth draws).
const gustWave = wgslFn(`fn gustWave(root:vec3f, dir:vec3f, cycles:f32)->vec3f {
  let side = vec3f(-dir.z, 0., dir.x);
  let z = dot(root, side);
  let phase = cycles * 6.28318530718 + .52 * sin(.91 * z)
      + .28 * sin(1.7 * z + .55 * dot(root, dir));
  let front = pow(max(0., .5 + .5 * cos(phase)), 5.);
  let speed = .88 * (.14 + .92 * front + .07 * sin(4. * phase + 2. * z));
  return normalize(dir + side * (.35 * sin(2. * phase + z))) * speed;
}`);

// Rank-one bend Jacobian from scatterWind.ts, after instancing. The
// gradient is a covector: unlike a normal its length must be preserved.
const gustNormal =
  wgslFn(`fn gustNormal(n:vec3f, d:vec3f, g:vec3f, h:f32, k:f32)->vec3f {
  if (h <= 0.) { return n; }
  let slope = d * (k / h);
  let bent = n * (1. + dot(slope, g)) - g * dot(slope, n);
  if (dot(bent, bent) > 0.) { return normalize(bent); }
  return n;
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
  const gust = u.groveGust && uniform(u.groveGust.value);
  // Three's node cache shares the first material's uniforms along with
  // the graph. Keep bend, height and origin distinct across prototypes.
  material.customProgramCacheKey = () => key + ":wgsl-" + material.id;
  material.positionNode = Fn((builder) => {
    const mesh = builder.object;
    const instance = mesh.isInstancedMesh
      ? referenceAttribute("instanceMatrix", "mat4")
      : null;
    const localRoot = instance
      ? instance.mul(vec4(origin, 1))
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
      const sway = direction.mul(phase.mul(Math.PI * 2).sin());
      const flow = gust
        ? mix(sway, gustWave(root, direction, phase), gust)
        : sway;
      delta = flow.mul(bend.x).mul(h.pow(bend.w));
      if (mesh.geometry.hasAttribute("normal")) {
        const gradient = instance
          ? mat3(instance).inverse().transpose().mul(height.xyz)
          : height.xyz;
        const offset = modelWorldMatrixInverse.mul(vec4(delta, 0)).xyz;
        normalLocal.assign(
          gustNormal(normalLocal, offset, gradient, h, bend.w),
        );
      }
    }
    return positionLocal.add(modelWorldMatrixInverse.mul(vec4(delta, 0)).xyz);
  })();
  if (deform || u.groveUp)
    gap(
      "scatter wind: custom deformation normals or canopy filtering approximated",
    );
  return true;
}
