export type World = {
  key: string;
  w: number;
  cells: string;
  start: number;
  goal: number;
  y: number[];
  step: number;
  cell: number;
  trees: Record<number, string>;
  path: number[];
  blocks?: {
    covered: number[];
    buildings: {
      x: number;
      z: number;
      base: number;
      width: number;
      depth: number;
      height: number;
      floors: number;
      color: number;
    }[];
  };
  terrainBlocked?: number[];
  collision?: { positions: number[]; blocked: number[] };
};
export function neighbors(w: World, i: number) {
  return [i - w.w, i + 1, i + w.w, i - 1].filter(
    (j, k) =>
      j >= 0 &&
      j < w.cells.length &&
      (!(k % 2) || Math.floor(i / w.w) === Math.floor(j / w.w)) &&
      !(
        ((w.collision?.blocked[i] ?? 0) | (w.terrainBlocked?.[i] ?? 0)) &
        (1 << k)
      ) &&
      !["~", "X"].includes(w.cells[j] ?? "") &&
      Math.abs(Number(w.y[i]) - Number(w.y[j])) <= w.step + 1e-9,
  );
}
export function restoreWalk(w: World, raw: unknown) {
  const a = (
    raw === undefined ? { key: w.key, at: w.start, dir: 0, removed: [] } : raw
  ) as { key: string; at: number; dir: number; removed: string[] };
  const valid = new Set(Object.values(w.trees));
  if (
    !a ||
    a.key !== w.key ||
    !Array.isArray(a.removed) ||
    a.removed.length > valid.size ||
    !a.removed.every((id) => valid.has(id)) ||
    !Number.isInteger(a.dir) ||
    a.dir < 0 ||
    a.dir > 3 ||
    new Set(a.removed).size !== a.removed.length
  )
    throw Error("Invalid save or changed map");
  const cut = new Set(a.removed);
  const queue = new Set([w.start]);
  for (const i of queue)
    for (const j of neighbors(w, i)) {
      const id = w.trees[j];
      if (!id || cut.has(id)) queue.add(j);
    }
  if (!queue.has(a.at)) throw Error("Saved position is unreachable");
  return { key: w.key, at: a.at, dir: a.dir, removed: [...cut] };
}
