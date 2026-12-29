// Port the WebGL wetFloor and impacts fields. Both operate in the original
// sheet coordinates, independently of the moving long waves.
import {
  float,
  materialRoughness,
  max,
  mix,
  sampler,
  texture,
  uniform,
  vec2,
  wgslFn,
} from "three/tsl";

const patch = wgslFn(`
fn wetPatch(point:vec2f, origin:vec2f, wetness:vec2f)->f32 {
  var q = point / wetness.y + origin;
  let footprint = max(length(dpdx(q)), length(dpdy(q)));
  var pixel = footprint;
  var weight = .54;
  var field = 0.;
  for(var i = 0; i < 4; i++){
    field += weight * (floorNoise(q) - .5) * (1. - smoothstep(.3, 1., pixel));
    q = mat2x2f(1.76, 1.32, -1.32, 1.76) * q;
    pixel *= 2.2;
    weight *= .5;
  }
  let edge = .026 + min(.22, .63 * footprint);
  let mask = smoothstep(-edge, edge, wetness.x - .5 - field);
  return mix(mask, wetness.x, smoothstep(.23, .85, footprint));
}
fn floorHash(point:vec2f)->f32 {
  var q = fract(point.xyx * vec3f(.1031, .1030, .0973));
  q += vec3f(dot(q, q.yzx + 33.33));
  return fract((q.x + q.y) * q.z);
}
fn floorNoise(point:vec2f)->f32 {
  let cell = floor(point);
  let f = smoothstep(vec2f(0.), vec2f(1.), fract(point));
  return mix(mix(floorHash(cell), floorHash(cell + vec2f(1.,0.)), f.x),
             mix(floorHash(cell + vec2f(0.,1.)), floorHash(cell + 1.), f.x), f.y);
}
`);

// Read exactly the events used to animate the falling streaks. Texture rows
// are packed independently of the logical grid width (including >128 cells).
const ringShader = (disperse) =>
  wgslFn(`
fn impactSlope(point:vec2f, events:texture_2d<f32>, grid:vec3f, size:vec2f, params:vec2f${disperse ? ", response:texture_2d<f32>, linear:sampler" : ""})->vec2f {
  let p = point + grid.xy;
  let cell = vec2i(floor(p / grid.z));
  let stride = i32(textureDimensions(events, 0).x);
  let dims = vec2i(size);
  let footprint = length(fwidth(p)) / params.x;
  var sum = vec2f(0.);
  for(var z = -1; z <= 1; z++){
    for(var x = -1; x <= 1; x++){
      let at = cell + vec2i(x,z);
      if(any(at < vec2i(0)) || any(at >= dims)){ continue; }
      let index = at.y * dims.x + at.x;
      let event = textureLoad(events, vec2i(index % stride, index / stride), 0);
      let delta = (p - event.xy) / params.x;
      let r = length(delta);
      let age = event.z;
      ${
        disperse
          ? `
      if(r >= 1. || event.w == 0.){ continue; }
      let samples = vec2f(textureDimensions(response, 0));
      let uv = (vec2f(r,age)*(samples-1.)+.5)/samples;
      let slope = textureSampleLevel(response,linear,uv,0.).r;
      sum += delta / max(.0001, r) * slope;
      `
          : `
      let d = r - age;
      let envelope = exp(-58. * d * d) * smoothstep(0., .06, age)
                   * (1. - smoothstep(.15, 1., age)) * (1. - smoothstep(.84, 1., r));
      sum += event.w * delta / max(.02, r) * sin(49. * d) * envelope;
      `
      }
    }
  }
  // Match peak slopes at unit impact (the reference response peaks near .05).
  return ${disperse ? "6." : ".32"} * params.y * sum * (1. - smoothstep(.035, .14, footprint));
}
`);

const rings = ringShader(false);
const gravityWaves = ringShader(true);

export function wetSurface(material, from, point, origin, response) {
  const wetness = from.sheetWetness?.value;
  let wet = float(1);
  if (wetness) {
    wet = wetness.x > 0 ? patch(point, origin, uniform(wetness)) : float(0);
    material.roughnessNode = mix(
      max(0.82, materialRoughness),
      materialRoughness,
      wet,
    );
  }
  const map = response && from.impactGrid ? texture(response) : null;
  const impact = from.impactGrid
    ? (map ? gravityWaves : rings)(
        point,
        texture(from.impactData.value),
        uniform(from.impactGrid.value),
        uniform(from.impactDims.value),
        uniform(from.impactParams.value),
        ...(map ? [map, sampler(map)] : []),
      )
    : vec2(0);
  return { wet, impact };
}
