import { nodeCount, neighbors, type World } from "./walk";
import { sweepWorld } from "./worldCollision";
import { UsageError } from "./args";

// Every layer contains the cells reachable at one exact tick. Discarding
// revisits across layers would lose routes that need a gate to open.
export function scheduleWorld(
  world: World,
  x: number,
  z: number,
  collision: unknown,
  timing: string,
) {
  const fields = timing.split(",");
  const [start = NaN, step = NaN, count = NaN] = fields.map(Number);
  if (
    fields.length !== 3 ||
    fields.some((f) => !f.trim()) ||
    !(
      start >= 0 &&
      step > 0 &&
      Number.isInteger(count) &&
      count >= 1 &&
      count <= 120 &&
      start + step * count <= 86400
    )
  )
    throw new UsageError(
      "--schedule expects start,step,count within one day and 1..120 steps",
    );
  if (
    !collision ||
    typeof collision !== "object" ||
    Array.isArray(collision) ||
    "window" in collision
  )
    throw new UsageError(
      "--schedule requires --collision without a fixed window",
    );
  const layers: Int32Array[] = [];
  let costs = new Uint8Array(nodeCount(world));
  let frontier = [world.start];
  const budget = { remaining: 2000000 };
  for (let tick = 0; tick < count; tick++) {
    const begin = start + tick * step,
      end = start + (tick + 1) * step;
    if (end <= begin) throw new UsageError("--schedule step is too small");
    const occupied = new Uint8Array(nodeCount(world));
    const view = {
      ...world,
      collision: sweepWorld(
        world,
        x,
        z,
        { ...collision, window: [begin, end] },
        { occupied, budget },
      ),
    };
    const parent = new Int32Array(nodeCount(world)).fill(-1);
    layers.push(parent);
    const next: number[] = [];
    // Prefer waiting over walking in circles for equal arrival times.
    const moves = new Uint8Array(nodeCount(world)).fill(255);
    for (const i of frontier) {
      const choices = neighbors(view, i);
      if (!occupied[i]) choices.push(i);
      for (const j of choices) {
        if (world.trees[j]) continue;
        const cost = Number(costs[i]) + Number(i !== j);
        if (cost >= Number(moves[j])) continue;
        if (parent[j] === -1) next.push(j);
        parent[j] = i;
        moves[j] = cost;
      }
    }
    if (parent[world.goal] !== -1) {
      const path = [world.goal];
      let waits = 0;
      for (const layer of layers.reverse()) {
        const j = Number(path.at(-1));
        const i = Number(layer[j]);
        if (i === j) waits++;
        path.push(i);
      }
      return { start, step, arrival: end, waits, path: path.reverse() };
    }
    if (!next.length) break;
    costs = moves;
    frontier = next;
  }
  throw Error("No collision-free route within the requested schedule");
}
