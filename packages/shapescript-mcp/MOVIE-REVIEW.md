# Reviewing a saved movie

`scripts/review-movie.ts` looks at a movie that was saved (**Save Movie**'s MP4 or WebM, or any
file ffmpeg reads) so that nobody has to watch it to know that it is whole. It answers:

- Is the picture there, and the sound (when there should be sound)?
- Is it **dark**, **white** or **frozen** anywhere nobody meant it to be?
- Is it badly **exposed**: nothing bright in the frame, or much of it clipped at white?
- Where do the **shots** change, and what is on screen either side of each change?

It writes a **report** (JSON, every finding by frame and by time) and a **contact sheet** (PNG)
of the frames worth a look. It runs on your machine, reads only the file it is given, and sends
nothing anywhere.

```sh
yarn workspace @gui-chat-plugin/shapescript-mcp review-movie ~/Downloads/local.mp4
# or, in packages/shapescript-mcp:
yarn review-movie ~/Downloads/local.mp4
```

```
/Users/me/Downloads/local.mp4
  video  h264 1280×720, 165 frames, 0.000s–5.500s
  audio  aac, mean -21.1 dB, peak -14.7 dB
  luma   mean 0.4021, darkest 0 (frame 60), brightest 0.9922 (frame 150), clipped white 0.1065
  shots  4 (cuts at 2.000s, 3.000s, 5.000s)
  ERROR  dark: dark for 1.000s: 2.000s–3.000s, frames 60–89
  ERROR  frozen: the picture does not change for 2.000s: 3.000s–5.000s, frames 90–149
  ERROR  white: white for 0.500s: 5.000s–5.500s, frames 150–164
  sheet  /Users/me/Downloads/local.mp4.review.png (18 frames)
  FAILED: 3 error(s), 0 warning(s)
  report /Users/me/Downloads/local.mp4.review.json
```

It needs **ffmpeg and ffprobe** (5.1 or later) on the `PATH`, or told where they are with
`--ffmpeg` and `--ffprobe` (or `FFMPEG_PATH` and `FFPROBE_PATH`). Nothing else: the measuring and
the contact sheet are this package's own code, so the sheet's labels do not depend on how ffmpeg
was built.

| Exit status | Means                                                               |
| ----------- | ------------------------------------------------------------------- |
| 0           | nothing wrong (warnings do not fail it, unless `--strict`)          |
| 1           | findings: read the report                                           |
| 2           | it could not be reviewed (no such file, no ffmpeg, a bad option, …) |

## What it reports

| Finding            | Severity | When                                                                                                       |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------------------- |
| `missing-video`    | error    | the file has no video stream (a cover picture is not one)                                                  |
| `no-frames`        | error    | the video stream has no frame that can be read                                                             |
| `missing-audio`    | error    | `--audio required` and there is no audio stream                                                            |
| `unexpected-audio` | error    | `--audio forbidden` and there is one                                                                       |
| `silent-audio`     | warning  | the sound never gets above `--silence-db` (an error with `--audio required`)                               |
| `dark`             | error    | `--dark-coverage` of the frame is at or under `--dark-level`, for `--min-dark` or longer                   |
| `white`            | error    | `--white-coverage` of the frame is at or over `--white-level`, for `--min-white` or longer                 |
| `frozen`           | error    | the picture does not change for `--min-freeze` or longer                                                   |
| `underexposed`     | warning  | 99% of the frame is at or under `--under-level` (and it is not `dark`), for `--min-exposure` or longer     |
| `overexposed`      | warning  | `--over-fraction` of the frame is clipped at white (and it is not `white`), for `--min-exposure` or longer |
| `incomplete`       | warning  | the movie is longer than what was read (`--max-seconds`, `--max-frames`)                                   |

Levels are luma from 0 (black) to 1 (white), measured on a small copy of each frame
(`--analysis-width`, 160 pixels wide by default).

**Dark and white** take one frame by default (`--min-dark 0`): a single black frame in the
middle of a movie is a fault worth knowing of. A stretch that is dark is not also reported as
frozen.

**Frozen** is about what is on screen, not about how many frames say so. A run of frames that
are the same picture is frozen, and so is _one_ frame that stays up: a browser's recorder gives a
frame only when the canvas changes, so a stuck picture is often a gap between two timestamps and
not a row of identical frames. The last frame counts until the video stream ends. Frames are the
same picture when they differ from the first of the run by no more than the encoder's noise
(`--freeze-noise`, the mean difference) and no pixel differs by more than `--freeze-delta`, so
a small thing that moves on a still background is movement, and so is a slow fade.

