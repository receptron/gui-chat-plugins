// What a `physics { … }` block works out: balls that fall, roll and bounce
// among boxes that stay where they are. It is worked out once, while the model
// is built, in fixed steps from time 0, and comes out as two lists: each
// ball's poses, which become keys of the model's motion (`pose.ts`, so a seek,
// a playback and an export read them as they read any key), and the impacts.
// Nothing here runs while a model plays.
//
// The same input gives the same numbers: no clock, no random number, no frame
// rate, and bodies are taken in the order they were written. A model is built
// on a server and again in a page, so a step uses only + - * / and
// `Math.sqrt`, which every engine rounds alike; what a script works out with
// `sin` (a tilted box) is rounded to `GRID` before the first step.
//
// A step, for what is left of it:
//
//   1. Bodies that touch and approach each other collide: an impulse with
//      restitution and friction. One slower than the rest speed does not
//      bounce, and is no impact, so a ball comes to rest quietly.
//   2. Gravity is added, and what touches is held: no contact is left
//      approaching, and friction takes the slip out of it up to its limit,
//      which is what makes a ball roll.
//   3. Every ball goes along the straight line between its velocity before and
//      after, to the first time any two meet, however thin the box is. There
//      it begins again at 1, with the time that is left.

/** The steps a second a simulation is worked out in. */
export const PHYSICS_RATE = 240;

/** The keys a second a ball's motion is written in, besides one at each of
 *  its impacts. */
export const PHYSICS_KEY_RATE = 60;

/** The longest a `physics` block runs, in seconds: a `jingle`'s limit too. */
export const MAX_PHYSICS_SECONDS = 300;
export const MAX_PHYSICS_BALLS = 32;
export const MAX_PHYSICS_BOXES = 64;

/** The most a simulation is let take, in pairs of bodies looked at: the pairs
 *  times the steps, known before the first one. */
export const MAX_PHYSICS_WORK = 12_000_000;

/** Collisions within a step make it look again. The most times it may, over
 *  the whole simulation, as a multiple of `MAX_PHYSICS_WORK`. */
const WORK_SLACK = 2;

/** The most impacts that are kept. Later ones still happen, and are counted. */
export const MAX_PHYSICS_IMPACTS = 1024;

/** How far a number of a `physics` block may be from 0. */
export const MAX_PHYSICS_DISTANCE = 10_000;
export const MAX_PHYSICS_SPEED = 1000;
/** The smallest radius of a ball, and side of a box. */
export const MIN_PHYSICS_SIZE = 0.001;

/** Times a step may be taken up again at a collision. Past it the balls stand
 *  where they are for what is left of the step (under 1/240 s). */
const MAX_PARTS = 48;
/** Times round the touching pairs, for collisions that cause others. */
const MAX_PASSES = 24;
const SOLVER_PASSES = 16;
const NEWTON_PASSES = 40;

/** How near two bodies touch, as a share of the smaller ball's radius. */
const TOUCH = 1e-6;
/** How deep a ball may start in something before it is refused, likewise. */
const START_OVERLAP = 1e-3;
/** How far one may go into another within a step before they are parted,
 *  likewise: in a meeting too slow to bounce, and between balls wedged
 *  together. */
const EASE = 2e-3;
const DEEP = 0.1;
/** The slowest bounce: what gravity adds in this many steps. */
const REST_STEPS = 3;
const MIN_REST_SPEED = 1e-3;
/** A ball that has not moved or turned by more than this is standing still,
 *  and takes two keys however long it does. */
const STILL = 1e-9;

const GRID = 2 ** 36;
const onGrid = (value: number): number => Math.round(value * GRID) / GRID;

export type Triple = readonly [number, number, number];
export type Quadruple = readonly [number, number, number, number];

interface PhysicsBody {
  position: Triple;
  /** `x y z w`. */
  quaternion: Quadruple;
  friction: number;
  restitution: number;
}

export interface PhysicsBall extends PhysicsBody {
  angularVelocity?: Triple;
  radius: number;
  velocity: Triple;
}

export interface PhysicsBox extends PhysicsBody {
  /** Full widths along the box's own axes. */
  size: Triple;
}

export interface PhysicsScene {
  duration: number;
  gravity: Triple;
  balls: readonly PhysicsBall[];
  boxes: readonly PhysicsBox[];
}

