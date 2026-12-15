// A `camera` and `light`s that move on the model's own timeline: the `key`
// lines of those blocks, a `target` that follows something of the model as it
// moves, and cuts. Not upstream's: an extension of this package.
//
// The keys are read once, as the model is built (`toThreeJS`), into the
// channels here: times in seconds, a value at each, and whether a key is cut
// to. Where a camera or a light stands at a time is a function of that time
// alone, read from the channels and from where the model stands then (a
// `target` names a part of it, which the channel holds as the object itself).
// So a seek, a loop and a playback read it as they read the model's pose,
// and nothing here keeps a clock or touches the DOM.
import * as THREE from "three";
import type { ScriptCamera, ScriptLight } from "./toThreeJS";

/** How a channel goes from one key to the next: evenly, easing out of each
 *  and into the next, staying at each until the next, or along a smooth
 *  curve through them all (a camera that flies round). */
export type StageEase = "linear" | "smooth" | "hold" | "curve";
export const STAGE_EASES: readonly StageEase[] = [
  "linear",
  "smooth",
  "hold",
  "curve",
];

/** The most `key` lines a `camera` or a `light` takes. */
export const MAX_STAGE_KEYS = 1024;

/** One thing a camera or a light has keys of: earliest first. A key may be
 *  at the time of the key before it only where it is cut to. */
export interface StageChannel {
  /** Seconds, from 0. */
  times: number[];
  /** True where the key is cut to: what was in force holds until its time,
   *  and then is this key's at once. */
  cuts: boolean[];
  /** Each key's numbers (a point, a way, a colour, an angle), or the part of
   *  the model a `target` follows: its joint, wherever the model then has
   *  it. */
  values: (readonly number[] | THREE.Object3D)[];
}

/** A camera's channels. The fov is in degrees. A camera with a `target` has
 *  no `direction`: it looks at the target. */
export interface StageCamera {
  ease: StageEase;
  position?: StageChannel;
  direction?: StageChannel;
  look?: StageChannel;
  fov?: StageChannel;
  /** The names its `target`s followed, as written, each once. */
  follows: string[];
  /** How many keys, cuts, and the time of its last key. */
  keys: number;
  cutCount: number;
  end: number;
}

/** A light's channels. The colour is red, green and blue, and its
 *  brightness (the alpha of a `color`, or an `intensity`) is a channel of
 *  its own. The spread is in degrees. */
export interface StageLight extends Omit<StageCamera, "fov"> {
  color?: StageChannel;
  intensity?: StageChannel;
  spread?: StageChannel;
  penumbra?: StageChannel;
}

const point = new THREE.Vector3();

/** A key's numbers, or where the part it follows now is. */
function read(value: readonly number[] | THREE.Object3D): readonly number[] {
  if (!(value instanceof THREE.Object3D)) return value;
  value.updateWorldMatrix(true, false);
  point.setFromMatrixPosition(value.matrixWorld);
  return [point.x, point.y, point.z];
}

