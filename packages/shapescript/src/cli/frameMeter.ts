// Output-referred luminance, after tone mapping. Sampling is independent of
// the viewer and never feeds back into the scene's exposure.
const linear = Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
});
export interface LightReading {
  thumbnail?: string;
  pixelDeltaY?: number; // Mean absolute linear luminance change on the sample grid.
  mean: number;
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
    sum += y;
    if (y <= 0.003) dark++;
    if (y >= 0.97) bright++;
    if (Math.max(r, g, b) === 255) clip++;
  }
  const mean = sum / count;
  return {
    mean,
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
