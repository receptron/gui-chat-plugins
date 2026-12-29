// A swarm: many of one model, each steered by a behaviour that sees only
// itself and the others near it (WORLD-PLAN.md, stage J1). Not upstream's: an
// extension of this package, and not yet in the language. Nothing here knows
// what a fish is: the behaviour is a pure function a caller gives, and boids
// is one such function (the tests' fixture).
//
// What must hold, and how:
//
// - **A state is of its step alone.** Time advances in steps of 1/60 s from a
//   seeded start. Every one's desired acceleration is asked of the state as
//   the step began and written to a second buffer, which becomes the state
//   only when all are written; neighbours are given in id order. So a step
//   reached by playing, by seeking, after a rewind or from a saved checkpoint
//   is the same numbers, and the sums a behaviour makes are too.
// - **Only +, −, ×, ÷ and √ touch the state**, which every engine rounds the
//   same way: no sin, cos or hypot.
// - **A time between steps is read, not computed from**: `sample` blends the
//   step before and the step after into arrays of its own.
// - **Every cost has a ceiling** (`SwarmLimits`), and going past one is said
//   (`SwarmError`), never met by quietly looking at fewer neighbours.

/** Steps a second, and the seconds of one. */
export const SWARM_STEPS_PER_SECOND = 60;
export const SWARM_STEP_SECONDS = 1 / SWARM_STEPS_PER_SECOND;

/** The numbers kept for each one: place, velocity, heading (a unit vector)
 *  and the distance it has swum. */
const STRIDE = 10;

/** Draws of a place before one is said to have no free place, and of a
 *  direction (in the unit ball, 48% miss) before it faces +x. */
const SPAWN_TRIES = 8;
const DIRECTION_TRIES = 64;

/** Below this speed (m/s) one is stopped, and keeps the heading it had. */
const STOPPED_SPEED = 1e-6;

/** A time this near a step (in steps) is that step: 519/30 × 60 must not
 *  land a hair short of 1038. */
const STEP_SNAP = 1e-6;

/** Cells are this much wider than the radius, and no cell index passes
 *  `MAX_CELL`: together they keep two within the radius in adjacent cells
 *  whatever the division rounds to. */
const CELL_PAD = 1 + 1e-6;
const MAX_CELL = 2 ** 20;

/** What the options themselves may ask. */
const MAX_EXTENT = 1e6;
const MIN_RADIUS = 1e-3;
const MAX_RADIUS = 1e3;
const MAX_SPEED = 1e3;
const MAX_ACCELERATION = 1e4;

const SAVE_VERSION = 1;

export type SwarmVec3 = readonly [number, number, number];

