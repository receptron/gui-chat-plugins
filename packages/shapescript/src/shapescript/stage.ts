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
import { VRM_BONE_KEY } from "./vrm";
import * as THREE from "three";
import type { ScriptCamera, ScriptLight } from "./toThreeJS";
import { describeDialogue, type ScriptDialogue } from "./dialogue";
import { describeFormation, type ScriptFormation } from "./formation";
import { describeParticles, type ScriptParticles } from "./particles";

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
  /** Each key's numbers (a point, a way, a colour, an angle), or what a
   *  `target` or a `follow` goes with: a part of the model (its joint,
   *  wherever the model then has it), a dancer's mark, or several of them,
   *  whose middle it is. */
  values: (readonly number[] | StagePoint | readonly StagePoint[])[];
}

/** A place on the model's timeline that is not an object of it: where a
 *  dancer stands on the stage at a time (a `formation`'s path, or a rig's
 *  hips on its ground), without the bounce of its dance. */
export interface StageMark {
  readonly isStageMark: true;
  at(time: number, into: THREE.Vector3): THREE.Vector3;
}

/** What a channel may follow: a part of the model, or a mark. */
export type StagePoint = THREE.Object3D | StageMark;

/** A camera's channels. The fov is in degrees. A camera with a `target` has
 *  no `direction`: it looks at the target. */
export interface StageCamera {
  ease: StageEase;
  position?: StageChannel;
  direction?: StageChannel;
  look?: StageChannel;
  fov?: StageChannel;
  /** What it goes with (`follow`): its `position` is then from there. */
  follow?: StageChannel;
  frame?: StageChannel;
  from?: StageChannel;
  fill?: StageChannel;
  /** The names its `target`s followed, as written, each once. */
  follows: string[];
  /** The channels whose first time (0 s) is the block's own line, not a
   *  `key` of it. */
  opens?: string[];
  /** How many keys, cuts, and the time of its last key. */
  keys: number;
  cutCount: number;
  end: number;
}

/** A light's channels. The colour is red, green and blue, and its
 *  brightness (the alpha of a `color`, or an `intensity`) is a channel of
 *  its own. The spread is in degrees. */
export interface StageLight extends Omit<StageCamera, "fov" | "follow"> {
  color?: StageChannel;
  intensity?: StageChannel;
  spread?: StageChannel;
  penumbra?: StageChannel;
}

const point = new THREE.Vector3();

/** Where a part or a mark is at `time`, into `point`. */
function place(part: StagePoint, time: number): THREE.Vector3 {
  if ("isStageMark" in part) return part.at(time, point);
  part.updateWorldMatrix(true, false);
  return point.setFromMatrixPosition(part.matrixWorld);
}

/** A key's numbers, or where what it follows is at `time`: the middle of
 *  several. */
function read(
  value: StageChannel["values"][number],
  time: number,
): readonly number[] {
  if (!Array.isArray(value)) {
    const { x, y, z } = place(value as StagePoint, time);
    return [x, y, z];
  }
  if (typeof value[0] === "number" || value.length === 0)
    return value as readonly number[];
  const sum: [number, number, number] = [0, 0, 0];
  for (const part of value as readonly StagePoint[]) {
    const { x, y, z } = place(part, time);
    sum[0] += x;
    sum[1] += y;
    sum[2] += z;
  }
  return sum.map((each) => each / value.length);
}

