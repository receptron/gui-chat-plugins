// The sound of a movie made of a model's motion, away from a page: one
// playthrough of it, or a part, as PCM that is exactly as long as the
// movie's frames, to be written as a WAV file (`encodeWav`) and put beside
// them. See ../../SOUND-EXPORT.md.
//
// It is the viewers' own mix (./mix), cut: the music a script's `jingle`
// writes and the notes its `physics` strikes (one score,
// `sceneInfoOf(model).jingle`), lowered under each line of its `dialogue`,
// and each line's recorded sound laid in at its time. Nothing here needs Web
// Audio, a DOM, a clock or the network, and the same input gives the same
// samples to the last bit.
//
// What it cannot hold is a line with no recorded sound: the device's own
// voice (`speech device`) and a `yomi` line whose speech was not made are
// spoken or synthesized only in a page. `unheard` lists them.
import {
  lineAudioOf,
  type DialogueLineInfo,
  type ScriptDialogue,
} from "../shapescript/dialogue";
import type { JingleScore } from "../shapescript/jingle";
import { MIX_RATE, mixModelAudio, renderMusic, type MixedSound } from "./mix";

/** Seconds the sound takes to come in at the movie's start and to go at its
 *  end, by default: a cut in the middle of a note does not click. As long as
 *  the viewers' own. */
export const MOVIE_AUDIO_FADE = 0.01;
/** The longest motion a movie's sound is made of, in seconds: a longer
 *  `duration` is refused, before anything is rendered or allocated. */
export const MOVIE_AUDIO_MAX_SECONDS = 600;
/** The most samples a channel of the mix may be (`MOVIE_AUDIO_MAX_SECONDS`
 *  at 48 kHz): music that is longer, or at a rate that makes the motion
 *  longer, is refused before the mix is allocated. */
export const MOVIE_AUDIO_MAX_SAMPLES = MOVIE_AUDIO_MAX_SECONDS * 48_000;
/** The frame rates a movie can have: `fps` from 1 to this. */
export const MOVIE_AUDIO_MAX_FPS = 240;

/** The part of a parsed scene a movie's sound is made of: what
 *  `sceneInfoOf(model)` answers has both. */
export interface MovieAudioScene {
  /** The music: the `jingle`'s lines and a note for each impact that
   *  sounds. */
  jingle?: JingleScore;
  /** The lines, with the recorded sound of each that has one. */
  dialogue?: ScriptDialogue;
}

export interface MovieAudioOptions {
  /** The length of the model's motion, in seconds
   *  (`animationOf(model).duration`): the movie is at most this long. No
   *  more than `MOVIE_AUDIO_MAX_SECONDS`. */
  duration: number;
  /** Where the movie starts in the motion, in seconds. 0 by default. */
  from?: number;
  /** Where it ends. `duration` by default. */
  until?: number;
  /** The movie's frames a second, from 1 to `MOVIE_AUDIO_MAX_FPS`. Given,
   *  the sound is as long as a whole number of frames (`frames`), the fewest
   *  that cover `until - from` (`movieFrameCount`, as the movie's own frames
   *  are counted): it and the picture end together, and what is past `until`
   *  is silence. */
  fps?: number;
  /** Seconds of fade at each end; 0 for none. `MOVIE_AUDIO_FADE` by
   *  default, and never more than half the movie. */
  fade?: number;
  /** Which lines lower the music: every line that is said in a viewer
   *  (`"said"`, the default, so the movie sounds as the viewers do), or only
   *  the lines whose sound is in the movie (`"heard"`: the music does not go
   *  down under a line `unheard` lists). */
  duck?: "said" | "heard";
}

