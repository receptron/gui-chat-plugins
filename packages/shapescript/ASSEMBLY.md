# Exploded views and match cuts

Two helpers for `.shape` authors, in `src/movie/assembly.ts`. Both write plain ShapeScript with
the syntax the language already has (`animate` and `camera` blocks with `key` lines), so the
script that carries it needs nothing from this module and can be edited by hand afterwards.

```ts
import {
  explodedView,
  matchCut,
  AssemblyError,
} from "@gui-chat-plugin/shapescript";
```

The module touches no DOM and imports nothing from outside `src/movie`, so it runs in a page, on
a server and in a worker. Lengths are in the script's units, times in seconds
and angles in half-turns. Numbers are written to four decimals. Options that are wrong throw an
`AssemblyError` whose `issues` lists every one.

## `explodedView`: parts that fly apart and come back

You give each part a `name`, its ShapeScript `body` and where its middle is (`center`, or
`bounds` whose middle is taken). Each part becomes one `animate` block that slides it away from
`origin` and back.

```ts
// ⇒ script below
const { script } = explodedView({
  parts: [
    {
      name: "base",
      body: "cylinder {\n    size 2 0.4 2\n}",
      center: [0, 0, 0],
    },
    {
      name: "body",
      body: "cube {\n    position 0 1 0\n    size 1.2\n}",
      bounds: { min: [-0.6, 0.4, -0.6], max: [0.6, 1.6, 0.6] },
    },
    {
      name: "lid",
      body: "cone {\n    position 0 2 0\n    size 1.4 0.8 1.4\n}",
      center: [0, 2, 0],
    },
  ],
  origin: [0, 0, 0],
  axis: [0, 1, 0],
});
```

```shapescript
animate {
    name "base"
    ease smooth
    key 0 position 0 0 0
    key 1.5 position 0 0 0
    key 3.1 position 0 0 0
    key 4.6 position 0 0 0
    cylinder {
        size 2 0.4 2
    }
}
animate {
    name "body"
    ease smooth
    key 0.15 position 0 0 0
    key 1.65 position 0 1 0
    key 2.95 position 0 1 0
    key 4.45 position 0 0 0
    cube {
        position 0 1 0
        size 1.2
    }
}
animate {
    name "lid"
    ease smooth
    key 0.3 position 0 0 0
    key 1.8 position 0 2 0
    key 2.8 position 0 2 0
    key 4.3 position 0 0 0
    cone {
        position 0 2 0
        size 1.4 0.8 1.4
    }
}
```

| Option     | Default         | What it is                                                                                                                                |
| ---------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `parts`    |                 | 1 to 256 (`MAX_ASSEMBLY_PARTS`) of `{ name, body, center? \| bounds?, offset? }`.                                                         |
| `prelude`  | none            | Lines written before the parts: the `define`s their bodies use.                                                                           |
| `origin`   | mean of middles | The point the parts move away from.                                                                                                       |
| `spread`   | 1               | How far a part moves, as a multiple of its distance from `origin`: 1 ends twice as far away.                                              |
| `axis`     | none            | Move along this line only: `[0, 1, 0]` lifts the parts apart vertically.                                                                  |
| `mode`     | `"both"`        | `"explode"`, `"reassemble"` (starts apart) or `"both"` (apart, held, back).                                                               |
| `order`    | `"listed"`      | Who leaves first: as listed, or `"near"` / `"far"` by how far each moves. They come back in the reverse order.                            |
| `start`    | 0               | When the first part moves.                                                                                                                |
| `duration` | 1.5             | How long each part's move takes.                                                                                                          |
| `stagger`  | 0.15            | The time between one part's start and the next's.                                                                                         |
| `hold`     | 1               | The time held apart, in `"both"`.                                                                                                         |
| `ease`     | `"smooth"`      | `"linear"` and `"smooth"` are the language's own. `"in"`, `"out"`, `"back"` (overshoots) or a function of 0 to 1 are written out as keys. |
| `steps`    | 12              | The keys of a written-out move, after its first.                                                                                          |

