// Heights are in metres. Coverage masks the overlay, never the backing's opacity.
export function compositeSurface(base, layer, mask, wet, photo) {
  const samples = new Float32Array(base.length);
  const finish = new Uint8Array(base.length);
  for (let i = 0; i < base.length; i += 4) {
    const a = mask?.[i / 4] ?? 0,
      b = 1 - a;
    samples[i] = base[i] + a * layer[i];
    for (let c = 1; c <= 3; c++) {
      const raw = photo?.[i + c - 1];
      const under =
        raw === undefined
          ? base[i + c]
          : base[i + c] + ((linear[raw] - base[i + c]) * photo[i + 3]) / 255;
      samples[i + c] = b * under + a * layer[i + c];
    }
    // Packed linear material channels for MeshPhysicalMaterial.
    finish[i] = Math.round(255 * b * (wet ? 0.7 : 0));
    finish[i + 1] = Math.round(255 * (b * (wet ? 0.26 : 0.83) + a * 0.73));
    finish[i + 3] = Math.round(255 * (b * (wet ? 1 : 0.48) + a * 0.36));
  }
  return { samples, finish };
}
const linear = Float32Array.from({ length: 256 }, (_, i) =>
  i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4,
);
