# Winter nature: `snowpine` and `ridge`

Two builders in `src/shapescript/winterNature.ts` for a snowy alpine scene. Each takes the fields of
a block and the reader `nature` already passes on, and returns `{ object, effect: undefined }`:

```ts
import { snowpine, ridge } from "./winterNature";
snowpine(fields, read); // { object: THREE.Group, effect: undefined }
ridge(fields, read);
```

`read(name, value, most)` is `fieldNumbers`. Nothing else is imported from the engine but the
`SceneField` and `Expression` types, so wiring is one line each in `nature.ts` (and the two kinds in
the parser). Lengths are in the scene's units, written here as metres.

Both are static (no `effect`), use no textures and no external assets, and are lit by the scene's own
lights through `MeshStandardMaterial` with vertex colours. A block is at most two meshes, so two draw
calls, however many trees it holds. Geometries and materials belong to the returned group and are
freed by `disposeObject3D`.

## `snowpine`

Snow-laden firs: a leaning trunk, whorls of boughs that droop under their load with shorter boughs
between them, hanging twigs, and a triangle for every needle. Snow lies in domed clumps along the
tops of the boughs, on single twigs, on the leader and round the foot. Boughs are missing here and
there and differ in length, so the outline is broken and not a stack of cones.

| Field      | Numbers | Default | Range                   | Meaning                                                        |
| ---------- | ------- | ------- | ----------------------- | -------------------------------------------------------------- |
| `position` | 3       | `0 0 0` | each within ±10000      | Centre of the base (of the stand, with `count` over 1), metres |
| `height`   | 1       | `6`     | over 0, up to 200       | Height of the tallest tree, metres                             |
| `seed`     | 1       | `37`    | integer                 | Which trees: the same seed is the same geometry, bit for bit   |
| `snow`     | 1       | `0.7`   | 0 to 1                  | Load: 0 bare, 0.3 patches, 0.7 heavy, 1 buried and hanging low |
| `count`    | 1       | `1`     | integer, 1 to the limit | Trees in the stand                                             |
| `size`     | 2       | `8 8`   | each over 0             | X and Z of the rectangle a stand is scattered over, metres     |
| `detail`   | 1       | `1`     | 0, 1 or 2               | Viewing distance, below                                        |

One tree stands exactly at `position`, at `height`. With `count` over 1 the trees are spread over
`size` around `position`, kept apart, the first at `height` and the rest 62% to 100% of it. `snow 0`
draws no snow mesh at all. A tree is about two fifths of its height across.

| `detail` | For                         | Vertices a tree (typical, most) | Most `count` |
| -------- | --------------------------- | ------------------------------- | ------------ |
| 0        | Distant stands              | 5000, 10000                     | 120          |
| 1        | Middle distance             | 32000, 92000                    | 16           |
| 2        | Foreground, at arm's length | 125000, 370000                  | 4            |

The most is `SNOWPINE_LIMITS`, what the structure cannot exceed; the typical is what seeds give. The
host charges the actual count against the scene's vertex budget as for any natural effect. For a
forest, use several blocks: a few `detail 2` trees by the camera, `detail 1` behind them, `detail 0`
stands beyond.

Meshes: `needles` (bark, twigs and needles; double-sided, roughness 0.88) and `snow` (roughness
0.72).

## `ridge`

A connected alpine ridge along X: a crest that wanders and rises to peaks without falling to the
ground between them, spurs leaving it to both sides with hollows between, cliff bands and ledges
where the rock is craggy, and snow that lies where the rock is gentle enough, sooner in hollows than
on edges, rounding what it covers. The rock is lit by its facets, the snow smoothly.

| Field      | Numbers | Default | Range                                | Meaning                                                 |
| ---------- | ------- | ------- | ------------------------------------ | ------------------------------------------------------- |
| `position` | 3       | `0 0 0` | each within ±10000                   | Centre of the base, metres                              |
| `size`     | 2       | `80 30` | each over 0, one up to 40× the other | X (along the ridge) and Z (across it), metres           |
| `height`   | 1       | `22`    | over 0                               | Height of the highest peak above the base, metres       |
| `seed`     | 1       | `37`    | integer                              | Which ridge                                             |
| `snow`     | 1       | `0.7`   | 0 to 1                               | Cover: 0 bare rock, 1 all but the cliffs (to about 60°) |
| `detail`   | 1       | `1`     | 0, 1 or 2                            | Grid, below                                             |

The ridge fills `size` exactly, meets the ground (`y = 0` at `position`) on all four sides, and its
highest point is exactly `height`. It is a surface, open underneath. It is steepest, and reads best,
with `height` between half and all of the Z size.

| `detail` | For                               | Grid cells | Vertices (most) |
| -------- | --------------------------------- | ---------- | --------------- |
| 0        | A far skyline                     | 6000       | 13200           |
| 1        | The backdrop of a scene           | 20000      | 44000           |
| 2        | A mountain the camera comes up to | 52000      | 114400          |

The cells (`RIDGE_CELLS`) are shared between X and Z in proportion to `size`. The vertices are those
of the grid, plus the ones along the snow line that both meshes need.

Meshes: `rock` (flat-shaded, roughness 0.95) and `snow` (roughness 0.78); one of them is absent when
it would be empty.

## Refused

Both throw, naming the kind, for: an unknown field, a field given twice, the wrong number of numbers
for a field, a number that is not finite or beyond ±10000, a `seed` that is not an integer, a
`detail` other than 0, 1 or 2, `snow` outside 0 to 1, and a `height` or `size` that is not positive.
`snowpine` also refuses a `count` that is not an integer from 1 to its detail's limit and a `height`
over 200; `ridge` a `size` more than 40 times longer one way than the other.

## Example

What the syntax might read as once wired:

```
ridge { position 0 0 -70 size 160 50 height 42 seed 4 snow 0.75 detail 1 }
snowpine { position -14 0 -22 size 30 14 count 40 height 7 seed 2 detail 0 }
snowpine { position 5 0 -6 size 10 6 count 6 height 8 seed 9 snow 0.8 }
snowpine { position 2.5 0 1 height 9 seed 12 snow 0.85 detail 2 }
```
