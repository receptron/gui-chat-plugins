# Rendering a `.shape` file, or a movie of shots, to an MP4, offline

`scripts/render-movie.ts` turns one ShapeScript file into one MP4 on this machine, or one
`.movie.json` (shots cut from several `.shape` scenes, with transitions: "A movie of shots" below).
Nothing is uploaded or fetched: each scene is drawn in a headless Chrome (puppeteer) by the view's
own stage, and the frames are handed to a local `ffmpeg`.

It is a different thing from **Save Movie** in the view (README, "Save Movie and GIF"), which
records what the screen plays as it plays. This one reads no clock. Frame _k_ is the model stood at
`from + k / fps` with the stage's own seek, so a slow machine gives the same frames as a fast one,
none is dropped, and the count is exact.

## Before the first run

- `yarn install` and `yarn build` at the repository root. The page is bundled from the built
  engine (`packages/shapescript/dist`) each time the script runs, so a change to the engine needs
  a build and a change to the stage does not.
- puppeteer's Chrome, which `yarn install` downloads.
- `ffmpeg` and `ffprobe` on `PATH` (or `--ffmpeg <path>`, with its `ffprobe` beside it), built
  with `libx264`.

## Usage

From `packages/shapescript-mcp`:

```sh
yarn tsx scripts/render-movie.ts examples/clockwork.shape -o /tmp/clockwork.mp4
```

| Option               | What it does                                                                                                | Default                 |
| -------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------- |
| `-o, --out <file>`   | Where the movie goes. An `.mp4`.                                                                            | Beside the model        |
| `--fps <n>`          | Frames a second: a whole number from 1 to 120.                                                              | 30                      |
| `--size <WxH\|Np>`   | The picture: `1920x1080`, or `1080p` for 16:9 at that height. Even sides, 64x64 to 3840x2160.               | `1280x720`              |
| `--from <seconds>`   | The time of the first frame.                                                                                | 0                       |
| `--to <seconds>`     | Where the movie ends. Required for a model that stands still.                                               | The end of the motion   |
| `--draft`            | A quick look: half the size each way and a fast, rougher encode. The frames and their times are the same.   | Off                     |
| `--shot <name>`      | Only that shot of a `.movie.json`, with the frames it shares with its neighbours. Not with `--from`/`--to`. | The whole movie         |
| `--storyboard <png>` | A sheet of stills, some of each shot. With no `--out`, only the sheet is made.                              | None                    |
| `--panels <n>`       | Stills a shot has in the sheet, from 1 to 240.                                                              | 3                       |
| `--shutter <0..1>`   | Motion blur: the part of each frame the shutter is open ("Motion blur").                                    | 0: none                 |
| `--samples <n>`      | The pictures a blurred frame is the mean of, from 1 to 8.                                                   | 1: none                 |
| `--audio <file>`     | The sound, whose time 0 is the movie's: a `.wav`, a `.shape` whose sound is rendered here, or a cue list.   | A single scene's own    |
| `--silent`           | No sound, not even a single scene's own.                                                                    | Off                     |
| `--background <hex>` | What is behind a model whose script has no `background`, as `#RRGGBB`.                                      | `#14171c`               |
| `--fonts <dir>`      | The font outline pages, for `overlay` and `text` with a `font`.                                             | share-site's `fonts/v1` |
| `--ffmpeg <path>`    | The ffmpeg to run.                                                                                          | `ffmpeg` on `PATH`      |
| `--force`            | Replace a movie that is already there.                                                                      | Off: it is refused      |

```sh
# Two seconds from the middle, at 60 a second, in full HD
yarn tsx scripts/render-movie.ts model.shape --from 2 --to 4 --fps 60 --size 1080p

# A quick check of the timing before the real one
yarn tsx scripts/render-movie.ts model.shape -o /tmp/look.mp4 --draft --force

# With sound made elsewhere
yarn tsx scripts/render-movie.ts model.shape --audio model.wav

# A movie of shots, with a score, and a sheet of its stills
yarn tsx scripts/render-movie.ts film.movie.json --audio music.shape --storyboard film.png

# One shot of it, quickly; or only the sheet
yarn tsx scripts/render-movie.ts film.movie.json --shot hero --draft -o /tmp/hero.mp4
yarn tsx scripts/render-movie.ts film.movie.json --storyboard film.png --panels 4

# With motion blur, and its sound from a list of cues
yarn tsx scripts/render-movie.ts film.movie.json --shutter 0.5 --samples 8 --audio film.cues.json
```

