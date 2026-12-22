# Rendering a movie in pieces

`scripts/render-batch.ts` renders a movie of `.shape` scenes (a `.movie.json`, see shapescript's
[docs/TIMELINE.md](../shapescript/docs/TIMELINE.md)) as clips that it keeps, and joins them. After
an edit, only the clips that show something changed are rendered again.

Run it from this package's folder:

```sh
node --import tsx scripts/render-batch.ts edit.movie.json -o edit.mp4
```

It renders nothing itself. Each clip is made by `scripts/render-movie.ts`, run from this package as

```sh
node --import tsx scripts/render-movie.ts edit.movie.json --from S --to E --silent --size 640x360 -o clip.mp4
```

with `S` and `E` in seconds (a frame over the movie's `fps`), and `ffmpeg` joins the clips with the
video copied, not encoded again. Both are started without a shell, each argument as it is.

| Option                | Meaning                                                  | Default                                  |
| --------------------- | -------------------------------------------------------- | ---------------------------------------- |
| `-o, --output <mp4>`  | The movie. Refused when one is already there.            | Beside the `.movie.json`                 |
| `--force`             | Replace the movie that is already there.                 | Off                                      |
| `--cache <dir>`       | Where the clips are kept.                                | `.render-batch` beside the `.movie.json` |
| `--size <WxH>`        | The picture, passed to `render-movie.ts`.                | `640x360`                                |
| `--jobs <n>`          | Clips rendered at once, 1 to 4.                          | 2                                        |
| `--audio <file.wav>`  | A master WAV of the whole movie, from time 0.            | None: the movie is silent                |
| `--timeout <seconds>` | The longest one clip, or the join, may take. Up to 7200. | 900                                      |

Exit code 0 with the report on standard output, 2 for a command it cannot read, 1 for anything else.

## The movie that is written

A movie already at `--output` is refused before anything is rendered; `--force` replaces it. The
join is written to a hidden `.<name>.partial-*.mp4` beside the output and put in place in one step:
a hard link without `--force`, which fails if a file arrived there meanwhile and leaves it as it
is, or a rename with it. Where links cannot be made, an exclusive copy. A join that fails leaves
no movie, removes its partial file, and does not touch an older movie. `--output` may not be the
`.movie.json`, the WAV or a scene's `.shape`.

## What is read

The `.movie.json` is at most 4 MB and a `.shape` at most 16 MB; each is measured before it is read
and must be a file. The JSON must be an object whose `scenes` is a list of at most 1000 and whose
`shots` is a list of at most 2000, before `compileMovie` sees it. A path with a line break or a
NUL in it (the movie, the output, the cache, the WAV, a scene's source) is refused: ffmpeg's list
of clips is a file of lines.

## Chunks

The timeline is cut wherever a shot starts or ends. A transition's overlap starts with the arriving
shot and ends with the leaving one, so it is a chunk of its own, and a shot between two transitions
is three: the overlap it arrives in, the part where it is alone, and the overlap it leaves in. No
frame is in two chunks and none is left out. A movie of more than 2000 chunks is refused.

## What a clip is kept under

A clip's name in the cache is a hash of:

- the renderer: this package's version, shapescript's version, and the bytes of what renders
  (`RENDERER_FILES` in the script): `render-movie.ts`, `movieExport.ts`, `movie-page.ts`,
  `movieBlur.ts` and `stage.ts` under `scripts/` or `src/view/`, this package's built
  `dist/index.js`, `view.html`, `animation.html` and `movie.html`, and every `.js`, `.cjs` and
  `.html` directly in shapescript's `dist`. One that is not there counts as absent, so a rebuild or
  a new file renders everything again;
- `--size` and the movie's `fps`;
- for each shot in the chunk (one, or two in a transition): the bytes of its scene's `.shape`, the
  shot's `in`, its speed keys, and which of its frames the chunk is;
- in a transition, its kind, length, ease and direction.

Where the chunk is in the movie is not part of it. So after an edit:

- a changed `.shape` renders the chunks of every shot of that scene, the transitions beside them
  included, and nothing else;
- a changed shot (trim, length, speed) renders that shot's chunks. Lengthening a shot changes which
  of its frames are under the transition out of it, so that overlap is rendered too; the shots
  after it only move and keep their clips;
- a changed transition renders its overlap, and the two shots' own parts when its length changed;
- two chunks that show the same thing (a shot used twice) are one clip.

## The report

One line for each chunk on standard error, and JSON on standard output: `frames`, `seconds`,
`rendered`, `cached`, `renderMs`, `concatMs`, `totalMs`, and for each chunk its `kind`, `start`,
`end`, `shotNames`, `key`, whether it was `cached`, and `ms` and `msPerFrame` for its render. A
cached chunk has 0 for both, as does the second of two chunks that share a clip. Times are by the
clock on the wall, so with `--jobs` above 1 a chunk's time includes waiting for the machine.

## Limits

- **Tested against a stand-in.** `render-movie.ts` for a `.movie.json` is on another branch. The
  tests here check the arguments it is given and what is done with its clips, with a fake in its
  place; no clip in them was rendered and none was joined by a real `ffmpeg`.
- **Only the `.shape` files are read.** Something a scene takes from elsewhere (an imported file, a
  texture, a font, a library model) is not in the key, and neither is a source file of the
  renderer that is not in `RENDERER_FILES`. Remove the cache folder to render everything.
- **The clips must be alike.** The join copies the video, so every clip has to have the same codec,
  size, rate and time base, and start on a key frame. Clips from one `render-movie.ts` at one size
  are expected to; this is not checked, and neither is the number of frames in a clip.
- **Each clip is placed by its frames, not by its file.** The list given to `ffmpeg` has a
  `duration` for every clip: the difference of its end and its start in the movie, each rounded to
  a microsecond. So at 30 or 60 fps, where a frame is not a whole number of microseconds, a clip
  starts within half a microsecond of its frame however many came before, and nothing adds up.
- **Durations are not measured.** `compileMovie` is given the `.movie.json` as it is, so a shot
  with neither `frames` nor `out` needs its scene's `duration` written there.
- **Sound is the master WAV or nothing.** Clips are rendered with `--silent`. The WAV is encoded
  as AAC and cut at the movie's end; one that ends first leaves the rest silent. A change to the
  WAV renders no clip.
- **The cache only grows.** Clips nothing uses any more are not removed. A render that fails has
  its `*.partial-*.mp4` removed; only a run that was killed can leave one. The folder is safe to
  delete. Two runs may share a cache; nothing outside it is written but the movie and, while it is
  joined, its partial file beside it.
- **A failure stops the batch.** Chunks that were running finish, their clips are kept, and no
  movie is written; the next run renders the rest.
- **Parallel renders each start a browser** if `render-movie.ts` does, so `--jobs 4` wants the
  memory for four.