/** The first participant indexes moving paths (balls then dynamic boxes). */
export interface RawImpact {
  /** Contact in physics-local coordinates. */
  position: [number, number, number];
  time: number;
  speed: number;
  ball: number;
  other: { kind: "ball" | "box"; index: number };
}

/** One ball's poses: three numbers of `positions` and four of `quaternions`
 *  a time. */
export interface BallPath {
  times: number[];
  positions: number[];
  quaternions: number[];
}

export interface PhysicsRun {
  paths: BallPath[];
  impacts: RawImpact[];
  /** Impacts after the last one kept. */
  dropped: number;
}

/** A body, as a script and its reader name it. */
export interface PhysicsBodyName {
  kind: "ball" | "box";
  /** 1 for the first of its kind the script makes, and so on. */
  index: number;
  /** The block's `name`, where it has one. */
  name?: string;
  /** 1-based line of the block; every body a loop makes has the same one. */
  line?: number;
}

/** An impact in model time. The legacy `ball` field can also name a moving box. */
export interface PhysicsImpact {
  /** Contact in physics-local coordinates. */
  position: [number, number, number];
  /** Seconds into the motion. */
  time: number;
  /** How fast the two came together just before, along the line they push
   *  each other on: above 0, in units a second. */
  speed: number;
  ball: PhysicsBodyName;
  other: PhysicsBodyName;
}

/** One note an impact plays, of a body with a `sound`. */
export interface ImpactNote {
  /** The impact's, in seconds into the motion. */
  time: number;
  /** The body that sounds: either of the two that met. */
  body: PhysicsBodyName;
  instrument: string;
  /** A note, or a chord as a `jingle` writes one (C4+E4). */
  pitch: string;
  /** Above 0, up to 1. */
  volume: number;
}

/** What the impacts play: notes of the model's music, beside a `jingle`'s. */
export interface ImpactMusic {
  /** In the order they sound. */
  notes: ImpactNote[];
  /** Strikes that are no note: too slow, too close to a faster one of the
   *  same body, or too near the end. */
  quiet: number;
  /** Strikes left out because the music is at a limit. */
  omitted: number;
}

/** What a script's `physics` worked out, besides the motion itself. */
export interface ScriptPhysics {
  /** Offset in model seconds. Omitted for a run starting at zero. */
  start?: number;
  /** Simulated seconds, excluding the initial hold. */
  duration: number;
  balls: PhysicsBodyName[];
  boxes: PhysicsBodyName[];
  /** In the order they happened. A ball that rolls or rests on something
   *  makes none. */
  impacts: PhysicsImpact[];
  /** How many happened after the last of `impacts`. */
  dropped: number;
  /** What they play. Absent where no body has a `sound`. */
  music?: ImpactMusic;
}

const stepsOf = (duration: number, rate: number): number =>
  Math.max(1, Math.ceil(duration * rate - 1e-9));

/** How many pairs of bodies a simulation looks at, if nothing collides. */
export function physicsWork(
  duration: number,
  balls: number,
  boxes: number,
): number {
  return (
    stepsOf(duration, PHYSICS_RATE) * balls * (1 + (balls - 1) / 2 + boxes)
  );
}

/** A simulation that goes past a limit while it runs. */
export class PhysicsLimitError extends Error {}

class Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Radians a second. */
  wx = 0;
  wy = 0;
  wz = 0;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  readonly r: number;
  /** One over its mass: balls are all as dense, so a mass is a radius cubed. */
  readonly im: number;
  /** One over its moment of inertia, a solid ball's. */
  readonly ii: number;
  /** The velocities before gravity and the contacts' hold. */
  ox = 0;
  oy = 0;
  oz = 0;
  owx = 0;
  owy = 0;
  owz = 0;
  /** The velocity it goes along in this part of a step. */
  ux = 0;
  uy = 0;
  uz = 0;
  /** How far it has gone since the pairs near it were looked for. */
  gone = 0;
  readonly path: BallPath = { times: [], positions: [], quaternions: [] };

  constructor(
    readonly index: number,
    { radius, position, velocity, quaternion }: PhysicsBall,
  ) {
    this.r = onGrid(radius);
    this.im = 1 / (this.r * this.r * this.r);
    this.ii = (2.5 * this.im) / (this.r * this.r);
    this.x = onGrid(position[0]);
    this.y = onGrid(position[1]);
    this.z = onGrid(position[2]);
    this.vx = onGrid(velocity[0]);
    this.vy = onGrid(velocity[1]);
    this.vz = onGrid(velocity[2]);
    const [x, y, z, w] = unit(quaternion);
    this.qx = x;
    this.qy = y;
    this.qz = z;
    this.qw = w;
  }

  /** Turn by the rotation `x y z` (an axis times an angle). */
  turn(x: number, y: number, z: number): void {
    const square = x * x + y * y + z * z;
    if (square === 0) return;
    // The quaternion's sine and cosine as their first terms, which are exact
    // to 1e-7 for a turn of half a radian; made of length 1 below.
    const s = 0.5 - square / 48 + (square * square) / 3840;
    const w = 1 - square / 8 + (square * square) / 384;
    const ax = x * s;
    const ay = y * s;
    const az = z * s;
    const { qx, qy, qz, qw } = this;
    const nx = w * qx + ax * qw + ay * qz - az * qy;
    const ny = w * qy - ax * qz + ay * qw + az * qx;
    const nz = w * qz + ax * qy - ay * qx + az * qw;
    const nw = w * qw - ax * qx - ay * qy - az * qz;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
    this.qx = nx / length;
    this.qy = ny / length;
    this.qz = nz / length;
    this.qw = nw / length;
  }

  /** Write where it is at `time`, over a key of the same time. */
  key(time: number): void {
    const { times, positions, quaternions } = this.path;
    const last = times.length - 1;
    const still = (index: number): boolean =>
      Math.abs((positions[index * 3] as number) - this.x) <= STILL &&
      Math.abs((positions[index * 3 + 1] as number) - this.y) <= STILL &&
      Math.abs((positions[index * 3 + 2] as number) - this.z) <= STILL &&
      Math.abs((quaternions[index * 4] as number) - this.qx) <= STILL &&
      Math.abs((quaternions[index * 4 + 1] as number) - this.qy) <= STILL &&
      Math.abs((quaternions[index * 4 + 2] as number) - this.qz) <= STILL &&
      Math.abs((quaternions[index * 4 + 3] as number) - this.qw) <= STILL;
    const over =
      last >= 0 && time - (times[last] as number) < 1e-9
        ? true
        : last >= 1 && still(last) && still(last - 1);
    const slot = over ? last : last + 1;
    // (The first key is at 0, whatever is written over it.)
    times[slot] = slot === 0 ? 0 : time;
    positions[slot * 3] = this.x;
    positions[slot * 3 + 1] = this.y;
    positions[slot * 3 + 2] = this.z;
    quaternions[slot * 4] = this.qx;
    quaternions[slot * 4 + 1] = this.qy;
    quaternions[slot * 4 + 2] = this.qz;
    quaternions[slot * 4 + 3] = this.qw;
  }
}

function unit(quaternion: Quadruple): Quadruple {
  const [x, y, z, w] = quaternion.map(onGrid) as unknown as Quadruple;
  const length = Math.sqrt(x * x + y * y + z * z + w * w);
  return length > 0
    ? [x / length, y / length, z / length, w / length]
    : [0, 0, 0, 1];
}

class Box {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Half its widths. */
  readonly hx: number;
  readonly hy: number;
  readonly hz: number;
  /** Its three axes, one after another. */
  readonly axes: readonly number[];

  constructor(
    readonly index: number,
    { position, size, quaternion }: PhysicsBox,
  ) {
    this.x = onGrid(position[0]);
    this.y = onGrid(position[1]);
    this.z = onGrid(position[2]);
    this.hx = onGrid(size[0]) / 2;
    this.hy = onGrid(size[1]) / 2;
    this.hz = onGrid(size[2]) / 2;
    const [x, y, z, w] = unit(quaternion);
    this.axes = [
      1 - 2 * (y * y + z * z),
      2 * (x * y + z * w),
      2 * (x * z - y * w),
      2 * (x * y - z * w),
      1 - 2 * (x * x + z * z),
      2 * (y * z + x * w),
      2 * (x * z + y * w),
      2 * (y * z - x * w),
      1 - 2 * (x * x + y * y),
    ];
  }
}

/** Two bodies that can meet: a ball, and a box or a later ball. */
class Pair {
  /** From the other to the ball, of length 1; and how far apart they are,
   *  below 0 where they overlap. As last measured. */
  nx = 0;
  ny = 1;
  nz = 0;
  gap = 0;
  readonly touch: number;
  /** What 1 of impulse changes their speed by, along the normal. */
  readonly k: number;
  /** Impulses of the hold in this part of a step: along the normal, and
   *  across it. */
  jn = 0;
  jx = 0;
  jy = 0;
  jz = 0;

