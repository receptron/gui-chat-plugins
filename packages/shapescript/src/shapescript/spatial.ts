// Where a recorded line is heard from: a `dialogue` line's `sound at "name"`
// places its own `audio` at a part of the model, followed as it moves, and
// heard from the script's `camera`. Not upstream's: an extension of this
// package.
//
// Everything here is arithmetic on numbers handed in, with no three.js, no
// DOM and no sound in it: how loud a distance is, how far left or right a
// direction is of where the camera looks, a line's `volume` keys at a time,
// and the two as gains for the left and the right channel, read at even steps
// over the line (`sampleLinePlace`). The converter hands in where the part
// and the camera are at each step (`toThreeJS`), and the mix multiplies the
// line's samples by the gains (`../sound/mix`), the same in a page and in
// Node. Nothing is made here but gains: a line's sound is its own recording.

/** A point or a way: x, y, z. */
export type Triple = readonly [number, number, number];

/** How many times a second a placed line's gains are read: between two
 *  readings they go evenly, so a camera's cut is a 20 ms fade and no click. */
export const LINE_PLACE_RATE = 50;
/** The distance a placed line is at its own level within, by default, in the
 *  script's units. */
export const DEFAULT_SOUND_NEAR = 1;
/** The least a `near` is. */
export const MIN_SOUND_NEAR = 1e-3;
/** The most a `near` or a `far` is. */
export const MAX_SOUND_DISTANCE = 1e6;
/** The most `volume` keys a line takes, and the most a level is. */
export const MAX_VOLUME_KEYS = 32;
export const MAX_VOLUME_LEVEL = 2;

/** A line's `sound at "name" [near N] [far F]`, as read. */
export interface LineSoundInfo {
  /** The name of the part it sounds from, as written. */
  at: string;
  /** Within this distance of the camera it is at its own level. */
  near: number;
  /** Past this distance it gets no quieter. Absent for none. */
  far?: number;
}

/** A line's `volume`: its level at times in seconds from the line's start,
 *  earliest first. One key is a level held throughout. */
export interface LineVolume {
  times: number[];
  levels: number[];
}

/** A placed line's gains, read `rate` times a second from its start: the
 *  first reading is at the line's start, and the last at or after its end. */
export interface LinePlace {
  rate: number;
  left: Float32Array;
  right: Float32Array;
}

/** Who hears: where the camera stands and the unit way it looks. */
export interface SoundListener {
  position: Triple;
  forward: Triple;
}

const finite = (values: Triple): boolean =>
  Number.isFinite(values[0]) &&
  Number.isFinite(values[1]) &&
  Number.isFinite(values[2]);

/** How loud a source `distance` away is, from 1 down: at its own level
 *  within `near`, then in inverse proportion to the distance (twice as far,
 *  half as loud), and no quieter past `far`. */
export function distanceGain(
  distance: number,
  near: number = DEFAULT_SOUND_NEAR,
  far?: number,
): number {
  const least = Math.max(near, MIN_SOUND_NEAR);
  if (!Number.isFinite(distance)) return 0;
  const most = far === undefined ? Infinity : Math.max(far, least);
  const d = Math.min(Math.max(distance, least), most);
  return least / d;
}

/** The camera as a listener: where it stands, and the way it looks (at its
 *  `look`, else along its `direction`, else at the origin, as a viewer aims a
 *  camera that says neither at the model). Undefined for a camera with no
 *  `position`: there is then nowhere to hear from. */
export function listenerOf(
  camera:
    | {
        position?: { x: number; y: number; z: number };
        look?: { x: number; y: number; z: number };
        direction?: { x: number; y: number; z: number };
      }
    | undefined,
): SoundListener | undefined {
  if (!camera?.position) return undefined;
  const at = camera.position;
  const position: Triple = [at.x, at.y, at.z];
  if (!finite(position)) return undefined;
  const { look, direction } = camera;
  const ways: Triple[] = [
    ...(look
      ? [[look.x - at.x, look.y - at.y, look.z - at.z] as const]
      : direction
        ? [[direction.x, direction.y, direction.z] as const]
        : []),
    [-at.x, -at.y, -at.z],
  ];
  for (const way of ways) {
    const length = Math.hypot(way[0], way[1], way[2]);
    if (length > 1e-9 && Number.isFinite(length))
      return {
        position,
        forward: [way[0] / length, way[1] / length, way[2] / length],
      };
  }
  return { position, forward: [0, 0, -1] };
}

/** The listener's right: across the way it looks, level with the ground (the
 *  camera's up is +Y). Looking straight up or down, +X. */
export function listenerRight(forward: Triple): Triple {
  // forward × (0, 1, 0)
  const x = -forward[2];
  const z = forward[0];
  const length = Math.hypot(x, z);
  if (!(length > 1e-9)) return [1, 0, 0];
  return [x / length, 0, z / length];
}

/** How far to the right of the listener a source is, from -1 (hard left) to
 *  1 (hard right): the part of the unit way to it that lies along the
 *  listener's right. 0 straight ahead, above, below and behind, and for a
 *  source where the listener is. */
export function panOf(listener: SoundListener, source: Triple): number {
  const way: Triple = [
    source[0] - listener.position[0],
    source[1] - listener.position[1],
    source[2] - listener.position[2],
  ];
  const length = Math.hypot(way[0], way[1], way[2]);
  if (!(length > 1e-9) || !Number.isFinite(length)) return 0;
  const right = listenerRight(listener.forward);
  const pan =
    (way[0] * right[0] + way[1] * right[1] + way[2] * right[2]) / length;
  return Math.min(1, Math.max(-1, pan));
}