/** The index of the last key at or before `time`; -1 before the first. */
// Fit all eight corners against both sides of the perspective frustum.
function autoShot(
  value: StageChannel["values"][number],
  back: THREE.Vector3,
  angle: number,
  aspect: number,
  fill: number,
  time: number,
) {
  const bounds = new THREE.Box3();
  const parts = (Array.isArray(value) ? value : [value]) as StagePoint[];
  for (const part of parts) {
    if ("isStageMark" in part) {
      bounds.expandByPoint(place(part, time));
      continue;
    }
    part.updateWorldMatrix(true, true);
    const role = part.userData[VRM_BONE_KEY];
    const size =
      part.getWorldScale(new THREE.Vector3()).length() / Math.sqrt(3);
    if (role && role !== "hips") {
      const r = (role === "head" ? 0.22 : 0.12) * size;
      const center = place(part, time).clone();
      if (role === "head") center.y += 0.07 * size;
      bounds.union(
        new THREE.Box3().setFromCenterAndSize(
          center,
          new THREE.Vector3(2 * r, 2 * r, 2 * r),
        ),
      );
    } else if (role === "hips") {
      const body = new THREE.Box3();
      part.traverse((o) => {
        if (o.userData[VRM_BONE_KEY]) body.expandByPoint(place(o, time));
      });
      bounds.union(body.expandByScalar(0.15 * size));
    } else bounds.expandByObject(part);
    if (bounds.isEmpty()) bounds.expandByPoint(place(part, time));
  }
  const center = bounds.getCenter(new THREE.Vector3());
  const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const right = new THREE.Vector3(back.z, 0, -back.x);
  if (right.lengthSq() < 1e-10) right.set(1, 0, 0);
  right.normalize();
  const up = back.clone().cross(right);
  const slope = Math.tan((angle * Math.PI) / 360) * fill;
  let distance = half.lengthSq() < 1e-14 ? 0.25 / slope : 0.001;
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) {
        const corner = new THREE.Vector3(x, y, z).multiply(half);
        distance = Math.max(
          distance,
          corner.dot(back) +
            Math.max(
              Math.abs(corner.dot(right)) / Math.max(0.01, aspect),
              Math.abs(corner.dot(up)),
            ) /
              slope,
        );
      }
  return { center, distance };
}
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
  time: number,
): number[] | undefined {
  const { times, cuts, values } = channel;
  const later = Math.max(from, to);
  const [one, other] = [values[from], values[to]];
  if (!one || !other || from < 0 || cuts[later]) return undefined;
  const span = (times[to] ?? 0) - (times[from] ?? 0);
  if (!(span !== 0)) return undefined;
  const [a, b] = [read(one, time), read(other, time)];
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
  const here = [...read(values[index] ?? [], time)];
  const next = index + 1;
  const after = values[next];
  if (!after || cuts[next] || ease === "hold" || !(time > (times[index] ?? 0)))
    return here;
  const there = read(after, time);
  const span = (times[next] ?? 0) - (times[index] ?? 0);
  const s = Math.min(Math.max((time - (times[index] ?? 0)) / span, 0), 1);
  if (ease === "curve") {
    // Hermite, with the slope at each key the mean of those on either side
    // of it, where the key is not a cut's edge: through every key, and with
    // no corner at one.
    const tangent = (at: number): number[] | undefined => {
      const before = slope(channel, at - 1, at, time);
      const beyond = slope(channel, at, at + 1, time);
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
export function cameraAt(
  camera: ScriptCamera,
  time: number,
  aspect = 1,
): ScriptCamera {
  const { stage } = camera;
  if (!stage) return camera;
  const at = (channel: StageChannel | undefined): number[] | undefined =>
    channel && channelAt(channel, time, stage.ease);
  const [offset, direction, look, fov, follow] = [
    at(stage.position),
    at(stage.direction),
    at(stage.look),
    at(stage.fov),
    at(stage.follow),
  ];
  if (stage.frame) {
    const channel = stage.frame;
    const i = Math.max(0, keyBefore(channel.times, time));
    const j = i + 1;
    const angle = THREE.MathUtils.clamp(fov?.[0] ?? 36, 0.1, 179.9);
    const fill = THREE.MathUtils.clamp(at(stage.fill)?.[0] ?? 0.8, 0.001, 1);
    const back = new THREE.Vector3().fromArray(at(stage.from) ?? [0, 0, 1]);
    if (back.lengthSq() < 1e-8) back.set(0, 0, 1);
    back.normalize();
    const shot = (index: number) =>
      autoShot(
        channel.values[index] as StageChannel["values"][number],
        back,
        angle,
        aspect,
        fill,
        time,
      );
    const a = shot(i);
    if (
      channel.values[j] &&
      !channel.cuts[j] &&
      stage.ease !== "hold" &&
      time > (channel.times[i] ?? 0)
    ) {
      const b = shot(j);
      const f =
        (time - (channel.times[i] ?? 0)) /
        ((channel.times[j] ?? time) - (channel.times[i] ?? 0));
      const w = stage.ease === "linear" ? f : f * f * (3 - 2 * f);
      a.center.lerp(b.center, w);
      a.distance = THREE.MathUtils.lerp(a.distance, b.distance, w);
    }
    return {
      position: triple(
        a.center.clone().addScaledVector(back, a.distance).toArray(),
      ),
      look: triple(a.center.toArray()),
      fov: angle,
      stage,
    };
  }
  // Where it goes with something, its position is from there.
  const position =
    follow && offset
      ? offset.map((value, axis) => value + (follow[axis] ?? 0))
      : (offset ?? follow);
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
  if (light.window && (time < light.window.start || time >= light.window.end))
    return { ...light, intensity: 0 };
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

/** Every time after 0 a `camera` or a `light` of the script is cut to,
 *  earliest first and each once: where one shot ends and the next begins. */
export function stageCutTimes(info: {
  camera?: ScriptCamera;
  lights?: ScriptLight[];
}): number[] {
  const found = new Set<number>();
  for (const stage of [info.camera, ...(info.lights ?? [])].map(
    (one) => one?.stage,
  ))
    for (const channel of Object.values(stage ?? {})) {
      // (Its channels are the fields that hold key times and cuts.)
      const { times, cuts } = channel as Partial<StageChannel>;
      if (!Array.isArray(times) || !Array.isArray(cuts)) continue;
      cuts.forEach((cut, index) => {
        const time = times[index];
        if (cut && time !== undefined && time > 0) found.add(time);
      });
    }
  return [...found].sort((one, other) => one - other);
}

/** The last of `cuts` (earliest first) at or before `time`: when the shot
 *  seen at `time` began. 0 where none is. */
export function shotStartAt(cuts: readonly number[], time: number): number {
  let start = 0;
  for (const cut of cuts) {
    if (cut > time) break;
    start = cut;
  }
  return start;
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
  formation?: ScriptFormation;
  particles?: ScriptParticles[];
  dialogue?: ScriptDialogue;
}): string {
  const more = [
    info.formation ? describeFormation(info.formation) : "",
    describeParticles(info.particles ?? []),
    info.dialogue ? describeDialogue(info.dialogue) : "",
  ].filter(Boolean);
  const moving = describeMoving(info);
  return [moving, ...more].filter(Boolean).join(" ");
}

function describeMoving(info: {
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
