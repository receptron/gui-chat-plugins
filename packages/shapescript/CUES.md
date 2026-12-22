# A movie's sound from cues

`mixMovieCues` on `@gui-chat-plugin/shapescript/sound` lays sounds that are already made (music,
effects, recorded lines) on a movie's timeline and mixes them into one stereo PCM sound. It is a
pure function: no Web Audio, no DOM, no clock, nothing loaded, and the same cues give the same
samples. The code is `src/sound/cues.ts`; the tests are `test/test_cues.ts`.

It stands beside `mixMovieAudio` (SOUND-EXPORT.md), which makes the sound of one model's motion
from its script. This one knows nothing of scripts: it takes `MixedSound`s, which is what
`mixMovieAudio`, `renderMusic` and `mixModelAudio` give, so their output can be a cue.

```ts
import { encodeWav, mixMovieCues } from "@gui-chat-plugin/shapescript/sound";

const sound = mixMovieCues(
  [
    { sound: theme, at: 0, layer: "music", gain: 0.8, fadeIn: 0.5, fadeOut: 2 },
    { sound: line, at: 3.2, layer: "dialogue" },
    { sound: crash, at: 7, trim: 0.1, duration: 1.5, fadeOut: 0.2 },
  ],
  { duration: 12 },
);
writeFileSync("movie.wav", encodeWav(sound));
```

## Options

| Option       | Meaning                                                  | Default    |
| ------------ | -------------------------------------------------------- | ---------- |
| `duration`   | The timeline's length, in seconds. Above 0, at most 600. | required   |
| `sampleRate` | The mix's rate, from 8000 to 192000.                     | 48000      |
| `from`       | Where the part that is given starts, in seconds.         | 0          |
| `until`      | Where it ends: `0 <= from < until <= duration`.          | `duration` |

## A cue

| Field      | Meaning                                                                            | Default  |
| ---------- | ---------------------------------------------------------------------------------- | -------- |
| `sound`    | A `MixedSound`: two `Float32Array`s of one length, and a rate from 8000 to 192000. | required |
| `at`       | Where on the timeline it starts, in seconds, from 0.                               | required |
| `gain`     | How loud it is laid in, from 0 to 8.                                               | 1        |
| `trim`     | Seconds of the sound's start to skip.                                              | 0        |
| `duration` | Seconds of it to play after `trim`. Never more than is left of it.                 | the rest |
| `fadeIn`   | Seconds it takes to come in.                                                       | 0        |
| `fadeOut`  | Seconds it takes to go, ending where the cue does.                                 | 0        |
| `layer`    | `music`, `effect` or `dialogue`.                                                   | `effect` |

## What it does

- **Time.** Times are seconds of the timeline; `trim` and `duration` are seconds of the cue's own
  sound. A cue is cut at the timeline's end, and its `fadeOut` then ends at the cut. A cue that
  starts at or after the end is not heard, and is not an error.
- **Resampling.** A sound at another rate is read by linear interpolation, so it keeps its pitch and
  its length. There is no filter: a sound with much above half the mix's rate aliases when it is
  brought down, so mix at the highest rate the cues have when that matters.
- **Ducking.** Every `music` cue goes down to `CUE_DUCK` (0.3) of its level while any `dialogue` cue
  sounds, over `DUCK_RAMP` (0.12 s) before and after it, as the viewers' music does under a line.
  Dialogue cues less than two ramps apart are one span, and the music stays down between them. A
  cue's own `gain` and fades are applied as well. `effect` cues are never lowered.
- **Level.** The cues are summed. Where the sum would clip, the whole mix is turned down so that its
  peak is 0.99; otherwise it is left as it is.
- **A part.** With `from` and `until`, the whole timeline is mixed and then cut, so a part is exactly
  the samples of that part of the whole, at the whole's level. It also means a part costs as much as
  the whole.

## Limits

Everything is checked before anything is allocated, and what cannot be throws a `RangeError` that
names the cue by its index.

- Every number must be finite and in its range: a `NaN`, an `Infinity` or a negative time is refused.
- `trim` at or past the sound's end, a `duration` of 0 and an empty sound are refused: such a cue
  would play nothing.
- At most `CUE_MAX_CUES` (256) cues.
- The timeline is at most `MOVIE_AUDIO_MAX_SAMPLES` samples a channel (600 s at 48 kHz): a long
  `duration` at a high `sampleRate` is refused. That is all the memory the mix takes, twice (left
  and right), plus the part given; a cue's sound is read where it is, not copied.
- The cues together lay in at most `CUE_MAX_WORK` samples a channel (four times the above): many
  long cues over one another are refused. The count is of what is heard, so a long sound that is
  trimmed or cut costs only its part.
- A sample that is not a number (`NaN`, `Infinity`) in a cue's sound is found only after the mix,
  and refused then.

## Not here

Reading sound files, making a cue list from a script, and writing the mix into a movie file are
other work. `encodeWav` writes the mix as a WAV file.
