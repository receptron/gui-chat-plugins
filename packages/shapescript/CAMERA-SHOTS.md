# Camera shots

Named camera moves for `.shape` authors. Each one is a function that writes the `key` lines of a
ShapeScript `camera` block: you say `"orbit"` and how far round, and get the keys that take the
camera there. What comes out is plain ShapeScript. The script that carries it needs nothing from
this module, and you can edit the keys by hand afterwards.

```ts
import {
  cameraShot,
  cameraSequence,
  listCameraShots,
  searchCameraShots,
  getCameraShot,
  validateCameraShot,
} from "@gui-chat-plugin/shapescript";
```

The module (`src/movie/cameraShots.ts`) imports nothing and touches no DOM, so it runs in a page,
on a server and in a worker alike.

| Shot           | What the camera does                                                 | `ease`   |
| -------------- | -------------------------------------------------------------------- | -------- |
| `"orbit"`      | goes round its target on a level circle                              | `curve`  |
| `"dolly-in"`   | moves straight toward its target                                     | `smooth` |
| `"dolly-out"`  | moves straight back from its target                                  | `smooth` |
| `"crane"`      | rises or sinks while it keeps looking at its target                  | `smooth` |
| `"truck"`      | slides sideways, and what it looks at slides with it                 | `smooth` |
| `"dolly-zoom"` | moves in while its angle widens to hold the subject's size (or out)  | `linear` |
| `"path"`       | flies through the points you give on a smooth curve, at an even pace | `curve`  |

## A whole scene

