// Compare texture without requiring a pixel-aligned match. Each lag measures
// RMS luma change in one direction, skipping pairs outside the image.
const lags = [1, 2, 4, 8, 16, 32];

export function describe(rgb, size) {
  const count = size * size;
  if (
    !Number.isInteger(size) ||
    size <= lags.at(-1) ||
    rgb.length !== 3 * count
  ) {
    throw new RangeError("Expected a square RGB image wider than 32 pixels");
  }

  const mean = [0, 0, 0];
  const luma = new Float64Array(count);
  let average = 0;
  let varianceSum = 0;
  for (let i = 0; i < count; i++) {
    const r = rgb[3 * i];
    const g = rgb[3 * i + 1];
    const b = rgb[3 * i + 2];
    mean[0] += r;
    mean[1] += g;
    mean[2] += b;
    luma[i] = (2126 * r + 7152 * g + 722 * b) / 10000;
    const delta = luma[i] - average;
    average += delta / (i + 1);
    varianceSum += delta * (luma[i] - average);
  }

  function differences(horizontal) {
    return lags.map((lag) => {
      const width = horizontal ? size - lag : size;
      const height = horizontal ? size : size - lag;
      const offset = horizontal ? lag : lag * size;
      let sum = 0;
      for (let y = 0; y < height; y++) {
        for (let i = y * size; i < y * size + width; i++) {
          sum += (luma[i] - luma[i + offset]) ** 2;
        }
      }
      return Math.sqrt(sum / (width * height));
    });
  }

  return {
    mean: mean.map((v) => v / count),
    contrast: Math.sqrt(varianceSum / count),
    horizontal: differences(true),
    vertical: differences(false),
  };
}

function mse(a, b) {
  return a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0) / a.length;
}

// Give each direction as much weight as overall color or contrast.
export function distance(a, b) {
  return Math.sqrt(
    mse(a.mean, b.mean) +
      (a.contrast - b.contrast) ** 2 +
      mse(a.horizontal, b.horizontal) +
      mse(a.vertical, b.vertical),
  );
}