/** The index of the last key at or before `time`; -1 before the first. */
function keyBefore(times: readonly number[], time: number): number {
  let low = 0;
  let high = times.length - 1;
  if (!(time >= (times[0] ?? 0))) return -1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((times[middle] ?? 0) <= time) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The slope of a channel between two of its keys, per second. */
function slope(
  channel: StageChannel,
  from: number,
  to: number,
): number[] | undefined {
  const { times, cuts, values } = channel;
  const later = Math.max(from, to);
  const [one, other] = [values[from], values[to]];
  if (!one || !other || from < 0 || cuts[later]) return undefined;
  const span = (times[to] ?? 0) - (times[from] ?? 0);
  if (!(span !== 0)) return undefined;
  const [a, b] = [read(one), read(other)];
  return a.map((value, index) => ((b[index] ?? value) - value) / span);
}

/** What `channel` is at `time` (seconds): its first key's before it, its
 *  last key's after it, and between two keys as `ease` says. A key that is
 *  cut to is not gone to: the key before holds until its time. */
export function channelAt(
  channel: StageChannel,
  time: number,
  ease: StageEase,
): number[] {
  const { times, cuts, values } = channel;
  const index = Math.max(keyBefore(times, time), 0);
  const here = [...read(values[index] ?? [])];
  const next = index + 1;
  const after = values[next];
  if (!after || cuts[next] || ease === "hold" || !(time > (times[index] ?? 0)))
    return here;
  const there = read(after);
  const span = (times[next] ?? 0) - (times[index] ?? 0);
  const s = Math.min(Math.max((time - (times[index] ?? 0)) / span, 0), 1);
  if (ease === "curve") {
    // Hermite, with the slope at each key the mean of those on either side
    // of it, where the key is not a cut's edge: through every key, and with
    // no corner at one.
    const tangent = (at: number): number[] | undefined => {
      const before = slope(channel, at - 1, at);
      const beyond = slope(channel, at, at + 1);
      return before && beyond
        ? before.map((value, axis) => (value + (beyond[axis] ?? value)) / 2)
        : (before ?? beyond);
    };
    const [m0, m1] = [tangent(index), tangent(next)];
    const s2 = s * s;
    const s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;
    return here.map(
      (value, axis) =>
        h00 * value +
        h10 * span * (m0?.[axis] ?? 0) +
        h01 * (there[axis] ?? value) +
        h11 * span * (m1?.[axis] ?? 0),
    );
  }
  const w = ease === "smooth" ? s * s * (3 - 2 * s) : s;
  return here.map(
    (value, axis) => value + ((there[axis] ?? value) - value) * w,
  );
}

const triple = (values: readonly number[]) => ({
  x: values[0] ?? 0,
  y: values[1] ?? 0,
  z: values[2] ?? 0,
});

/** A way, from numbers that may have lost their length on the way. */
function way(values: readonly number[]): { x: number; y: number; z: number } {
  const length = Math.hypot(values[0] ?? 0, values[1] ?? 0, values[2] ?? 0);
  if (!(length > 1e-12)) return { x: 0, y: 0, z: -1 };
  return triple(values.map((value) => value / length));
}

/** Where a camera stands, looks and how wide it sees at `time` (seconds):
 *  the camera itself where it has no keys and follows nothing. */
export function cameraAt(camera: ScriptCamera, time: number): ScriptCamera {
  const { stage } = camera;
  if (!stage) return camera;
  const at = (channel: StageChannel | undefined): number[] | undefined =>
    channel && channelAt(channel, time, stage.ease);
  const [position, direction, look, fov] = [
    at(stage.position),
    at(stage.direction),
    at(stage.look),
    at(stage.fov),
  ];
  return {
    ...(position ? { position: triple(position) } : {}),
    ...(direction ? { direction: way(direction) } : {}),
    ...(look ? { look: triple(look) } : {}),
    ...(fov?.[0] !== undefined ? { fov: fov[0] } : {}),
    stage,
  };
}

/** A light as it is at `time` (seconds): the light itself where it has no
 *  keys and follows nothing. */
export function lightAt(light: ScriptLight, time: number): ScriptLight {
  const { stage } = light;
  if (!stage) return light;
  const at = (channel: StageChannel | undefined): number[] | undefined =>
    channel && channelAt(channel, time, stage.ease);
  const position = at(stage.position);
  const direction = at(stage.direction);
  const look = at(stage.look);
  const color = at(stage.color);
  const intensity = at(stage.intensity);
  const spread = at(stage.spread);
  const penumbra = at(stage.penumbra);
  return {
    ...light,
    ...(position ? { position: triple(position) } : {}),
    ...(direction ? { direction: way(direction) } : {}),
    ...(look ? { look: triple(look) } : {}),
    ...(color
      ? {
          color: [
            Math.max(color[0] ?? 0, 0),
            Math.max(color[1] ?? 0, 0),
            Math.max(color[2] ?? 0, 0),
          ] as [number, number, number],
        }
      : {}),
    ...(intensity?.[0] !== undefined
      ? { intensity: Math.max(intensity[0], 0) }
      : {}),
    ...(spread?.[0] !== undefined
      ? { spread: Math.min(Math.max(spread[0], 0), 180) }
      : {}),
    ...(penumbra?.[0] !== undefined
      ? { penumbra: Math.min(Math.max(penumbra[0], 0), 1) }
      : {}),
  };
}

/** The way a light at `light.position` shines to look at `light.look`, or
 *  its own `direction`: what a spotlight aims at. */
export function aimOf(
  light: Pick<ScriptLight, "position" | "direction" | "look">,
): { x: number; y: number; z: number } | undefined {
  const { position, look, direction } = light;
  if (position && look) {
    const way = new THREE.Vector3(
      look.x - position.x,
      look.y - position.y,
      look.z - position.z,
    );
    if (way.lengthSq() > 1e-18) {
      way.normalize();
      return { x: way.x, y: way.y, z: way.z };
    }
  }
  return direction;
}

const said = (value: number): string => String(Number(value.toFixed(2)));

/** One block's stage in a few words: its keys, its cuts, how long, and what
 *  it follows. */
function describeOne(stage: StageCamera | StageLight): string {
  const { keys, cutCount, end, follows } = stage;
  return [
    keys > 0
      ? `${keys} key${keys === 1 ? "" : "s"} to ${said(end)} s${cutCount > 0 ? ` (${cutCount} cut${cutCount === 1 ? "" : "s"})` : ""}, ${stage.ease}`
      : "",
    follows.length > 0
      ? `following ${follows.map((name) => `"${name}"`).join(", ")}`
      : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** The camera and the lights that move, in a sentence for the agent that
 *  wrote the script; empty where nothing does. */
export function describeStage(info: {
  camera?: ScriptCamera;
  lights?: ScriptLight[];
}): string {
  const parts: string[] = [];
  if (info.camera?.stage)
    parts.push(`the camera moves: ${describeOne(info.camera.stage)}`);
  const moving = (info.lights ?? []).filter((light) => light.stage);
  if (moving.length > 0)
    parts.push(
      `${moving.length} light${moving.length === 1 ? "" : "s"} move${moving.length === 1 ? "s" : ""}: ${moving
        .map(
          (light) =>
            `${light.kind === "ambient" ? "an" : "a"} ${light.kind} light, ${describeOne(light.stage as StageLight)}`,
        )
        .join("; ")}`,
    );
  return parts.length > 0 ? `Stage: ${parts.join(". ")}.` : "";
}
