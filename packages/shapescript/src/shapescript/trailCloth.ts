// A `cloth { … }` inside an `attach` of a `rig` or a `skeleton`: a scarf or a
// ribbon pinned at the bone by one end, trailing behind how the bone moves.
// (A `cloth` at the root is the waving sheet of `nature.ts`, as before.)
//
// Nothing is integrated and nothing is kept between seeks: a pose is of its
// time alone, so a seek, a scrub backwards and a recording agree to the bit.
//
//   - Row `i` of the strip is carried by the bone as the bone stood a little
//     earlier (`lag`, shared out evenly down the strip): the root row is where
//     the bone is now, the tip where the bone would have had it `lag` seconds
//     ago. A bone that stands still holds the strip at its rest shape; one
//     that moves leaves the tail behind.
//   - `droop` pulls each row from that carried place toward hanging straight
//     down from where the pin was then, and a closed-form wave (`amplitude`,
//     `speed`) flutters it, more toward the tip.
//   - Then the rows are put back at their length from one another, from the
//     pin outward: the strip never stretches, so no point of it is further
//     from the pin than its length and half its width.
//
// The earlier poses are read from the model's tracks (`poseMatrixAt`), which
// hold what `ik` and `sway` worked out as well as the clip.

import * as THREE from "three";
import { poseMatrixAt, type PoseEffect, type PoseTrack } from "./pose";
import type { Expression, SceneField } from "./types";

/** The most trailing cloths one model has. */
export const MAX_TRAIL_CLOTHS = 16;

/** The bounds of the lines. */
export const TRAIL_RANGES = {
  segments: [2, 48],
  lag: [0, 2],
  droop: [0, 1],
  taper: [0, 1],
  amplitude: [0, 100],
  speed: [0, 50],
  opacity: [0, 1],
  duration: [0.01, 300],
} as const;

/** What a line says when it is not written. */
export const TRAIL_DEFAULTS = {
  size: [0.12, 0.8],
  direction: [0, -1, 0],
  color: [0.85, 0.12, 0.06],
  segments: 16,
  lag: 0.3,
  droop: 0.5,
  taper: 0,
  amplitude: 0.03,
  speed: 1,
  opacity: 1,
  duration: 4,
} as const;

/** Quads across the strip. */
const ACROSS = 2;
/** The flutter's cycles a second at `speed 1` (the root sheet's `4 t`). */
const FLUTTER_RATE = 4 / (Math.PI * 2);
/** How near the pin's start and end must be, element by element, for the
 *  motion to be read as going round. */
const CLOSED = 1e-3;

type Read = (name: string, value: Expression, most: number) => number[];
type Triple = [number, number, number];

/** Stand the strip: `earlier(delay, out)` gives where the strip's own axes
 *  stood `delay` seconds ago, in its axes as they are now; `down` is gravity's
 *  way in those axes, at length 1; `phase` the flutter's angle. */
export type TrailStand = (
  earlier: (delay: number, out: THREE.Matrix4) => void,
  down: THREE.Vector3,
  phase: number,
) => void;

export interface TrailCloth {
  object: THREE.Mesh;
  stand: TrailStand;
  /** The strip's length, for what bounds it. */
  length: number;
  width: number;
  speed: number;
  /** How long it flutters for in a model nothing else moves: 0 for none. */
  end: number;
}

const COUNTS: Record<string, number> = {
  position: 3,
  direction: 3,
  color: 3,
  size: 2,
  segments: 1,
  lag: 1,
  droop: 1,
  taper: 1,
  amplitude: 1,
  speed: 1,
  opacity: 1,
  duration: 1,
};