  constructor(
    readonly a: Ball,
    readonly b: Ball | undefined,
    readonly box: Box | undefined,
    readonly friction: number,
    readonly restitution: number,
  ) {
    this.touch = TOUCH * (b ? Math.min(a.r, b.r) : a.r);
    this.k = a.im + (b ? b.im : 0);
  }

  /** The gap and the normal, `t` seconds along the way both are going. */
  measure(t: number): void {
    const { a, b, box } = this;
    let x = a.x + a.ux * t;
    let y = a.y + a.uy * t;
    let z = a.z + a.uz * t;
    if (b) {
      x -= b.x + b.ux * t;
      y -= b.y + b.uy * t;
      z -= b.z + b.uz * t;
      const d = Math.sqrt(x * x + y * y + z * z);
      this.gap = d - a.r - b.r;
      if (d > 0) {
        this.nx = x / d;
        this.ny = y / d;
        this.nz = z / d;
      }
      return;
    }
    const { hx, hy, hz, axes } = box as Box;
    const m = axes as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    x -= (box as Box).x;
    y -= (box as Box).y;
    z -= (box as Box).z;
    // Along the box's own axes, and from the nearest point of the box: one
    // reading for a face, an edge and a corner.
    const px = x * m[0] + y * m[1] + z * m[2];
    const py = x * m[3] + y * m[4] + z * m[5];
    const pz = x * m[6] + y * m[7] + z * m[8];
    let dx = px - (px > hx ? hx : px < -hx ? -hx : px);
    let dy = py - (py > hy ? hy : py < -hy ? -hy : py);
    let dz = pz - (pz > hz ? hz : pz < -hz ? -hz : pz);
    let d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > 0) {
      this.gap = d - a.r;
    } else {
      // The centre is in the box: out by the nearest face.
      const ix = hx - Math.abs(px);
      const iy = hy - Math.abs(py);
      const iz = hz - Math.abs(pz);
      const least = Math.min(ix, iy, iz);
      dx = least === ix ? (px < 0 ? -1 : 1) : 0;
      dy = least !== ix && least === iy ? (py < 0 ? -1 : 1) : 0;
      dz = least !== ix && least !== iy ? (pz < 0 ? -1 : 1) : 0;
      d = 1;
      this.gap = -least - a.r;
    }
    dx /= d;
    dy /= d;
    dz /= d;
    this.nx = dx * m[0] + dy * m[3] + dz * m[6];
    this.ny = dx * m[1] + dy * m[4] + dz * m[7];
    this.nz = dx * m[2] + dy * m[5] + dz * m[8];
  }

  /** How fast they come apart, along the normal: below 0 as they approach. */
  apart(): number {
    const { a, b, nx, ny, nz } = this;
    return b
      ? (a.vx - b.vx) * nx + (a.vy - b.vy) * ny + (a.vz - b.vz) * nz
      : a.vx * nx + a.vy * ny + a.vz * nz;
  }

  /** `apart`, of the way they are going in this part of a step. */
  along(): number {
    const { a, b, nx, ny, nz } = this;
    return b
      ? (a.ux - b.ux) * nx + (a.uy - b.uy) * ny + (a.uz - b.uz) * nz
      : a.ux * nx + a.uy * ny + a.uz * nz;
  }

  /** The impulse `x y z` on the ball where they touch, and its opposite on
   *  the other. */
  push(x: number, y: number, z: number): void {
    const { a, b, nx, ny, nz } = this;
    a.vx += x * a.im;
    a.vy += y * a.im;
    a.vz += z * a.im;
    const tx = ny * z - nz * y;
    const ty = nz * x - nx * z;
    const tz = nx * y - ny * x;
    const spin = a.r * a.ii;
    a.wx -= tx * spin;
    a.wy -= ty * spin;
    a.wz -= tz * spin;
    if (!b) return;
    b.vx -= x * b.im;
    b.vy -= y * b.im;
    b.vz -= z * b.im;
    const other = b.r * b.ii;
    b.wx -= tx * other;
    b.wy -= ty * other;
    b.wz -= tz * other;
  }

  /** Change the impulse across the normal toward the one that stops the slip
   *  where they touch, its whole held to `most`. */
  grip(most: number): void {
    if (!(this.friction > 0)) return;
    const { a, b, nx, ny, nz } = this;
    const sx = a.r * a.wx + (b ? b.r * b.wx : 0);
    const sy = a.r * a.wy + (b ? b.r * b.wy : 0);
    const sz = a.r * a.wz + (b ? b.r * b.wz : 0);
    let x = a.vx - (b ? b.vx : 0) - (sy * nz - sz * ny);
    let y = a.vy - (b ? b.vy : 0) - (sz * nx - sx * nz);
    let z = a.vz - (b ? b.vz : 0) - (sx * ny - sy * nx);
    const along = x * nx + y * ny + z * nz;
    x -= along * nx;
    y -= along * ny;
    z -= along * nz;
    // A push across a solid ball's surface moves the surface 1 + 5/2 times
    // as much as it moves the ball.
    const k = 3.5 * this.k;
    let jx = this.jx - x / k;
    let jy = this.jy - y / k;
    let jz = this.jz - z / k;
    const size = Math.sqrt(jx * jx + jy * jy + jz * jz);
    if (size > most) {
      const share = most / size;
      jx *= share;
      jy *= share;
      jz *= share;
    }
    this.push(jx - this.jx, jy - this.jy, jz - this.jz);
    this.jx = jx;
    this.jy = jy;
    this.jz = jz;
  }

  rest(): void {
    this.jn = 0;
    this.jx = 0;
    this.jy = 0;
    this.jz = 0;
  }
}

