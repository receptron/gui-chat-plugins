# Camera shots and the movie timeline over MCP

Four tools of the ShapeScript MCP server, for an assistant that directs a movie rather than only
builds a model. They answer from two libraries of `@gui-chat-plugin/shapescript`: the named camera
moves ([CAMERA-SHOTS.md](../shapescript/CAMERA-SHOTS.md)) and the movie timeline
([TIMELINE.md](../shapescript/docs/TIMELINE.md)). The code is `src/camera.ts`; the tests are
`test/test_camera_mcp.ts`.

| Tool           | Takes                             | Answers                                                         |
| -------------- | --------------------------------- | --------------------------------------------------------------- |
| `list_shots`   | nothing                           | `{ shots }`: every camera move, without its options             |
| `search_shots` | `query`                           | `{ shots }`: the moves every word of the query is found in      |
| `get_shot`     | `name`, `options?`                | `{ shot, generated }`: its options, and the `camera` block      |
| `get_timeline` | `movie`, `durations?`, `perShot?` | `{ timeline, storyboard }`: the movie in whole frames, per shot |

All four only compute. Nothing is built, drawn, opened, saved or published, nobody signs in, and
no tool has a view. Every deployment offers them, whatever else its `McpEnv` gives. They are
marked read-only and idempotent.

An answer is JSON twice: as the text of `content[0]` and as `structuredContent`, the same value.
A call that is refused has `isError: true`, a sentence that begins `No …` and says what was wrong,
and, where there is a list of what was wrong, `structuredContent.issues`.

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

- `generated.script` is the source: a ShapeScript `camera { … }` block, complete, to put at the
  root of a script after the model. It needs nothing of this server to play, and its keys can be
  edited by hand.
- `generated.keys` are the same keys as data (`time`, `position`, `target`, and `fov` or `cut`
  where the shot has them); `start` and `end` are the first and the last key's time.
- A param's `kind` is `number`, `integer`, `boolean`, `unit`, `point` (`[x, y, z]`), `target` (a
  point or the name of a part of the model), `points` or `targets`. `above`, `min` and `max` are
  its limits, `default` what is used without it, and `required` is on the one a shot cannot do
  without.
- Lengths are in the script's units and angles in half-turns, as everywhere in ShapeScript. Times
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

`movie` is a `MovieSpec` as a JSON object (not as text): `fps`, the `scenes` (each a name and the
`.shape` source it stands for) and the `shots` that play spans of them, joined by cuts or by
transitions that overlap. [TIMELINE.md](../shapescript/docs/TIMELINE.md) has every key.

```json
{
  "name": "get_timeline",
  "arguments": {
    "movie": {
      "fps": 24,
      "scenes": [
        { "name": "garden", "source": "garden.shape" },
        { "name": "impacts", "source": "impacts.shape", "duration": 4 }
      ],
      "shots": [
        { "name": "establish", "scene": "garden", "frames": 72 },
        {
          "name": "swing",
          "scene": "impacts",
          "in": 0.5,
          "out": 3.5,
          "transition": { "kind": "dissolve", "frames": 12 }
        }
      ]
    }
  }
}
```

```json
{
  "timeline": {
    "fps": 24,
    "frames": 132,
    "seconds": 5.5,
    "scenes": [
      { "name": "garden", "source": "garden.shape", "duration": null },
      "…"
    ],
    "shots": [
      {
        "index": 0,
        "name": "establish",
        "start": 0,
        "end": 72,
        "frames": 72,
        "…": "…"
      },
      {
        "index": 1,
        "name": "swing",
        "start": 60,
        "end": 132,
        "frames": 72,
        "…": "…"
      }
    ],
    "transitions": [
      {
        "kind": "dissolve",
        "from": 0,
        "to": 1,
        "start": 60,
        "end": 72,
        "frames": 12,
        "ease": "linear"
      }
    ]
  },
  "storyboard": [
    {
      "panel": 0,
      "shot": 0,
      "name": "establish",
      "frame": 30,
      "time": 1.25,
      "…": "…"
    },
    {
      "panel": 1,
      "shot": 1,
      "name": "swing",
      "frame": 102,
      "time": 4.25,
      "…": "…"
    }
  ]
}
```

- `timeline` is the `MovieTimeline` that `compileMovie` makes: each shot with its first frame
  (`start`), one past its last (`end`), where in its source it begins and ends (`sourceIn`,
  `sourceOut`, seconds), its speed keys, its handles and the transitions on either side of it.
  Cuts are not in `transitions`.
- `storyboard` is `sampleMovieStoryboard` of it: for each shot, `perShot` frames (1 unless given,
  8 at most) spread over the part of the shot no transition covers, each with the `sourceTime` to
  draw its scene at. To see a panel, draw that scene's script at that time (`render_frames`, where
  a deployment has it).
- `durations` gives how long each scene's source plays, in seconds by scene name, when the host
  measured it. One there replaces the scene's own `duration`, and shots are checked against it.
- Scene sources are names. This server opens none of them.

A movie with mistakes is not compiled. Every mistake is returned, each with its path:

```text
No timeline was compiled. The movie has 2 problems:
- shots[0].frame: Unknown key; expected name, scene, in, out, frames, speed, handles, transition.
- shots[0].scene: No scene is named "nowhere".
```

and `structuredContent.issues` is `[{ path, message }]`.

A movie of more than 500 shots (`MOST_TIMELINE_SHOTS`) is refused here: the answer carries every
shot twice. Compile a longer one in parts, or with `compileMovie` itself.

## For a deployment

Nothing to set. The tools read no key of `McpEnv`, call no service and keep no state, so they cost
a request's CPU and nothing else. They need a `@gui-chat-plugin/shapescript` that has both
libraries (`cameraShot` and `compileMovie` from its root entry).

The names and limits are exported for a host that lists or checks them:

```ts
import {
  LIST_SHOTS_TOOL, // "list_shots"
  SEARCH_SHOTS_TOOL, // "search_shots"
  GET_SHOT_TOOL, // "get_shot"
  TIMELINE_TOOL, // "get_timeline"
  MOST_TIMELINE_SHOTS, // 500
  MOST_PANELS_PER_SHOT, // 8
} from "@gui-chat-plugin/shapescript-mcp";
```