Progress and notes (the engine's warnings, a motion that ends before `--to`) go to standard error;
the one line on standard output is the movie's path, its frames and its length. The exit code is 0
for a movie, 1 where none could be made and 2 for a command line it does not understand.

## Which frames

There is a frame at `--from` and one every `1 / fps` after it, as long as its time is before
`--to`. A 6 s motion at 30 a second is 180 frames, at 0, 1/30, … 179/30: the frame at 6 s itself
is not in it, so a motion that ends as it began loops without showing its seam twice. A span that
is not a whole number of frames takes in the last frame that begins inside it (2.01 s at 30 is 61).
A `--to` past the end of the motion holds the last pose, and a note says so.

After encoding, `ffprobe` counts the frames in the file. A movie that does not have exactly the
frames, the size and the rate that were planned is not kept. Where the movie was to have sound, it
is also checked to have a sound stream as long as the picture (within 0.05 s, an AAC frame or two
of the encoder's rounding): a movie whose sound is missing or cut short is not kept either.

## Motion blur

With neither option a frame is one picture, as it always was. `--shutter` and `--samples` make a
frame the mean of several: the model at the frame's own time, and then a little later inside that
same frame.

- `--shutter s` is the part of the frame the shutter is open, from 0 to 1 (0.5 is the 180° of a
  film camera), and `--samples n` how many pictures are taken in it, from 1 to 8. They are at
  `t`, `t + s/n/fps`, … `t + (n-1)·s/n/fps`: the first is the sharp frame, and all are before the
  next frame's time. Given alone, `--shutter` takes 4 pictures and `--samples` opens the shutter
  0.5. A shutter of 0 or one picture is no blur.
- Every picture is stood with the stage's seek at a time worked out from the frame's own number.
  Nothing is carried from the frame before, so a frame is the same pictures whichever frames are
  rendered around it: `--from`, `--to` and `--shot` give the same frames as that part of the whole
  movie, blurred or not.
- In a movie of shots each shot is stood later in its own source, at its own speed there (ramps
  included; a freeze does not blur). The shots on screen and their shares are the frame's own for
  all of its pictures, so no picture is of the shot after a cut, and a transition's mix does not
  move inside a frame. On a shot's last frame, where its own span ends, it goes on as fast as it
  was going.
- The pictures are averaged as light (sRGB taken to linear, summed, and taken back), so a bright
  thing that moves leaves a bright trail. A frame whose pictures are all the same, a model that
  stands still for instance, is drawn once and is exactly the frame without blur.
- A frame costs as many drawings as it has pictures. The frames, their count and their times are
  unchanged, and so is the sound. A storyboard's stills are not blurred.

## A movie of shots

The input may be a `.json` instead of a `.shape`: a movie as
[`packages/shapescript/docs/TIMELINE.md`](../shapescript/docs/TIMELINE.md) describes it, either
the `MovieSpec` an author writes or the `MovieTimeline` `compileMovie` made of one, saved as JSON
(it is compiled again, so it is checked and not trusted). Each scene's `source` is a `.shape`
found from the JSON's own directory.

- Every scene is drawn once before the first frame, so what is wrong with any of them is said at
  once, and the movie is compiled with how long each scene really plays: a shot that reads past
  its scene's end is refused, with every other problem `compileMovie` finds.
- Each frame is `sampleMovieFrame(timeline, frame)`: a scene stood at the shot's own source time
  with its stage's seek (speed ramps and `in` included), or two scenes in a transition, laid over
  each other in the page. A `dissolve` draws the arriving shot over the leaving one at its weight,
  a `wipe` shows it over the part its edge has passed (`right`, `left`, `down`, `up`), and a
  `fadeBlack` draws one shot under its share of black. A `luma` mixes the two pixel by pixel in
  the order of the leaving shot's brightness
  ([`LUMA.md`](../shapescript/docs/LUMA.md): `order`, `softness`).
- Each scene keeps a stage of its own, so going back to a scene does not build it again. Four are
  open at once; with more scenes the one used longest ago is closed and built again if needed.
- The movie has its own `fps`: `--fps` is refused unless it is the same. `--from` and `--to` are
  seconds on the timeline, taken to whole frames, and `--shot <name>` is one shot from its first
  frame to its last, the frames of its transitions included. A part is the same frames as that
  part of the whole movie, and `--audio` is cut to it.
- `--size`, `--draft`, `--background` and `--fonts` are as for one `.shape`, for every scene.

## A storyboard

`--storyboard sheet.png` writes one PNG of stills from the same frames the movie has: for a movie
of shots, `--panels` of each shot (`sampleMovieStoryboard`: spread over the part of the shot no
transition covers), each with the shot's number, its name and its time on the timeline under it;
for one `.shape`, `--panels` stills spread over the span. With `--shot` or `--from`/`--to` the
sheet has the stills that are in that part. A panel is 480 wide at most, and the sheet near as
many across as down. It is written like the movie: to a part file, moved when done, and not over
a file already there without `--force`.

## What is in the picture

What the view draws, by the same code (`src/view/stage.ts`): the script's `camera` and `light`
blocks with their keys, `background`, postprocessing, and `overlay` titles with their starts, ends
and fades, laid out against a 1080-high frame at any size (so a draft's titles sit where the real
ones will). With no `camera` the model is fitted to the frame, as it is in the view.

Chrome draws in software (SwiftShader), so the pixels do not depend on the machine's graphics card,
and the file carries no date and no encoder version: the same script, options, Chrome and ffmpeg
give the same bytes.

Not in it:

- **`vrm` avatars.** Their files are fetched by the view and this renderer fetches nothing, so a
  script that places one is refused.
- **Pictures for `texture "name"`.** There is no option for them yet: only the engine's generated
  `test-pattern` is there.
- **Speech only a page makes.** A `speech device` line and `yomi` speech have no recorded sound; a
  note counts them, and the music still goes down under them.

## Sound

The sound is made in Node by the engine's own offline mix (`renderMovieAudio`,
[`packages/shapescript/SOUND-EXPORT.md`](../shapescript/SOUND-EXPORT.md)): a `jingle`, impact
`sound`s and recorded `dialogue` lines, as the viewers play them.

- **One `.shape`** with sound gets its own, with no option. So does a `.movie.json` that is one
  shot played at real time (from the shot's `in`). `--silent` turns it off. A model that stands
  still has none to render (a jingle plays with a motion), and a note says so.
- **A movie of several shots** does not take sound from its scenes; a note says so where they
  have any. Give it one with `--audio`.
- **`--audio score.shape`** renders that script's sound, one playthrough of its motion long, and
  lays it under the movie from time 0. A score with nothing to render is refused.
- **`--audio sound.wav`** takes a WAV as it is, checked to begin as one before anything is
  rendered.
- **`--audio film.cues.json`** mixes several sounds, each at its own time ("A cue list").

Either way time 0 of the sound is time 0 of the movie (the model's, or the timeline's), whatever
`--from` or `--shot` is: the movie gets the part from its first frame on, cut at its end, and
silence after a sound that ends first. It is encoded as AAC at 48 kHz, and checked afterwards
("Which frames").

### A cue list

A file whose name ends in `.cues.json` names `.shape` sources and says when each sounds. It is
mixed by the engine's `mixMovieCues`
([`packages/shapescript/CUES.md`](../shapescript/CUES.md)), which has the details of every field.

```json
{
  "sources": {
    "theme": { "kind": "score", "shape": "music.shape" },
    "hello": { "kind": "voice", "shape": "lines/hello.shape" },
    "crash": { "kind": "effect", "shape": "crash.shape" }
  },
  "cues": [
    { "source": "theme", "at": 0, "gain": 0.8, "fadeIn": 0.5, "fadeOut": 2 },
    { "source": "hello", "at": 3.2 },
    { "source": "crash", "at": 7, "trim": 0.1, "duration": 1.5, "fadeOut": 0.2 }
  ]
}
```

- A **source** is a `.shape`, found from the list's own directory, whose sound is rendered once as
  a `.shape` score's is: one playthrough of its motion (so it must move, for 600 s at most), with
  its `jingle`, impact sounds and recorded lines. Its `kind` says what it is in the mix: every
  `score` goes down to 0.3 of its level while a `voice` sounds, and an `effect` is laid in as it
  is. A voice lowers the scores for as long as its cue lasts, silence included: give the cue a
  `trim` and a `duration` where the line is only part of its source.
- A **cue** plays one source from `at`, in seconds of the movie's timeline. `gain` (0 to 8, 1 by
  default), `trim` (seconds of the source's start to skip), `duration` (seconds of it to play
  after that: the rest by default), `fadeIn` and `fadeOut` are optional. A source may be played
  by several cues; one that no cue plays is refused, as is a key that is not one of these.
- The whole timeline is mixed at 48 kHz and then cut to the part that is rendered, so with
  `--from` or `--shot` the sound begins at the part's first frame and is the same samples as that
  part of the whole movie's, at the whole's level. A cue that began before the part is heard from
  where it then is, however long its source.
- Speech with no music is made at 24 kHz, the same in both ears. It is brought to the mix's rate
  in time, and counts for half a score's samples in the limit below.
- Limits, all checked before a source is rendered: 64 sources, 8,000,000 bytes of their scripts
  together, 256 cues, a movie whose timeline is 600 s at most (give a longer one a `.wav`), and
  600 s of rendered sound in all the sources together at 48 kHz (1200 s of speech alone). The
  sources are held whole while the mix is made: that last limit is 230 MB of them.

## How the files are handled

- The model is a regular `.shape` file of at most 200,000 bytes (what the server takes of a
  script), in UTF-8. It is passed to the page as data, never as code. So is each scene of a movie
  and a `.shape` score; the `.movie.json` is at most 2,000,000 bytes.
- A movie has at most 64 scenes, and their scripts are at most 8,000,000 bytes together (a scene
  used under two names counts twice). Both are checked from the files' sizes before any scene is
  read, so a movie that is too much is refused without being loaded. A cue list's sources have
  the same two limits.
- A sound rendered here is a WAV in a new private directory under the system's temporary one,
  removed when the run ends.
- The page reaches no network: every request but the page and its own script is refused.
- The movie is written to a new hidden file beside its destination (`.name.mp4.<random>.part`) and
  moved into place only when it is whole and checked, so a failed or interrupted run leaves no
  half movie, and the part file is removed.
- An existing movie is not replaced without `--force`, including one that appears while the
  render runs. A destination that is a directory or a symbolic link, or that is the model, a
  scene, the score, the WAV, the cue list or one of its sources being read, is refused even with
  `--force`. The directory must already be there.
- ffmpeg and ffprobe are run directly with a list of arguments and absolute paths: no shell reads
  a file name.

## The example

`examples/clockwork.shape` is a small original scene to try it with: three meshing gears, a second
hand and a pendulum, with a title that fades in and out. Each gear turns by a whole number of its
own teeth and spokes in its 6 s, so the movie loops.

## Tests

A film to try a movie of shots with is `packages/shapescript/examples/movie/watch`: four scenes,
three dissolves and a score, 30 s at 24 frames a second.

```sh
W=../shapescript/examples/movie/watch
yarn tsx scripts/render-movie.ts $W/watch.movie.json --size 640x360 --audio $W/music.shape \
  -o /tmp/NOVA-01.mp4 --storyboard /tmp/NOVA-sheet.png
```

## Tests

`test/test_render_movie.ts` covers what is outside the browser (`scripts/movieExport.ts`): the
command line, the frame count and times, the file handling and what ffmpeg is told, with a
stand-in for ffmpeg; and for a movie of shots, how it is read, which frames a part or a shot is,
what each frame is made of, the storyboard's stills and sheet, a script's sound as a WAV, and the
check of the sound's length. `test/test_render_movie_extras.ts` covers motion blur (the options,
which pictures a frame is made of at a cut, in a transition and in a freeze, and their mean:
`scripts/movieBlur.ts`), the limits on a movie's scenes, and a cue list (`scripts/movieCues.ts`:
how it is read and refused, where each sound lands, a part of a long sound, speech at its own
rate, and the limit on the sources' sound). The browser's part (`scripts/movie-page.ts`) is tried
by rendering the examples.
