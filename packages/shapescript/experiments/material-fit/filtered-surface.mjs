import * as T from "three";

// Samples arrive in plane row order (top first), height followed by linear RGB.
export function filteredSurface(mat, samples, nx, ny, width, height) {
  const w = nx + 1,
    h = ny + 1;
  const rgb = new Uint8Array(w * h * 4);
  const normals = new Uint8Array(rgb.length);
  const tmp = new Float32Array(w * h);
  const field = new Float32Array(w * h);
  const weights = [1, 4, 6, 4, 1];
  const clamp = (x, m) => Math.max(0, Math.min(m, x));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      for (let k = -2; k <= 2; k++)
        tmp[i] +=
          (samples[4 * (y * w + clamp(x + k, nx))] * weights[k + 2]) / 16;
      const off = 4 * ((ny - y) * w + x);
      for (let c = 0; c < 3; c++) {
        const value = clamp(samples[4 * i + c + 1], 1);
        rgb[off + c] = Math.round(
          255 *
            (value <= 0.0031308
              ? 12.92 * value
              : 1.055 * value ** (1 / 2.4) - 0.055),
        );
      }
      rgb[off + 3] = 255;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      for (let k = -2; k <= 2; k++)
        field[y * w + x] +=
          (tmp[clamp(y + k, ny) * w + x] * weights[k + 2]) / 16;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const dx =
        ((field[i + (x < nx ? 1 : 0)] - field[i - (x ? 1 : 0)]) * nx) /
        (2 * width);
      const dy =
        ((field[i + (y < ny ? w : 0)] - field[i - (y ? w : 0)]) * ny) /
        (2 * height);
      const mag = 1 / Math.hypot(dx, dy, 1);
      const off = 4 * ((ny - y) * w + x);
      normals[off] = Math.round(127.5 * (1 - dx * mag));
      normals[off + 1] = Math.round(127.5 * (1 + dy * mag));
      normals[off + 2] = Math.round(127.5 * (1 + mag));
      normals[off + 3] = 255;
      samples[4 * i] = field[i];
    }
  function texture(bytes, colorSpace) {
    const t = new T.DataTexture(bytes, w, h);
    t.colorSpace = colorSpace;
    t.generateMipmaps = true;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.magFilter = T.LinearFilter;
    t.anisotropy = 4;
    t.offset.set(0.5 / w, 0.5 / h);
    t.repeat.set(nx / w, ny / h);
    t.needsUpdate = true;
    return t;
  }
  return new T.MeshPhysicalMaterial({
    map: texture(rgb, T.SRGBColorSpace),
    normalMap: texture(normals, T.NoColorSpace),
    normalMapType: T.ObjectSpaceNormalMap,
    roughness: mat.roughness,
    clearcoat: mat.coat,
    clearcoatRoughness: mat.coatRoughness,
  });
}
