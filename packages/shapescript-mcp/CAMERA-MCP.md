# Camera shots, a script's camera timeline and exploded views over MCP

Five tools of the Mulmo3D MCP server, for an assistant that directs a script rather than only
builds a model. Three answer from the named camera moves of `@gui-chat-plugin/shapescript`
([CAMERA-SHOTS.md](../shapescript/CAMERA-SHOTS.md)); the fourth reads what the `camera` of one
script does when; the fifth writes parts that fly apart and come back
([ASSEMBLY.md](../shapescript/ASSEMBLY.md)). The code is `src/camera.ts` (and `timeline` in
`src/mcp.ts`, which builds the script) and `src/assembly.ts`; the tests are
`test/test_camera_mcp.ts` and `test/test_exploded_view_mcp.ts`.

| Tool                | Takes              | Answers                                                                  |
| ------------------- | ------------------ | ------------------------------------------------------------------------ |
| `list_shots`        | nothing            | `{ shots }`: every camera move, without its options                      |
| `search_shots`      | `query`            | `{ shots }`: the moves every word of the query is found in               |
| `get_shot`          | `name`, `options?` | `{ shot, generated }`: its options, and the `camera` block               |
| `get_timeline`      | `script`           | `{ duration, camera, warnings }`: the camera's key times, cuts, and ends |
| `get_exploded_view` | `parts`, options   | `{ script, parts, origin, apartAt, end }`: the parts as `animate` blocks |

The three shot tools and `get_exploded_view` only compute. `get_timeline` parses and builds the one script it is given, as
`check_shapescript` does, and reads the answer off the model. Nothing is drawn, opened, saved or
published, and no tool has a view. They need no sign-in of their own; the hosted server requires
it for every tool (`McpEnv.mustSignIn`). Every deployment offers them, whatever else
its `McpEnv` gives. They are marked read-only and idempotent.

An answer is JSON twice: as the text of `content[0]` and as `structuredContent`, the same value.
A call that is refused has `isError: true`, a sentence that begins `No …` and says what was wrong,
and, where there is a list of what was wrong, `structuredContent.issues` (`get_timeline`:
`structuredContent.error`).

## `list_shots`

```json
{ "name": "list_shots", "arguments": {} }
```

```json
{
  "shots": [
    {
      "name": "orbit",
      "title": "…",
      "description": "…",
      "aliases": ["arc", "turntable", "circle", "revolve", "360"],
      "tags": ["around", "rotate", "spin", "showcase", "product", "curve"],
      "ease": "curve"
    }
  ]
}
```

The shots are `orbit`, `dolly-in`, `dolly-out`, `crane`, `truck`, `dolly-zoom` and `path`, in that
order. A shot's options are left out of a list: `get_shot` gives them.

## `search_shots`

`query` is one to 100 characters of English words. Every word has to be found in a shot's name,
aliases, tags, title or description; a shot found by its name comes before one found by a tag, and
that before one found by its description. `"Dolly In"`, `"dolly_in"` and `"dollyIn"` are the same
query. Nothing found is `{ "shots": [] }`, not an error.

```json
{ "name": "search_shots", "arguments": { "query": "vertigo" } }
```

answers `dolly-zoom` first.

## `get_shot`

`name` is a shot's name or one of its aliases (`"Push In"`, `"turntable"`). `options` is an object
of the options `shot.params` lists; left out, the shot is written from its defaults.

```json
{
  "name": "get_shot",
  "arguments": {
    "name": "orbit",
    "options": { "target": [0, 1, 0], "radius": 6, "sweep": 1, "duration": 6 }
  }
}
```

```json
{
  "shot": {
    "name": "orbit",
    "title": "…",
    "description": "…",
    "aliases": ["…"],
    "tags": ["…"],
    "ease": "curve",
    "params": [
      {
        "name": "radius",
        "kind": "number",
        "above": 0,
        "default": 5,
        "description": "…"
      }
    ]
  },
  "generated": {
    "script": "camera {\n    ease curve\n    key 0 position 0 2.5 6 target 0 1 0\n    …\n    key 6 position 0 2.5 -6 target 0 1 0\n}",
    "ease": "curve",
    "unit": "seconds",
    "start": 0,
    "end": 6,
    "keys": [{ "time": 0, "position": [0, 2.5, 6], "target": [0, 1, 0] }]
  }
}
```

- `generated.script` is the source: a Mulmo3DScript `camera { … }` block, complete, to put at the
  root of a script after the model. It needs nothing of this server to play, and its keys can be
  edited by hand.
- `generated.keys` are the same keys as data (`time`, `position`, `target`, and `fov` or `cut`
  where the shot has them); `start` and `end` are the first and the last key's time.
