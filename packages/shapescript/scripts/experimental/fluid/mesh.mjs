// Sample every cell once. The simulation's first row is the top edge.
// The positive Z relief represents dye concentration, not water elevation.
const round = (x) => Math.round(1000 * x) / 1000;
export function createRelief(width, height) {
  const count = width * height;
  if (
    ![width, height].every((n) => Number.isInteger(n) && n >= 2) ||
    count > 100000
  )
    throw RangeError(
      "Expected a grid of at least 2 by 2 and at most 100000 vertices",
    );
  const indices = [];
  const plane = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      plane.push(
        round((8 * x) / (width - 1) - 4),
        round(2.25 - (4.5 * y) / (height - 1)),
        0,
      );
      if (x + 1 < width && y + 1 < height) {
        const a = y * width + x,
          b = a + width;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const frames = [];
  const take = {
    version: 2,
    name: "Countercurrents",
    color: [1, 1, 1],
    indices,
    frames,
  };
  function add(time, state) {
    if (
      !Number.isFinite(time) ||
      time > 300 ||
      (frames.length ? time <= frames.at(-1).time : time !== 0)
    )
      throw RangeError("Sample from zero in ascending order up to 300 seconds");
    if (count * (frames.length + 1) > 1000000 || frames.length >= 18001)
      throw RangeError("Too many vertex samples");
    if (!(state instanceof Float32Array) || state.length !== count * 4)
      throw TypeError("Expected four float32 channels per cell");
    const positions = plane.slice(),
      colors = [];
    for (let i = 0; i < count; i++) {
      const cyan = state[4 * i + 2],
        amber = state[4 * i + 3];
      if (!Number.isFinite(cyan + amber) || cyan < 0 || amber < 0)
        throw RangeError("Invalid dye concentration");
      const d = cyan + amber;
      // Compress high concentrations while keeping faint filaments visible.
      const height = d / (d + 0.52);
      const c = cyan / (d + 0.38),
        a = amber / (d + 0.38);
      const glint = 0.46 * height ** 4;
      positions[i * 3 + 2] = round(0.35 * height);
      colors.push(
        round(Math.min(1, 0.004 + 0.01 * c + 1.4 * a + glint)),
        round(Math.min(1, 0.015 + 0.68 * c + 0.27 * a + glint)),
        round(Math.min(1, 0.055 + 1.12 * c + 0.006 * a + 0.32 * glint)),
      );
    }
    frames.push({ time, positions, colors });
  }
  return { add, take };
}