/** Of two bodies' `friction` or `restitution`, the pair's: the geometric
 *  mean, so two alike keep theirs and a 0 makes 0. */
const shared = (one: number, other: number): number => Math.sqrt(one * other);

function pairsOf(
  { balls: given, boxes: standing }: PhysicsScene,
  balls: readonly Ball[],
): Pair[] {
  const boxes = standing.map((box, index) => new Box(index, box));
  const pairs: Pair[] = [];
  const mix = (one: PhysicsBody, other: PhysicsBody): [number, number] => [
    shared(one.friction, other.friction),
    shared(one.restitution, other.restitution),
  ];
  // Boxes last: where a ball is pushed two ways, the box, which cannot give,
  // has the last word.
  balls.forEach((a, index) => {
    balls.slice(index + 1).forEach((b) => {
      pairs.push(
        new Pair(
          a,
          b,
          undefined,
          ...mix(given[a.index] as PhysicsBall, given[b.index] as PhysicsBall),
        ),
      );
    });
  });
  for (const a of balls)
    for (const box of boxes)
      pairs.push(
        new Pair(
          a,
          undefined,
          box,
          ...mix(
            given[a.index] as PhysicsBall,
            standing[box.index] as PhysicsBox,
          ),
        ),
      );
  return pairs;
}

const otherOf = (pair: Pair): RawImpact["other"] =>
  pair.b
    ? { kind: "ball", index: pair.b.index }
    : { kind: "box", index: (pair.box as Box).index };

/** The first two bodies that start one inside the other, and by how much: a
 *  scene to refuse. Nothing for one that can begin. */
export function startOverlap(
  scene: PhysicsScene,
): (Pick<RawImpact, "ball" | "other"> & { depth: number }) | undefined {
  const balls = scene.balls.map((ball, index) => new Ball(index, ball));
  for (const pair of pairsOf(scene, balls)) {
    pair.measure(0);
    if (pair.gap < (-START_OVERLAP * pair.touch) / TOUCH)
      return { ball: pair.a.index, other: otherOf(pair), depth: -pair.gap };
  }
  return undefined;
}

/** When two bodies meet on the way they are going, before `most`: undefined
 *  when they do not. A ball's distance from a ball or a box along a line is
 *  convex, so Newton's steps from this side come up to the meeting and never
 *  past it, at any speed and for any thickness. */
function meeting(pair: Pair, most: number): number | undefined {
  const { a, b } = pair;
  const ux = a.ux - (b ? b.ux : 0);
  const uy = a.uy - (b ? b.uy : 0);
  const uz = a.uz - (b ? b.uz : 0);
  const reach = most * most * (ux * ux + uy * uy + uz * uz);
  if (pair.gap * pair.gap > reach) return undefined;
  let t = 0;
  for (let pass = 0; pass < NEWTON_PASSES; pass++) {
    if (pass > 0) pair.measure(t);
    if (pair.gap <= pair.touch / 2) return t;
    const rate = ux * pair.nx + uy * pair.ny + uz * pair.nz;
    if (!(rate < 0)) return undefined;
    t -= pair.gap / rate;
    if (!(t < most)) return undefined;
  }
  return pair.gap <= pair.touch ? t : undefined;
}

