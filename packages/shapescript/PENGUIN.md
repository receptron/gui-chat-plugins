# `penguin`: a winter character

`src/shapescript/penguin.ts` builds one original character for a snowy scene: a baby emperor
penguin in a chunky red cable-knit scarf, a brown leather satchel on its hip, holding a ribbed
paper lantern up on a pole. It is made to be looked at from close by, at eye level. Everything is
geometry and vertex colour: no textures to load, no sprites, no external assets.

```ts
import { penguin, shortFur } from "./penguin";

const { object, effect } = penguin(fields, read);
```

`fields` and `read` are what `nature` passes to `turf` and `vegetation`, and the result is the
same pair: a `THREE.Group`, and a `PoseEffect` or `undefined`. It is not wired into the language
by this file; `nature.ts` calls it.

## Fields

All are numbers and all are optional.

| Field      | Values | Default | Unit and meaning                                                                     |
| ---------- | ------ | ------- | ------------------------------------------------------------------------------------ |
| `position` | 3      | `0 0 0` | Where the feet stand, in the scene's units.                                          |
| `height`   | 1      | `2`     | Feet to crown, in the scene's units. Over 0, up to 100.                              |
| `yaw`      | 1      | `0`     | Half turns about Y: `0` faces +Z, `0.5` faces +X, `1` faces −Z.                      |
| `seed`     | 1      | `37`    | An integer. The same seed is the same penguin, vertex for vertex.                    |
| `detail`   | 1      | `1`     | 0 to 2, fractions allowed: mesh density and the number of fibres (see the table).    |
| `lantern`  | 1      | `1`     | 0 to 1: how bright the lantern burns. `0` is unlit paper and no light.               |
| `duration` | 1      | off     | Seconds, over 0, up to 300: the length of a loop of idle motion. Off: nothing moves. |

Refused, with an error that names the field: one it does not know, one given twice, the wrong
number of values, a value that is not finite or is beyond ±10000, a `seed` that is not an integer,
and anything outside the ranges above.

```
penguin { }

penguin {
  position 1.5 0 -2
  height 1.2
  yaw -0.15
  seed 8
}

// A hero shot: densest down, a dim lantern, eight seconds of idle motion.
penguin {
  detail 2
  lantern 0.6
  duration 8
}
```

## What is built

It faces +Z, so a camera on +Z sees the lantern at the right of the picture (+X). `height` measures
the body; the pole and lantern go beyond it: the whole figure spans about −0.40 to +0.69 × `height`
in X and 0 to 1.12 × `height` in Y.

- **Body.** One continuous surface, the outside of blended ellipsoids (egg body, tummy, head,
  cheeks, tail), found by casting rays from its axis. The warm-white belly and the mask about the
  eyes and cheeks are painted on that surface as vertex colours over blue black, with a soft
  wobbling edge, a warm bib, a blush, and shade under the scarf and at the ground. Nothing is a
  second shell laid over a first.
- **Down.** Short tapered fibres stand along the surface normals and take its colours, so the
  silhouette is soft and the colour edges feather. Longer on the crown, shorter on the face, pressed
  flat under the scarf and strap, none on the eyes or beak.