**Exposure** is a warning because the tool cannot tell a blown-out render from a model on a white
background: both are mostly clipped. Say which it is with `--allow overexposed:all`, or raise
`--over-fraction`. The report's `exposure` has the numbers for the whole movie (mean luma, the
darkest and the brightest frame, the mean share clipped at each end).

**Shots** change where a frame differs from the one before by `--cut-score` or more _and_ by
`--cut-ratio` times what the frames around it differ by, so fast movement and a shaking camera
are not cuts. A cut is not a finding; it is where to look.

## Saying what is meant

A fade in from black, a title card that holds, a flash to white: say so, and they are not
findings.

```sh
yarn review-movie movie.mp4 \
  --allow dark:0-0.5 \          # seconds: from 0 up to 0.5
  --allow frozen:f120-f210 \    # frames 120 to 210, both included
  --allow white:12.4- \         # from 12.4s to the end
  --allow overexposed:all \     # the whole movie
  --allow any:30-31             # anything, in that second
```

The kinds are `dark`, `white`, `frozen`, `underexposed`, `overexposed` and `any`. Frames are
counted from 0, as the report counts them; seconds are the movie's own timestamps, as a player
shows them.

Only the part a range covers is allowed. Black from 2.0s to 3.0s with `--allow dark:2-2.5` is
still a finding from 2.5s to 3.0s, so a fade that has grown longer than it was meant to be shows
up. A range that stops a frame short leaves that frame as a finding: take the times from the
report (`start` and `end` of the finding) rather than from memory. What was allowed is in the
report's `allowed`, and a range that covered nothing is marked `"used": false` in `allow` and
noted in the summary: it is stale, or in the wrong place.

For a movie that is reviewed again and again, keep the ranges beside it:

```json
[
  "dark:0-0.5",
  {
    "allow": "frozen:f120-f210",
    "why": "the title card holds for three seconds"
  }
]
```

```sh
yarn review-movie movie.mp4 --allow-file movie.allow.json
```

The file is only read, and no more of it than 1 MiB (1,048,576 bytes): a longer one, or a path
that is not a file, is a mistake in the command (exit status 2).

## The contact sheet

`<movie>.review.png` (or `--sheet <path>`; `--no-sheet` for none) has, in the order of the movie:

- for every change of shot, the **last frame before** and the **first frame after** (yellow);
- for every finding, the frame **before** it, its **first** and **last** frame, and the frame
  **after** it (red for an error, orange for a warning);
- `--samples` frames spread evenly over the movie (grey), so that it is seen from end to end.