A part's own `offset` replaces what `origin`, `spread` and `axis` work out for it.

It returns `{ script, parts, origin, apartAt, end }`: each part's `offset`, `explodeAt` and
`reassembleAt`, when every part is apart, and the time of the last key (the model's duration).

Assumptions and limits:

- A body is in the assembled model's coordinates and is written whole inside its block,
  unchanged apart from its indentation (so not with a string that spans lines).
- The blocks are at the root of the script. Do not put them inside a `translate`, `rotate` or
  `scale`; put those in the bodies.
- A body has no `name` line at its top level, and the prelude does not define `name`.
- Parts only slide. They do not turn or change size.
- Bounds and centers are yours: nothing is measured from the bodies, which are not built here.
- A body is checked as far as its braces, strings and comments, read as the parser reads
  them: one that closes a block it did not open, leaves one open, or never ends a string or a
  comment is refused, so every part stays inside its own block. Nothing else of a body is
  checked here, since this directory imports no parser: parse and build the script
  (`parseShapeScript`, `astToThreeJS`) to check its statements and its shapes.
- Refused: no parts or too many, a name used twice or with a quote in it, a middle or offset
  that is not three finite numbers within 1e6, bounds with `min` above `max`, an `axis` with no
  length, a view where no part moves, more than 1024 keys in a block, and an `ease` function
  that answers no number.

## `matchCut`: a second subject framed as the first

A match cut goes from one subject to another that sits in the same place in the picture. You
give both subjects as a ball (`center`, `radius`) with an optional `yaw`, and the first shot's
camera. The second camera is the first one carried by the move that takes one subject to the
other: a slide, a turn about the vertical and a scale by the ratio of the radii.

```ts
// ⇒ script below
const { script } = matchCut({
  from: { center: [0, 1, 0], radius: 1 },
  to: { center: [9, 0.4, -3], radius: 0.35, yaw: 0.5 },
  camera: { position: [2.5, 2.2, 5], target: [0.4, 0.8, 0], fov: 0.2 },
  at: 2,
});
```

```shapescript
animate {
    name "globe"
    key 0 orientation 0 0 0
    key 4 orientation 0 2 0
    sphere {
        position 0 1 0
        size 2
    }
    sphere {
        position 9 0.4 -3
        size 0.7
    }
}
camera {
    key 0 position 2.5 2.2 5 target 0.4 0.8 0 fov 0.2
    key 2 cut position 7.25 0.82 -2.125 target 9 0.33 -2.86 fov 0.2
}
```

It returns:

| Field         | What it is                                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `from`, `to`  | The two cameras: `position`, `target` and the `fov` you gave.                                                     |
| `angularSize` | The angle the subject's ball fills, the same in both shots.                                                       |
| `center`      | Where the subject's middle is in both pictures, from the picture's middle, in half picture heights: right and up. |
| `script`      | One scene with both subjects: a `camera` block that cuts at `at` (default 2).                                     |
| `scripts`     | Two scenes (two shots of a movie timeline): a still `camera` block for each.                                      |

Assumptions and limits:

- What matches is the ball: its middle at the same place in the picture, the same angle across
  and seen from the same side. The pictures are the same throughout only where the second
  subject is the first one moved, turned by `yaw` and scaled.
- The viewers hold the horizon level and show no roll, so the subjects may differ by a turn
  about the vertical only. `yaw` is the subject's `orientation 0 yaw 0`.
- The angle of view is the same in both shots.
- A camera's keys play on the model's timeline, so `script` needs a model that moves at least
  until `at`, as every keyed camera does. The `scripts` are still cameras and need none.
- Refused: a radius of 0 or less, a camera inside the first subject's ball, a first subject
  behind the camera, and a camera that looks straight up or down.
