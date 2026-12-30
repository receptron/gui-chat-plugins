// Glow and trail use the GPU path in glow.ts. Solid particles use
// `particles confetti { … }` and `particles stars { … }`: bursts of confetti
// and stars on the model's own timeline, thrown at a time (a second, a beat,
// a bar of the `jingle`) and falling, fluttering and twinkling. Not
// upstream's: an extension of this package.
//
// Nothing here is random at a seek. Each particle's start, push, spin,
// flutter and colour are drawn once, as the model is built, from the block's
// `seed`, and where it is at a time is a formula of that time alone (a fall
// through air that slows it: `drag`), so a seek in any order, a loop and a
// still at a time see the same particles in the same places, to the bit.
// Where a piece of confetti lands on the `floor` is worked out once too.
//
// They are of the stage, as the script's camera and lights are, and no part
// of the model: its size, its report and every export are the same with
// them as without. A solid block is one `THREE.InstancedMesh` beside the model,
// one draw call for all its particles, whose matrices a seek writes
// (`PoseEffect`); `createModelDisplay` puts it in the viewers' scene.
import * as THREE from "three";
import { disposeWith } from "./dispose";
import { drawGlow, type GlowOptions } from "./glow";
import type { PoseEffect, PoseTrack } from "./pose";

export const PARTICLE_KINDS = ["confetti", "stars", "glow", "trail"] as const;
export type ParticleKind = (typeof PARTICLE_KINDS)[number];

/** The most particles of a model, every block's bursts together: each is an
 *  instance, written at every frame. */
export const MAX_PARTICLES = 4096;
/** The most `particles` blocks a model has: a draw call each. */
export const MAX_PARTICLE_BLOCKS = 64;
/** The most `burst` lines a block has. */
export const MAX_PARTICLE_BURSTS = 64;

type V3 = [number, number, number];

/** A `particles` block, its numbers read. Times are seconds. */
export interface ParticlesDraft extends GlowOptions {
  window?: import("./types").EffectWindow;
  kind: ParticleKind;
  line?: number;
  seed: number;
  /** Particles a burst. */
  count: number;
  /** When each burst is thrown, earliest first. */
  bursts: number[];
  /** The middle of the box they start in, and its size. */
  position: V3;
  area: V3;
  /** How each is thrown: the push all share, and how fast more, each its own
   *  way. */
  velocity: V3;
  speed: number;
  /** Downward, per second per second. */
  gravity: number;
  /** The air's own motion, which drag brings each to. */
  wind: V3;
  /** How quickly the air slows one, per second: 0.1 to 20. */
  drag: number;
  /** Turns a second. */
  spin: number;
  /** Seconds each is seen for. */
  life: number;
  /** Each one's size. */
  scale: number;
  /** The height confetti lands at and lies on: none for stars unless said. */
  floor?: number;
  /** The colours each is one of, in turn as drawn. */
  colors: V3[];
}

/** What a block came to, for the report and the tools. */
export interface ScriptParticles {
  window?: import("./types").EffectWindow;
  kind: ParticleKind;
  line?: number;
  count: number;
  bursts: number[];
  seed: number;
  life: number;
  /** Its instances: `count` a burst. */
  instances: number;
  rate?: number;
}

const glowDefaults: Omit<ParticlesDraft, "kind" | "bursts" | "line"> = {
  seed: 1,
  count: 512,
  position: [0, 0, 0],
  area: [0, 0, 0],
  velocity: [0, 0, 0],
  speed: 0,
  gravity: 0,
  wind: [0, 0, 0],
  drag: 1,
  spin: 0,
  life: 6,
  scale: 0.04,
  colors: [[0.4, 0.8, 1]],
};

/** What a block is without a line of it. */
export const PARTICLE_DEFAULTS: Record<
  ParticleKind,
  Omit<ParticlesDraft, "kind" | "bursts" | "line">
> = {
  glow: glowDefaults,
  trail: { ...glowDefaults, life: 1, rate: 120, fade: 1 },
  confetti: {
    seed: 1,
    count: 150,
    position: [0, 4, 0],
    area: [3, 0.4, 2],
    velocity: [0, 1, 0],
    speed: 1.5,
    gravity: 9.8,
    wind: [0, 0, 0],
    drag: 4,
    spin: 1.5,
    life: 5,
    scale: 0.07,
    floor: 0,
    colors: [
      [0.95, 0.25, 0.35],
      [1, 0.75, 0.15],
      [0.25, 0.7, 0.95],
      [0.4, 0.85, 0.45],
      [0.85, 0.45, 0.95],
      [1, 1, 1],
    ],
  },
  stars: {
    seed: 1,
    count: 60,
    position: [0, 2, 0],
    area: [0.4, 0.4, 0.4],
    velocity: [0, 1.5, 0],
    speed: 3,
    gravity: 1.5,
    wind: [0, 0, 0],
    drag: 1.5,
    spin: 0.4,
    life: 2.5,
    scale: 0.09,
    colors: [
      [1, 0.86, 0.35],
      [1, 1, 0.85],
      [0.7, 0.9, 1],
    ],
  },
};