Under each tile is its frame number and time (`F149 4.967S`) and why it is there
(`CUT 3 BEFORE`, `#2 FROZEN END`: finding 2 of the report's `findings`, counted from 1). A frame
that is there for several reasons is there once, in the colour of the worst. The sheet has at
most `--tiles` frames (48); when there are more cuts and findings than fit, it says how many
were left out, and the report's `contactSheet.omitted` has the number. The samples keep a quarter
of a full sheet.

The report's `contactSheet.tiles` has every tile with its `index`, `row`, `column`, `frame`,
`time` and `labels`, for a program (or an assistant) that reads the sheet.

## The report

`<movie>.review.json` (or `--report <path>`; `--json` prints it too, in place of the summary):

```jsonc
{
  "tool": "review-movie",
  "version": 1,
  "file": "/Users/me/Downloads/local.mp4",
  "ok": false,
  "errors": 1,
  "warnings": 0,
  "probe": {
    "container": "mov,mp4,m4a,3gp,3g2,mj2",
    "duration": 5.5,
    "video": { "codec": "h264", "width": 1280, "height": 720, "frameRate": 30 },
    "audio": { "codec": "aac", "sampleRate": 48000, "channels": 2 },
  },
  "analysis": {
    "frames": 165,
    "start": 0, // the first frame's time
    "end": 5.5, // when the last frame stops being shown
    "frameInterval": 0.033333, // the usual time between frames
    "longestInterval": 0.033333,
    "width": 160, // the size frames were measured at
    "height": 90,
    "truncated": false,
  },
  "thresholds": { "darkLevel": 0.1 /* … every threshold that was used */ },
  "exposure": {
    "meanLuma": 0.4021,
    "darkest": { "frame": 60, "time": 2, "mean": 0 },
    "brightest": { "frame": 150, "time": 5, "mean": 0.9922 },
    "clippedLow": 0.21,
    "clippedHigh": 0.1065,
  },
  "audio": { "meanDb": -21.1, "maxDb": -14.7 }, // null for digital silence
  "findings": [
    {
      "kind": "dark",
      "severity": "error",
      "message": "dark for 1.000s: 2.000s–3.000s, frames 60–89",
      "start": 2, // seconds; the span is from start up to, not including, end
      "end": 3,
      "duration": 1,
      "startFrame": 60, // the first and the last frame on screen in it, from 0
      "endFrame": 89,
      "frames": 30,
    },
  ],
  "allowed": [], // spans like the findings', that an --allow range covered
  "allow": [{ "spec": "dark:0-0.5", "used": false }],
  "cuts": [
    {
      "index": 1,
      "frame": 60,
      "time": 2,
      "beforeFrame": 59,
      "beforeTime": 1.966667,
      "score": 0.41,
    },
  ],
  "shots": [
    { "index": 1, "startFrame": 0, "endFrame": 59, "start": 0, "end": 2 },
  ],
  "contactSheet": {
    "path": "/Users/me/Downloads/local.mp4.review.png",
    "columns": 6,
    "rows": 3,
    "width": 1518,
    "height": 594,
    "tileWidth": 240,
    "tileHeight": 136,
    "omitted": 0,
    "tiles": [
      {
        "index": 0,
        "row": 0,
        "column": 0,
        "frame": 6,
        "time": 0.2,
        "labels": ["SAMPLE"],
        "tone": "sample",
      },
    ],
  },
}
```

Findings about a stream (`missing-video`, `silent-audio`, …) have no times. `--per-frame` adds
`frames`: for every frame its `time`, `mean` and `p99` luma, the share `clippedHigh`, its
`change` from the frame before, and what it `is` (`dark`, `white`, `still`, `underexposed`,
`overexposed`), for plotting or for choosing thresholds.

**It writes only files it makes.** The report and the sheet go where there is nothing yet: a path
that is the movie, the `--allow-file`, any other file or folder, or a link (to a file or to
nothing) is refused, by whatever spelling it is given (`sub/../movie.mp4`, a linked folder), and
so are a `--report` and a `--sheet` that are one file. That is settled before the movie is read,
and each file is then created as a new one, so one that appears meanwhile is kept too. An earlier
run's `<movie>.review.json` and `<movie>.review.png` count: move them away, or say where to write
with `--report` and `--sheet`. All of these are exit status 2, with nothing written.

A frame's number is its place among the frames ffmpeg decodes from the first video stream,
counted from 0, and `ffmpeg -i movie.mp4 -vf "select=eq(n\,149)" -frames:v 1 f149.png` gives the
same frame. Its time is its presentation timestamp, which need not start at 0 and, in a recorded
movie, need not be evenly spaced.

## What it costs, and its limits

The movie is decoded twice (once small, to measure; once for the sheet's frames, stopping at the
last of them) and the sound once. Frames are handled one at a time as they come: memory is three
small frames, a few numbers a frame and the sheet itself, however long the movie is.

| Option             | Default | Bounds                                                       |
| ------------------ | ------- | ------------------------------------------------------------ |
| `--max-seconds`    | 600     | how much of the movie is read                                |
| `--max-frames`     | 36000   | how many frames are measured                                 |
| `--timeout`        | 300     | seconds one run of ffmpeg or ffprobe may take before stopped |
| `--threads`        | 2       | threads ffmpeg decodes with                                  |
| `--analysis-width` | 160     | the size frames are measured at (16 to 640)                  |
| `--tiles`          | 48      | frames on the sheet (0 to 120)                               |
| `--tile-width`     | 240     | (64 to 480)                                                  |

A movie longer than the limits is reviewed up to them and the report says so (`truncated`, and an
`incomplete` warning): what was not read was not looked at. ffmpeg is given the one local file
and may open nothing else (`-protocol_whitelist file`), whatever the file refers to.

What it does not do:

- It measures **luma**. A frame that is one saturated colour is neither dark nor white, though
  it will be frozen if it stays.
- **Dark and white go by coverage**: a model that fills under 2% of a white background is a
  white frame, and on the view's own dark background (its luma is about 0.08, under
  `--dark-level`) a model that small, or one that has left the frame, is a dark one. That is
  usually worth knowing; where it is meant, raise `--dark-coverage` or `--white-coverage`
  towards 1, or allow the range.
- A **cross-fade** between shots is not a cut, and a single wrong frame between two like ones is
  two cuts (which puts it on the sheet).
- It does not check the sound against the picture, nor that the movie is the model's whole
  animation: compare `analysis.end` with the length you expect.
- A file with several video streams is reviewed by its first.

## Tests

`test/test_review_movie.ts` runs with the package's tests and needs neither a movie nor ffmpeg:
frames are made in the test, and the three things asked of ffmpeg (`MovieTools`: probe, decode,
volume) are stood in for. One more test makes a real movie with ffmpeg and reviews it; it runs
only when asked to, which CI does not:

```sh
REVIEW_MOVIE_FFMPEG=1 yarn tsx --test test/test_review_movie.ts
```
