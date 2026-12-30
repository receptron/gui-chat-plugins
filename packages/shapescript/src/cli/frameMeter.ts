// Output-referred luminance, after tone mapping. Sampling is independent of
// the viewer and never feeds back into the scene's exposure.
const linear = Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
});
export function luminanceById(
  pixels: Uint8Array,
  ids: Uint32Array,
  count: number,
) {
  if (pixels.length !== 4 * ids.length)
    throw Error("Mismatched colour and ID dimensions");
  const totals = new Float64Array(count + 1);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!id) continue;
    const k = i * 4;
    totals[id] =
      (totals[id] ?? 0) +
      0.2126 * (linear[pixels[k] ?? 0] ?? 0) +
      0.7152 * (linear[pixels[k + 1] ?? 0] ?? 0) +
      0.0722 * (linear[pixels[k + 2] ?? 0] ?? 0);
  }
  return totals;
}
export interface LightReading {
  thumbnail?: string;
  pixelDeltaY?: number; // Mean absolute linear luminance change on the sample grid.
  mean: number;
  trimmedMean?: number; // Mean of the middle 80% by linear luminance.
  nearBlack: number;
  nearWhite: number;
  clippedChannel: number;
  changeStops: number | null;
}
export function meterRGB(
  pixels: Uint8ClampedArray,
  previous?: number,
  history?: Float64Array,
): LightReading {
  const count = pixels.length / 4;
  if (!count || !Number.isInteger(count)) throw Error("Expected RGBA pixels");
  if (history && history.length !== count) throw Error("Meter grid changed");
  // Fixed-size histogram avoids sorting the full sample grid. Finer bins
  // near black keep errors small when the scene spans several stops.
  const bins = new Uint32Array(1024);
  const sums = new Float64Array(bins.length);
  let delta = 0;
  let sum = 0,
    dark = 0,
    bright = 0,
    clip = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i] ?? 0,
      g = pixels[i + 1] ?? 0,
      b = pixels[i + 2] ?? 0;
    const y =
      0.2126 * (linear[r] ?? 0) +
      0.7152 * (linear[g] ?? 0) +
      0.0722 * (linear[b] ?? 0);
    if (history) {
      delta += Math.abs(y - (history[i / 4] ?? 0));
      history[i / 4] = y;
    }
    const bin = Math.min(
      bins.length - 1,
      Math.floor(Math.sqrt(y) * bins.length),
    );
    bins[bin] = (bins[bin] ?? 0) + 1;
    sums[bin] = (sums[bin] ?? 0) + y;
    sum += y;
    if (y <= 0.003) dark++;
    if (y >= 0.97) bright++;
    if (Math.max(r, g, b) === 255) clip++;
  }
  // Fractional weight at each boundary, using that bin's own mean.
  let seen = 0,
    middle = 0;
  for (let i = 0; i < bins.length; i++) {
    const n = bins[i] ?? 0;
    if (!n) continue;
    const overlap =
      Math.min(seen + n, count * 0.9) - Math.max(seen, count * 0.1);
    if (overlap > 0) middle += (sums[i] ?? 0) * (overlap / n);
    seen += n;
  }
  const mean = sum / count;
  return {
    mean,
    trimmedMean: middle / (0.8 * count),
    ...(history && previous !== undefined
      ? { pixelDeltaY: delta / count }
      : {}),
    nearBlack: dark / count,
    nearWhite: bright / count,
    clippedChannel: clip / count,
    changeStops:
      previous === undefined
        ? null
        : Math.log2(Math.max(0.0001, mean) / Math.max(0.0001, previous)),
  };
}
function snapshotter(source: HTMLCanvasElement) {
  const thumb = document.createElement("canvas");
  const scale = Math.min(1, 256 / Math.max(source.width, source.height));
  thumb.width = Math.max(1, Math.round(scale * source.width));
  thumb.height = Math.max(1, Math.round(scale * source.height));
  const context = thumb.getContext("2d");
  if (!context) throw Error("Cannot create meter thumbnails");
  return () => {
    context.drawImage(source, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL("image/jpeg", 0.8);
  };
}

export function createMeter(source: HTMLCanvasElement, preview = false) {
  const snapshot = preview ? snapshotter(source) : undefined;
  const grid = document.createElement("canvas");
  grid.width = Math.min(256, source.width);
  grid.height = Math.min(256, source.height);
  const ctx = grid.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw Error("Cannot create exposure meter");
  ctx.imageSmoothingEnabled = false;
  // The benchmark draws the first requested time twice. Do not use its
  // warmup draw as a reference for the first measured sample.
  const history = new Float64Array(grid.width * grid.height);
  let warmup = true;
  let previous: number | undefined;
  return () => {
    ctx.drawImage(source, 0, 0, grid.width, grid.height);
    const reading = meterRGB(
      ctx.getImageData(0, 0, grid.width, grid.height).data,
      previous,
      history,
    );
    if (!warmup) {
      previous = reading.mean;
      if (snapshot) reading.thumbnail = snapshot();
    }
    warmup = false;
    return reading;
  };
}