- A param's `kind` is `number`, `integer`, `boolean`, `unit`, `point` (`[x, y, z]`), `target` (a
  point or the name of a part of the model), `points` or `targets`. `above`, `min` and `max` are
  its limits, `default` what is used without it, and `required` is on the one a shot cannot do
  without.
- Lengths are in the script's units and angles in half-turns, as everywhere in Mulmo3DScript. Times
  are seconds, or the jingle's beats or bars where `unit` says so.
- The keys play on the model's own timeline: a model with nothing that moves holds the camera at
  0 s.

A shot that its defaults alone cannot write (`path` needs `points`) is still answered when no
`options` were sent: `generated` is `null`, and `issues` says what it needs. Options that are
wrong are refused, all of them at once, and nothing is generated:

```json
{
  "name": "get_shot",
  "arguments": { "name": "orbit", "options": { "radius": -1, "sweeep": 2 } }
}
```

```text
No camera was written: the options of "orbit" have 2 problems.
- `sweeep` is not an option of "orbit" — it takes …
- `radius` is above 0, not -1
```

with `structuredContent` `{ shot, issues }`. A name that is no shot is refused with the shots there
are, and the near ones.

Only one shot is written per call. Shots cut one after another in one `camera` block are
`cameraSequence` of the library, which has no tool yet.

## `get_timeline`

`script` is ONE Mulmo3DScript source, whole, as the other tools take it (`check_shapescript`,
`present_shapescript`). It is the only argument. The script is parsed and built once, and the
answer is what its `camera` block does on the model's own timeline:

```json
{
  "name": "get_timeline",
  "arguments": {
    "script": "animate {\n    name \"lead\"\n    key 0 position 0 0 0\n    key 6 position 2 0 0\n    cube {\n        size 1\n    }\n}\ncamera {\n    position 0 2 8\n    target \"lead\"\n    key 1 position 0 2 8\n    key 3 position 4 2 6 fov 0.2\n    key 3 cut position -4 2 6\n    key 5 position 0 3 9\n}"
  }
}
```

```json
{
  "duration": 6,
  "camera": {
    "ease": "linear",
    "keys": [
      { "time": 1, "cut": false, "sets": ["position"] },
      { "time": 3, "cut": false, "sets": ["position", "fov"] },
      { "time": 3, "cut": true, "sets": ["position"] },
      { "time": 5, "cut": false, "sets": ["position"] }
    ],
    "cuts": [3],
    "end": 5,
    "follows": ["lead"]
  },
  "warnings": []
}
```

- `duration` is how long the model's motion plays, in seconds: its `animate` blocks, a rig's
  `clip` or `dance`, an avatar's motion. 0 is a model that does not move, on which a camera's keys
  do not play.
- `camera.keys` are the camera's `key` lines, earliest first, each with its `time` in seconds
  (a `key beat 4` or `key bar 2` is given the seconds the script's `jingle` makes of it), whether
  it is cut to (`cut`), and what it gives (`sets`: `position`, `orientation`, `target`, `fov`,
  `follow`, `frame`, `from`, `fill`). Two keys at one time are a move's last key and the cut
  after it.
- `camera.cuts` are the times of the keys that are cut to, `camera.end` the time of the last key,
  `camera.ease` the block's `ease`, and `camera.follows` the names its `target`s follow.
- The block's own lines (`position 0 2 8` beside the keys) are where the camera opens. They are
  not keys and are not listed, whatever the keys gave: a `key 0 fov 0.2` beside an own `position`
  line is listed with `fov` alone.
- `camera` is `null` for a script with no `camera`, with one that neither moves nor follows, or
  with one the engine skipped.
- `warnings` are what the engine said of the camera as it built: a key after the motion ends, a
  `target` that names nothing in the model, a block that was skipped and why. A key whose every
  value named something that is not in the model gave nothing, and is not in `keys`.

Only the script's own camera is read: there is one script, one camera and one timeline, the
model's. To see the picture at a key, draw the script at that time (`render_frames`, where a
deployment has it).

A script that does not build is refused, with the engine's own diagnostic as
`structuredContent.error` (`code`, `message`, and `line` and `column` for a parse error):

```text
No timeline was read: the script does not build (line 3): …
```

The limits are those of every tool that takes a script: `script` is a string that is not empty,
of at most 200 000 bytes (`MOST_SCRIPT_BYTES`), and the engine's own limits on what a script may
build hold (`LIMIT_EXCEEDED`).

## `get_exploded_view`

`parts` are the named parts of one model; the rest are the options of `explodedView`
([ASSEMBLY.md](../shapescript/ASSEMBLY.md)), all optional. The answer is plain Mulmo3DScript: one
`animate` block a part, with `position` keys that slide it away from `origin` and back.

