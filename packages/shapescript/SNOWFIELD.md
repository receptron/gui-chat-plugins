# Snow: `snowfield` and `snowCap`

Deep snow ground and the snow lying on roofs (`src/shapescript/snowfield.ts`). No textures or
other assets. Lengths are metres, angles radians.

```shapescript
snowfield {
 size 24 24
 depth .6
 path 1.6
 wind .8 .5
}
```

Every field is optional. From code:

```ts
snowfield(fields: SceneField[], read: (name, value, most) => number[])
  // → { object: THREE.Group, effect: undefined }
snowHeight(x: number, z: number, spec?: Partial<SnowSpec>): number
snowCap(width, length, slope, depth, seed, material?): THREE.Mesh
snowMaterial(): THREE.MeshPhysicalMaterial
SNOWFIELD_MAX_VERTICES // 120000
```

## `snowfield { … }`

| Field      | Numbers | Default   | Range                  | Meaning                                                                                     |
| ---------- | ------- | --------- | ---------------------- | ------------------------------------------------------------------------------------------- |
| `position` | X Y Z   | `0 0 0`   | ±10000                 | Where the field's centre goes.                                                              |
| `size`     | X Z     | `24 24`   | 2 … 400 each           | Extent in metres.                                                                           |
| `seed`     | n       | `37`      | integer                | Same seed, same snow.                                                                       |
| `depth`    | m       | `0.6`     | 0.05 … 3               | How deep the snow lies. Drifts (≈ ±0.25 × depth), banks (0.4 × depth) and prints follow it. |
| `path`     | m       | `1.6`     | 0, or 0.4 … size X / 2 | Width of the trodden path along Z. `0` is none.                                             |
| `tracks`   | 0 / 1   | `1`       | 0 or 1                 | A walker's footprints along Z, left and right, 0.72 m a stride.                             |
| `wind`     | X Z     | `0.8 0.5` | length ≤ 3             | Where the wind blows to; its length is its strength (0 calm, 1 steady).                     |
| `detail`   | ×       | `1`       | 0.25 … 2               | Mesh density. 1 is a 2.5 cm grid under the prints.                                          |

An unknown or repeated field, a wrong count of numbers, a non-finite number or one out of range
throws `Error("snowfield …")`.

**Where the ground is.** The path's floor is at Y ≈ 0 (within a few cm) all along it, and exactly
the middle of the field is on it: stand a cabin at the block's `position`. Its banks rise 0.4 ×
depth, with a heaped shoulder, and the path wanders a little (≤ 0.9 m) either side of X = 0. With
`path 0` the open snow passes through Y = 0 at the centre. Prints are 5.5 cm deep on the path and
up to 20 cm (0.38 × depth) in open snow, each with a raised lip; they stop 0.4 m short of the ends.

**The wind** lays ripples (0.36 m apart, ~2 cm high, in patches) across its direction and steepens
the drifts' lee sides. `wind 0 0` leaves the drifts and no ripples.

**`snowHeight`** is the surface itself, in the field's own X and Z (before `position`), and pure.
The group carries its spec as `object.userData.snow`:

```ts
const y =
  object.position.y +
  snowHeight(
    x - object.position.x,
    z - object.position.z,
    object.userData.snow,
  );
```

Keep passing the same spec object: its compiled sampler is cached against it.

**Budget.** One mesh, one draw call. The grid is 2.5 cm (÷ `detail`) under the tracks and doubles
in four bands away from the path, to 40 cm; columns of different spacing are zipped, so there are no
gaps. Defaults make 62 465 vertices / 124 440 triangles (45 653 without tracks) in ~0.1–0.2 s. If
a size or `detail` would pass `SNOWFIELD_MAX_VERTICES`, the grid is coarsened (×1.12 a step) until it
fits; a coarse cell leaves out what it cannot resolve (ripples above 12 cm, prints above 7.5 cm)
instead of aliasing it, so far columns can sit up to ~2 cm off `snowHeight`. Normals are the
sampler's own, not the triangles'.

## `snowCap(width, length, slope, depth, seed, material?)`

Snow on a rectangle `width` (local X) by `length` (local Z) at local Y = 0, centred, +Y out of the
plane. The caller tilts the mesh: `slope` is that rotation about Z (positive rises with X,
|slope| < π/2) and here only shapes the snow:

- thickness is `depth × clamp(1.15 cos² slope, 0.12, 1)`, thicker towards the lower eave, thinner
  towards the edges, uneven with the seed (which also picks a wind for the cap);
- every edge is rounded over and under, back to the plane's own edge; the overhang is ≈ 0.35 ×
  thickness on a flat plane and grows to ≈ 1.35 × at the lower eave of a steep one (none at its
  upper edge), never more than 0.3 × the shorter side;
- what hangs past the plane sags the way down is, so the lower eave droops below the plane.

At most (48 + 19) × (96 + 19) = 7 705 vertices; the bottom is open, where the roof is. Throws
`Error("snowCap values out of range")` for a non-finite argument, a size ≤ 0 or > 1000, a depth
≤ 0 or > 10, or a seed that is not an integer.

```ts
const cap = snowCap(1.9, 3.6, 0.7, 0.35, 4);
cap.rotation.z = 0.7; // the same slope
```

## Sharing and disposal

Nothing is kept between calls. Every `snowfield` and `snowCap` builds a geometry of its own, and a
material of its own (`MeshPhysicalMaterial`, vertex colours) unless a cap is given one, so a scene
may change, bake transforms into and dispose what it was given without touching another scene. To
draw a scene's caps together, make one material and pass it to each:

```ts
const snow = snowMaterial();
const cap = snowCap(1.9, 3.6, 0.7, 0.35, 4, snow);
```

Separate materials still compile to one shader program: they share its source. Dispose the
geometries and materials with the scene.

## The look

Lit by the scene's own lights, shadows and environment. Vertex colours shade hollows, the trodden
path, prints and a cap's underside blue, and lift crests. In the shader: grains fixed in object
space and kept wider than a pixel (so they do not crawl as the camera moves) roughen the surface
and glint where one faces a light's mirror direction; light bleeds blue past the terminator and at
rims seen against the light; sheen brightens grazing edges. Shader hooks are three r187's
`RE_Direct` and `normal_fragment_maps`.
