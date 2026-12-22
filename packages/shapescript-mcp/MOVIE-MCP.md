# Rendering a movie over MCP

Five tools of the ShapeScript MCP server that draw the movie [`get_timeline`](./CAMERA-MCP.md)
compiles. They are offered only where the deployment gives `McpEnv.movie`, a function that does
the rendering somewhere else; without it none of them is listed and a call to one is an unknown
tool. The code is `src/movieRender.ts` (no Node in it); the tests are
`test/test_movie_render_mcp.ts`. The camera tools keep their names and answers.

| Tool                | Takes                                    | Answers                                                  |
| ------------------- | ---------------------------------------- | -------------------------------------------------------- |
| `render_storyboard` | `movie`, `scenes`, `width?`, `height?`   | `{ duration, frames, fps, shots }` and one PNG of panels |
| `render_movie`      | the same, and `audio?`                   | `{ artifact, kind: "movie", duration, … }`               |
| `render_preview`    | the same, and `audio?`                   | the same, `kind: "preview"`, `draft: true`               |
| `render_shot`       | the same, and `shot`, `draft?`, `audio?` | the same, `kind: "shot"`, `shot`, the shot's `duration`  |
| `review_movie`      | `artifact`                               | `{ artifact, report }` and, where there is one, a PNG    |

An answer is JSON twice, as the text of `content[0]` and as `structuredContent`; a picture is
`content[1]` (`image/png`). A call that is refused has `isError: true` and a sentence that begins
`No storyboard was drawn:`, `No movie was rendered:` or `No review was made:`.

## What is taken

```json
{
  "name": "render_preview",
  "arguments": {
    "movie": {
      "fps": 24,
      "scenes": [{ "name": "room", "duration": 4 }],
      "shots": [{ "name": "open", "scene": "room", "out": 2 }]
    },
    "scenes": { "room": "cube { size 1 }" },
    "width": 640,
    "height": 360
  }
}
```

- `movie` is a `MovieSpec` ([TIMELINE.md](../shapescript/docs/TIMELINE.md)) as JSON, checked by the
  same compiler as `get_timeline`. A scene needs no `source`: one given is a plain file name ending
  in `.shape` and is replaced by a name of the server's (`scene-1.shape`).
- `scenes` is the ShapeScript text of every scene, by scene name: every scene of the movie, and no
  other.
- `audio` is the music as the text of a `.shape`. `shot` is the name of one of the movie's shots.
- `width` and `height` are even, 64 to 1920 and 64 to 1080; 640×360 without them.
- `artifact` is the id a render answered: 8 to 128 letters, digits, `_` or `-`.

**No path, address or command is read.** There is no argument for one (an argument a tool does not
name is refused), a `source` with a `/`, a `\`, a `:` or a leading `.` or `-` is refused, and so
is a scene or `audio` text that quotes a string beginning with `/`, `\` or `~`, holding a `..`
segment or a backslash, or opening with `scheme:/`, `data:`, `file:`, `blob:` or `javascript:`.
That last rule is by the quotes alone, so a caption such as `text "/end"` is refused too. Scene and
shot names are 1 to 64 letters or digits of any script (`場面-1`, `オープニング`), spaces, `_`, `.` or
`-`, starting with a letter or a digit: no control character or line break, no `/`, `\` or `:`, and
no other punctuation, fullwidth or not.

**Bounds.** 16 scenes of 200 000 characters each, 100 000 characters of `movie` as JSON, 200 shots,
60 fps, 300 s. All of it is refused before the host hears of the job.

## What is answered

```json
{
  "artifact": "5b0c7c0e-6d55-4f0a-9d1e-0f3f6f0a9c11",
  "kind": "preview",
  "duration": 2,
  "frames": 48,
  "fps": 24,
  "width": 640,
  "height": 360,
  "draft": true,
  "bytes": 183442
}
```

`duration` (seconds), `frames` and `fps` are the compiled timeline's (the shot's, for
`render_shot`), not the host's. `artifact` is the host's id for the movie it keeps: it is answered
only if it has that form, so never a file name or an address, and how somebody gets the movie is
the host's to say. `bytes` is there where the host gave a whole number; `report`, from a render or
from `review_movie`, where it gave a JSON object of at most 64 000 characters. A picture is
answered only if it is a PNG of at most 8 MB. Nothing else of the host's answer is passed on, and
a host that throws is answered as `the renderer failed (…)` with the first 200 characters of what
it said.

## For a deployment

```ts
import { serve, type MovieHost } from "@gui-chat-plugin/shapescript-mcp";

