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
| `--audio <file>`     | The sound, whose time 0 is the movie's: a `.wav`, or a `.shape` whose sound is rendered here.               | A single scene's own    |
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
  `fadeBlack` draws one shot under its share of black.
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

Either way time 0 of the sound is time 0 of the movie (the model's, or the timeline's), whatever
`--from` or `--shot` is: the movie gets the part from its first frame on, cut at its end, and
silence after a sound that ends first. It is encoded as AAC at 48 kHz, and checked afterwards
("Which frames").

## How the files are handled

- The model is a regular `.shape` file of at most 200,000 bytes (what the server takes of a
  script), in UTF-8. It is passed to the page as data, never as code. So is each scene of a movie
  and a `.shape` score; the `.movie.json` is at most 2,000,000 bytes.
- A sound rendered here is a WAV in a new private directory under the system's temporary one,
  removed when the run ends.
- The page reaches no network: every request but the page and its own script is refused.
- The movie is written to a new hidden file beside its destination (`.name.mp4.<random>.part`) and
  moved into place only when it is whole and checked, so a failed or interrupted run leaves no
  half movie, and the part file is removed.
- An existing movie is not replaced without `--force`, including one that appears while the
  render runs. A destination that is a directory or a symbolic link, or that is the model, a
  scene, the score or the WAV being read, is refused even with `--force`. The directory must already be there.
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
check of the sound's length. The browser's part (`scripts/movie-page.ts`) is tried by rendering
the examples.
