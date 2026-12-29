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
  collision?: {
    positions: number[];
    blocked: number[];
    window?: readonly [number, number];
    sweeps?: {
      time?: readonly [number, number];
      from?: number;
      to?: number;
      min: number[];
      max: number[];
      yawDegrees?: number;
      segments?: number;
      newEdges: number;
    }[];
  };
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
  const queue = reachable(w, cut);
  if (!queue.has(a.at)) throw Error("Saved position is unreachable");
  return { key: w.key, at: a.at, dir: a.dir, removed: [...cut] };
}

function reachable(w: World, cut: Set<string>) {
  const queue = new Set([w.start]);
  for (const i of queue)
    for (const j of neighbors(w, i)) {
      const id = w.trees[j];
      if (!id || cut.has(id)) queue.add(j);
    }
  return queue;
}

function reachableTrees(w: World, removed: string[]) {
  const visited = reachable(w, new Set(removed));
  return new Set(Array.from(visited, (i) => w.trees[i]));
}

export function migrateWalk(previous: World, world: World, raw: unknown) {
  const old = restoreWalk(previous, raw);
  const original = reachableTrees(previous, old.removed);
  if (!old.removed.every((id) => original.has(id)))
    throw Error("Saved tree cut is unreachable on the original map");
  const col = old.at % previous.w;
  const row = Math.floor(old.at / previous.w);
  const at = row * world.w + col;
  if (col >= world.w || at >= world.cells.length)
    throw Error("Saved position is outside the new map");

  // A cut can only be made from an accessible neighbour. Ignore trees
  // separated from the new start by obstacles or newly grown trees.
  const available = reachableTrees(world, old.removed);
  const removed = old.removed.filter((id) => available.has(id));
  const dropped = old.removed.filter((id) => !available.has(id));
  const save = restoreWalk(world, {
    key: world.key,
    at,
    dir: old.dir,
    removed,
  });
  return { save, migration: { from: old.key, dropped } };
}