- **Face.** Glossy brown eyes with a pupil, an iris that lightens downward, two catchlights (the
  larger on the lantern's side) and lids; a hooked beak over a shorter mandible with a warm stripe.
- **Scarf.** Ropes of two strands wound about each other, laid side by side and wound opposite
  ways, which is what a knit's columns of V's are. Four go round the neck; two ends hang down the
  chest, one folded over the wrap, each rope ending in a fringe; loose fibres all over.
- **Satchel.** A soft box under a flap with a stitched edge, a buckle and tongue, on a strap that
  follows the body from the far shoulder to the near hip, stitched along both edges.
- **Lantern.** A crooked pole in the raised flipper; from its tip, on a wire handle, pleated paper
  between two wooden caps.

### Cost

Five draw calls, whatever the fields: `penguin-down` (body, down, flippers, scarf, lids),
`penguin-leather` (satchel, strap, beak, feet, pole), `penguin-gloss` (eyes, buckle),
`lantern-frame` and `lantern-shade`, in four materials (the frame shares the leather's). Each mesh
is one indexed geometry with `position`, `normal` and `color`.

| `detail` | Vertices (about) | Down fibres | Build (M-series laptop) | One `seek` |
| -------- | ---------------- | ----------- | ----------------------- | ---------- |
| 0        | 60 000           | 5 000       | 0.15 s                  | 1 ms       |
| 1        | 170 000          | 12 000      | 0.25 s                  | 2 ms       |
| 2        | 370 000          | 30 000      | 0.45 s                  | 4.5 ms     |

The count depends on `detail` alone, but for the fibres a seed happens to drop on the eyes and
beak: under 2% either way. The tests hold it under 70 000, 190 000 and 400 000.

Geometries, materials and the lantern's 16-texel glow map belong to the returned group and are
freed by disposing it (`disposeObject3D`). Two penguins share nothing.

### Light

Materials are three.js's own physically based ones, so the scene's lights, sky and tone mapping
apply as to any shape: a sheen for down and wool, a satin for leather, horn and wood, a clear coat
for the eyes.

With `lantern` over 0 the paper is emissive, brightest by the flame and redder toward the caps,
and a warm `PointLight` named `lantern-light` hangs inside it, a child of the `lantern` group, so
it follows the shade when that sways. Its intensity is `0.5 × lantern × height²` candela with
inverse-square decay, cut off at `8 × height`: about as bright on the near cheek as a sun of
intensity 2, at any `height`. It casts no shadow. It is one more light for the scene's count.

## Motion

With `duration`, the effect is a loop that length, built from closed forms: the same pose at a
time whatever was sought before, and the end joins the start.

- **Breath**: the chest swells about 1.5% and everything above it rises 0.4% of `height`, once
  every 3.4 s or so (a whole number of breaths to a loop).
- **Look**: from 18% to 86% of the loop the head turns about 20° toward the lantern and tips up to
  it, eased in through the neck, so the one skin bends and the scarf twists with it.
- **Blink**: once every 3 s or so, at times drawn from `seed`: lids down in 0.07 s, up in 0.13 s.
- **Sway**: the lantern swings a few degrees from the pole's tip, at the rate of a pendulum of its
  length under gravity (so slower for a taller penguin), a whole number of swings to a loop.

The body's vertices are moved on the CPU at each `seek`; the lantern is a group that turns.
Without `duration` no copies are kept and nothing is updated.

## `shortFur`: fibres for other shapes

```ts
const moss = shortFur(rock.geometry, {
  count: 20000, // fibres asked for, 1 to 200 000
  length: 0.03, // in the geometry's units
  seed: 4,
  droop: 0.5,
  color: 0x5d7f3a, // used when the geometry has no `color` attribute
});
scene.add(new THREE.Mesh(moss, rock.material));
```

It roots fibres on the triangles of any `BufferGeometry` (plain attributes, indexed or not),
evenly by area and the same for a seed, standing along the normals and taking the vertex colours,
darker at the root and lighter at the tip. A fibre is a three-sided spike, closed and lit as the
surface under it, so the material that draws the surface draws the fibres too, front faces only,
with `vertexColors` on. The result has `position`, `normal`, `color` and an index, in the source's
space, and is the caller's to dispose.

| Option      | Default         | Meaning                                                             |
| ----------- | --------------- | ------------------------------------------------------------------- |
| `count`     | required        | Fibres asked for. The result has `count × 7` vertices at most.      |
| `length`    | required        | A fibre's length; each varies ±30%.                                 |
| `width`     | `length × 0.15` | Its width at the root.                                              |
| `seed`      | `1`             | An integer.                                                         |
| `droop`     | `0.25`          | 0 to 1: how far fibres lean down (−Y).                              |
| `spread`    | `0.35`          | 0 to 1: how far they lean at random.                                |
| `segments`  | `2`             | `2` bends a fibre once (7 vertices); `1` is a straight spike (4).   |
| `variation` | `0.12`          | 0 to 1: brightness varied fibre to fibre.                           |
| `color`     | white           | The colour where the source has no `color` attribute.               |
| `scale`     | none            | `(position, normal) => number`: a root's length factor; 0 omits it. |

`scale` only thins: the fibres it keeps are where they would be without it.