/** Work a scene out from time 0 to its duration. `checkBudget` is called now
 *  and then, to throw when the model has taken too long; `rate` is for
 *  measuring how the step matters. */
export function simulatePhysics(
  scene: PhysicsScene,
  {
    checkBudget,
    rate = PHYSICS_RATE,
  }: { checkBudget?: () => void; rate?: number } = {},
): PhysicsRun {
  const { duration } = scene;
  const [gx, gy, gz] = scene.gravity.map(onGrid) as [number, number, number];
  const balls = scene.balls.map((ball, index) => new Ball(index, ball));
  const pairs = pairsOf(scene, balls);
  const impacts: RawImpact[] = [];
  let dropped = 0;
  const steps = stepsOf(duration, rate);
  const restSpeed = Math.max(
    MIN_REST_SPEED,
    (REST_STEPS * Math.sqrt(gx * gx + gy * gy + gz * gz)) / rate,
  );
  const quiet = restSpeed * 1e-6;
  const stride = Math.max(1, Math.round(rate / PHYSICS_KEY_RATE));
  const most = MAX_PHYSICS_WORK * WORK_SLACK * Math.max(1, rate / PHYSICS_RATE);
  let work = 0;
  let touching: Pair[] = [];
  /** The pairs that could meet before a ball has gone `slack` from where it
   *  was when they were looked for. */
  let close: Pair[] = [];
  let slack = -1;

  const record = (pair: Pair, time: number, speed: number): void => {
    const other = otherOf(pair);
    // Once a moment for two bodies, however the collisions around them go.
    for (let index = impacts.length - 1; index >= 0; index--) {
      const before = impacts[index] as RawImpact;
      if (before.time !== time) break;
      if (
        before.ball === pair.a.index &&
        before.other.kind === other.kind &&
        before.other.index === other.index
      ) {
        before.speed = Math.max(before.speed, speed);
        return;
      }
    }
    if (impacts.length >= MAX_PHYSICS_IMPACTS) {
      dropped += 1;
      return;
    }
    const { a, nx, ny, nz } = pair;
    impacts.push({
      time,
      speed,
      ball: a.index,
      other,
      position: [a.x - a.r * nx, a.y - a.r * ny, a.z - a.r * nz],
    });
    pair.a.key(time);
    pair.b?.key(time);
  };

  const collide = (time: number): void => {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      let any = false;
      for (const pair of touching) {
        const speed = -pair.apart();
        if (!(speed > quiet)) continue;
        any = true;
        const bounces = speed > restSpeed;
        const push = ((1 + (bounces ? pair.restitution : 0)) * speed) / pair.k;
        pair.rest();
        pair.grip(pair.friction * push);
        pair.push(push * pair.nx, push * pair.ny, push * pair.nz);
        if (bounces) record(pair, time, speed);
      }
      if (!any) return;
    }
    support();
  };

  /** Go through the touching balls from those on a box outward, `settle`ing
   *  each with the one it rests on, which does not give; then with the boxes.
   *  Weighing one against the other, a heavy ball on a light one takes
   *  hundreds of passes to learn of the floor beneath both. */
  const outward = (settle: (pair: Pair, moves: Ball) => void): void => {
    const onBox = touching.filter(({ box }) => box);
    const held = new Set(onBox.map(({ a }) => a));
    for (let found = true; found;) {
      found = false;
      for (const pair of touching) {
        const { a, b } = pair;
        if (!b || held.has(a) === held.has(b)) continue;
        const moves = held.has(a) ? b : a;
        settle(pair, moves);
        held.add(moves);
        found = true;
      }
    }
    for (const pair of onBox) settle(pair, pair.a);
  };

  /** No ball goes into what holds it. */
  const support = (): void =>
    outward((pair, moves) => {
      const speed = -pair.apart();
      if (!(speed > 0)) return;
      const away = moves === pair.a ? speed : -speed;
      moves.vx += away * pair.nx;
      moves.vy += away * pair.ny;
      moves.vz += away * pair.nz;
    });

  /** Gravity for `h` seconds, against what holds a ball up. */
  const hold = (h: number): void => {
    for (const ball of balls) {
      ball.ox = ball.vx;
      ball.oy = ball.vy;
      ball.oz = ball.vz;
      ball.owx = ball.wx;
      ball.owy = ball.wy;
      ball.owz = ball.wz;
      ball.vx += gx * h;
      ball.vy += gy * h;
      ball.vz += gz * h;
    }
    for (const pair of touching) pair.rest();
    let changed = 0;
    for (let pass = 0; pass < SOLVER_PASSES; pass++) {
      changed = 0;
      for (const pair of touching) {
        const speed = pair.apart();
        const jn = Math.max(0, pair.jn - speed / pair.k);
        const more = jn - pair.jn;
        pair.jn = jn;
        if (more !== 0)
          pair.push(more * pair.nx, more * pair.ny, more * pair.nz);
        pair.grip(pair.friction * jn);
        changed = Math.max(changed, Math.abs(more) * pair.k);
      }
      if (!(changed > quiet)) break;
    }
    if (changed > quiet) support();
    for (const ball of balls) {
      ball.ux = (ball.ox + ball.vx) / 2;
      ball.uy = (ball.oy + ball.vy) / 2;
      ball.uz = (ball.oz + ball.vz) / 2;
    }
  };

  /** How far into the next `left` seconds nothing new meets. */
  const clear = (left: number): number => {
    let first = left;
    for (const { ux, uy, uz, gone } of balls) {
      const speed = Math.sqrt(ux * ux + uy * uy + uz * uz);
      if (gone + speed * first > slack) first = (slack - gone) / speed;
    }
    const eased: Pair[] = [];
    for (const pair of close) {
      const radius = pair.touch / TOUCH;
      if (pair.gap > pair.touch) {
        const t = meeting(pair, first);
        if (t === undefined) continue;
        // Too slow to bounce or to go in by more than a hair: let it, and be
        // parted below. A heap of balls is full of these, and stopping the
        // step for each is most of what a heap would cost.
        const speed = -pair.along();
        if (speed > restSpeed || speed * left > EASE * radius) first = t;
        else eased.push(pair);
        continue;
      }
      // Held already. Where the hold did not settle (a ball wedged by heavier
      // ones), it goes no deeper than this before it is looked at again.
      const speed = -pair.along();
      const deep = DEEP * radius;
      if (deep < speed * first) first = deep / speed;
    }
    touching.push(...eased);
    return first;
  };

  const advance = (t: number, left: number): void => {
    const share = t / left;
    for (const ball of balls) {
      const { ux, uy, uz } = ball;
      ball.gone += Math.sqrt(ux * ux + uy * uy + uz * uz) * t;
      ball.x += ux * t;
      ball.y += uy * t;
      ball.z += uz * t;
      const wx = ball.owx + (ball.wx - ball.owx) * share;
      const wy = ball.owy + (ball.wy - ball.owy) * share;
      const wz = ball.owz + (ball.wz - ball.owz) * share;
      ball.turn(
        ((ball.owx + wx) / 2) * t,
        ((ball.owy + wy) / 2) * t,
        ((ball.owz + wz) / 2) * t,
      );
      ball.wx = wx;
      ball.wy = wy;
      ball.wz = wz;
      if (share < 1) {
        ball.vx = ball.ox + (ball.vx - ball.ox) * share;
        ball.vy = ball.oy + (ball.vy - ball.oy) * share;
        ball.vz = ball.oz + (ball.vz - ball.oz) * share;
      }
    }
  };

  /** Apart again, what the hold let into one another. */
  const part = (): void => {
    for (let pass = 0; pass < 4; pass++) {
      let any = false;
      for (const pair of touching) {
        pair.measure(0);
        if (!(pair.gap < -pair.touch)) continue;
        any = true;
        const { a, b, nx, ny, nz } = pair;
        const push = -pair.gap / pair.k;
        a.x += nx * push * a.im;
        a.y += ny * push * a.im;
        a.z += nz * push * a.im;
        a.gone += push * a.im;
        if (!b) continue;
        b.x -= nx * push * b.im;
        b.y -= ny * push * b.im;
        b.z -= nz * push * b.im;
        b.gone += push * b.im;
      }
      if (!any) return;
    }
    outward((pair, moves) => {
      pair.measure(0);
      if (!(pair.gap < 0)) return;
      const out = moves === pair.a ? -pair.gap : pair.gap;
      moves.x += out * pair.nx;
      moves.y += out * pair.ny;
      moves.z += out * pair.nz;
      moves.gone -= pair.gap;
    });
  };

  /** Measure the pairs that are near. `early`, at the start of a step: before
   *  the room is used up, so that it is seldom used up within one. */
  const look = (early: boolean): void => {
    work += close.length + balls.length;
    let stale = slack < 0;
    const enough = slack * (early ? 0.5 : 1 - 1e-9);
    for (const { gone } of balls) stale ||= gone >= enough;
    if (stale) {
      work += pairs.length;
      let fastest = 0;
      for (const ball of balls) {
        const { vx, vy, vz } = ball;
        fastest = Math.max(fastest, vx * vx + vy * vy + vz * vz);
        ball.gone = 0;
      }
      // Room for the next few steps at the speeds there are now. A ball that
      // is sent off faster uses it up sooner, and is looked after again.
      slack = (8 * Math.sqrt(fastest)) / rate + (16 * restSpeed) / rate;
      close = pairs.filter((pair) => {
        pair.measure(0);
        return pair.gap <= 2 * slack + pair.touch;
      });
    } else for (const pair of close) pair.measure(0);
    if (work > most)
      throw new PhysicsLimitError(
        "its balls collide too often to work out: fewer balls, a lower `restitution` or a shorter `duration` takes less",
      );
    touching = close.filter((pair) => pair.gap <= pair.touch);
  };

  for (const ball of balls) ball.key(0);
  look(true);
  part();
  for (let step = 1; step <= steps; step++) {
    if (step % 64 === 0) checkBudget?.();
    const from = (step - 1) / rate;
    const to = step === steps ? duration : step / rate;
    const whole = to - from;
    let left = whole;
    for (let count = 0; count < MAX_PARTS && left > whole * 1e-9; count++) {
      look(count === 0);
      collide(to - left);
      hold(left);
      const t = clear(left);
      advance(t, left);
      part();
      left = t < left ? left - t : 0;
    }
    if (step % stride === 0 || step === steps)
      for (const ball of balls) ball.key(to);
  }
  return { paths: balls.map((ball) => ball.path), impacts, dropped };
}

