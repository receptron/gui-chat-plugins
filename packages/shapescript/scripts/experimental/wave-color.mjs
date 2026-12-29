// Match waveLighting in src/shapescript/waveGpu.ts. Keep the nine-cell
// search in WGSL so the generated shader needs only one loop body.
import {
  abs,
  clamp,
  float,
  fwidth,
  length,
  max,
  mix,
  smoothstep,
  vec3,
  wgslFn,
} from "three/tsl";

const focusWeb = wgslFn(`fn waveWebAt(q:vec2f, t:f32)->f32 {
  let cell = floor(q);
  var first = 8.0;
  var second = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let tile = vec2f(f32(i), f32(j));
      let k = cell + tile;
      let phase = fract(sin(vec2f(dot(k, vec2f(19.1,37.2)), dot(k, vec2f(41.6,11.2)))) * 2379.0);
      let d = tile + .5 + .39 * sin(6.283 * phase + t * vec2f(.8,-.63)) - fract(q);
      let r = dot(d,d);
      second = min(second, max(first, r));
      first = min(first, r);
    }
  }
  let gap = sqrt(second) - sqrt(first);
  let blur = length(fwidth(q));
  let width = .07 + .5 * blur;
  return (.07 / width) * exp(-gap / width) * (1.0 - smoothstep(.12,.55,blur));
}`);

export function waveWeb(p, gradient, time, gust) {
  const q = p
    .mul(2.3)
    .add(gust(p.mul(0.81).add(time.mul(0.16))).mul(0.19))
    .add(gradient.mul(0.6));
  return focusWeb(q, time);
}

// Style and foam are fixed per sheet. Realistic water without foam never
// evaluates a style, a web or a bubble field.
export function waveColor(light, p, gradient, height, time, gust, style, foam) {
  if (!style && !foam) return light;
  const energy = length(gradient).add(abs(height).mul(3)).toVar();
  const edge = smoothstep(0.025, 0.24, energy);
  let hue = light;
  if (style === 1) {
    const aa = max(0.02, fwidth(edge).mul(0.5));
    const threshold = (v) =>
      smoothstep(float(v).sub(aa), float(v).add(aa), edge);
    hue = mix(
      vec3(0.015, 0.043, 0.094).add(light.mul(0.28)),
      vec3(0.96, 0.86, 0.64),
      threshold(0.38).sub(threshold(0.68)),
    );
  } else if (style === 2) {
    const heat = clamp(
      edge.add(waveWeb(p, gradient, time, gust).mul(0.35)),
      0,
      1,
    ).toVar();
    hue = light
      .mul(0.1)
      .add(vec3(0.09, 0.009, 0.006))
      .add(vec3(heat.mul(2.6), heat.mul(0.66).mul(heat), heat.mul(0.03)));
  } else if (style === 3) {
    hue = light
      .mul(0.14)
      .add(vec3(0.018, 0.005, 0.062))
      .add(
        mix(vec3(0, 1.6, 2), vec3(2, 0.03, 0.7), smoothstep(0.55, 1, edge)).mul(
          edge,
        ),
      );
  } else if (style === 4) {
    hue = light
      .mul(0.52)
      .add(vec3(0.1, 0.34, 0.54))
      .add(vec3(0.64, 0.78, 0.85).mul(smoothstep(0.42, 0.55, edge)));
  }
  if (!foam) return hue;
  const footprint = length(fwidth(p));
  const coarse = gust(p.mul(5).add(time.mul(0.35)))
    .x.mul(0.28)
    .mul(smoothstep(0.02, 0.07, footprint).oneMinus());
  const fine = gust(p.mul(13).sub(time.mul(0.21)))
    .y.mul(0.19)
    .mul(smoothstep(0.006, 0.03, footprint).oneMinus());
  const bubbles = clamp(coarse.add(0.5).add(fine), 0, 1).toVar();
  const mask = smoothstep(
    0.11,
    0.39,
    energy.add(bubbles.mul(0.12)).sub(0.06),
  ).mul(foam);
  return mix(hue, vec3(0.88, 0.97, 1).mul(bubbles.mul(0.42).add(0.67)), mask);
}