/** A pan as the gains of the left and the right channel, at equal power:
 *  their squares sum to 1 wherever it is. In the middle each is √½; hard to
 *  one side that side is 1 and the other 0. */
export function stereoGains(pan: number): [number, number] {
  const p = Number.isFinite(pan) ? Math.min(1, Math.max(-1, pan)) : 0;
  const angle = ((p + 1) * Math.PI) / 4;
  return [Math.cos(angle), Math.sin(angle)];
}

/** The left and right gains of a source heard by a listener: its distance's
 *  (`distanceGain`) times its direction's (`stereoGains` of `panOf`). */
export function placedGains(
  listener: SoundListener,
  source: Triple,
  near: number = DEFAULT_SOUND_NEAR,
  far?: number,
): [number, number] {
  if (!finite(source)) return [0, 0];
  const distance = Math.hypot(
    source[0] - listener.position[0],
    source[1] - listener.position[1],
    source[2] - listener.position[2],
  );
  const gain = distanceGain(distance, near, far);
  const [left, right] = stereoGains(panOf(listener, source));
  return [left * gain, right * gain];
}

/** A line's level `time` seconds after its start: its first key's before it,
 *  its last key's after it, and evenly from one key to the next between
 *  them. 1 for a line with no `volume`. */
export function volumeAt(volume: LineVolume | undefined, time: number): number {
  if (!volume || volume.times.length === 0) return 1;
  const { times, levels } = volume;
  const last = times.length - 1;
  if (!(time > (times[0] as number))) return levels[0] ?? 1;
  if (time >= (times[last] as number)) return levels[last] ?? 1;
  let index = 0;
  while (index < last - 1 && (times[index + 1] as number) <= time) index++;
  const [from, to] = [times[index] as number, times[index + 1] as number];
  const [a, b] = [levels[index] ?? 1, levels[index + 1] ?? 1];
  const span = to - from;
  return span > 0 ? a + ((b - a) * (time - from)) / span : b;
}

/** A line's `volume` numbers as its keys: one number is its level
 *  throughout, and an even count is a time (seconds from the line's start,
 *  0 or more, each after the one before) and a level, over and over. Levels
 *  are from 0 to `MAX_VOLUME_LEVEL`. Throws why it is not. */
export function volumeKeys(values: readonly number[]): LineVolume {
  const level = (value: number): number => {
    if (!(value >= 0 && value <= MAX_VOLUME_LEVEL))
      throw new Error(
        `has a \`volume\` level of ${String(value)}: a level is from 0 to ${MAX_VOLUME_LEVEL}`,
      );
    return value;
  };
  if (values.length === 1)
    return { times: [0], levels: [level(values[0] as number)] };
  if (values.length === 0 || values.length % 2 !== 0)
    throw new Error(
      "needs its `volume` as one level (`volume 0.5`) or as times and levels in pairs (`volume 0 1 2 0.2`: 1 at the line's start, 0.2 two seconds in)",
    );
  if (values.length / 2 > MAX_VOLUME_KEYS)
    throw new Error(
      `has ${values.length / 2} \`volume\` keys, past the most, ${MAX_VOLUME_KEYS}`,
    );
  const times: number[] = [];
  const levels: number[] = [];
  for (let i = 0; i < values.length; i += 2) {
    const time = values[i] as number;
    const before = times[times.length - 1];
    if (!(time >= 0) || !Number.isFinite(time))
      throw new Error(
        `has a \`volume\` key at ${String(time)}: a time is seconds from the line's start, 0 or more`,
      );
    if (before !== undefined && !(time > before))
      throw new Error(
        `has a \`volume\` key at ${String(time)}, not after the key before it (${String(before)})`,
      );
    times.push(time);
    levels.push(level(values[i + 1] as number));
  }
  return { times, levels };
}

/** A placed line's gains over its time: `where(time)` is asked at the line's
 *  start and every `1 / rate` seconds after it, to its end (the last reading
 *  is at the end itself), for where the source and the listener then are. A
 *  reading with no listener is as the one before it (the first, in the
 *  middle at full level). */
export function sampleLinePlace(
  line: { start: number; end: number },
  sound: Pick<LineSoundInfo, "near" | "far">,
  where: (
    time: number,
  ) => { source: Triple; listener: SoundListener | undefined } | undefined,
  rate: number = LINE_PLACE_RATE,
): LinePlace {
  const length = Math.max(0, line.end - line.start);
  const count = Math.max(2, Math.ceil(length * rate - 1e-9) + 1);
  const left = new Float32Array(count);
  const right = new Float32Array(count);
  let held: [number, number] = [1, 1];
  for (let step = 0; step < count; step++) {
    const time = Math.min(line.end, line.start + step / rate);
    const read = where(time);
    if (read?.listener)
      held = placedGains(read.listener, read.source, sound.near, sound.far);
    left[step] = held[0];
    right[step] = held[1];
  }
  return { rate, left, right };
}

/** The left and right gains of `place` at `time` seconds after the line's
 *  start: evenly between the two readings it falls between. */
export function placeAt(place: LinePlace, time: number): [number, number] {
  const { left, right, rate } = place;
  const last = left.length - 1;
  if (last < 0) return [1, 1];
  const at = Math.min(Math.max(time * rate, 0), last);
  const index = Math.min(Math.floor(at), Math.max(0, last - 1));
  const part = at - index;
  const next = Math.min(index + 1, last);
  const l = left[index] as number;
  const r = right[index] as number;
  return [
    l + ((left[next] as number) - l) * part,
    r + ((right[next] as number) - r) * part,
  ];
}