/** A movie's sound: left and right, `sampleRate` samples a second. */
export interface MovieAudio extends MixedSound {
  /** The part of the motion it is, in seconds. */
  from: number;
  until: number;
  /** How long it is, in seconds: `audio[0].length / sampleRate`. */
  seconds: number;
  /** How many of the movie's frames it is as long as; only with `fps`. */
  frames?: number;
  /** The lines said during it (any part of a line: one already under way at
   *  `from` too) whose sound is in it. */
  heard: DialogueLineInfo[];
  /** The lines said during it in a viewer, as above, that have no recorded
   *  sound to put here: the device's own voice, and `yomi` speech that was
   *  not made. Their captions are all a movie has of them. */
  unheard: DialogueLineInfo[];
}

/** How many frames a movie of `seconds` at `fps` is: the fewest that cover
 *  it, and at least one. The count the movie's frames are rendered by, so
 *  that the sound and the picture are the same length (1.01 s at 24 a second
 *  is 25 frames). */
export const movieFrameCount = (seconds: number, fps: number): number =>
  Math.max(1, Math.ceil(seconds * fps - 1e-6));

const finite = (value: number, name: string): number => {
  if (!Number.isFinite(value))
    throw new RangeError(`${name} must be a finite number, not ${value}`);
  return value;
};

/** The options, as they are used: throws for what cannot be. Allocates
 *  nothing. */
function checked(options: MovieAudioOptions): {
  duration: number;
  from: number;
  until: number;
  fade: number;
  fps: number | undefined;
} {
  const duration = finite(options.duration, "duration");
  if (duration <= 0) throw new RangeError("duration must be above 0");
  if (duration > MOVIE_AUDIO_MAX_SECONDS)
    throw new RangeError(
      `duration must be at most ${MOVIE_AUDIO_MAX_SECONDS} s, not ${duration}`,
    );
  const from = finite(options.from ?? 0, "from");
  // (A little past the end is a frame count's rounding, not a mistake.)
  const asked = finite(options.until ?? duration, "until");
  const until = asked <= duration + 1e-6 ? Math.min(asked, duration) : asked;
  if (from < 0 || until > duration || from >= until)
    throw new RangeError(
      `a movie is a part of the motion: 0 <= from < until <= ${duration}, not ${from} to ${asked}`,
    );
  const fade = finite(options.fade ?? MOVIE_AUDIO_FADE, "fade");
  if (fade < 0) throw new RangeError("fade must not be below 0");
  const { fps } = options;
  if (
    fps !== undefined &&
    !(finite(fps, "fps") >= 1 && fps <= MOVIE_AUDIO_MAX_FPS)
  )
    throw new RangeError(
      `fps must be from 1 to ${MOVIE_AUDIO_MAX_FPS}, not ${fps}`,
    );
  return { duration, from, until, fade, fps };
}

/** The rate of the mix: the music's, which must be one that can be. */
function rateOf(music: MixedSound | undefined): number {
  const sampleRate = music?.sampleRate ?? MIX_RATE;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0)
    throw new RangeError(
      `the music's sampleRate must be above 0, not ${sampleRate}`,
    );
  return sampleRate;
}

/**
 * The sound of a movie of `scene`, from `from` to `until` of its motion:
 * `music` (the scene's score, already rendered; none for a scene with no
 * music) lowered under the lines, and the recorded lines, mixed and cut.
 *
 * A pure function: no Web Audio, no clock, nothing loaded, and the same
 * arguments give the same samples. A part of a movie is the same samples as
 * that part of the whole one (but for the fades at its ends), as the mix is
 * made whole before it is cut. A scene with no sound gives silence.
 *
 * The rate is the music's, or `MIX_RATE` without music. Throws a
 * `RangeError`, before anything is allocated, for a `duration`, a span or an
 * `fps` that cannot be, and for a mix above `MOVIE_AUDIO_MAX_SAMPLES`.
 */
