// Match the tuning grid exactly so training and validation sample the same
// points. Drop the full raster before loading the next reference.
import { compare, linear, srgb, type Picture } from "./materialImage";

export function sampleGrid(
  width: number,
  height: number,
  size: number,
  visit: (u: number, v: number, index: number) => void,
) {
  const w = Math.min(size, width),
    h = Math.min(size, height);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = Math.floor(((x + 0.5) * width) / w),
        v = Math.floor(((y + 0.5) * height) / h);
      visit(u, v, 3 * (y * w + x));
    }
}
export function swatch(image: Picture, size: number): Picture {
  const width = Math.min(size, image.width),
    height = Math.min(size, image.height);
  const rgb = new Uint8Array(width * height * 3);
  sampleGrid(image.width, image.height, size, (u, v, k) => {
    const from = (v * image.width + u) * 3;
    rgb.set(image.rgb.subarray(from, from + 3), k);
  });
  return { width, height, rgb };
}
const levels = Array.from({ length: 256 }, (_, i) => linear(i));

export function matchReference(
  reference: Picture,
  rgb: Uint8Array,
  adjust: boolean,
) {
  // Solve for the least-squares exposure gain in linear RGB. The primary
  // image stays at unit gain, so absolute albedo is still identifiable.
  let cross = 0,
    norm = 0;
  if (adjust)
    for (let i = 0; i < rgb.length; i++) {
      const x = Number(levels[Number(rgb[i])]);
      cross += x * Number(levels[Number(reference.rgb[i])]);
      norm += x * x;
    }
  const gain = norm ? Math.min(4, Math.max(0.25, cross / norm)) : 1;
  const exposed =
    gain === 1
      ? rgb
      : rgb.map((v) => Math.round(srgb(Math.min(1, gain * Number(levels[v])))));
  const { rmse, spectralDistance, directionalDistance } = compare(reference, {
    ...reference,
    rgb: exposed,
  });
  return {
    gain,
    rmse,
    spectralDistance,
    directionalDistance,
    score: rmse + 12.75 * (spectralDistance + directionalDistance),
  };
}

export interface References {
  train: { file: string; coarse: Picture; dense: Picture }[];
  validation?: { file: string; dense: Picture };
}

export async function references(
  first: string,
  primary: Picture,
  extras: string[],
  validation: string | undefined,
  png: (path: string) => Promise<Picture>,
  digest: (data: Uint8Array) => string,
) {
  const seen = new Set<string>();
  function add(file: string, image: Picture) {
    if (image.width !== primary.width || image.height !== primary.height)
      throw Error("All material references need the same dimensions");
    const key = digest(image.rgb);
    if (seen.has(key))
      throw Error("Use distinct RGB images for training and validation");
    seen.add(key);
    return { file, coarse: swatch(image, 24), dense: swatch(image, 64) };
  }
  const result: References = { train: [add(first, primary)] };
  for (const path of extras) result.train.push(add(path, await png(path)));
  if (validation) result.validation = add(validation, await png(validation));
  return result;
}
