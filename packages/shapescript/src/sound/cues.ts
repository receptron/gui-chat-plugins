// A movie's sound from cues: sounds already made (music, effects, recorded
// lines), each laid on the movie's timeline at its time, resampled to one
// rate, and mixed to stereo PCM. The music goes down under the dialogue. A
// pure function of what it is handed: no Web Audio, no clock, nothing
// loaded, and the same cues give the same samples. See ../../CUES.md.
import { DUCK_RAMP, type MixedSound } from "./mix";
import { MOVIE_AUDIO_MAX_SAMPLES, MOVIE_AUDIO_MAX_SECONDS } from "./movie";

/** The rate of a mix that is not given one. */
export const CUE_RATE = 48_000;
/** The rates a mix and a cue's sound can have. */
export const CUE_MIN_RATE = 8_000;
export const CUE_MAX_RATE = 192_000;
/** The most cues in one mix. */
export const CUE_MAX_CUES = 256;
/** The loudest a cue can be laid in. */
export const CUE_MAX_GAIN = 8;
/** The music's level while a `dialogue` cue sounds. */
export const CUE_DUCK = 0.3;
/** The most samples all the cues together may lay into a channel: many long
 *  cues over one another are refused before anything is mixed. */
export const CUE_MAX_WORK = 4 * MOVIE_AUDIO_MAX_SAMPLES;

export type MovieCueLayer = "music" | "effect" | "dialogue";

export interface MovieCue {
  sound: MixedSound;
  /** Where on the timeline it starts, in seconds. */
  at: number;
  /** How loud, from 0 to `CUE_MAX_GAIN`. 1 by default. */
  gain?: number;
  /** Seconds of the sound's start to skip. 0 by default. */
  trim?: number;
  /** Seconds of it to play, after `trim`: the rest of it by default, and
   *  never more than that. */
  duration?: number;
  /** Seconds it takes to come in, and to go: the fade out ends where the
   *  cue does, which is the timeline's end for one cut there. 0 by default. */
  fadeIn?: number;
  fadeOut?: number;
  /** `music` goes down while a `dialogue` cue sounds. `effect` by default. */
  layer?: MovieCueLayer;
}

export interface MovieCueOptions {
  /** The timeline's length, in seconds: up to `MOVIE_AUDIO_MAX_SECONDS`. */
  duration: number;
  /** The mix's rate. `CUE_RATE` by default. */
  sampleRate?: number;
  /** The part of the timeline to give: all of it by default. */
  from?: number;
  until?: number;
}

const num = (
  value: unknown,
  name: string,
  min: number,
  max: number,
): number => {
  if (typeof value !== "number" || !(value >= min && value <= max))
    throw new RangeError(
      `${name} must be a number from ${min} to ${max}, not ${String(value)}`,
    );
  return value;
};

/** A cue as it is mixed, in samples of the mix. */
interface Placed {
  left: Float32Array;
  right: Float32Array;
  music: boolean;
  gain: number;
  /** The mix's sample it starts at, and how many it is. */
  start: number;
  count: number;
  /** Where in the sound it starts, and how far a sample of the mix goes. */
  skip: number;
  step: number;
  fadeIn: number;
  fadeOut: number;
}

/**
 * The cues as one sound: `duration` seconds of timeline, of which `from` to
 * `until` is given. The whole timeline is mixed and turned down only where
 * it would clip, then cut, so a part is the same samples as that part of the
 * whole.
 *
 * Throws a `RangeError`, before anything is allocated, for a number that is
 * not finite or out of range, a sound that cannot be, more than
 * `CUE_MAX_CUES` cues, a timeline above `MOVIE_AUDIO_MAX_SAMPLES` samples
 * and cues that together are above `CUE_MAX_WORK`; and, after the mix, for
 * a sound with a sample that is not a number.
 */
