import { slopes } from "./yui-slopes.mjs";

// Fit a displacement field to the measured surface gradients. The screened
// Poisson term anchors low frequencies to the sculpted profile. Mirroring the
// scan at x=0 gives a smooth nose bridge without a seam.
export function fitDepth(base) {
  const samples = atob(slopes);
  const w = 119,
    h = 130;
  const xSlope = new Float32Array(w * h),
    ySlope = xSlope.slice(),
    depth = xSlope.slice(),
    source = xSlope.slice();
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = i - 59,
        y = 36 - j,
        k = j * w + i,
        offset = 2 * (60 * j + Math.abs(x));
      const weight = Math.min(
        1,
        Math.max(0, (55 - Math.abs(x)) / 14),
        Math.max(0, (y + 90) / 14),
      );
      xSlope[k] =
        weight *
        ((Math.sign(x) * (128 - samples.charCodeAt(offset))) / 64 -
          (base(x + 0.5, y) - base(x - 0.5, y)));
      ySlope[k] =
        weight *
        ((samples.charCodeAt(offset + 1) - 128) / 64 -
          (base(x, y - 0.5) - base(x, y + 0.5)));
    }
  for (let j = 1; j < h - 1; j++)
    for (let i = 1; i < w - 1; i++) {
      const k = j * w + i;
      source[k] =
        0.5 * (xSlope[k - 1] - xSlope[k + 1] + ySlope[k - w] - ySlope[k + w]);
    }
  for (let step = 0; step < 65; step++)
    for (let j = 1; j < h - 1; j++)
      for (let i = 1; i < w - 1; i++) {
        const k = j * w + i;
        depth[k] =
          (depth[k - 1] +
            depth[k + 1] +
            depth[k - w] +
            depth[k + w] +
            source[k]) /
          4.04;
      }
  return (x, y) => {
    const u = x + 59,
      v = 36 - y;
    if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) return 0;
    const i = Math.floor(u),
      j = Math.floor(v),
      k = j * w + i,
      t = u - i,
      s = v - j;
    return (
      (1 - s) * ((1 - t) * depth[k] + t * depth[k + 1]) +
      s * ((1 - t) * depth[k + w] + t * depth[k + w + 1])
    );
  };
}