/** Build the strip from the block's fields, standing at rest. */
export function trailCloth(fields: SceneField[], read: Read): TrailCloth {
  const values = new Map<string, number[]>();
  for (const { name, value } of fields) {
    const count = COUNTS[name];
    if (!count || values.has(name))
      throw Error(
        `cloth in an \`attach\`: unknown or duplicate field ${name} (it takes ${Object.keys(COUNTS).join(", ")})`,
      );
    const numbers = read(name, value, count);
    if (numbers.length !== count || numbers.some((n) => Math.abs(n) > 10000))
      throw Error("cloth invalid " + name);
    values.set(name, numbers);
  }
  const scalar = (name: keyof typeof TRAIL_RANGES): number => {
    const given = values.get(name)?.[0] ?? TRAIL_DEFAULTS[name];
    const [low, high] = TRAIL_RANGES[name];
    if (!(given >= low && given <= high))
      throw Error(`cloth \`${name}\` ranges from ${low} to ${high}`);
    return given;
  };
  const triple = (name: "position" | "direction" | "color"): Triple =>
    (values.get(name) ??
      (name === "position" ? [0, 0, 0] : [...TRAIL_DEFAULTS[name]])) as Triple;
  const size = values.get("size") ?? [...TRAIL_DEFAULTS.size];
  const [width, length] = size as [number, number];
  if (!(width > 0 && length > 0)) throw Error("cloth values out of range");
  const color = triple("color");
  if (color.some((n) => n < 0 || n > 1))
    throw Error("cloth values out of range");
  const rows = scalar("segments");
  if (!Number.isInteger(rows))
    throw Error("cloth `segments` is a whole number");
  const lag = scalar("lag");
  const droop = scalar("droop");
  const taper = scalar("taper");
  const amplitude = scalar("amplitude");
  const speed = scalar("speed");
  const opacity = scalar("opacity");
  const duration = scalar("duration");
  const along = new THREE.Vector3(...triple("direction"));
  if (!(along.lengthSq() > 1e-12))
    throw Error("cloth `direction` needs a length");
  along.normalize();
  // Across the strip: square to its length, and level where that can be.
  const across = new THREE.Vector3().crossVectors(
    along,
    new THREE.Vector3(0, 0, 1),
  );
  if (across.lengthSq() < 1e-6)
    across.crossVectors(along, new THREE.Vector3(1, 0, 0));
  across.normalize();
  const face = new THREE.Vector3().crossVectors(across, along).normalize();

  // ── The mesh ──
  const perRow = ACROSS + 1;
  const positions = new THREE.BufferAttribute(
    new Float32Array((rows + 1) * perRow * 3),
    3,
  );
  const uv: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= ACROSS; j++) {
      uv.push(j / ACROSS, 1 - i / rows);
      if (i === rows || j === ACROSS) continue;
      const a = i * perRow + j;
      indices.push(a, a + perRow, a + 1, a + 1, a + perRow, a + perRow + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", positions);
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const object = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(...color),
      opacity,
      transparent: opacity < 1,
      side: THREE.DoubleSide,
      roughness: 0.85,
    }),
  );
  object.position.set(...triple("position"));

  // ── Standing it ──
  const step = length / rows;
  const centres = Array.from({ length: rows + 1 }, () => new THREE.Vector3());
  const sides = Array.from({ length: rows + 1 }, () => new THREE.Vector3());
  const then = new THREE.Matrix4();
  const target = new THREE.Vector3();
  const hang = new THREE.Vector3();
  const heading = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const tau = Math.PI * 2;

  const stand: TrailStand = (earlier, down, phase) => {
    heading.copy(along);
    for (let i = 0; i <= rows; i++) {
      const share = i / rows;
      earlier(lag * share, then);
      (sides[i] as THREE.Vector3).copy(across).transformDirection(then);
      const centre = centres[i] as THREE.Vector3;
      if (i === 0) {
        // The pin: where the bone has it now, exactly.
        centre.set(0, 0, 0);
        continue;
      }
      const reach = length * share;
      target.copy(along).multiplyScalar(reach).applyMatrix4(then);
      hang.setFromMatrixPosition(then).addScaledVector(down, reach);
      target.lerp(hang, droop);
      const wave = tau * 1.35 * share - phase;
      normal.copy(face).transformDirection(then);
      target.addScaledVector(
        normal,
        amplitude * share * (Math.sin(wave) + 0.28 * Math.sin(wave * 2)),
      );
      // Back at its length from the row above, toward where it is pulled.
      const before = centres[i - 1] as THREE.Vector3;
      target.sub(before);
      const far = target.length();
      if (far > step * 1e-9 && Number.isFinite(far))
        heading.copy(target).divideScalar(far);
      centre.copy(before).addScaledVector(heading, step);
    }
    side.copy(across);
    for (let i = 0; i <= rows; i++) {
      const centre = centres[i] as THREE.Vector3;
      tangent.subVectors(
        centres[Math.min(rows, i + 1)] as THREE.Vector3,
        centres[Math.max(0, i - 1)] as THREE.Vector3,
      );
      // Square to the strip's own line there; the row above's where the
      // carried one lies along it.
      const carried = sides[i] as THREE.Vector3;
      const long = tangent.lengthSq();
      if (long > 0)
        carried.addScaledVector(tangent, -carried.dot(tangent) / long);
      if (carried.lengthSq() > 1e-12 && Number.isFinite(carried.lengthSq()))
        side.copy(carried).normalize();
      const wide = width * (1 - taper * (i / rows));
      for (let j = 0; j <= ACROSS; j++) {
        const off = wide * (j / ACROSS - 0.5);
        positions.setXYZ(
          i * perRow + j,
          centre.x + side.x * off,
          centre.y + side.y * off,
          centre.z + side.z * off,
        );
      }
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  };
  stand((_, out) => out.identity(), new THREE.Vector3(0, -1, 0), 0);
  return {
    object,
    stand,
    length,
    width,
    speed,
    end: amplitude > 0 && speed > 0 ? duration : 0,
  };
}