const short = (value: number): string => {
  const said = Number(value.toFixed(2));
  return String(said === 0 ? 0 : said);
};

/** A body in a sentence: its name, or its kind and number. */
export function bodyLabel({ kind, index, name }: PhysicsBodyName): string {
  return name === undefined ? `${kind} ${index}` : `${kind} "${name}"`;
}

/** The impacts a description lists before it only counts them. */
const LISTED = 16;

/** What a script's `physics` did, for the agent that wrote it. */
export function describePhysics(physics: ScriptPhysics): string {
  const { duration, balls, boxes, impacts, dropped, music } = physics;
  const count = (many: number, one: string, more = `${one}s`): string =>
    `${many} ${many === 1 ? one : more}`;
  const total = impacts.length + dropped;
  const listed = impacts
    .slice(0, LISTED)
    .map(
      ({ time, speed, ball, other }) =>
        `${short(time)} s ${bodyLabel(ball)} on ${bodyLabel(other)} at ${short(speed)}`,
    );
  const rest = total - listed.length;
  return `Physics: ${physics.start ? `start ${short(physics.start)} s, ` : ""}${short(duration)} s, ${count(balls.length, "ball")}, ${count(boxes.length, "box", "boxes")}, ${count(total, "impact")}${listed.length > 0 ? ` (${listed.join("; ")}${rest > 0 ? `; and ${rest} more` : ""})` : ""}.${music ? ` ${describeMusic(music)}` : ""}`;
}

/** What the impacts play, in a sentence. */
function describeMusic({ notes, quiet, omitted }: ImpactMusic): string {
  const listed = notes
    .slice(0, LISTED)
    .map(
      ({ time, body, instrument, pitch, volume }) =>
        `${short(time)} s ${bodyLabel(body)} ${instrument} ${pitch} at ${short(volume)}`,
    );
  const rest = notes.length - listed.length;
  return [
    `Impacts that sound: ${notes.length}`,
    listed.length > 0
      ? ` (${listed.join("; ")}${rest > 0 ? `; and ${rest} more` : ""})`
      : "",
    quiet > 0
      ? `; ${quiet} too slow, too close to a faster one or too near the end to be heard`
      : "",
    omitted > 0 ? `; ${omitted} left out, past the limits` : "",
    ".",
  ].join("");
}
