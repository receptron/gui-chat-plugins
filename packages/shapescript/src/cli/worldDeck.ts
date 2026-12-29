import type { World } from "./walk";
import { options } from "./fieldScatter";

// Each intermediate cell has two distinct nodes. An abutment connects
// only to the deck on that side, never to the ground below the deck.
export function addOverpasses(w: World, raw: unknown, bankTolerance = 0) {
  if (!Array.isArray(raw) || raw.length > 256)
    throw Error("Expected up to 256 overpasses");
  const n = w.cells.length;
  const ends = new Set<number>();
  const decks: NonNullable<World["decks"]> = {};
  function endpoint(value: unknown) {
    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      !value.every(Number.isInteger)
    )
      throw Error("Expected overpass [column,row]");
    const [x, z] = value;
    const i = z * w.w + x;
    if (
      x < 0 ||
      x >= w.w ||
      z < 0 ||
      i >= n ||
      decks[i] ||
      /[X~]/.test(String(w.cells[i]))
    )
      throw Error("Invalid overpass endpoint");
    ends.add(i);
    return i;
  }
  for (const item of raw) {
    const { from, to } = options(item, ["from", "to"]);
    const a = endpoint(from),
      b = endpoint(to);
    const start = Math.min(a, b),
      end = Math.max(a, b);
    const alongX = Math.floor(start / w.w) === Math.floor(end / w.w);
    const stride = alongX ? 1 : w.w;
    const left = Number(w.y[start]),
      right = Number(w.y[end]);
    const height = Math.max(left, right);
    if (
      (!alongX && start % w.w !== end % w.w) ||
      end - start < 2 * stride ||
      Math.abs(left - right) > bankTolerance
    )
      throw Error("Overpass needs level, aligned endpoints with a gap");
    for (let i = start + stride; i < end; i += stride) {
      if (decks[i] || ends.has(i) || /[XT]/.test(String(w.cells[i])))
        throw Error("Overpass overlaps a building or another span");
      // 1.85 m walker + 20 cm slab + rise until the rear of the body clears the slab.
      if (height - Number(w.y[i]) <= 2.05 + w.step * (0.5 + 0.35 / w.cell))
        throw Error("Insufficient clearance below overpass");
      decks[i] = {
        height,
        alongX,
        prev: i - stride === start ? start : n + i - stride,
        next: i + stride === end ? end : n + i + stride,
      };
    }
  }
  if (raw.length) w.decks = decks;
  return ends;
}