export function mixMovieCues(
  cues: readonly MovieCue[],
  options: MovieCueOptions,
): MixedSound {
  const most = MOVIE_AUDIO_MAX_SECONDS;
  const duration = num(options.duration, "duration", 0, most);
  const sampleRate = num(
    options.sampleRate ?? CUE_RATE,
    "sampleRate",
    CUE_MIN_RATE,
    CUE_MAX_RATE,
  );
  const length = Math.round(duration * sampleRate);
  if (length < 1 || length > MOVIE_AUDIO_MAX_SAMPLES)
    throw new RangeError(
      `a mix is from 1 to ${MOVIE_AUDIO_MAX_SAMPLES} samples a channel, not ${length}`,
    );
  const first = Math.round(
    num(options.from ?? 0, "from", 0, duration) * sampleRate,
  );
  const stop = Math.round(
    num(options.until ?? duration, "until", 0, duration) * sampleRate,
  );
  if (first >= stop)
    throw new RangeError("a part of the timeline needs from < until");
  if (!Array.isArray(cues) || cues.length > CUE_MAX_CUES)
    throw new RangeError(`cues must be a list of at most ${CUE_MAX_CUES}`);

  const placed: Placed[] = [];
  /** Where dialogue sounds, in samples of the mix. */
  let spans: [number, number][] = [];
  let work = 0;
  cues.forEach((cue: MovieCue, index) => {
    const name = `cue ${index}`;
    const layer = cue.layer ?? "effect";
    if (layer !== "music" && layer !== "effect" && layer !== "dialogue")
      throw new RangeError(`${name}: layer cannot be ${String(layer)}`);
    const [left, right] = cue.sound?.audio ?? [];
    if (
      !(left instanceof Float32Array && right instanceof Float32Array) ||
      left.length !== right.length
    )
      throw new RangeError(`${name}: sound needs two channels of one length`);
    const rate = num(
      cue.sound.sampleRate,
      `${name}: sound.sampleRate`,
      CUE_MIN_RATE,
      CUE_MAX_RATE,
    );
    const at = num(cue.at, `${name}: at`, 0, most);
    const gain = num(cue.gain ?? 1, `${name}: gain`, 0, CUE_MAX_GAIN);
    const trim = num(cue.trim ?? 0, `${name}: trim`, 0, most);
    const rest = left.length / rate - trim;
    const play = Math.min(
      rest,
      num(cue.duration ?? most, `${name}: duration`, 0, most),
    );
    const fadeIn = num(cue.fadeIn ?? 0, `${name}: fadeIn`, 0, most);
    const fadeOut = num(cue.fadeOut ?? 0, `${name}: fadeOut`, 0, most);
    if (!(play > 0))
      throw new RangeError(`${name}: nothing of the sound is left to play`);
    const start = Math.round(at * sampleRate);
    // (Cut at the timeline's end; one that starts there is not heard.)
    const count = Math.min(Math.round(play * sampleRate), length - start);
    if (count <= 0) return;
    work += count;
    if (layer === "dialogue") spans.push([start, start + count]);
    placed.push({
      left,
      right,
      music: layer === "music",
      gain,
      start,
      count,
      skip: trim * rate,
      step: rate / sampleRate,
      fadeIn: fadeIn * sampleRate,
      fadeOut: fadeOut * sampleRate,
    });
  });
  if (work > CUE_MAX_WORK)
    throw new RangeError(
      `the cues are ${work} samples together, above ${CUE_MAX_WORK}`,
    );

  // Dialogue that is less than two ramps apart is one span: the music stays
  // down between, and no moment is near two spans.
  const ramp = DUCK_RAMP * sampleRate;
  spans = spans
    .sort((a, b) => a[0] - b[0])
    .reduce<[number, number][]>((merged, span) => {
      const last = merged[merged.length - 1];
      if (last && span[0] - last[1] <= 2 * ramp)
        last[1] = Math.max(last[1], span[1]);
      else merged.push(span);
      return merged;
    }, []);

  const out = [new Float32Array(length), new Float32Array(length)] as const;
  for (const cue of placed) {
    const { left, start, count, fadeIn, fadeOut } = cue;
    let span = 0;
    for (let k = 0; k < count; k++) {
      const at = cue.skip + k * cue.step;
      const i = Math.floor(at);
      if (i >= left.length) break;
      const j = Math.min(i + 1, left.length - 1);
      let level = cue.gain;
      if (k < fadeIn) level *= k / fadeIn;
      if (count - 1 - k < fadeOut) level *= (count - 1 - k) / fadeOut;
      const g = start + k;
      if (cue.music) {
        let [a, b] = spans[span] ?? [Infinity, Infinity];
        while (g > b + ramp) [a, b] = spans[++span] ?? [Infinity, Infinity];
        const away = g < a ? a - g : g > b ? g - b : 0;
        level *= 1 - (1 - CUE_DUCK) * Math.max(0, 1 - away / ramp);
      }
      const l = left[i] as number;
      const r = cue.right[i] as number;
      out[0][g] =
        (out[0][g] as number) +
        (l + ((left[j] as number) - l) * (at - i)) * level;
      out[1][g] =
        (out[1][g] as number) +
        (r + ((cue.right[j] as number) - r) * (at - i)) * level;
    }
  }

  let peak = 0;
  for (const channel of out)
    // (A NaN stays one: `Math.max` does not let a later sample hide it.)
    for (let i = 0; i < length; i++)
      peak = Math.max(peak, Math.abs(channel[i] as number));
  if (!Number.isFinite(peak))
    throw new RangeError("a cue's sound has a sample that is not a number");
  const scale = peak > 0.99 ? 0.99 / peak : 1;
  const cut = (
    channel: Float32Array<ArrayBuffer>,
  ): Float32Array<ArrayBuffer> => {
    const part =
      first === 0 && stop === length ? channel : channel.slice(first, stop);
    if (scale !== 1)
      for (let i = 0; i < part.length; i++)
        part[i] = (part[i] as number) * scale;
    return part;
  };
  return { audio: [cut(out[0]), cut(out[1])], sampleRate };
}
