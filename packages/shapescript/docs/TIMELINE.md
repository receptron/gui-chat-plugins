# Movie timeline

A movie is a list of **scenes** (each a `.shape` source) and a list of **shots** that play spans of
them one after another. `compileMovie` turns that description into a timeline on whole frames, and
the samplers read it: which shot a frame belongs to, where in the source to draw it, and how two
shots share a frame during a transition.

It is data in and data out. Nothing here opens a `.shape`, builds a model or draws a pixel, and the
module imports nothing outside `src/movie/`, so it runs in a page as well as on a server. Rendering
the frames, compositing transitions and a command line are separate work that reads what this
produces.

```ts
import {
  compileMovie,
  sampleMovieFrame,
  sampleMovieStoryboard,
} from "@gui-chat-plugin/shapescript";

const timeline = compileMovie(spec); // throws a MovieTimelineError listing every problem
timeline.frames; // 296
timeline.seconds; // 12.333…
sampleMovieFrame(timeline, 66); // two layers, half way through a dissolve
sampleMovieStoryboard(timeline); // one frame for each shot
```

[`examples/movie/timeline.json`](../examples/movie/timeline.json) is a whole movie: five shots of
three of the effect examples, with a dissolve, a speed ramp, a wipe and a fade through black.

## The spec

```json
{
  "name": "Effects reel",
  "fps": 24,
  "scenes": [
    { "name": "impacts", "source": "../effects/impacts.shape", "duration": 4 }
  ],
  "shots": [
    { "name": "swing", "scene": "impacts", "in": 0.5, "out": 3.5, "handles": 6 }
  ]
}
```

| Key      | Meaning                                                   |
| -------- | --------------------------------------------------------- |
| `name`   | Optional title.                                           |
| `fps`    | Whole frames per second, 1 to 240. `29.97` is rejected.   |
| `scenes` | At least one scene.                                       |
| `shots`  | At least one shot, in the order they play. At most 10000. |

An unknown key anywhere is an error, so `frame` for `frames` is reported instead of ignored.

### Scenes

| Key        | Meaning                                                                        |
| ---------- | ------------------------------------------------------------------------------ |
| `name`     | What shots call it. Unique.                                                    |
| `source`   | A path ending in `.shape`. The compiler never opens it; the host resolves it.  |
| `duration` | Optional. How long the source plays, in seconds. Shots are checked against it. |

A host that has measured its sources passes the lengths to the compiler instead, by scene name:
`compileMovie(spec, { durations: { impacts: 4 } })`. One given there replaces the scene's own.
A scene with no duration from either is not checked at its far end, and its shots must say how
long they are.

### Shots

| Key          | Meaning                                                                     |
| ------------ | --------------------------------------------------------------------------- |
| `name`       | Optional, unique. `shot-1`, `shot-2`, … by position when omitted.           |
| `scene`      | The name of a scene.                                                        |
| `in`         | Source time of the shot's first frame, in seconds. 0 when omitted.          |
| `out`        | Source time where the shot ends, in seconds.                                |
| `frames`     | The shot's length on the timeline, in whole frames.                         |
| `speed`      | A number, or a list of keys (a ramp). 1 when omitted.                       |
| `handles`    | Spare source frames: a number for both ends, or `{ "head": 6, "tail": 3 }`. |
| `transition` | How the shot arrives from the one before. A cut when omitted.               |

**How long a shot is.** `in` and `out` are seconds of the source; `frames` is frames of the movie.
Give any two of `frames`, `out` and `speed` and the third follows:

| Given              | Result                                                                     |
| ------------------ | -------------------------------------------------------------------------- |
| `frames`           | Plays `frames` frames from `in` at `speed`.                                |
| `out`              | `frames` = (`out` − `in`) × `fps` ÷ `speed`, rounded to the nearest frame. |
| neither            | As `out`, with `out` the scene's duration. An error if it has none.        |
| `frames` and `out` | Fit to fill: the speed is whatever plays that span in that many frames.    |
| all three          | An error.                                                                  |

