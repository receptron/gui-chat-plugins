// Ravine R2's axisymmetric Gaussian impulse. Bake the radial slope once
// per scene, separating space and time so the fragment pass needs only
// one filtered sample per nearby drop. The authored radius and lifetime
// stretch the reference 1.5 m / 3 s response to the engine's event cell.
import {
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RedFormat,
} from "three/webgpu";

// J0 by power series near zero, then its large-argument expansion.
function bessel(x) {
  if (x < 4) {
    let term = 1,
      sum = 1;
    for (let n = 1; n <= 9; n++) {
      term *= (-0.25 * x * x) / (n * n);
      sum += term;
    }
    return sum;
  }
  const a = x - Math.PI / 4;
  return (
    Math.sqrt(2 / (Math.PI * x)) *
    (Math.cos(a) * (1 - 0.0703125 / (x * x)) + (Math.sin(a) * 0.125) / x)
  );
}

function taper(start, x) {
  const t = Math.max(0, (x - start) / (1 - start));
  return 1 - t * t * (3 - 2 * t);
}

export function rippleResponse() {
  const width = 192,
    height = 128;
  const slopes = new Float32Array(width * height);
  const radial = new Float32Array(width);
  // Central difference at ±2 mm, with deep-water dispersion ω² = gk.
  for (let k = 1; k < 192; k += 2) {
    const scale = -0.000014 * Math.sqrt(k) * Math.exp(-0.00023 * k * k);
    for (let x = 0; x < width; x++) {
      const radius = (1.5 * x) / (width - 1);
      radial[x] =
        scale *
        250 *
        (bessel((radius + 0.002) * k) - bessel(Math.abs(radius - 0.002) * k));
    }
    for (let y = 1; y < height - 1; y++) {
      const t = (3 * y) / (height - 1);
      const phase = Math.sin(Math.sqrt(9.81 * k) * t);
      for (let x = 1; x < width - 1; x++)
        slopes[y * width + x] += phase * radial[x];
    }
  }
  const data = new Uint16Array(slopes.length);
  for (let y = 0; y < height; y++) {
    const age = y / (height - 1);
    const fade = Math.exp(-0.68 * 3 * age) * taper(2 / 3, age);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      data[i] = DataUtils.toHalfFloat(
        slopes[i] * fade * taper(1.15 / 1.5, x / (width - 1)),
      );
    }
  }
  const map = new DataTexture(data, width, height, RedFormat, HalfFloatType);
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