/** A drawn number from 0 to 1, of a seed: the same everywhere. */
function sequence(seed: number): () => number {
  let state = seed >>> 0 || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A flat five-pointed star in x and y, a unit across. */
function starGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let n = 0; n < 10; n++) {
    const radius = n % 2 === 0 ? 0.5 : 0.21;
    const angle = Math.PI / 2 + (n * Math.PI) / 5;
    const [x, y] = [radius * Math.cos(angle), radius * Math.sin(angle)];
    if (n === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  return new THREE.ShapeGeometry(shape);
}

/** A rectangle of paper lying flat, in x and z. */
function confettiGeometry(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(1, 0.6).rotateX(-Math.PI / 2);
}

/** Of one block, what each instance was drawn: kept in numbers alone. */
interface Drawn {
  draft: ParticlesDraft;
  mesh: THREE.InstancedMesh;
  /** Its burst, a number an instance. */
  burst: Uint16Array;
  /** Start place, push (3 each). */
  start: Float64Array;
  push: Float64Array;
  /** A turn's axis (3), its start angle and speed, a flutter's reach,
   *  speed and start, a twinkle's speed and start, its size, and when it
   *  lands (Infinity for never): 12 each. */
  own: Float64Array;
}

const OWN = 12;
const POSITION = new THREE.Vector3();
const TURN = new THREE.Quaternion();
const FLAT = new THREE.Quaternion();
const AXIS = new THREE.Vector3();
const SCALE = new THREE.Vector3();
const MATRIX = new THREE.Matrix4();
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** Where a particle is at `age` seconds in the air, into `out`: a fall
 *  through air that brings it to the wind's speed plus its own sinking. */
function flight(
  draft: ParticlesDraft,
  start: Float64Array,
  push: Float64Array,
  at: number,
  age: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const k = draft.drag;
  const share = (1 - Math.exp(-k * age)) / k;
  const [wx, wy, wz] = draft.wind;
  const terminal = [wx, wy - draft.gravity / k, wz];
  return out.set(
    (start[at] as number) +
      (terminal[0] as number) * age +
      ((push[at] as number) - (terminal[0] as number)) * share,
    (start[at + 1] as number) +
      (terminal[1] as number) * age +
      ((push[at + 1] as number) - (terminal[1] as number)) * share,
    (start[at + 2] as number) +
      (terminal[2] as number) * age +
      ((push[at + 2] as number) - (terminal[2] as number)) * share,
  );
}

/** When one that starts above `floor` comes down to it: Infinity for one
 *  that never does in its life. Its height rises while its push lasts, then
 *  only falls, so the time is found by halving. */
function landing(
  draft: ParticlesDraft,
  start: Float64Array,
  push: Float64Array,
  at: number,
  floor: number,
): number {
  const height = (age: number): number =>
    flight(draft, start, push, at, age, POSITION).y;
  if ((start[at + 1] as number) <= floor) return 0;
  // (The top of its flight: where its upward speed is spent.)
  const k = draft.drag;
  const sink = -draft.gravity / k + (draft.wind[1] ?? 0);
  const up = push[at + 1] as number;
  let low = 0;
  if (up > 0 && sink < 0) low = Math.log((up - sink) / -sink) / k;
  let high = draft.life;
  if (height(high) > floor) return Infinity;
  if (low >= high) return Infinity;
  for (let n = 0; n < 48; n++) {
    const middle = (low + high) / 2;
    if (height(middle) > floor) low = middle;
    else high = middle;
  }
  return high;
}

function drawBlock(draft: ParticlesDraft, index: number): Drawn {
  const total = draft.count * draft.bursts.length;
  const random = sequence(Math.imul(draft.seed | 0, 0x9e3779b1) + index * 7919);
  const geometry = draft.kind === "stars" ? starGeometry() : confettiGeometry();
  const material =
    draft.kind === "stars"
      ? new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({
          side: THREE.DoubleSide,
          roughness: 0.5,
          metalness: 0.2,
        });
  const mesh = new THREE.InstancedMesh(geometry, material, total);
  mesh.name = `shapescript-particles-${draft.kind}`;
  // Their matrices change every frame, and so does what they cover: drawn
  // always, never cast a shadow, and never in the way of a pointer.
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.raycast = () => {};
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const burst = new Uint16Array(total);
  const start = new Float64Array(total * 3);
  const push = new Float64Array(total * 3);
  const own = new Float64Array(total * OWN);
  const colour = new THREE.Color();
  const [px, py, pz] = draft.position;
  const [ax, ay, az] = draft.area;
  const [vx, vy, vz] = draft.velocity;
  const floor = draft.floor;
  for (let n = 0; n < total; n++) {
    burst[n] = Math.floor(n / draft.count);
    const at = n * 3;
    start[at] = px + (random() - 0.5) * ax;
    start[at + 1] = py + (random() - 0.5) * ay;
    start[at + 2] = pz + (random() - 0.5) * az;
    // A way on the ball, evenly: up from the push a little more often.
    const z = random() * 2 - 1;
    const around = random() * 2 * Math.PI;
    const ring = Math.sqrt(1 - z * z);
    const fast = draft.speed * (0.35 + 0.65 * Math.cbrt(random()));
    push[at] = vx + ring * Math.cos(around) * fast;
    push[at + 1] = vy + Math.abs(z) * fast * 0.8 + z * fast * 0.2;
    push[at + 2] = vz + ring * Math.sin(around) * fast;
    const mine = n * OWN;
    AXIS.set(random() - 0.5, random() - 0.5, random() - 0.5);
    if (AXIS.lengthSq() < 1e-6) AXIS.set(1, 0, 0);
    AXIS.normalize();
    own[mine] = AXIS.x;
    own[mine + 1] = AXIS.y;
    own[mine + 2] = AXIS.z;
    own[mine + 3] = random() * 2 * Math.PI;
    own[mine + 4] = 2 * Math.PI * draft.spin * (0.6 + 0.8 * random());
    own[mine + 5] = draft.kind === "confetti" ? 0.06 + 0.12 * random() : 0;
    own[mine + 6] = 2 + 3 * random();
    own[mine + 7] = random() * 2 * Math.PI;
    own[mine + 8] = 7 + 8 * random();
    own[mine + 9] = draft.scale * (0.7 + 0.6 * random());
    own[mine + 10] =
      floor === undefined ? Infinity : landing(draft, start, push, at, floor);
    own[mine + 11] = random() * 2 * Math.PI;
    const [r, g, b] = draft.colors[n % draft.colors.length] as V3;
    mesh.setColorAt(n, colour.setRGB(r, g, b));
    mesh.setMatrixAt(n, HIDDEN);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return { draft, mesh, burst, start, push, own };
}

/** Stand one block's particles as at `time`, of a motion `duration` long
 *  that goes round: what is still in the air at the end is in the air at
 *  the start, so a loop has no seam. */
function standBlock(drawn: Drawn, time: number, duration: number): void {
  const { draft, mesh, burst, start, push, own } = drawn;
  const { life, bursts } = draft;
  const stars = draft.kind === "stars";
  const floor = draft.floor ?? 0;
  const total = burst.length;
  for (let n = 0; n < total; n++) {
    let age = time - (bursts[burst[n] as number] as number);
    if (duration > 0) age = ((age % duration) + duration) % duration;
    if (!(age >= 0 && age < life)) {
      mesh.setMatrixAt(n, HIDDEN);
      continue;
    }
    const mine = n * OWN;
    const at = n * 3;
    const lands = own[mine + 10] as number;
    const landed = age >= lands;
    flight(draft, start, push, at, landed ? lands : age, POSITION);
    AXIS.set(
      own[mine] as number,
      own[mine + 1] as number,
      own[mine + 2] as number,
    );
    const angle = (own[mine + 3] as number) + (own[mine + 4] as number) * age;
    let size = own[mine + 9] as number;
    if (stars) {
      // Faces its own way, turning about itself, and twinkles.
      TURN.setFromAxisAngle(AXIS, own[mine + 3] as number).multiply(
        FLAT.setFromAxisAngle(Z, angle),
      );
      size *=
        0.7 +
        0.3 *
          Math.cos((own[mine + 8] as number) * age + (own[mine + 7] as number));
    } else {
      // Tumbles and flutters as it falls; lies flat where it lands.
      const flutter = (own[mine + 5] as number) * (1 - Math.exp(-2 * age));
      const wave =
        (own[mine + 6] as number) * (landed ? lands : age) +
        (own[mine + 7] as number);
      POSITION.x += flutter * Math.sin(wave);
      POSITION.z += flutter * Math.cos(wave);
      TURN.setFromAxisAngle(AXIS, angle);
      const settle = Math.min(1, Math.max(0, (age - lands + 0.3) / 0.3));
      if (settle > 0) {
        FLAT.setFromAxisAngle(UP, own[mine + 11] as number);
        TURN.slerp(FLAT, settle);
      }
      if (landed) POSITION.y = floor + 0.002 + 0.0004 * (n % 5);
    }
    // Analytic pull and twist, as in glow.ts and particle-port.mjs.
    const field = draft.forceField;
    if (field) {
      const x = POSITION.x - field.x,
        y = POSITION.y - field.y,
        z = POSITION.z - field.z;
      const w = 1 - (x * x + y * y + z * z) / (field.radius * field.radius);
      if (w > 0) {
        const t = Math.min(age, lands);
        const a = field.spin * t * w * w;
        const q = field.pull * t;
        const gain = 1 - (w * w * q) / (1 + Math.abs(q));
        if (field.spatial && !landed) {
          // Preserve the precomputed landing. Limit vertical displacement
          // smoothly to the clearance above the floor for confetti.
          const dy = (gain - 1) * y;
          const clearance = Math.max(0, POSITION.y - floor);
          POSITION.y +=
            draft.floor === undefined || dy === 0
              ? dy
              : (dy * clearance) / (clearance + Math.abs(dy));
        }
        POSITION.x += gain * (Math.cos(a) * x - Math.sin(a) * z) - x;
        POSITION.z += gain * (Math.sin(a) * x + Math.cos(a) * z) - z;
      }
    }
    // In over a moment, and out over the last part of its life.
    const fade = stars ? 0.3 : 0.15;
    size *= Math.min(1, age / 0.08) * Math.min(1, (life - age) / (fade * life));
    SCALE.setScalar(size);
    mesh.setMatrixAt(n, MATRIX.compose(POSITION, TURN, SCALE));
  }
  mesh.instanceMatrix.needsUpdate = true;
}

/** A model's particles: the object drawn beside it, and what a seek does. */
export interface ParticleField extends PoseEffect {
  readonly object: THREE.Group;
  readonly info: ScriptParticles[];
}

const FIELDS = new WeakMap<THREE.Object3D, ParticleField>();

/** Make the particles of `model`, kept with it: `particlesOf(model)`. */
export function setParticles(
  model: THREE.Object3D,
  drafts: readonly ParticlesDraft[],
  tracks: readonly PoseTrack[] = [],
): ParticleField {
  const object = new THREE.Group();
  object.name = "shapescript-particles";
  const blocks = drafts.map((draft, index) => {
    if (draft.kind === "glow" || draft.kind === "trail")
      return drawGlow(
        model,
        draft,
        tracks,
        sequence(Math.imul(draft.seed | 0, 0x9e3779b1) + index * 7919),
      );
    const drawn = drawBlock(draft, index);
    return {
      mesh: drawn.mesh,
      count: drawn.burst.length,
      seek: (time: number, duration: number) =>
        standBlock(drawn, time, duration),
    };
  });
  for (const { mesh } of blocks) object.add(mesh);
  const field: ParticleField = {
    object,
    end: Math.max(
      0,
      ...drafts.map(
        ({ bursts, life, window }) =>
          window?.end ?? (bursts.at(-1) ?? 0) + life,
      ),
    ),
    info: drafts.map((draft, index) => ({
      kind: draft.kind,
      ...(draft.line === undefined ? {} : { line: draft.line }),
      count: draft.count,
      bursts: draft.window
        ? draft.bursts.map((t) => t + (draft.window?.start ?? 0))
        : draft.bursts,
      ...(draft.window ? { window: draft.window } : {}),
      seed: draft.seed,
      life: draft.life,
      instances: blocks[index]?.count ?? 0,
      ...(draft.rate ? { rate: draft.rate } : {}),
    })),
    seek(time, duration) {
      blocks.forEach((block, index) => {
        const window = drafts[index]?.window;
        if (!window) return block.seek(time, duration);
        block.mesh.visible = time >= window.start && time < window.end;
        if (block.mesh.visible)
          block.seek(time - window.start, window.end - window.start);
      });
    },
  };
  FIELDS.set(model, field);
  disposeWith(model, object);
  return field;
}

/** The particles a converted model draws beside itself: absent for one with
 *  no `particles` block. */
export function particlesOf(model: THREE.Object3D): ParticleField | undefined {
  return FIELDS.get(model);
}

const said = (value: number): string => String(Number(value.toFixed(2)));

/** The particles in a sentence, for the agent that wrote them. */
export function describeParticles(info: readonly ScriptParticles[]): string {
  if (info.length === 0) return "";
  const all = info.reduce((sum, { instances }) => sum + instances, 0);
  const each = info.map(({ kind, line, count, bursts, seed, life, rate }) =>
    rate
      ? `${kind}, ${rate} per second, ${said(life)} s each, seed ${seed}`
      : `${kind}${line === undefined ? "" : ` (line ${line})`}, ${count} a burst at ${bursts
          .slice(0, 8)
          .map(said)
          .join(
            ", ",
          )}${bursts.length > 8 ? ` and ${bursts.length - 8} more` : ""} s, ${said(life)} s each, seed ${seed}`,
  );
  return `Particles: ${each.join("; ")}: ${all} in all, in ${info.length} draw call${info.length === 1 ? "" : "s"}.`;
}