export function mixMovieAudio(
  scene: MovieAudioScene,
  music: MixedSound | undefined,
  options: MovieAudioOptions,
): MovieAudio {
  const { duration, from, until, fade, fps } = checked(options);
  const sampleRate = rateOf(music);
  const first = Math.round(from * sampleRate);
  const frames =
    fps === undefined ? undefined : movieFrameCount(until - from, fps);
  // (Where the part ends: what is after it, in a last frame's share, is
  // silence, as is anything past the motion's end.)
  const stop = Math.round(until * sampleRate);
  const length = Math.max(
    1,
    frames === undefined || fps === undefined
      ? stop - first
      : Math.round((frames / fps) * sampleRate),
  );
  // (What `mixModelAudio` allocates a channel, and the cut after it.)
  const most = Math.max(
    music?.audio[0].length ?? 0,
    Math.ceil(duration * sampleRate),
    length,
  );
  if (!(most <= MOVIE_AUDIO_MAX_SAMPLES))
    throw new RangeError(
      `a movie's sound is at most ${MOVIE_AUDIO_MAX_SAMPLES} samples a channel, not ${most}`,
    );

  const recorded = (line: DialogueLineInfo): boolean =>
    lineAudioOf(line) !== undefined;
  const dialogue =
    scene.dialogue && options.duck === "heard"
      ? { ...scene.dialogue, lines: scene.dialogue.lines.filter(recorded) }
      : scene.dialogue;
  const whole = mixModelAudio({
    duration,
    ...(music ? { music } : {}),
    ...(dialogue ? { dialogue } : {}),
  });

  const end = Math.min(first + length, stop, whole.audio[0].length);
  const sounding = Math.max(0, end - first);
  const cut = (channel: Float32Array): Float32Array<ArrayBuffer> => {
    const out = new Float32Array(length);
    if (sounding > 0) out.set(channel.subarray(first, end));
    return out;
  };
  const audio: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [
    cut(whole.audio[0]),
    cut(whole.audio[1]),
  ];
  // (The fade out ends where the sound does, not in the silence after it.)
  const ramp = Math.min(
    Math.round(fade * sampleRate),
    Math.floor(sounding / 2),
  );
  for (const channel of audio)
    for (let i = 0; i < ramp; i++) {
      const level = i / ramp;
      channel[i] = (channel[i] as number) * level;
      const last = sounding - 1 - i;
      channel[last] = (channel[last] as number) * level;
    }

  // (Any part of a line: one that began before `from` and is not over.)
  const within = (scene.dialogue?.lines ?? []).filter(
    (line) =>
      line.voice !== "captions" && line.start < until && line.end > from,
  );
  return {
    audio,
    sampleRate,
    from,
    until,
    seconds: length / sampleRate,
    ...(frames === undefined ? {} : { frames }),
    heard: within.filter(recorded),
    unheard: within.filter((line) => !recorded(line)),
  };
}

/**
 * `mixMovieAudio` for a parsed scene as it is, in Node or a page: renders
 * the scene's score first (by JingleScript's synthesizer, loaded on first
 * use and deterministic; or by `render`), then mixes and cuts. Null for a
 * scene with no music and no recorded line: such a movie has no sound track.
 * The options are checked first, for such a scene too.
 *
 *     const model = astToThreeJS(parseShapeScript(script));
 *     const sound = await renderMovieAudio(sceneInfoOf(model), {
 *       duration: animationOf(model).duration,
 *       fps: 30,
 *     });
 *     if (sound) writeFileSync("movie.wav", encodeWav(sound));
 */
export async function renderMovieAudio(
  scene: MovieAudioScene,
  options: MovieAudioOptions & {
    /** Renders a score, in place of JingleScript's synthesizer. */
    render?: (score: JingleScore) => Promise<MixedSound>;
  },
): Promise<MovieAudio | null> {
  const { render, ...rest } = options;
  // (Before the score is rendered, and for a scene with no sound too: what
  // cannot be costs nothing, and is told whatever the scene.)
  checked(rest);
  const recorded =
    scene.dialogue?.lines.some((line) => lineAudioOf(line) !== undefined) ??
    false;
  if (!scene.jingle && !recorded) return null;
  const music = scene.jingle
    ? await renderMusic(scene.jingle, render)
    : undefined;
  return mixMovieAudio(scene, music, rest);
}
