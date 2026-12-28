// Undecimated 2D Haar power spectrum. Averaging over every origin (including
// across the tile boundary) makes power independent of cyclic translation.
// Four samples give four orthogonal coefficients. Their squares sum to the
// mean input power, so recursion on LL partitions the original variance.
export function spectrum(luma: Float32Array, width: number, height: number) {
  const bands: {
    span: number;
    x: number;
    y: number;
    xy: number;
    tilt: number;
  }[] = [];
  const n = luma.length;
  let next: Float32Array = new Float32Array(n);
  let current = luma;
  for (let step = 1; step < Math.max(width, height) && step <= 512; step *= 2) {
    let x = 0,
      y = 0,
      xy = 0,
      tilt = 0;
    const dx = step < width ? step : 0;
    const dy = step < height ? step : 0;
    for (let row = 0; row < height; row++) {
      const top = row * width,
        bottom = ((row + dy) % height) * width;
      for (let col = 0; col < width; col++) {
        const right = col + dx < width ? col + dx : col + dx - width;
        const a = Number(current[top + col]),
          b = Number(current[top + right]),
          c = Number(current[bottom + col]),
          d = Number(current[bottom + right]);
        const gx = (a - b + c - d) / 4,
          gy = (a + b - c - d) / 4;
        x += gx * gx;
        y += gy * gy;
        xy += ((a - b - c + d) / 4) ** 2;
        // Signed diagonal imbalance separates mirrored diagonal textures.
        tilt += 2 * gx * gy;
        next[top + col] = (a + b + c + d) / 4;
      }
    }
    bands.push({
      span: 2 * step,
      x: x / n,
      y: y / n,
      xy: xy / n,
      tilt: tilt / n,
    });
    [current, next] = [next, current];
  }
  let mean = 0;
  for (const value of current) mean += value;
  mean /= n;
  let residual = 0;
  for (const value of current) residual += (value - mean) ** 2;
  return { bands, residual: residual / n };
}

type Spectrum = ReturnType<typeof spectrum>;

// Hellinger distance on normalized energy distributions. Zero texture has
// no preferred direction or scale. Two flat swatches compare equal here.
function distance(a: number[], b: number[]) {
  const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
  const aa = sum(a),
    bb = sum(b);
  if (aa < 1e-10 || bb < 1e-10) return aa < 1e-10 && bb < 1e-10 ? 0 : 1;
  return Math.min(
    1,
    Math.sqrt(
      sum(
        a.map(
          (value, i) =>
            (Math.sqrt(value / aa) - Math.sqrt(Number(b[i]) / bb)) ** 2,
        ),
      ) / 2,
    ),
  );
}

export function spectrumDistances(a: Spectrum, b: Spectrum) {
  const scales = (s: Spectrum) => [
    ...s.bands.map(({ x, y, xy }) => x + y + xy),
    s.residual,
  ];
  const directions = (s: Spectrum) => {
    let x = 0,
      y = 0,
      xy = 0,
      tilt = 0;
    for (const band of s.bands) {
      x += band.x;
      y += band.y;
      xy += band.xy;
      tilt += band.tilt;
    }
    return [
      x,
      y,
      xy,
      Math.max(0, (x + y + tilt) / 2),
      Math.max(0, (x + y - tilt) / 2),
    ];
  };
  return {
    spectralDistance: distance(scales(a), scales(b)),
    directionalDistance: distance(directions(a), directions(b)),
  };
}