When `out` does not land on a frame the shot is rounded to the nearest one, never to a fraction.
The compiled shot's `sourceOut` says where it then ends, less than half a frame from what was asked.
`frames` with `out` equal to `in` is a freeze frame.

**Speed.** 1 is real time, 0.5 half speed, 2 double, 0 a freeze. The range is 0 to 100; a shot
does not play backwards. A ramp is a list of keys at frames of the shot:

```json
"speed": [
  { "frame": 0, "speed": 1 },
  { "frame": 12, "speed": 0.25 },
  { "frame": 36, "speed": 0.25 },
  { "frame": 48, "speed": 1 }
]
```

The speed moves in a straight line from each key to the next, and is constant before the first and
after the last. `"hold": true` on a key keeps its speed until the next key and steps there. Keys go
in order at whole frames, none past the shot's length. A ramp needs `frames` and takes no `out`:
the keys decide how much source plays. The source time of a frame is the area under the ramp up to
it, computed exactly, so frame 48 above is 7.5 + 6 + 7.5 = 21 source frames past `in`.

**Handles.** Extra source before `in` and after the shot's last frame, counted in frames at the
shot's speed. They add nothing to the timeline and are never on screen. They are a checked promise
that the source exists there, so a later edit can lengthen the shot or a transition, and
`movieSourceTime` will read them (frames −`head` to `frames − 1 + tail`).

### Transitions

```json
"transition": { "kind": "wipe", "frames": 16, "direction": "left", "ease": "smooth" }
```

| Key         | Meaning                                                                         |
| ----------- | ------------------------------------------------------------------------------- |
| `kind`      | `cut`, `dissolve`, `wipe`, `fadeBlack` or `luma`.                               |
| `frames`    | How many frames the two shots share. Required unless the kind is `cut`.         |
| `direction` | `wipe` only: the way its edge travels. `right` (default), `left`, `down`, `up`. |
| `ease`      | `linear` (default) or `smooth`, which eases both ends.                          |

A `luma` is a dissolve in the order of the leaving picture's brightness, and takes two keys of its
own, `order` (`bright` or `dark`) and `softness` (0 to 1): see [LUMA.md](./LUMA.md).

A transition belongs to the shot that arrives. A cut overlaps nothing. The others **overlap**: the
arriving shot starts `frames` frames before the leaving one ends, both play through the overlap,
and the movie is that much shorter:

```
total frames = sum of the shots' frames − sum of the transitions' frames
```

Two rules keep any frame from needing three shots: a transition is no longer than either of its
shots, and the transition into a shot and the one out of it together are no longer than the shot.
They may meet. The first shot has nothing to arrive from, so a transition on it is an error.

## The compiled timeline

`compileMovie(spec, options?)` returns a `MovieTimeline`, plain data that survives
`JSON.stringify`:

```ts
{
  name?, fps, frames, seconds,
  scenes: [{ name, source, duration /* or null */ }],
  shots: [{
    index, name, scene, source,
    start, end,           // timeline frames; end is one past the last
    frames,
    sourceIn, sourceOut,  // seconds; sourceOut is where a next frame would be
    speed,                // keys, at least one
    handles: { head, tail },
    transitionIn, transitionOut, // a transition, or null for a cut
  }],
  transitions: [{ kind, from, to, start, end, frames, ease, direction? }],
}
```

All positions are integers. Frame `f` starts at `f / fps` seconds, and every frame from 0 to
`frames − 1` is covered by one shot, or by two during a transition.

**Errors.** Every problem is found in one pass. `validateMovie(spec, options?)` returns them as
`{ path, message }[]` and never throws; `compileMovie` throws a `MovieTimelineError` whose `issues`
is that list and whose message has one line for each:

```
The movie has 2 problems:
- shots[1].scene: No scene is named "kitchen".
- shots[3].transition.frames: A dissolve of 30 frames is longer than "close" itself (24 frames).
```

The spec may be parsed JSON: it is checked as it is read, not trusted to match its type.