/** The effect that stands a strip at each seek: `root` is the model, under
 *  which the strip is, and `tracks` what moves each group of it (read when
 *  sought, so it may be filled after this is made). */
export function trailEffect(
  cloth: TrailCloth,
  root: THREE.Object3D,
  tracks: ReadonlyMap<THREE.Object3D, PoseTrack>,
): PoseEffect {
  // From the strip up to the model, which is not among them.
  const line: THREE.Object3D[] = [];
  for (
    let each: THREE.Object3D | null = cloth.object;
    each && each !== root;
    each = each.parent
  )
    line.push(each);
  const local = new THREE.Matrix4();
  /** Where the strip's axes stand in the model's at `time`. */
  const standing = (time: number, out: THREE.Matrix4): void => {
    out.identity();
    for (const each of line) {
      const track = tracks.get(each);
      out.premultiply(
        track
          ? poseMatrixAt(track, time)
          : local.compose(each.position, each.quaternion, each.scale),
      );
    }
  };
  const now = new THREE.Matrix4();
  const back = new THREE.Matrix4();
  const other = new THREE.Matrix4();
  const down = new THREE.Vector3();
  /** Whether the motion of a length comes back where it began: then the time
   *  before its start is the end of the round before. */
  let closedFor: number | undefined;
  let closed = false;
  const goesRound = (duration: number): boolean => {
    if (duration === closedFor) return closed;
    closedFor = duration;
    standing(0, now);
    standing(duration, other);
    closed =
      duration > 0 &&
      now.elements.every(
        (each, at) => Math.abs(each - (other.elements[at] as number)) <= CLOSED,
      );
    return closed;
  };
  return {
    end: cloth.end,
    seek(time, duration) {
      const round = goesRound(duration);
      standing(time, now);
      back.copy(now).invert();
      down.set(0, -1, 0).transformDirection(back);
      if (!(down.lengthSq() > 0.5)) down.set(0, -1, 0);
      const cycles =
        duration > 0 && cloth.speed > 0
          ? Math.max(1, Math.round(cloth.speed * FLUTTER_RATE * duration))
          : 0;
      cloth.stand(
        (delay, out) => {
          let at = time - delay;
          if (at < 0)
            at = round ? at - Math.floor(at / duration) * duration : 0;
          standing(at, out);
          out.premultiply(back);
        },
        down,
        duration > 0 ? (Math.PI * 2 * cycles * time) / duration : 0,
      );
    },
  };
}
