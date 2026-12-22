# Rendering a `.shape` file to an MP4, offline

`scripts/render-movie.ts` turns one ShapeScript file into one MP4 on this machine. Nothing is
uploaded or fetched: the model is drawn in a headless Chrome (puppeteer) by the view's own stage,
and the frames are handed to a local `ffmpeg`.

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

| Option               | What it does                                                                                              | Default                 |
| -------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------- |
| `-o, --out <file>`   | Where the movie goes. An `.mp4`.                                                                          | Beside the model        |
| `--fps <n>`          | Frames a second: a whole number from 1 to 120.                                                            | 30                      |
| `--size <WxH\|Np>`   | The picture: `1920x1080`, or `1080p` for 16:9 at that height. Even sides, 64x64 to 3840x2160.             | `1280x720`              |
| `--from <seconds>`   | The time of the first frame.                                                                              | 0                       |
| `--to <seconds>`     | Where the movie ends. Required for a model that stands still.                                             | The end of the motion   |
| `--draft`            | A quick look: half the size each way and a fast, rougher encode. The frames and their times are the same. | Off                     |
| `--audio <file.wav>` | A WAV of the model's sound, whose time 0 is the model's.                                                  | Silent                  |
| `--background <hex>` | What is behind a model whose script has no `background`, as `#RRGGBB`.                                    | `#14171c`               |
| `--fonts <dir>`      | The font outline pages, for `overlay` and `text` with a `font`.                                           | share-site's `fonts/v1` |
| `--ffmpeg <path>`    | The ffmpeg to run.                                                                                        | `ffmpeg` on `PATH`      |
| `--force`            | Replace a movie that is already there.                                                                    | Off: it is refused      |

```sh
# Two seconds from the middle, at 60 a second, in full HD
yarn tsx scripts/render-movie.ts model.shape --from 2 --to 4 --fps 60 --size 1080p

# A quick check of the timing before the real one
yarn tsx scripts/render-movie.ts model.shape -o /tmp/look.mp4 --draft --force

# With sound made elsewhere
yarn tsx scripts/render-movie.ts model.shape --audio model.wav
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
frames, the size and the rate that were planned is not kept.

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
- **Sound.** A `jingle`, a `dialogue` or impact `sound`s are not synthesized here; a note says the
  movie is silent. Render the sound to a WAV separately and pass it with `--audio`.

## Sound

`--audio` takes a WAV whose time 0 is the model's time 0, whatever `--from` is: the movie gets the
part from `--from` on, cut at the movie's end, and silence after a WAV that ends first. It is
encoded as AAC at 48 kHz. The file is checked to begin as a WAV before anything is rendered.

## How the files are handled

- The model is a regular `.shape` file of at most 200,000 bytes (what the server takes of a
  script), in UTF-8. It is passed to the page as data, never as code.
- The page reaches no network: every request but the page and its own script is refused.
- The movie is written to a new hidden file beside its destination (`.name.mp4.<random>.part`) and
  moved into place only when it is whole and checked, so a failed or interrupted run leaves no
  half movie, and the part file is removed.
- An existing movie is not replaced without `--force`, including one that appears while the
  render runs. A destination that is a directory or a symbolic link, or that is the model or the
  WAV being read, is refused even with `--force`. The directory must already be there.
- ffmpeg and ffprobe are run directly with a list of arguments and absolute paths: no shell reads
  a file name.

## The example

`examples/clockwork.shape` is a small original scene to try it with: three meshing gears, a second
hand and a pendulum, with a title that fades in and out. Each gear turns by a whole number of its
own teeth and spokes in its 6 s, so the movie loops.

## Tests

`test/test_render_movie.ts` covers what is outside the browser (`scripts/movieExport.ts`): the
command line, the frame count and times, the file handling and what ffmpeg is told, with a
stand-in for ffmpeg. The browser's part (`scripts/movie-page.ts`) is tried by rendering the
example.