/** The one being steered, as its step began. */
export interface SwarmSelf {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/** Another within the radius: where it is from the one being steered
 *  (`dx`, `dy`, `dz`, and `distance`), and its velocity. */
export interface SwarmNeighbor {
  id: number;
  dx: number;
  dy: number;
  dz: number;
  distance: number;
  vx: number;
  vy: number;
  vz: number;
}

/** What steers. `accelerate` is asked once for each one a step and answers
 *  the acceleration it wants (m/s²), which must be finite. It is to be pure:
 *  the same answer for the same arguments, nothing kept. Its arguments are
 *  copies that are reused for the next call, so writing to them changes
 *  nobody, and they are not to be held. */
export interface SwarmBehavior {
  /** Names the behaviour and its version: saved checkpoints are only taken
   *  back by the behaviour that made them. */
  key: string;
  /** How far it sees (m). Neighbours are those no farther than this. */
  radius: number;
  accelerate(
    self: Readonly<SwarmSelf>,
    neighbors: readonly Readonly<SwarmNeighbor>[],
    time?: number,
  ): SwarmVec3;
}

export interface SwarmLimits {
  /** The most a swarm has. */
  maxCount: number;
  /** The last step there is (the longest time, in steps). */
  maxSteps: number;
  /** The most steps one `sample` computes. A seek farther than this from the
   *  nearest checkpoint is refused; seeking there in stages leaves
   *  checkpoints on the way. */
  maxSeekSteps: number;
  /** The most others looked at in one step, over the whole swarm, before
   *  the step is refused as too crowded. */
  maxNeighborVisits: number;
  /** Steps from one checkpoint to the next. */
  checkpointInterval: number;
  /** The most bytes of checkpoints kept. Past it the oldest made goes; the
   *  start always stays. */
  maxCheckpointBytes: number;
}

export const SWARM_LIMITS: Readonly<SwarmLimits> = {
  maxCount: 10_000,
  maxSteps: 3600 * SWARM_STEPS_PER_SECOND,
  maxSeekSteps: 600 * SWARM_STEPS_PER_SECOND,
  maxNeighborVisits: 1_000_000,
  checkpointInterval: 2 * SWARM_STEPS_PER_SECOND,
  maxCheckpointBytes: 64 * 1024 * 1024,
};

export interface SwarmOptions {
  /** Spheres [x, y, z, clearance radius, restitution] optionally followed by vx, vy, vz. */
  colliders?: readonly (readonly number[])[];
  /** What a message calls it. */
  name: string;
  count: number;
  /** An integer. The same seed is the same swarm. */
  seed: number;
  /** The box they start in. It bounds nothing afterwards. */
  spawn: { size: SwarmVec3; center?: SwarmVec3 };
  behavior: SwarmBehavior;
  /** m/s each starts at (1), the most it reaches (2), and the most m/s² a
   *  behaviour gets (3). */
  initialSpeed?: number;
  maxSpeed?: number;
  maxAcceleration?: number;
  /** `"brute"` looks at every other one instead of the grid's cells: the
   *  reference the grid is checked against. */
  neighborSearch?: "grid" | "brute";
  limits?: Partial<SwarmLimits>;
}

/** A swarm at a time. The arrays are the sample's own. */
export interface SwarmSample {
  time: number;
  /** The step at or before the time. */
  step: number;
  /** x, y, z of each, in id order; so are `velocity` and `heading`. */
  position: Float64Array;
  velocity: Float64Array;
  /** The unit vector each faces along: its velocity's, or while stopped the
   *  one it had. */
  heading: Float64Array;
  /** Metres each has swum. */
  distance: Float64Array;
}

/** Checkpoints to keep and give to `createSwarm` later. */
export interface SwarmSave {
  version: number;
  /** Everything a state depends on; a swarm of another signature refuses
   *  the checkpoints. */
  signature: string;
  checkpoints: { step: number; state: ArrayLike<number> }[];
}

/** What the steps computed so far cost. `pairs` are neighbours found (each
 *  counted from both ends), `visits` others looked at to find them. */
export interface SwarmStats {
  steps: number;
  pairs: number;
  visits: number;
  maxStepPairs: number;
  maxStepVisits: number;
  /** The most neighbours any one had in a step. */
  maxNeighbors: number;
}

export interface Swarm {
  readonly name: string;
  readonly count: number;
  /** Each one's phase at time 0, in radians (for `swarmPhase`). */
  readonly initialPhase: Float64Array;
  /** The swarm at a time in seconds: a step's state, or between two steps
   *  their blend. Fills `out` (a sample of this swarm) when given one. */
  sample(time: number, out?: SwarmSample): SwarmSample;
  /** The steps there are checkpoints of, ascending. */
  checkpointSteps(): number[];
  save(): SwarmSave;
  stats(): SwarmStats;
}

export type SwarmErrorCode =
  "options" | "spawn" | "behavior" | "crowded" | "time" | "seek" | "restore";

export class SwarmError extends Error {
  constructor(
    readonly code: SwarmErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SwarmError";
  }
}

/** The phase of a cycle that runs while idle and faster while moving (a
 *  tail's beat), in radians: it is of the time and the distance alone, so it
 *  is the same however that time was reached. */
export function swarmPhase(
  initialPhase: number,
  idleHz: number,
  cyclesPerMeter: number,
  time: number,
  distance: number,
): number {
  return (
    initialPhase + 2 * Math.PI * (idleHz * time + cyclesPerMeter * distance)
  );
}

// ── Seeded numbers ──────────────────────────────────────────────────────

/** What a stream of random numbers is for. One's place does not move when
 *  another use draws more. */
const Use = { Place: 1, Direction: 2, Phase: 3 } as const;
type Use = (typeof Use)[keyof typeof Use];

function mix(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Numbers in [0, 1) that are of the seed, the id and the use alone
 *  (mulberry32 from a mixed start). */
function randomOf(seed: number, id: number, use: Use): () => number {
  const high = Math.floor(seed / 2 ** 32);
  let state = mix(mix(mix((seed >>> 0) ^ mix(high >>> 0)) + id) + use);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// ── Options ─────────────────────────────────────────────────────────────

interface Collider {
  x: number;
  y: number;
  z: number;
  r: number;
  b: number;
  velocity?: SwarmVec3;
}
function inside(
  spheres: Collider[],
  state: ArrayLike<number>,
  p: number,
  time = 0,
) {
  for (const s of spheres) {
    if (
      Math.hypot(
        num(state, p) - s.x - (s.velocity?.[0] ?? 0) * time,
        num(state, p + 1) - s.y - (s.velocity?.[1] ?? 0) * time,
        num(state, p + 2) - s.z - (s.velocity?.[2] ?? 0) * time,
      ) < s.r
    )
      return true;
  }
  return false;
}

// Clip at the first contact. Stopping this step there also keeps every
// interpolated position on the safe side of a thin obstacle.
function contact(
  spheres: Collider[],
  x: number,
  y: number,
  z: number,
  worldVX: number,
  worldVY: number,
  worldVZ: number,
  time: number,
  skip?: Collider,
) {
  let hit;
  for (const s of spheres) {
    if (s === skip) continue;
    // Work in the sphere's frame, including when a member is at rest.
    const ux = s.velocity?.[0] ?? 0,
      uy = s.velocity?.[1] ?? 0,
      uz = s.velocity?.[2] ?? 0;
    const vx = worldVX - ux,
      vy = worldVY - uy,
      vz = worldVZ - uz;
    const speed2 = vx * vx + vy * vy + vz * vz;
    if (!speed2) continue;
    const a = x - s.x - ux * time,
      b = y - s.y - uy * time,
      c = z - s.z - uz * time;
    const approach = -(a * vx + b * vy + c * vz);
    if (approach <= 0) continue;
    const gap = a * a + b * b + c * c - s.r * s.r;
    const disc = approach * approach - speed2 * gap;
    if (disc <= 0) continue;
    const t = gap / (approach + Math.sqrt(disc));
    if (t > SWARM_STEP_SECONDS || (hit && t >= hit.exact)) continue;
    const nx = a + vx * t,
      ny = b + vy * t,
      nz = c + vz * t;
    const impulse =
      ((1 + s.b) * (nx * vx + ny * vy + nz * vz)) /
      (nx * nx + ny * ny + nz * nz);
    hit = {
      sphere: s,
      exact: t,
      t: Math.max(0, t - 1e-8 / Math.sqrt(speed2)),
      dx: impulse * nx,
      dy: impulse * ny,
      dz: impulse * nz,
    };
  }
  return hit;
}

interface Settings {
  colliders: Collider[];
  name: string;
  count: number;
  seed: number;
  size: SwarmVec3;
  center: SwarmVec3;
  behavior: SwarmBehavior;
  radius: number;
  initialSpeed: number;
  maxSpeed: number;
  maxAcceleration: number;
  brute: boolean;
  limits: SwarmLimits;
}

/** What is at an index that is known to be there: every one here is below
 *  a length that was checked or made to fit. */
const num = (from: ArrayLike<number>, index: number): number =>
  from[index] as number;
const int = (from: Int32Array, index: number): number => from[index] as number;

const inRange = (value: unknown, low: number, high: number): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= low &&
  value <= high;

const isVec3 = (value: unknown): value is SwarmVec3 =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

function settingsOf(options: SwarmOptions): Settings {
  const name = typeof options.name === "string" ? options.name : "";
  const refuse = (what: string): never => {
    throw new SwarmError("options", `swarm "${name}": ${what}`);
  };
  const limits = { ...SWARM_LIMITS, ...options.limits };
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 1)
      refuse(`limit ${key} must be a whole number of 1 or more`);
  }
  if (!Number.isInteger(options.count) || options.count < 1)
    refuse("count must be a whole number of 1 or more");
  if (options.count > limits.maxCount)
    refuse(`count ${options.count} is over the most, ${limits.maxCount}`);
  if (!Number.isSafeInteger(options.seed))
    refuse("seed must be a whole number");

  const size = options.spawn?.size;
  const center = options.spawn?.center ?? [0, 0, 0];
  if (!isVec3(size) || !size.every((side) => inRange(side, 0, MAX_EXTENT)))
    return refuse(`spawn box sides must be from 0 to ${MAX_EXTENT}`);
  if (!isVec3(center) || !center.every((c) => Math.abs(c) <= MAX_EXTENT))
    return refuse(`spawn box center must be within ${MAX_EXTENT}`);

  const behavior = options.behavior;
  if (
    typeof behavior?.accelerate !== "function" ||
    typeof behavior.key !== "string"
  )
    return refuse("behavior needs a key and an accelerate function");
  if (!inRange(behavior.radius, MIN_RADIUS, MAX_RADIUS))
    refuse(`behavior radius must be from ${MIN_RADIUS} to ${MAX_RADIUS}`);

  const maxSpeed = options.maxSpeed ?? 2;
  const initialSpeed = options.initialSpeed ?? Math.min(1, maxSpeed);
  const maxAcceleration = options.maxAcceleration ?? 3;
  if (!inRange(maxSpeed, 0, MAX_SPEED))
    refuse(`maxSpeed must be from 0 to ${MAX_SPEED}`);
  if (!inRange(initialSpeed, 0, maxSpeed))
    refuse("initialSpeed must be from 0 to maxSpeed");
  if (!inRange(maxAcceleration, 0, MAX_ACCELERATION))
    refuse(`maxAcceleration must be from 0 to ${MAX_ACCELERATION}`);
  if (
    options.neighborSearch !== undefined &&
    options.neighborSearch !== "grid" &&
    options.neighborSearch !== "brute"
  )
    refuse('neighborSearch must be "grid" or "brute"');

  const raw = options.colliders ?? [];
  if (!Array.isArray(raw) || raw.length > 8)
    refuse("expected up to 8 colliders");
  const colliders = raw.map((row) => {
    if (!Array.isArray(row) || (row.length !== 5 && row.length !== 8))
      return refuse("collider expects x y z radius bounce [vx vy vz]");
    const [x, y, z, r, b] = row as number[];
    if (
      x === undefined ||
      y === undefined ||
      z === undefined ||
      r === undefined ||
      b === undefined ||
      ![x, y, z].every((v) => inRange(v, -MAX_EXTENT, MAX_EXTENT)) ||
      !inRange(r, 0.001, 1000) ||
      !inRange(b, 0, 1)
    )
      return refuse(
        "collider needs coordinates within ±1000000, radius .001–1000 and bounce 0–1",
      );
    if (row.length === 8) {
      const velocity = row.slice(5);
      if (!isVec3(velocity) || Math.hypot(...velocity) > maxSpeed)
        return refuse(
          "collider velocity must be finite with magnitude at most maxSpeed",
        );
      return { x, y, z, r, b, velocity };
    }
    return { x, y, z, r, b };
  });
  // The farthest any one can be at the last step, in cells.
  const travel = (maxSpeed * limits.maxSteps) / SWARM_STEPS_PER_SECOND;
  const reach = Math.max(
    ...size.map((side, axis) => Math.abs(num(center, axis)) + side / 2),
  );
  if ((reach + travel) / behavior.radius > MAX_CELL)
    refuse("the radius is too small for how far the swarm can go");

  return {
    name,
    colliders,
    count: options.count,
    seed: options.seed,
    size,
    center,
    behavior,
    radius: behavior.radius,
    initialSpeed,
    maxSpeed,
    maxAcceleration,
    brute: options.neighborSearch === "brute",
    limits,
  };
}

/** Everything a state depends on. Not the limits, and not how neighbours
 *  are found: neither changes a state. */
const signatureOf = (s: Settings): string =>
  JSON.stringify([
    SAVE_VERSION,
    SWARM_STEPS_PER_SECOND,
    s.count,
    s.seed,
    s.size,
    s.center,
    s.behavior.key,
    s.radius,
    s.initialSpeed,
    s.maxSpeed,
    s.maxAcceleration,
    ...(s.colliders.length ? [s.colliders] : []),
  ]);

// ── The start ───────────────────────────────────────────────────────────

/** The state at step 0 and each one's phase. A place is of the seed and the
 *  id; one that falls exactly on an earlier one's is drawn again, a few
 *  times. */
function spawn(s: Settings): { state: Float64Array; phase: Float64Array } {
  const { count, size, center } = s;
  const state = new Float64Array(count * STRIDE);
  const phase = new Float64Array(count);
  const taken = new Set<string>();
  let unplaced = 0;

  for (let id = 0; id < count; id++) {
    const place = randomOf(s.seed, id, Use.Place);
    let key = "";
    let placed = false;
    for (let attempt = 0; attempt < SPAWN_TRIES && !placed; attempt++) {
      for (let axis = 0; axis < 3; axis++)
        state[id * 3 + axis] =
          num(center, axis) + (place() - 0.5) * num(size, axis);
      key = `${state[id * 3]},${state[id * 3 + 1]},${state[id * 3 + 2]}`;
      placed = !taken.has(key) && !inside(s.colliders, state, id * 3);
    }
    if (placed) taken.add(key);
    else unplaced++;

    const [dx, dy, dz] = directionOf(randomOf(s.seed, id, Use.Direction));
    const v = count * 3 + id * 3;
    const h = count * 6 + id * 3;
    state[v] = dx * s.initialSpeed;
    state[v + 1] = dy * s.initialSpeed;
    state[v + 2] = dz * s.initialSpeed;
    state[h] = dx;
    state[h + 1] = dy;
    state[h + 2] = dz;
    phase[id] = 2 * Math.PI * randomOf(s.seed, id, Use.Phase)();
  }
  if (unplaced > 0)
    throw new SwarmError(
      "spawn",
      `swarm "${s.name}": ${unplaced} of ${count} found no free place in ` +
        `box(${size.join(", ")}) in ${SPAWN_TRIES} tries each`,
    );
  return { state, phase };
}

/** A unit vector, every direction as likely as another: a point drawn in
 *  the unit ball, pushed out to its surface. */
function directionOf(random: () => number): SwarmVec3 {
  for (let attempt = 0; attempt < DIRECTION_TRIES; attempt++) {
    const x = random() * 2 - 1;
    const y = random() * 2 - 1;
    const z = random() * 2 - 1;
    const squared = x * x + y * y + z * z;
    if (squared > 1 || squared < 1e-6) continue;
    const length = Math.sqrt(squared);
    return [x / length, y / length, z / length];
  }
  return [1, 0, 0];
}

// ── Neighbours ──────────────────────────────────────────────────────────

/** Finds, for one of a state, the ids of the others within the radius, in
 *  id order, into `ids`; answers how many. Counts the others it looked at in
 *  `visited`. */
interface Finder {
  /** Reads the state the next `find`s are of. */
  prepare(state: Float64Array): void;
  find(state: Float64Array, id: number, ids: Int32Array): number;
  visited: number;
}

const withinRadius = (
  state: Float64Array,
  a: number,
  b: number,
  radiusSquared: number,
): boolean => {
  const dx = num(state, b * 3) - num(state, a * 3);
  const dy = num(state, b * 3 + 1) - num(state, a * 3 + 1);
  const dz = num(state, b * 3 + 2) - num(state, a * 3 + 2);
  return dx * dx + dy * dy + dz * dz <= radiusSquared;
};

/** Every other one, tested. */
function bruteFinder(count: number, radius: number): Finder {
  const radiusSquared = radius * radius;
  const finder: Finder = {
    visited: 0,
    prepare: () => undefined,
    find(state, id, ids) {
      let found = 0;
      for (let other = 0; other < count; other++) {
        if (other === id) continue;
        if (withinRadius(state, id, other, radiusSquared)) ids[found++] = other;
      }
      finder.visited += count - 1;
      return found;
    },
  };
  return finder;
}

/** Cells a little wider than the radius, so those within it are in the 27
 *  cells around one's own. The space has no edge, so cells are hashed to
 *  buckets; a bucket lists its ids ascending and may hold several cells',
 *  told apart by their indices. */
function gridFinder(count: number, radius: number): Finder {
  const radiusSquared = radius * radius;
  const cell = radius * CELL_PAD;
  let buckets = 16;
  while (buckets < count * 2) buckets *= 2;
  const mask = buckets - 1;
  const cells = new Int32Array(count * 3);
  const bucketOf = new Int32Array(count);
  const starts = new Int32Array(buckets + 1);
  const filled = new Int32Array(buckets);
  const items = new Int32Array(count);
  const hash = (x: number, y: number, z: number): number =>
    (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) &
    mask;

  const finder: Finder = {
    visited: 0,
    prepare(state) {
      starts.fill(0);
      for (let id = 0; id < count; id++) {
        for (let axis = 0; axis < 3; axis++)
          cells[id * 3 + axis] = Math.floor(num(state, id * 3 + axis) / cell);
        const bucket = hash(
          int(cells, id * 3),
          int(cells, id * 3 + 1),
          int(cells, id * 3 + 2),
        );
        bucketOf[id] = bucket;
        starts[bucket + 1] = int(starts, bucket + 1) + 1;
      }
      for (let bucket = 0; bucket < buckets; bucket++)
        starts[bucket + 1] = int(starts, bucket + 1) + int(starts, bucket);
      filled.fill(0);
      for (let id = 0; id < count; id++) {
        const bucket = int(bucketOf, id);
        const slot = int(filled, bucket);
        filled[bucket] = slot + 1;
        items[int(starts, bucket) + slot] = id;
      }
    },
    find(state, id, ids) {
      const cx = int(cells, id * 3);
      const cy = int(cells, id * 3 + 1);
      const cz = int(cells, id * 3 + 2);
      let found = 0;
      let visited = 0;
      let ascending = true;
      for (let x = cx - 1; x <= cx + 1; x++)
        for (let y = cy - 1; y <= cy + 1; y++)
          for (let z = cz - 1; z <= cz + 1; z++) {
            const bucket = hash(x, y, z);
            for (
              let at = int(starts, bucket);
              at < int(starts, bucket + 1);
              at++
            ) {
              const other = int(items, at);
              if (other === id) continue;
              visited++;
              if (
                cells[other * 3] !== x ||
                cells[other * 3 + 1] !== y ||
                cells[other * 3 + 2] !== z ||
                !withinRadius(state, id, other, radiusSquared)
              )
                continue;
              if (found > 0 && int(ids, found - 1) > other) ascending = false;
              ids[found++] = other;
            }
          }
      finder.visited += visited;
      if (!ascending) ids.subarray(0, found).sort();
      return found;
    },
  };
  return finder;
}

// ── The swarm ───────────────────────────────────────────────────────────

export function createSwarm(options: SwarmOptions, saved?: SwarmSave): Swarm {
  const settings = settingsOf(options);
  const { name, count, behavior, limits } = settings;
  const { maxSpeed, maxAcceleration } = settings;
  const signature = signatureOf(settings);
  const size = count * STRIDE;
  const V = count * 3;
  const H = count * 6;
  const D = count * 9;

  const start = spawn(settings);
  // `now` is the state at `nowStep`; `before` is the one a step earlier
  // when `beforeStep` says so, and otherwise the buffer the next is written
  // to.
  let now = start.state.slice();
  let before = new Float64Array(size);
  let nowStep = 0;
  let beforeStep = -1;

  // Checkpoints, in the order they were made. The start is the first, and
  // is never dropped.
  const checkpoints = new Map<number, Float64Array>([[0, start.state]]);
  let checkpointBytes = start.state.byteLength;

  const finder = settings.brute
    ? bruteFinder(count, settings.radius)
    : gridFinder(count, settings.radius);
  const ids = new Int32Array(count);
  const self: SwarmSelf = { id: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  const pool: SwarmNeighbor[] = [];
  const neighbors: SwarmNeighbor[] = [];
  const stats: SwarmStats = {
    steps: 0,
    pairs: 0,
    visits: 0,
    maxStepPairs: 0,
    maxStepVisits: 0,
    maxNeighbors: 0,
  };

  const fail = (code: SwarmErrorCode, what: string): never => {
    throw new SwarmError(code, `swarm "${name}": ${what}`);
  };

  function keepCheckpoint(step: number, state: ArrayLike<number>): void {
    if (checkpoints.has(step)) return;
    const bytes = size * Float64Array.BYTES_PER_ELEMENT;
    while (checkpointBytes + bytes > limits.maxCheckpointBytes) {
      let oldest = -1;
      for (const kept of checkpoints.keys()) {
        if (kept === 0) continue;
        oldest = kept;
        break;
      }
      if (oldest < 0) return;
      checkpoints.delete(oldest);
      checkpointBytes -= bytes;
    }
    checkpoints.set(step, Float64Array.from(state));
    checkpointBytes += bytes;
  }

  /** The others near one, as the behaviour is given them. */
  function neighborsOf(id: number, found: number): SwarmNeighbor[] {
    neighbors.length = found;
    for (let n = 0; n < found; n++) {
      const other = int(ids, n);
      const record = (pool[n] ??= {
        id: 0,
        dx: 0,
        dy: 0,
        dz: 0,
        distance: 0,
        vx: 0,
        vy: 0,
        vz: 0,
      });
      record.id = other;
      record.dx = num(now, other * 3) - num(now, id * 3);
      record.dy = num(now, other * 3 + 1) - num(now, id * 3 + 1);
      record.dz = num(now, other * 3 + 2) - num(now, id * 3 + 2);
      record.distance = Math.sqrt(
        record.dx * record.dx + record.dy * record.dy + record.dz * record.dz,
      );
      record.vx = num(now, V + other * 3);
      record.vy = num(now, V + other * 3 + 1);
      record.vz = num(now, V + other * 3 + 2);
      neighbors[n] = record;
    }
    return neighbors;
  }

  /** `now` a step on. If it fails `now` is as it was. */
  function step(): void {
    const next = before;
    beforeStep = -1;
    const visitedBefore = finder.visited;
    let pairs = 0;
    let most = 0;
    finder.prepare(now);

    for (let id = 0; id < count; id++) {
      const p = id * 3;
      const found = finder.find(now, id, ids);
      if (finder.visited - visitedBefore > limits.maxNeighborVisits)
        fail(
          "crowded",
          `step ${nowStep + 1} looks at more than ${limits.maxNeighborVisits} ` +
            `neighbours (${count} within reach of radius ${settings.radius}): ` +
            "too crowded",
        );
      pairs += found;
      if (found > most) most = found;

      self.id = id;
      self.x = num(now, p);
      self.y = num(now, p + 1);
      self.z = num(now, p + 2);
      self.vx = num(now, V + p);
      self.vy = num(now, V + p + 1);
      self.vz = num(now, V + p + 2);
      // What it was given is not read again: it may have written to it.
      const wanted = behavior.accelerate(
        self,
        neighborsOf(id, found),
        nowStep / SWARM_STEPS_PER_SECOND,
      );
      if (!isVec3(wanted))
        fail(
          "behavior",
          `behavior ${behavior.key} gave no finite acceleration for ` +
            `${id} at step ${nowStep + 1}`,
        );
      const [ax, ay, az] = limited(
        wanted[0],
        wanted[1],
        wanted[2],
        maxAcceleration,
      );
      let [vx, vy, vz] = limited(
        num(now, V + p) + ax * SWARM_STEP_SECONDS,
        num(now, V + p + 1) + ay * SWARM_STEP_SECONDS,
        num(now, V + p + 2) + az * SWARM_STEP_SECONDS,
        maxSpeed,
      );
      const startSpeed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const hit =
        settings.colliders.length &&
        contact(
          settings.colliders,
          num(now, p),
          num(now, p + 1),
          num(now, p + 2),
          vx,
          vy,
          vz,
          nowStep / SWARM_STEPS_PER_SECOND,
        );
      const dt = hit ? hit.t : SWARM_STEP_SECONDS;
      next[p] = num(now, p) + vx * dt;
      next[p + 1] = num(now, p + 1) + vy * dt;
      next[p + 2] = num(now, p + 2) + vz * dt;
      let travel = startSpeed * dt;
      if (hit) {
        const carry = hit.sphere.velocity;
        if (carry) {
          const remaining = SWARM_STEP_SECONDS - dt;
          next[p] = num(next, p) + carry[0] * remaining;
          next[p + 1] = num(next, p + 1) + carry[1] * remaining;
          next[p + 2] = num(next, p + 2) + carry[2] * remaining;
          travel += Math.hypot(...carry) * remaining;
        }
        // A moving sphere can squeeze a member against another obstacle.
        // Reject a conflicting sweep before storing an unsafe step.
        if (
          settings.colliders.length > 1 &&
          settings.colliders.some((s) => s.velocity) &&
          contact(
            settings.colliders,
            num(now, p),
            num(now, p + 1),
            num(now, p + 2),
            (num(next, p) - num(now, p)) / SWARM_STEP_SECONDS,
            (num(next, p + 1) - num(now, p + 1)) / SWARM_STEP_SECONDS,
            (num(next, p + 2) - num(now, p + 2)) / SWARM_STEP_SECONDS,
            nowStep / SWARM_STEPS_PER_SECOND,
            hit.sphere,
          )
        )
          fail(
            "crowded",
            "conflicting moving collider contacts at step " + (nowStep + 1),
          );
        vx -= hit.dx;
        vy -= hit.dy;
        vz -= hit.dz;
        if (carry) [vx, vy, vz] = limited(vx, vy, vz, maxSpeed);
      }
      const speed = hit ? Math.hypot(vx, vy, vz) : startSpeed;
      next[V + p] = vx;
      next[V + p + 1] = vy;
      next[V + p + 2] = vz;
      const moving = speed > STOPPED_SPEED;
      next[H + p] = moving ? vx / speed : num(now, H + p);
      next[H + p + 1] = moving ? vy / speed : num(now, H + p + 1);
      next[H + p + 2] = moving ? vz / speed : num(now, H + p + 2);
      next[D + id] = num(now, D + id) + travel;
    }

    before = now;
    now = next;
    beforeStep = nowStep;
    nowStep++;
    const visits = finder.visited - visitedBefore;
    stats.steps++;
    stats.pairs += pairs;
    stats.visits += visits;
    stats.maxStepPairs = Math.max(stats.maxStepPairs, pairs);
    stats.maxStepVisits = Math.max(stats.maxStepVisits, visits);
    stats.maxNeighbors = Math.max(stats.maxNeighbors, most);
    if (nowStep % limits.checkpointInterval === 0) keepCheckpoint(nowStep, now);
  }

  /** Makes `now` the state at a step: on from where it is, or from the last
   *  checkpoint at or before the step, whichever is nearer. */
  function seek(target: number): void {
    if (nowStep === target) return;
    let checkpoint = 0;
    for (const kept of checkpoints.keys())
      if (kept <= target && kept > checkpoint) checkpoint = kept;
    const resume = nowStep <= target && nowStep >= checkpoint;
    const from = resume ? nowStep : checkpoint;
    if (target - from > limits.maxSeekSteps)
      fail(
        "seek",
        `step ${target} is ${target - from} steps past the nearest ` +
          `checkpoint (step ${from}); the most at once is ${limits.maxSeekSteps}`,
      );
    if (!resume) {
      now.set(checkpoints.get(checkpoint) as Float64Array);
      nowStep = checkpoint;
      beforeStep = -1;
    }
    while (nowStep < target) step();
  }

  function stateAt(target: number): Float64Array {
    if (beforeStep === target) return before;
    seek(target);
    return now;
  }

  function sample(time: number, out?: SwarmSample): SwarmSample {
    const steps = time * SWARM_STEPS_PER_SECOND;
    if (!inRange(steps, 0, limits.maxSteps))
      fail(
        "time",
        `time ${time} is not from 0 to ` +
          `${limits.maxSteps / SWARM_STEPS_PER_SECOND} seconds`,
      );
    const result = out ?? {
      time,
      step: 0,
      position: new Float64Array(count * 3),
      velocity: new Float64Array(count * 3),
      heading: new Float64Array(count * 3),
      distance: new Float64Array(count),
    };
    result.time = time;

    const nearest = Math.round(steps);
    if (Math.abs(steps - nearest) <= STEP_SNAP) {
      const state = stateAt(nearest);
      result.step = nearest;
      result.position.set(state.subarray(0, V));
      result.velocity.set(state.subarray(V, H));
      result.heading.set(state.subarray(H, D));
      result.distance.set(state.subarray(D));
      return result;
    }

    const earlier = Math.floor(steps);
    if (!(beforeStep === earlier && nowStep === earlier + 1)) {
      seek(earlier);
      step();
    }
    const t = steps - earlier;
    const blend = (to: Float64Array, offset: number): void => {
      for (let i = 0; i < to.length; i++)
        to[i] =
          num(before, offset + i) +
          (num(now, offset + i) - num(before, offset + i)) * t;
    };
    result.step = earlier;
    blend(result.position, 0);
    blend(result.velocity, V);
    blend(result.heading, H);
    blend(result.distance, D);
    // A blend of two unit vectors is shorter than one. Opposite ones blend
    // to nothing: then it faces as it did.
    const heading = result.heading;
    for (let p = 0; p < V; p += 3) {
      const squared =
        num(heading, p) * num(heading, p) +
        num(heading, p + 1) * num(heading, p + 1) +
        num(heading, p + 2) * num(heading, p + 2);
      const keep = squared < 1e-12;
      const length = Math.sqrt(squared);
      for (let axis = 0; axis < 3; axis++)
        heading[p + axis] = keep
          ? num(before, H + p + axis)
          : num(heading, p + axis) / length;
    }
    return result;
  }

  function restore(save: SwarmSave): void {
    if (save?.version !== SAVE_VERSION || !Array.isArray(save.checkpoints))
      fail("restore", "the saved checkpoints are not of this version");
    if (save.signature !== signature)
      fail(
        "restore",
        "the saved checkpoints are of another swarm (its count, seed, " +
          "spawn, limits of speed or behavior differ)",
      );
    const ordered = [...save.checkpoints].sort((a, b) => a.step - b.step);
    for (const { step: at, state } of ordered) {
      if (!Number.isInteger(at) || at < 0 || at > limits.maxSteps)
        fail("restore", `a saved checkpoint is of step ${at}`);
      if (
        state?.length !== size ||
        !Array.prototype.every.call(state, Number.isFinite)
      )
        fail("restore", `the saved checkpoint of step ${at} is damaged`);
      if (settings.colliders.length)
        for (let i = 0; i < count; i++)
          if (
            inside(
              settings.colliders,
              state,
              3 * i,
              at / SWARM_STEPS_PER_SECOND,
            )
          )
            fail("restore", "saved checkpoint inside a collider");
      keepCheckpoint(at, state);
    }
  }
  if (saved !== undefined) restore(saved);

  return {
    name,
    count,
    initialPhase: start.phase,
    sample,
    checkpointSteps: () => [...checkpoints.keys()].sort((a, b) => a - b),
    save: () => ({
      version: SAVE_VERSION,
      signature,
      checkpoints: [...checkpoints].map(([at, state]) => ({
        step: at,
        state: state.slice(),
      })),
    }),
    stats: () => ({ ...stats }),
  };
}

/** A vector no longer than `most`, its direction kept. Scaled by its
 *  largest part first, so that one too large to square is still shortened
 *  and not lost. */
function limited(x: number, y: number, z: number, most: number): SwarmVec3 {
  if (x * x + y * y + z * z <= most * most) return [x, y, z];
  const largest = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  const ux = x / largest;
  const uy = y / largest;
  const uz = z / largest;
  const scale = most / Math.sqrt(ux * ux + uy * uy + uz * uz);
  return [ux * scale, uy * scale, uz * scale];
}