**Bounds.** With a scene's duration known, a shot is rejected when any frame it reads, handles
included, is before 0 or after the duration. What is checked is the last frame read (`frames − 1`,
plus the tail handle), not `sourceOut`, so a shot may end exactly at the source's end.

## Reading a timeline

| Function                                 | Answers                                                         |
| ---------------------------------------- | --------------------------------------------------------------- |
| `movieShotsAt(timeline, frame)`          | The shots on screen: one, or the leaving then the arriving one. |
| `movieShotAt(timeline, frame)`           | The one shot a frame belongs to.                                |
| `findMovieShot(timeline, name)`          | The shot of that name, or `undefined`.                          |
| `movieSourceTime(timeline, shot, local)` | The source time of a shot's frame; `local` may be a fraction.   |
| `movieFrameAt(timeline, seconds)`        | The frame showing at a time, held to the first and last.        |
| `movieTimeOf(timeline, frame)`           | When a frame starts, in seconds.                                |
| `sampleMovieFrame(timeline, frame)`      | Everything needed to draw a frame.                              |
| `sampleMovieStoryboard(timeline, opts?)` | Frames that stand for the shots.                                |

A frame that is not a whole number from 0 to `frames − 1` throws a `RangeError`. In a transition,
`movieShotAt` gives the leaving shot for the first half and the arriving one from the middle on.

### Sampling a frame

```ts
sampleMovieFrame(timeline, 66);
// {
//   frame: 66, time: 2.75,
//   layers: [
//     { shot: 0, name: "establish", scene: "garden", source: "../effects/garden.shape",
//       localFrame: 66, sourceTime: 2.75, weight: 0.4615… },
//     { shot: 1, name: "swing", scene: "impacts", source: "../effects/impacts.shape",
//       localFrame: 6, sourceTime: 0.75, weight: 0.5384… },
//   ],
//   transition: { kind: "dissolve", from: 0, to: 1, progress: 0.5384…, black: 0 },
// }
```

Outside a transition there is one layer of weight 1 and `transition` is `null`. Inside one, the
leaving shot's layer comes first.

`progress` runs from 0 to 1 and reaches neither: the `k`-th of a transition's `N` frames (from 0)
is at `(k + 1) / (N + 1)`, then eased. The frame before a transition is wholly the leaving shot
and the frame after wholly the arriving one, so no frame of the overlap repeats either.

`weight` is a layer's share of the picture, and with `black` the shares of a frame add to 1:

| Kind        | Leaving shot           | Arriving shot          | `black`       | A compositor                                                                             |
| ----------- | ---------------------- | ---------------------- | ------------- | ---------------------------------------------------------------------------------------- |
| `dissolve`  | 1 − progress           | progress               | 0             | Blends the two pictures by weight.                                                       |
| `wipe`      | 1 − progress           | progress               | 0             | Shows the arriving shot over that fraction of the frame, its edge moving in `direction`. |
| `fadeBlack` | max(0, 1 − 2 progress) | max(0, 2 progress − 1) | the remainder | Fades out to black, then in; the two never mix.                                          |
| `luma`      | 1 − progress           | progress               | 0             | Gives `lumaDissolve` the two pictures and the arriving weight ([LUMA.md](./LUMA.md)).    |

### Storyboard

`sampleMovieStoryboard(timeline, { perShot })` returns `perShot` panels for each shot (1 when
omitted), in order, each with its `panel` number, shot, `frame`, `time`, `localFrame` and
`sourceTime`. The frames are spread evenly over the part of the shot that no transition covers, so
a panel shows one shot alone; a single panel is the middle of that part. A shot that transitions
cover entirely is sampled over its whole length, and a shot with fewer clear frames than `perShot`
gives one panel for each.

## Limits

- `fps` is a whole number. Rates such as 29.97 are not represented.
- Speed is 0 to 100; there is no reverse playback.
- Transitions join two shots. There is no fade from black into the first shot or out of the last.
- One track: no layered shots, titles or audio.