A camera's keys play on the model's own timeline, so the model needs something that moves (an
`animate`, a `rig`'s `clip` or `dance`) at least as long as the shot. Without it the viewers hold
the camera where it is at 0 s and say so in a warning.

```ts
// ⇒ script below
const { script } = cameraShot("orbit", {
  target: [0, 1, 0],
  radius: 6,
  height: 1.5,
  sweep: 1,
  duration: 6,
  fov: 0.2,
});
```

Put `script` after the model:

```shapescript
animate {
    name "lead"
    key 0 orientation 0 0 0
    key 6 orientation 0 2 0
    cube {
        position 0 1 0
        size 1 2 1
    }
}
camera {
    ease curve
    key 0 position 0 2.5 6 target 0 1 0 fov 0.2
    key 0.375 position 1.1705 2.5 5.8847 target 0 1 0 fov 0.2
    key 0.75 position 2.2961 2.5 5.5433 target 0 1 0 fov 0.2
    key 1.5 position 4.2426 2.5 4.2426 target 0 1 0 fov 0.2
    key 2.25 position 5.5433 2.5 2.2961 target 0 1 0 fov 0.2
    key 3 position 6 2.5 0 target 0 1 0 fov 0.2
    key 3.75 position 5.5433 2.5 -2.2961 target 0 1 0 fov 0.2
    key 4.5 position 4.2426 2.5 -4.2426 target 0 1 0 fov 0.2
    key 5.25 position 2.2961 2.5 -5.5433 target 0 1 0 fov 0.2
    key 5.625 position 1.1705 2.5 -5.8847 target 0 1 0 fov 0.2
    key 6 position 0 2.5 -6 target 0 1 0 fov 0.2
}
```

## What a shot returns

| Field          | What it is                                                                               |
| -------------- | ---------------------------------------------------------------------------------------- |
| `script`       | the whole `camera { … }` block                                                           |
| `lines`        | its lines, not indented: `ease …`, then one `key …` each. For a block you write yourself |
| `keys`         | the keys as numbers: `{ time, position, target, fov?, cut? }`, rounded as written        |
| `ease`         | the block's `ease`                                                                       |
| `unit`         | `"seconds"`, `"beat"` or `"bar"`                                                         |
| `start`, `end` | the time of the first and the last key                                                   |
| `shots`        | the names of the presets used                                                            |

A script takes one camera: the viewers look from the first `camera` block and skip the others. To
join moves, use [a sequence](#sequences).

## Units

- **Lengths** are in the script's units.
- **Times** are in seconds. With `unit: "beat"` or `unit: "bar"` they count the `jingle`'s beats or
  bars from its first beat, and the keys are written `key beat 4 …`, `key bar 2 …`.
- **Angles** are in half-turns, as every angle of the language is: 0.5 is 90°, 2 is once round.
  An `angle` says which side of the origin the camera stands on, seen from above: 0 is in front
  (+Z), 0.5 to the right (+X), 1 behind, 1.5 to the left.
- A **`fov`** is the vertical angle of view, also in half-turns: 0.2 is 36°. Leave it out and the
  keys name none: the viewers then use 60°.

Numbers are written to four decimal places.

## Options every shot takes

| Option     | Default                                         | What it is                                                                                                                                 |
| ---------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `target`   | the `origin`                                    | what the camera looks at: a point `[x, y, z]`, or the name of a part of the model (`"lead"`, `"lead/head"`), which is followed as it moves |
| `origin`   | the `target` if it is a point, else `[0, 0, 0]` | the point the move is built around                                                                                                         |
| `start`    | 0                                               | the time of the first key                                                                                                                  |
| `duration` | 4                                               | how long the move takes                                                                                                                    |
| `fov`      | none                                            | the angle of view, in half-turns, above 0 and at most 0.95                                                                                 |
| `unit`     | `"seconds"`                                     | what `start` and `duration` count: `"seconds"`, `"beat"` or `"bar"`                                                                        |

With a named `target`, give an `origin` near where that part is: the camera's positions are worked
out from the origin, and the name is only where it looks.

## The shots

### `"orbit"`

Round the origin on a level circle, at an even pace. Also found as `arc`, `turntable`, `circle`,
`revolve`, `360`.

| Option   | Default            | What it is                                                                                                                               |
| -------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `radius` | 5                  | how far from the origin, level with it                                                                                                   |
| `height` | 1.5                | how far above the origin                                                                                                                 |
| `angle`  | 0                  | where it starts                                                                                                                          |
| `sweep`  | 2                  | how far round: 2 is once round, to the right first; negative goes the other way                                                          |
| `steps`  | a step every 22.5° | how many even steps it goes round in. There is a key at each, and one more half a step from each end, which keeps the ends on the circle |

The example at the top is a half circle. The camera stays within 0.4% of the radius between keys
at the default `steps`.

### `"dolly-in"` and `"dolly-out"`

Straight along the line between the camera and the origin, easing out of the start and into the
end. Also found as `push-in`, `push`; `pull-back`, `pull-out`.

| Option       | Default (in / out) | What it is                                                         |
| ------------ | ------------------ | ------------------------------------------------------------------ |
| `distance`   | 8 / 3              | how far from the origin it starts                                  |
| `toDistance` | 3 / 8              | how far from the origin it ends                                    |
| `angle`      | 0                  | the side it stands on                                              |
| `elevation`  | 0.05 (9°)          | how far above level it stands, seen from the origin: −0.45 to 0.45 |

A push in on a named part of the model, which the camera keeps looking at wherever it goes:

```ts
// ⇒ script below
const { script } = cameraShot("dolly-in", {
  target: "lead",
  origin: [0, 1, 0],
  distance: 9,
  toDistance: 3,
  duration: 3,
});
```

```shapescript
camera {
    ease smooth
    key 0 position 0 2.4079 8.8892 target "lead"
    key 3 position 0 1.4693 2.9631 target "lead"
}
```

A pull back that starts two seconds in. The camera holds at its first key until then:

```ts
// ⇒ script below
const { script } = cameraShot("dolly-out", {
  target: [0, 1, 0],
  start: 2,
  duration: 4,
});
```

```shapescript
camera {
    ease smooth
    key 2 position 0 1.4693 2.9631 target 0 1 0
    key 6 position 0 2.2515 7.9015 target 0 1 0
}
```

### `"crane"`

Straight up or down, looking at the target all the way, so the camera tilts as it goes. Also found
as `jib`, `boom`, `pedestal`.

| Option     | Default | What it is                             |
| ---------- | ------- | -------------------------------------- |
| `distance` | 6       | how far from the origin, level with it |
| `angle`    | 0       | the side it stands on                  |
| `height`   | 0.5     | how far above the origin it starts     |
| `toHeight` | 4       | how far above the origin it ends       |

Over the first two bars of the music:

```ts
// ⇒ script below
const { script } = cameraShot("crane", {
  target: [0, 1, 0],
  height: 0,
  toHeight: 5,
  unit: "bar",
  duration: 2,
});
```

```shapescript
camera {
    ease smooth
    key bar 0 position 0 1 6 target 0 1 0
    key bar 2 position 0 6 6 target 0 1 0
}
```

### `"truck"`

Sideways along a straight line. Where the `target` is a point, what the camera looks at slides
with it, so the camera never turns. Where it is a name, the camera slides past and keeps looking
at that part. Also found as `track`, `tracking`, `slide`, `lateral`, `crab`.

| Option     | Default | What it is                                                                                                |
| ---------- | ------- | --------------------------------------------------------------------------------------------------------- |
| `distance` | 6       | how far from the origin the line it slides along is                                                       |
| `angle`    | 0       | the side it stands on                                                                                     |
| `height`   | 1       | how far above the origin                                                                                  |
| `travel`   | 4       | how far it slides, to its own right; negative to its left. Half of it is before the origin and half after |

```ts
// ⇒ script below
const { script } = cameraShot("truck", {
  target: [0, 1, 0],
  travel: 6,
  duration: 5,
});
```

```shapescript
camera {
    ease smooth
    key 0 position -3 2 6 target -3 1 0
    key 5 position 3 2 6 target 3 1 0
}
```

### `"dolly-zoom"`

The camera moves in while its angle of view widens by just what keeps the subject at the origin
the same size, so the background falls away behind it. From a short `distance` to a longer
`toDistance` it is the same shot backwards. Also found as `vertigo`, `zolly`, `trombone`.

| Option       | Default    | What it is                                                  |
| ------------ | ---------- | ----------------------------------------------------------- |
| `distance`   | 8          | how far from the origin it starts                           |
| `toDistance` | 3          | how far from the origin it ends                             |
| `angle`      | 0          | the side it stands on                                       |
| `elevation`  | 0.05       | how far above level it stands                               |
| `steps`      | 8          | how many keys after the first                               |
| `fov`        | 0.15 (27°) | the angle of view at the start. The shot works out the rest |

The size is exact at each key and within a few hundredths between two, at the default `steps`. The
angle at the near end must stay at 0.95 half-turns or under; the check says when it would not.

```ts
// ⇒ script below
const { script } = cameraShot("dolly-zoom", {
  target: [0, 1, 0],
  distance: 8,
  toDistance: 3,
  fov: 0.15,
  steps: 4,
  duration: 3,
});
```

```shapescript
camera {
    ease linear
    key 0 position 0 2.2515 7.9015 target 0 1 0 fov 0.15
    key 0.75 position 0 2.0559 6.6669 target 0 1 0 fov 0.1765
    key 1.5 position 0 1.8604 5.4323 target 0 1 0 fov 0.2139
    key 2.25 position 0 1.6648 4.1977 target 0 1 0 fov 0.2702
    key 3 position 0 1.4693 2.9631 target 0 1 0 fov 0.3625
}
```

### `"path"`

Through the points you give, in order, on a curve with no corner at any of them. Each key's time
is how far along the path its point is, so the pace is even. Also found as `spline`,
`fly-through`, `waypoints`.

| Option    | Default  | What it is                                                                                          |
| --------- | -------- | --------------------------------------------------------------------------------------------------- |
| `points`  | required | the points to fly through: two or more `[x, y, z]`, no two in a row the same                        |
| `targets` | none     | what it looks at from each point, in place of `target`: as many as `points`, each a point or a name |
| `closed`  | false    | comes back to its first point                                                                       |

```ts
// ⇒ script below
const { script } = cameraShot("path", {
  points: [
    [0, 1, 8],
    [5, 2, 4],
    [5, 4, -3],
    [0, 6, -7],
  ],
  target: [0, 1, 0],
  duration: 10,
});
```

```shapescript
camera {
    ease curve
    key 0 position 0 1 8 target 0 1 0
    key 3.1661 position 5 2 4 target 0 1 0
    key 6.7228 position 5 4 -3 target 0 1 0
    key 10 position 0 6 -7 target 0 1 0
}
```

## Sequences

`cameraSequence` puts shots one after another in one block. Each starts where the one before it
ends, and is cut to. A shot of a sequence takes no `start` and no `unit`: those are the
sequence's, as its second argument (`{ start: 1, unit: "bar" }`).

```ts
// ⇒ script below
const { script } = cameraSequence([
  { shot: "crane", options: { target: [0, 1, 0], duration: 3 } },
  { shot: "truck", options: { target: [0, 1, 0], duration: 3 } },
  {
    shot: "dolly-in",
    options: { target: "lead", origin: [0, 1, 0], duration: 2 },
  },
]);
```

```shapescript
camera {
    ease smooth
    key 0 position 0 1.5 6 target 0 1 0
    key 3 position 0 5 6 target 0 1 0
    key 3 cut position -2 2 6 target -2 1 0
    key 6 position 2 2 6 target 2 1 0
    key 6 cut position 0 2.2515 7.9015 target "lead"
    key 8 position 0 1.4693 2.9631 target "lead"
}
```

A block has one `ease`. Where the shots agree on theirs, as above, it is the block's. Where they
do not, the block is `ease curve`, and a shot that eases in and out is written with the nine keys
that carry its ease, so it still moves as it does alone:

```ts
// ⇒ script below
const { script } = cameraSequence([
  { shot: "orbit", options: { sweep: 0.5, duration: 3 } },
  { shot: "dolly-in", options: { duration: 2 } },
]);
```

```shapescript
camera {
    ease curve
    key 0 position 0 1.5 5 target 0 0 0
    key 0.375 position 0.9755 1.5 4.9039 target 0 0 0
    key 0.75 position 1.9134 1.5 4.6194 target 0 0 0
    key 1.5 position 3.5355 1.5 3.5355 target 0 0 0
    key 2.25 position 4.6194 1.5 1.9134 target 0 0 0
    key 2.625 position 4.9039 1.5 0.9755 target 0 0 0
    key 3 position 5 1.5 0 target 0 0 0
    key 3 cut position 0 1.2515 7.9015 target 0 0 0
    key 3.25 position 0 1.2179 7.6893 target 0 0 0
    key 3.5 position 0 1.1293 7.1299 target 0 0 0
    key 3.75 position 0 1.004 6.339 target 0 0 0
    key 4 position 0 0.8604 5.4323 target 0 0 0
    key 4.25 position 0 0.7168 4.5256 target 0 0 0
    key 4.5 position 0 0.5915 3.7347 target 0 0 0
    key 4.75 position 0 0.5029 3.1753 target 0 0 0
    key 5 position 0 0.4693 2.9631 target 0 0 0
}
```

If one shot of a sequence has a `fov` (a dolly zoom always does), every key gets one. A shot that
names none is written at 60°.

## Finding a shot

```ts
listCameraShots(); // all seven, each with its title, description, aliases, tags, ease and params
getCameraShot("vertigo")?.name; // "dolly-zoom": by name or alias, however it is written
getCameraShot("Dolly In")?.name; // "dolly-in"
searchCameraShots("sideways").map((shot) => shot.name); // ["truck"]
searchCameraShots("dolly").map((shot) => shot.name); // ["dolly-in", "dolly-out", "dolly-zoom"]
```

`searchCameraShots` looks for every word of the query in a shot's name, aliases, tags, title and
description, and gives the best match first. An empty query gives them all. Each preset's
`params` lists its options with their kind, default, range and a description, which is enough to
build a form or a tool schema from.

## Checking options

`cameraShot` and `cameraSequence` throw a `CameraShotError` when the options are wrong. Its
`issues` has every problem, not only the first, each in a sentence that says what the option
takes. `validateCameraShot` and `validateCameraSequence` return the same list without throwing,
and an empty one for options that are fine.

```ts
validateCameraShot("orbit", { radius: -1, sweeep: 2 });
// [
//   '`sweeep` is not an option of "orbit" — it takes radius, height, angle, sweep, steps, target, origin, start, duration, fov, unit',
//   "`radius` is above 0, not -1",
// ]
validateCameraShot("dolly");
// ['"dolly" is not a camera shot — did you mean "dolly-in" or "dolly-out" or "dolly-zoom"? The shots are …']
```

What is checked: unknown options, each option's kind and range, a target name that could not be
written in quotes, a camera that would stand on what it looks at, keys that rounding would put at
the same time, more keys than a `camera` takes (1024), and what each shot needs of its options
together (a dolly in that ends farther than it starts, a path with two points in the same place).

What is not checked, because the generator does not see the script: that a named `target` is in
the model, and that the model's motion lasts as long as the shot. The viewers say both in a
warning when the script is rendered.
