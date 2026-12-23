# `cottage`

An alpine chalet to stand beside: planked walls, a pitched roof under snow, lamplit rooms behind
real window reveals. `src/shapescript/cottage.ts`, `test/test_cottage.ts`.

```ts
cottage(fields: SceneField[], read: Read, makeCap?: CottageCap): { object: THREE.Group; effect: undefined }
```

Called as `vegetation` is from `nature.ts`: `cottage(fields, read)`. It imports only `three`,
`scatterRandom` and the types. The syntax, and where `nature` routes to it, are not in this file.

## Fields

All numeric, each given at most once; anything else is refused by name. Lengths are metres.

| field      | numbers | range         | default | meaning                                                         |
| ---------- | ------- | ------------- | ------- | --------------------------------------------------------------- |
| `position` | 3       | ±10000        | `0 0 0` | the bottom centre: the ground under the middle of the house     |
| `width`    | 1       | 2 to 20       | 5       | wall to wall along X, the gable walls                           |
| `depth`    | 1       | 2 to 20       | 4       | wall to wall along Z, the ridge's direction                     |
| `height`   | 1       | 2.4 to 12     | 3       | of the walls, footing to eave, for all floors together          |
| `pitch`    | 1       | 15 to 60      | 38      | of the roof, in degrees                                         |
| `floors`   | 1       | 1 to 3, whole | 1       | storeys of windows; `height` must give each at least 2.4        |
| `seed`     | 1       | ±10000, whole | 37      | which house: the same seed is the same house, vertex for vertex |
| `snow`     | 1       | 0 to 1        | 0.25    | its depth on the roof; 0 is a bare slate roof and no frost      |
| `lit`      | 1       | 0 to 1        | 0.8     | the share of windows with a lamp on, and how bright they burn   |
| `yaw`      | 1       | ±10000        | 0       | in half turns about Y: 0.5 turns the front from +Z to +X        |
| `detail`   | 1       | 0, 1 or 2     | 1       | level of detail, below                                          |

The walls stand on a 0.4 stone footing, so the eave is at `0.4 + height`. The ridge runs along Z;
the gables face ±Z, and the door, its porch and lantern are on the +Z gable. The eaves overhang
0.5 and the verges 0.45.

Errors: `cottage unknown field x`, `cottage duplicate x`, `cottage x needs a number from a to b`
(a wrong count, a NaN or an infinity too), `cottage floors, seed and detail need whole numbers`,
`cottage height needs 2.4 for each floor`.

## What is built

Size changes what there is, not its scale: a wall has a bay for every 1.4 m or so (six at most),
each with a window of its own proportion; storeys add a floor beam with joist ends and a row of
windows; a gable tall enough takes an attic window; rafters, purlins, planks and stones keep
their real sizes and grow in number. The seed chooses the door's bay, which side-wall bays are
blind, the shutters' paint, each lamp's place, colour and strength, the curtains, the chimney's
side, and every board's tone.

- **Walls**: horizontal planks, each a board with rounded arrises, cut at the openings and butted
  end to end; upright boards in the gables, each cut to the rake; dark sill, floor and head
  beams; corner posts; a coursed stone footing.
- **Windows**: a hole through the planking with a 0.26 deep liner, a casing with a head and drip
  cap, a projecting sill and apron, a sash 0.17 back with a meeting stile and glazing bars, and
  shutters (detail 1 and up). Behind each is a small room.
- **Door**: framed, with stiles, rails, a boarded lower panel, a four-light window, strap hinges
  and a latch, on a stone threshold.
- **Porch**: a boarded deck on stone, two steps, posts with knee braces, a rail with slats, and a
  lean-to roof built as the main one is.
- **Roof**: a deck on rafters whose tails show under the eaves, barge boards, a fascia, purlins
  through the gables, and slates in lapped courses when there is no snow to hide them.
- **Chimney**: bonded stone courses beside the ridge, a corbelled crown, a cap slab on four piers.
- **Snow** (`snow > 0`): a slab on each roof face that thins to nothing at the gables and rolls
  over the eave, icicles hanging plumb from it, pillows on the sills, drip caps and chimney,
  banks against the three walls without the door, and frost on whatever wood or stone faces the
  sky.

## Light

The cottage adds no light to the scene. Wood, stone and snow are `MeshStandardMaterial` with
vertex colours, lit by whatever the scene has.

- **Rooms** are unlit (`MeshBasicMaterial`): they glow the same at noon, at night, or with no
  lights at all. Each is five walls shaded by distance from its own lamp, so the light shifts
  behind the mullions as the camera passes; lamps reach about 2.5 in linear colour, enough for a
  bloom pass. A window without a lamp is a dim blue room, not a black hole.
- **Spill** is one additive mesh (`depthWrite` off, never a shadow caster): a glow on each lit
  window's reveals, a pool on the ground or the snow bank below it that fades to nothing within
  six metres, and the lantern's halo on the wall and the porch boards. The pools lie 0.03 above
  the cottage's own ground plane (`position`'s Y): on uneven terrain put the cottage where the
  ground is level, or set `lit 0` to leave them out.

## Cost

| mesh            | material                   | default vertices |
| --------------- | -------------------------- | ---------------- |
| `cottage-wood`  | standard, roughness 0.82   | 13k              |
| `cottage-stone` | standard, roughness 0.95   | 3k (more, bare)  |
| `cottage-snow`  | standard, roughness 0.9    | 2.5k             |
| `cottage-glow`  | basic, two-sided           | 1.5k             |
| `cottage-spill` | basic, additive, two-sided | 0.8k             |

Five draw calls at most; the snow mesh is absent at `snow 0`, the spill at `lit 0`. Each mesh owns
one geometry and one material, both found and freed by `disposeObject3D`.

- `detail 0`: about 14k vertices. Wider planks and boards, no shutters, railings, joist ends or
  icicles, one slab per slate course, a coarser snow slab.
- `detail 1`: about 21k.
- `detail 2`: about 22k under snow, 37k bare: single slates, baluster railings.

The largest house there can be (20 × 20 × 12, three floors, 60°, detail 2) stays under 150k, and
builds in about 25 ms. The tests hold these ceilings.

## A snow cap from elsewhere

```ts
type CottageCap = (
  width: number,
  length: number,
  slope: number,
  depth: number,
  seed: number,
) => THREE.Mesh;
```

Given `makeCap` and `snow > 0`, the cottage calls it once for each roof face in place of its own
slab, and adds the two meshes to its group (so they are disposed with it):

- the mesh is a slab in its own XZ plane, centred on its origin, Y up: `width` along X is the
  face from ridge to eave edge, `length` along Z is the roof along the ridge, verges included;
- the cottage sets `rotation.z = slope` and the position, so that the mesh's origin is the middle
  of the face, on top of the roof deck. Nothing else of the mesh is touched;
- `slope` is in radians and signed: positive rises with X. The +X face is called first with
  `-pitch` and `seed`: its eave is at local +X. The -X face is called with `+pitch` and
  `seed + 1`: its eave is at local -X. A cap that rounds its eave reads the sign;
- `depth` is the `snow` field.

The cottage still makes its own icicles, pillows, banks and the porch roof's snow.