```json
{
  "name": "get_exploded_view",
  "arguments": {
    "parts": [
      {
        "name": "base",
        "body": "cube {\n    size 2 0.4 2\n}",
        "center": [0, 0, 0]
      },
      {
        "name": "lid",
        "body": "cone {\n    position 0 2 0\n}",
        "center": [0, 2, 0]
      }
    ],
    "origin": [0, 0, 0],
    "axis": [0, 1, 0]
  }
}
```

```json
{
  "script": "animate {\n    name \"base\"\n    ease smooth\n    key 0 position 0 0 0\n    …\n}\nanimate {\n    name \"lid\"\n    …\n}",
  "parts": [
    {
      "name": "base",
      "offset": [0, 0, 0],
      "explodeAt": 0,
      "reassembleAt": 2.8
    },
    {
      "name": "lid",
      "offset": [0, 2, 0],
      "explodeAt": 0.15,
      "reassembleAt": 2.65
    }
  ],
  "origin": [0, 0, 0],
  "apartAt": 1.65,
  "end": 4.3
}
```

| Option     | Is                                                                 | Limits                              |
| ---------- | ------------------------------------------------------------------ | ----------------------------------- |
| `parts`    | `[{ name, body }]`, each with a `center`, `bounds` or an `offset`  | 1 to 64; a name up to 64 characters |
| `prelude`  | lines written before the parts (their `define`s)                   | with the bodies, 200 000 characters |
| `origin`   | the point they move away from (default: the mean of their middles) | three numbers                       |
| `spread`   | how far, as a multiple of a part's distance from `origin` (1)      | a number                            |
| `axis`     | move along this line only                                          | three numbers, not all 0            |
| `mode`     | `"both"` (default), `"explode"` or `"reassemble"`                  |                                     |
| `order`    | `"listed"` (default), `"near"` or `"far"`                          |                                     |
| `start`    | when the first part moves (0)                                      | 0 to 600 s                          |
| `duration` | how long a part's move takes (1.5)                                 | 0.01 to 60 s                        |
| `stagger`  | between one part's start and the next's (0.15)                     | 0 to 60 s                           |
| `hold`     | the time held apart, in `"both"` (1)                               | 0 to 600 s                          |
| `ease`     | `"smooth"` (default), `"linear"`, `"in"`, `"out"` or `"back"`      |                                     |
| `steps`    | the keys of one move of `"in"`, `"out"` or `"back"` (12)           | 2 to 24                             |

- A part's `body` is its Mulmo3DScript in the assembled model's coordinates, with no `name` line at
  its top level. It is carried into the script as it is: nothing here parses, builds or runs it,
  and it is checked only as far as its braces, strings and comments, which is what keeps it inside
  its block. `check_shapescript` is what says whether the script builds.
- A part's `bounds` are `{ min, max }`, whose middle is taken; coordinates are within a million.
- `script` is the whole of it, to pass to `check_shapescript` or `present_shapescript` as it is or
  with more after it: a `camera` whose `target` names a part, say. `end` is how long it plays,
  which `get_timeline` answers as `duration`.
- Nothing is named by a path or an address: no option opens a file or calls a service, and an
  option the tool does not have is refused, not ignored.
- The script written is at most 200 000 bytes (`MOST_SCRIPT_BYTES`), what the tools that build one
  take; one that would be longer is refused.

What is wrong is all named at once, and nothing is written:

```text
No exploded view was written: 2 problems.
- ease is "linear", "smooth", "in", "out", "back", not "bounce"
- steps is a whole number from 2 to 24
```

with `structuredContent` `{ issues }`, the same sentences as a list. The shape of the arguments
and this tool's own limits are checked first; what the library says of the parts (a name with a
quote, a body that leaves a block open, a part with no `center`, nothing that moves) comes when
those pass.

## For a deployment

Nothing to set. The shot tools and `get_exploded_view` read no key of `McpEnv`, call no service
and keep no state.
`get_timeline` builds a script, so it costs what a `check_shapescript` without its picture does,
and uses the deployment's `textures` and `fontFetch` as that does. They need a
`@gui-chat-plugin/shapescript` that has the shot library (`cameraShot` from its root entry).

The names are exported for a host that lists or checks them, with the function that reads a
built camera:

```ts
import {
  LIST_SHOTS_TOOL, // "list_shots"
  SEARCH_SHOTS_TOOL, // "search_shots"
  GET_SHOT_TOOL, // "get_shot"
  TIMELINE_TOOL, // "get_timeline"
  EXPLODED_VIEW_TOOL, // "get_exploded_view"
  scriptTimeline, // (sceneInfoOf(model).camera, duration, warnings) => ScriptTimeline
} from "@gui-chat-plugin/shapescript-mcp";
```
