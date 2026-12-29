import type { Survey } from "../shapescript/survey";
import type { World } from "./walk";

// Split the centre line at nearest-neighbour mask boundaries and at
// bilinear elevation patch boundaries, including rotated registrations.
function crossings(
  cuts: number[],
  grid: number[],
  x: number,
  z: number,
  dx: number,
  dz: number,
  mask: boolean,
) {
  for (const k of [2, 5]) {
    const a = Number(grid[k + 1]),
      b = Number(grid[k + 2]);
    const start = Number(grid[k]) + a * x + b * z;
    const delta = a * dx + b * dz;
    if (!delta) continue;
    const offset = mask ? 0.5 : 0;
    const end = start + delta;
    const last = Math.min(
      Number(grid[k === 2 ? 0 : 1]) - 1 - (mask ? 1 : 0),
      Math.floor(Math.max(start, end) - offset),
    );
    for (
      let n = Math.max(0, Math.ceil(Math.min(start, end) - offset));
      n <= last;
      n++
    ) {
      const t = (n + offset - start) / delta;
      if (t > 0 && t < 1) cuts.push(t);
    }
  }
}

export function terrainEdges(
  w: World,
  s: Survey,
  originX: number,
  originZ: number,
) {
  const blocked = Array<number>(w.cells.length).fill(0);
  let budget = 1000000;
  function clear(i: number, j: number, dx: number, dz: number, deck?: number) {
    const x = originX + (i % w.w) * w.cell,
      z = originZ + Math.floor(i / w.w) * w.cell;
    if (
      deck !== undefined &&
      ((!w.decks?.[i] && s.surface(x, z) === 9) ||
        (!w.decks?.[j] && s.surface(x + dx, z + dz) === 9))
    )
      throw Error("Overpass requires dry survey banks");
    const bridge =
      deck !== undefined || w.cells[i] === "=" || w.cells[j] === "=";
    const cuts = deck === undefined ? [0, 1] : [0, 0.5, 1];
    if (!bridge) crossings(cuts, s.grid.surface, x, z, dx, dz, true);
    crossings(cuts, s.grid.height, x, z, dx, dz, false);
    budget -= cuts.length;
    if (budget < 0)
      throw Error(
        "Terrain sampling budget exceeded. Crop the map or reduce survey resolution.",
      );
    cuts.sort((a, b) => a - b);
    const y = (t: number) => s.elevation(x + t * dx, z + t * dz);
    let lo = Number(w.y[i]),
      hi = lo,
      start = 0,
      first = lo;
    for (const end of cuts) {
      if (end <= start) continue;
      const mid = (start + end) / 2;
      if (!bridge && s.surface(x + mid * dx, z + mid * dz) === 9) return false;
      const middle = y(mid),
        last = y(end);
      lo = Math.min(lo, last, middle);
      hi = Math.max(hi, last, middle);
      // Bilinear height along a straight line is quadratic. Check its
      // interior extremum as well as both ends of this patch.
      const a = 2 * (first + last - 2 * middle),
        b = last - first - a;
      const u = -b / (2 * a);
      if (u > 0 && u < 1) {
        const extreme = first + u * (b + a * u);
        lo = Math.min(lo, extreme);
        hi = Math.max(hi, extreme);
      }
      if (deck === undefined) {
        if (hi - lo > w.step + 1e-9) return false;
      } else {
        // The slab starts halfway to the first elevated cell. The bank
        // can meet the walking surface, but must stay below the slab
        // throughout its footprint. Keep extrema local to this patch.
        const slab = w.decks?.[mid < 0.5 ? i : j];
        if (hi > deck - (slab ? 0.2 : 0) + 1e-9)
          throw Error("Overpass intersects terrain");
        lo = hi = last;
      }
      first = last;
      start = end;
    }
    return true;
  }
  function edge(i: number, j: number, dir: number) {
    const a = w.decks?.[i],
      b = w.decks?.[j];
    const dx = dir === 1 ? w.cell : 0,
      dz = dir === 2 ? w.cell : 0;
    const n = w.cells.length;
    const deck =
      a?.next === (b ? n + j : j) ? a : b?.prev === i ? b : undefined;
    if (deck) {
      clear(i, j, dx, dz, deck.height);
      // On an abutment the only connection along this edge is the deck.
      // Between interior cells there may also be a road underneath.
      if (!a || !b) return;
    }
    if (/[X~]/.test(String(w.cells[i]) + w.cells[j])) return;
    if (clear(i, j, dx, dz)) return;
    blocked[i] = (blocked[i] ?? 0) | (1 << dir);
    blocked[j] = (blocked[j] ?? 0) | (1 << ((dir + 2) % 4));
  }
  for (let i = 0; i < w.cells.length; i++) {
    if ((i + 1) % w.w) edge(i, i + 1, 1);
    if (i + w.w < w.cells.length) edge(i, i + w.w, 2);
  }
  return blocked;
}
