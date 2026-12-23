# Sound for a movie, made offline

`@gui-chat-plugin/shapescript/sound` makes the sound track of a movie of a model's motion without a
browser: PCM that is exactly as long as the movie's frames, and a WAV file of it. It is the same mix
the viewers play, cut to the movie. Nothing in it needs Web Audio, a DOM, a clock or the network,
and the same scene gives the same bytes every time.

The code is `src/sound/movie.ts` (the cut) on top of `src/sound/mix.ts` (the mix and the WAV); the
tests are `test/test_movie_audio.ts`.

## In Node

```ts
import { writeFileSync } from "node:fs";
import {
  animationOf,
  astToThreeJS,
  parseShapeScript,
  sceneInfoOf,
} from "@gui-chat-plugin/shapescript";
import {
  encodeWav,
  renderMovieAudio,
} from "@gui-chat-plugin/shapescript/sound";

const model = astToThreeJS(parseShapeScript(script));
const duration = animationOf(model)?.duration ?? 0; // 0: the model does not move
const sound = await renderMovieAudio(sceneInfoOf(model), { duration, fps: 30 });
if (sound) {
  writeFileSync("movie.wav", encodeWav(sound)); // 16-bit stereo PCM
  for (const line of sound.unheard)
    console.warn(
      `line ${line.line} at ${line.start} s is not in the sound (${line.voice})`,
    );
}
```

`sound.frames` is the count the movie's frames are rendered by, `movieFrameCount(until - from, fps)`:
`Math.max(1, Math.ceil((until - from) * fps - 1e-6))`, the fewest frames that cover the part (1.01 s
at 24 a second is 25 frames). Render the frames at `from + k / fps` for `k` from 0 to
`sound.frames - 1` and join the two, for example
`ffmpeg -framerate 30 -i frame-%04d.png -i movie.wav -c:v libx264 -pix_fmt yuv420p -c:a aac movie.mp4`.
The sound and the picture are then the same length.

## What is in it

| Source         | Where it comes from                                                                                                          | In the movie                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Jingle         | the script's `jingle { … }`, in `sceneInfoOf(model).jingle`                                                                  | rendered by JingleScript's synthesizer, stereo, at its rate                                                   |
| Impact sounds  | a `sound` line on a `physics` body: each impact is a note of the same score, at the impact's time and as loud as it was fast | rendered with the jingle, as one score (a scene with `physics` sounds and no `jingle` still has a score)      |
| Recorded lines | a `dialogue` line's `audio` (16 kHz µ-law), or `yomi` speech handed to `astToThreeJS` as `yomiAudio`                         | resampled in at the line's start, cut at its end and at the motion's, at `VOICE_GAIN` (0.9), in both channels |
| Ducking        | the dialogue's `duck` (0.35 by default)                                                                                      | the music goes down to that level from 0.1 s before a line to 0.25 s after it, over a ramp of 0.12 s          |

The whole mix is turned down only where it would clip (a peak above 0.99), by one factor for the
whole motion, so a part of a movie is as loud as that part of the whole one.

**Not in it**: a line with no recorded sound. The device's own voice (`speech device`) is spoken by a
browser, and `yomi` speech is synthesized in a page; in Node neither exists unless its sound was made
before and handed in as `yomiAudio`. Such lines are listed in `unheard`, and their captions
(`dialogueVtt`) are all a movie has of them. By default the music still goes down under them, as it
does in the viewers; `duck: "heard"` keeps it up.

## `renderMovieAudio(scene, options)`

`Promise<MovieAudio | null>`. Renders the scene's score, then mixes and cuts (`mixMovieAudio`). Null
for a scene with no score and no recorded line: such a movie has no sound track. The options are
checked first, so a scene with no sound is refused for the same options as any other.

- `scene`: `{ jingle?, dialogue? }`, which is what `sceneInfoOf(model)` answers.
- `options.duration` (required): the length of the motion in seconds, `animationOf(model).duration`,
  at most `MOVIE_AUDIO_MAX_SECONDS` (600).
- `options.from`, `options.until`: the part of the motion the movie is, in seconds. All of it by
  default.
