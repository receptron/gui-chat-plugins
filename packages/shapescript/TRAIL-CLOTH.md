# Trailing cloth: `cloth` in an `attach`

A `cloth { … }` written inside an `attach "bone" { … }` of a `rig` or a `skeleton` is a strip pinned
at that bone by one end — a scarf, a ribbon, a pennant — that trails behind how the bone moves
(`src/shapescript/trailCloth.ts`). Its vertices are moved at every seek; it is one mesh, drawn from
both sides.

```shapescript
rig humanoid {
 clip walk around 1.6
 attach "neck" {
  cloth {
   position 0 .02 .08
   size .13 .75
   lag .45
   droop .7
   color .86 .16 .2
  }
 }
}
```

See [a walker with a scarf and a ribbon](examples/cloth/scarf.shape).

A `cloth` at the root of a script is unchanged: the waving sheet with its left edge pinned, with
the fields it had. The two share a word and nothing else; a root `cloth` refuses the fields below,
and a `cloth` in a plain `group` is refused as before.

Fields, each optional, one a line (default; range):

- `size` width length (`0.12 0.8`; above 0): the strip, in the `attach`'s units.
- `position` x y z (`0 0 0`): the pinned end, about the bone's joint.
- `direction` x y z (`0 -1 0`; not `0 0 0`): the way it runs at rest, in the bone's axes.
- `segments` n (`16`; 2 … 48, whole): rows along it, three vertices a row.
- `lag` seconds (`0.3`; 0 … 2): how far behind the bone the tip is; 0 carries it rigidly.
- `droop` n (`0.5`; 0 … 1): 0 keeps `direction` as the bone turns, 1 hangs straight down.
- `taper` n (`0`; 0 … 1): how much narrower the tip is; 1 ends in a point.
- `amplitude` n (`0.03`; 0 … 100): the flutter's size at the tip; 0 for none.
- `speed` n (`1`; 0 … 50): the flutter's rate.
- `color` R G B (`.85 .12 .06`; 0 … 1 each): its colour; the scope's `color` is not read.
- `opacity` n (`1`; 0 … 1).
- `duration` seconds (`4`; 0.01 … 300): the flutter's loop, only for a model in which nothing else
  moves.

`translate`, `rotate` and `scale` around it in the `attach` apply as to any shape.

**How it moves.** Nothing is simulated step by step and nothing is kept between seeks. Row _i_ is
carried by the bone as the bone stood `lag × i / segments` seconds earlier, read from the model's
own tracks (a clip, a dance, `key`s, and what `ik` and `sway` worked out); `droop` pulls it toward
hanging below where the pin was then; a closed-form wave flutters it. The rows are then put back at
their spacing from one another, from the pin outward.

**Deterministic.** A pose depends on its time alone: seeks in any order, scrubbing backwards, a
recording at any frame rate and a rebuilt model give the same vertices.

**Bounded.** The strip never stretches: the pinned row is at the bone, and no vertex is further
from it than `length + width / 2`. At most 16 such cloths in a model, 48 rows each (147 vertices);
a seek reads `segments + 1` earlier poses of the bones above the strip and allocates no geometry.
The mesh's bounds are measured again at each seek.

**The start of the motion.** Where the bone ends its motion where it began (a walk `around` a
circle, a dance that returns, a figure standing still), the time before the start is the end of
the round before, so the cloth loops without a jump. Otherwise (a walk along a line) the cloth
starts at rest and falls behind over the first `lag` seconds. With nothing else moving, the flutter
makes a whole number of waves in `duration`.

**Errors.** An unknown or repeated field, a value out of its range, `segments` not whole, a
`direction` of no length, a 17th cloth. A cloth inside a block that makes one shape of what it
holds or copies it (a boolean, a `scatter`) is drawn at rest, with a warning.

**Limits.**

- It collides with nothing: it passes through the body, the ground and other cloths. Keep `lag`
  and the length modest, or place the pin clear of the body.
- It is a follow-through, not a cloth solver: no inertia or overshoot, no wind, no stretch, and no
  fold across its width (the strip is flat across, and twists only as its bone turned).
- A sharp reversal of the bone can kink it for a moment; more `droop` or less `lag` softens that.
- It reads the tracks, so a turn an effect makes at seek time (a `gaze`, a `reach` of a `vrm`) is
  not trailed: the pin still follows it.
- A downloaded file (GLB, USDZ, STL) has the strip as it stands at the time exported, not its
  motion; as an open sheet it is not printable by itself.
- A copy of the model that shares its geometry shows the same strip as the original.
- Plain standard material in `color`: no `material`, texture or `toon` lines of its own.
