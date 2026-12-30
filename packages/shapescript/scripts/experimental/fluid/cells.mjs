// One octahedron per active spatial block. A fixed block identity keeps
// interpolation local, even as the plume splits around the sphere.
const round = (x) => Math.round(1000 * x) / 1000;
const axes = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
function colorAt(density, palette) {
  if (palette) {
    const offset = Math.min(1, density) * (palette.length - 1);
    const i = Math.min(Math.floor(offset), palette.length - 2);
    return palette[i].map((x, j) =>
      round(x + (palette[i + 1][j] - x) * (offset - i)),
    );
  }
  const hot = Math.min(1, density * 2.6);
  return [
    0.015 + 0.985 * hot,
    0.14 + 0.54 * Math.min(1, density),
    0.02 + 0.98 * (1 - hot) ** 2,
  ].map(round);
}
export function cells(data, stride = 3, options = {}) {
  return cellsWithStats(data, stride, options).mesh;
}
export function validateStyle(
  stride = 3,
  { palette, size: radiusScale = 1 } = {},
) {
  if (!Number.isFinite(radiusScale) || radiusScale < 0.1 || radiusScale > 3)
    throw RangeError("Expected size 0.1..3");
  if (
    palette !== undefined &&
    (!Array.isArray(palette) ||
      palette.length < 2 ||
      palette.length > 8 ||
      [...palette].some(
        (rgb) =>
          !Array.isArray(rgb) ||
          rgb.length !== 3 ||
          [...rgb].some((x) => !Number.isFinite(x) || x < 0 || x > 1),
      ))
  )
    throw RangeError("Expected palette of 2..8 linear RGB triples in 0..1");
  if (!Number.isInteger(stride) || stride < 1 || stride > 30)
    throw RangeError("Expected frame stride 1..30");
}
export function cellsWithStats(data, stride = 3, options = {}) {
  validateStyle(stride, options);
  const { palette, size: radiusScale = 1 } = options;
  if (data.length < 16 || data.toString("latin1", 0, 4) !== "PLM1")
    throw Error("Invalid PLM1 header");
  const n = data.readUInt32LE(4),
    count = data.readUInt32LE(12),
    size = n ** 3;
  if (
    ![32, 48, 64].includes(n) ||
    data.readUInt32LE(8) !== 30 ||
    count < 2 ||
    count > 300 ||
    data.length !== 16 + count * size
  )
    throw Error("Invalid PLM1 dimensions, rate or length");
  const times = [0];
  while (times.at(-1) < count - 1)
    times.push(Math.min(count - 1, times.at(-1) + stride));
  const budget = Math.floor(480000 / (6 * times.length));
  const width = Math.ceil(n / 16);
  const peak = new Uint8Array(4096);
  const index = (x, y, z) =>
    Math.floor(x / width) +
    16 * (Math.floor(y / width) + 16 * Math.floor(z / width));
  function visit(frame, fn) {
    let i = 16 + frame * size;
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const d = data[i++];
          if (d) fn(index(x, y, z), x, y, z, d);
        }
  }
  for (const t of times)
    visit(t, (k, x, y, z, d) => {
      peak[k] = Math.max(peak[k], d);
    });
  const blocks = Array.from(peak.keys())
    .filter((i) => peak[i])
    .sort((a, b) => peak[b] - peak[a] || a - b);
  if (!blocks.length) throw Error("Selected frames contain no density");
  const active = blocks.length;
  blocks.length = Math.min(blocks.length, budget);
  const indices = [];
  for (let i = 0; i < blocks.length; i++) {
    const a = 6 * i;
    for (const [b, c] of [
      [0, 2],
      [2, 1],
      [1, 3],
      [3, 0],
    ])
      indices.push(a + 4, a + b, a + c, a + 5, a + c, a + b);
  }
  const frames = times.map((t) => {
    const sums = new Uint32Array(4096 * 4);
    visit(t, (k, x, y, z, d) => {
      sums[4 * k] += d;
      sums[4 * k + 1] += d * x;
      sums[4 * k + 2] += d * y;
      sums[4 * k + 3] += d * z;
    });
    const positions = [],
      colors = [];
    for (const k of blocks) {
      const total = sums[4 * k],
        density = total / (85 * width ** 3);
      const center = [0, 1, 2].map(
        (j) =>
          ((total
            ? sums[4 * k + j + 1] / total + 0.5
            : ((k >> (4 * j)) & 15) * width + width / 2) /
            n -
            0.5) *
          6,
      );
      const r = 0.3 * Math.min(1, Math.sqrt(2 * density)) * radiusScale;
      const rgb = colorAt(density, palette);
      for (const axis of axes) {
        for (let j = 0; j < 3; j++)
          positions.push(
            round(
              center[j] +
                0.088 * Math.sin(k * 29.183 + j * 73.07) +
                r * axis[j],
            ),
          );
        colors.push(...rgb);
      }
    }
    return { time: t / 30, positions, colors };
  });
  return {
    mesh: { name: "EmberCells", version: 2, color: [1, 1, 1], indices, frames },
    active,
    retained: blocks.length,
  };
}