- `options.fps`: the movie's frames a second, from 1 to `MOVIE_AUDIO_MAX_FPS` (240); it need not be
  whole (30000 / 1001). Given, the sound is as long as a whole number of frames (`frames`,
  `movieFrameCount(until - from, fps)`: the fewest that cover the part, at least 1), to the nearest
  sample, and what is past `until` in the last frame is silence.
- `options.fade`: seconds of linear fade at each end, so that a cut in a note does not click.
  `MOVIE_AUDIO_FADE` (0.01) by default, 0 for none, and never more than half the movie.
- `options.duck`: `"said"` (default) or `"heard"`, as above.
- `options.render`: renders a score in place of JingleScript's synthesizer (a test, a cache).

A `RangeError` is thrown, before anything is rendered or allocated and whatever the scene, for a
`duration` that is not above 0 or is above `MOVIE_AUDIO_MAX_SECONDS`, a span outside
`0 <= from < until <= duration`, an `fps` outside 1 to `MOVIE_AUDIO_MAX_FPS`, a `fade` below 0, or
any of them that is not a finite number.

## `mixMovieAudio(scene, music, options)`

The pure, synchronous part: `music` is the scene's score already rendered (`renderMusic(scene.jingle)`,
or `undefined` for none), and the options are the same without `render`. It changes nothing it is
handed and loads nothing. Use it to make several movies or parts from one render of the music. A
scene with no sound gives silence.

Beside the options, it refuses (a `RangeError`, before the mix is allocated) music whose `sampleRate`
is not a finite number above 0, and a mix of more than `MOVIE_AUDIO_MAX_SAMPLES` a channel
(28 800 000: 600 s at 48 kHz), counting the music's own length, the motion at the music's rate and
the cut.

## What comes back: `MovieAudio`

- `audio`: `[left, right]`, `Float32Array`s of samples from -1 to 1.
- `sampleRate`: the music's (JingleScript's, 48 000 today), or `MIX_RATE` (24 000) for a scene with
  lines and no music. Nothing is resampled to a rate you choose: let the encoder do that.
- `from`, `until`, `seconds` (`audio[0].length / sampleRate`), and `frames` with `fps`.
- `heard`, `unheard`: the lines said in a viewer during any part of the movie (`line.start < until`
  and `line.end > from`, so a line already under way where a part starts is one of them), by whether
  their sound is in it.

`encodeWav(sound)` makes the file: RIFF/WAVE, PCM, two channels, 16 bits, little-endian, a 44-byte
header and nothing after the samples. `encodeWav(sound, seconds)` writes only its first seconds.

## Trimming

- The movie is one playthrough: it never plays past the motion's end. A score's last notes may ring on
  past it; they are cut, as they are when a viewer's movie stops there.
- Where `fps` makes the sound a little longer than the part (0.99 s is 30 frames at 30 a second: 1 s
  of sound), what is past `until` is silence: past the motion's end, and for a part that stops
  before it too, though the motion goes on there. The fade out ends at `until`, not in that silence.
- A recorded line that runs past its own `end` or the motion's is cut there.
- A part (`from`, `until`) is cut from the mix of the whole motion: with `fade: 0` it is sample for
  sample that part of the whole movie, so parts can be joined.

## Determinism

The same script gives the same WAV, byte for byte: the impacts are worked out when the model is built,
which notes they are is decided in a fixed order, JingleScript renders the same score to the same
samples, and the mix reads no clock and no random number. (Across machines this rests on
JingleScript's own guarantee for one version of it, which `package.json` pins.)

## Limits

- One playthrough only: no loops, and no span past `duration`.
- A motion of at most 600 s, a mix of at most 28 800 000 samples a channel, and 1 to 240 frames a
  second (`MOVIE_AUDIO_MAX_SECONDS`, `MOVIE_AUDIO_MAX_SAMPLES`, `MOVIE_AUDIO_MAX_FPS`).
- Movies made in a page by the MCP view's Save Movie record the live audio graph instead; this is for
  frames rendered offline.
- Memory is about 24 bytes a sample of the motion while mixing (the rendered music, the whole mix,
  then the cut): about 350 MB for 300 s at 48 kHz, and twice that at the limit.
