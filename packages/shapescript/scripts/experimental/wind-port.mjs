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
  vec3,
  vec4,
  wgslFn,
  Fn,
} from "three/tsl";
import { prepareCanopy } from "./canopy-port.mjs";
import { deformWGSL } from "./wgsl-shade.mjs";

const bounded = wgslFn(`fn boundedWind(d:vec3f, limit:f32)->vec3f {
 if(any((bitcast<vec3u>(d)&vec3u(0x7f800000u))==vec3u(0x7f800000u))){return vec3f(0);}
 let peak=max(abs(d.x),max(abs(d.y),abs(d.z)));
 if(peak==0.0){return vec3f(0);}
 let unit=d/peak;
 return unit*min(peak,limit/length(unit));
}`);

// Matches eastExposure in wind-shelter.mjs after projection along the wind.
const wakeExposure =
  wgslFn(`fn wakeExposure(p:vec3f, dir:vec3f, extent:vec3f)->f32 {
  let axis = normalize(dir.xz);
  let x = dot(p.xz, axis);
  let z = abs(dot(p.xz, vec2f(-axis.y, axis.x)));
  let wake = smoothstep(0.,extent.x,x)
    * (1.-smoothstep(extent.x,extent.x+2.5*extent.z,x))
    * (1.-smoothstep(.65*extent.y,1.2*extent.y,z))
    * (1.-smoothstep(.1*extent.z,.65*extent.z,p.y));
  return 1.-.94*wake;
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

const safeNormal = wgslFn(`fn safeWindNormal(n:vec3f, fallback:vec3f)->vec3f {
  let magnitude = length(n);
  if (magnitude > 0. && bitcast<u32>(magnitude) < 0x7f800000u) {
    return n / magnitude;
  }
  return fallback;
}`);

// Probe the bounded displacement along world tangents, keeping the input
// normal and root fixed. normalLocal already includes the instance transform.
function deformNormal(p, n, limit, sample, delta) {
  const axis = n.y
    .abs()
    .lessThan(0.9)
    .select(vec3(0, 1, 0), vec3(1, 0, 0));
  const u = axis.cross(n).normalize();
  const v = n.cross(u);
  const step = p.length().max(limit.min(1)).mul(0.0001).max(0.00001);
  const tangent = (t) =>
    t.add(
      sample(p.add(t.mul(step)))
        .sub(delta)
        .div(step),
    );
  const bent = transpose(mat3(modelWorldMatrix)).mul(
    tangent(u).cross(tangent(v)),
  );
  return safeNormal(bent, normalLocal);
}

// Three applies its instance transform before evaluating positionNode.
// Recover the root via the identical transform and apply offsets in world units.
export function prepareWind(object, material, shelter) {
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
  const wakes = gust && shelter ? shelter.project(u.groveDirection.value) : [];
  const canopy = prepareCanopy(material, match[1], u.groveUp);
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
      const n = safeNormal(
        transpose(modelWorldMatrixInverse).mul(vec4(normalLocal, 0)).xyz,
        vec3(0, 1, 0),
      ).toVar();
      const sample = (point) =>
        bounded(deform(point, root, n, params, clock, id), bend.x);
      delta = sample(p).toVar();
      if (mesh.geometry.hasAttribute("normal")) {
        normalLocal.assign(deformNormal(p, n, bend.x, sample, delta));
      }
    } else {
      const h = height.dot(vec4(positionGeometry, 1)).clamp(0, 1);
      const phase = clock
        .div(bend.y)
        .fract()
        .sub(root.dot(direction).div(bend.z));
      const sway = direction.mul(phase.mul(Math.PI * 2).sin());
      let flow = sway;
      if (gust) {
        let wave = gustWave(root, direction, phase);
        let exposure;
        for (const { center, extent } of wakes) {
          const factor = wakeExposure(
            root.sub(uniform(center)),
            direction,
            uniform(extent),
          );
          exposure = exposure ? exposure.min(factor) : factor;
        }
        if (exposure) wave = wave.mul(exposure);
        flow = mix(sway, wave, gust);
      }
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
    canopy?.(instance, delta);
    return positionLocal.add(modelWorldMatrixInverse.mul(vec4(delta, 0)).xyz);
  })();
  return true;
}