const movie: MovieHost = async (job) => {
  // job.kind "storyboard": { movie, scenes, width, height }  → { kind, png }
  // job.kind "movie":      … and { draft, shot?, audio? }    → { kind, artifact, bytes?, report? }
  // job.kind "review":     { artifact }                      → { kind, report, sheet? }
};
serve(request, { ...env, movie });
```

A job is plain data: `movie.scenes[n].source` is `scene-<n>.shape`, and `scenes` has each scene's
text by its name. The host writes them where it likes, keeps what it renders and answers an id of
its own making. It must give no path in a `report` or in an error: the server bounds them but does
not read them.

### On a developer's machine: `scripts/movieHost.ts`

`localMovieHost({ cli, keep, find })` is a host that runs the movie CLI of the directory `cli`
with `execFile` (no shell), from that directory. `cli` is the root of the package that has the CLI
(the directory with `scripts/render-movie.ts` and `scripts/review-movie.ts` under it), not its
`scripts/`:

```
node --import tsx scripts/render-movie.ts <in>.movie.json -o <out>.mp4 --size 640x360 [--shot=NAME] [--audio <music>.shape] [--draft]
node --import tsx scripts/render-movie.ts <in>.movie.json --storyboard <board>.png --size 640x360
node --import tsx scripts/review-movie.ts <movie>.mp4 --report <report>.json --sheet <sheet>.png
```

Every file named there is in a directory made for the job (`mkdtemp`), under sixteen random hex
digits: the scenes, the movie (its `source`s rewritten to those names), the music and what the CLI
writes. The rendered movie is handed to `keep({ path, bytes })`, which answers the id it keeps it
under, before the directory is removed; `find(artifact, path)` writes a kept movie back for a
review. `movieShelf(directory)` is such a pair over a directory. The directory is removed whatever
came of the job, the directory's name is taken out of a report and of an error, jobs run one at a
time (`mostWaiting`, 2, may wait), a run is killed after `timeoutMs` (ten minutes) and a movie over
`mostBytes` (512 MB), a picture over 8 MB or a report over 64 kB is not read.

A shot's name is one argument, `--shot=NAME`, so a name in any script (`場面-1`) reaches the CLI
whole and is never read as an option; the host still takes only 1 to 64 letters or digits of
any script, spaces, "_", "." or "-", starting with a letter or a digit, as the server does. `review-movie.ts` ends with status 1 when the
movie has findings, and its report is then read as it is after 0; with 1 and no readable report,
with 2 or anything else, and for `render-movie.ts` with anything but 0, the job fails with the
script's last words. The report is parsed first and the directory's name is then taken out of
every string and key in it, so a path whose separators are escaped in the JSON (Windows' `\\`) does
not get through. A file that is there and cannot be read is a failure, not an absence.

It is for trusted use: the CLI runs the scenes with the rights of whoever started it, and a name a
scene quotes is resolved by the CLI. `yarn dev` gives it to the server only when `MOVIE_CLI` names
the CLI's package root, the directory above its `scripts/` (`MOVIE_CLI=../movie`, not
`../movie/scripts`; `MOVIE_SHELF` is where movies are kept, the temporary directory without it).
The tests (`test/test_movie_host.ts`) run it against a stand-in CLI. It is not part of the
published package and nothing deploys it.
