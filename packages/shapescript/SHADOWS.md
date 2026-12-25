# Shadows and falloff

A root-level `light` casts shadows with `shadow true`. A directional light can also say what its
shadow map covers, and a point light or a spotlight can fade with distance. Both are optional: a
script that uses neither is drawn as it was.

[`examples/lighting/shadows.shape`](examples/lighting/shadows.shape) uses both.

## `shadow`

```shapescript
light {
  orientation 0 0.3 0.2
  shadow {
    center 0 0 0
    radius 4
    size 2048
  }
}
```

| Form                 | What                                                                 |
| -------------------- | -------------------------------------------------------------------- |
| none, `shadow false` | No shadow (the default)                                              |
| `shadow true`        | A shadow map fitted to the whole model, over its whole motion        |
| `shadow { … }`       | The same, with any of the fields below. `shadow {}` is `shadow true` |

The block's fields go one a line or all on one line
(`shadow { center 0 0 0 radius 4 size 2048 }`), each once, in any order. Where a light has more
than one `shadow`, the last one written decides.

| Field    | Default            | Bounds                      | What                                             |
| -------- | ------------------ | --------------------------- | ------------------------------------------------ |
| `center` | the model's middle | each axis within 1 000 000  | The middle of what the map covers (`centre` too) |
| `radius` | the model's reach  | 0.001 to 1 000 000          | How far from the middle the map reaches          |
| `size`   | 1024 (point: 512)  | 256 to 4096, a power of two | The side of the map, in texels                   |

`center` and `radius` are a directional light's. The map is a square of side `2 × radius`, seen
along the light and centred on `center`. A model much larger than the part that matters (a ground,
a distant backdrop) gets sharp shadows there, in place of a map spread over all of it. What is
outside the square is lit and neither casts nor takes this light's shadow.

Along the light, the clipping range is not the frame's alone: it runs from the nearest to the
farthest of the model's bounds and the frame, so whatever stands between the light and the frame
casts into it. For a model that moves, those bounds are its whole motion's. A light with `key`
lines keeps its frame as it turns.

What is reported, and never stops the script:

- A `size` that is not a power of two from 256 to 4096 is brought to the nearest one, with a
  warning. A viewer makes no map larger than the graphics card's largest texture.
- A `center` or a `radius` on a point light or a spotlight is named in a warning and not used; its
  `size` is.
- A value out of bounds, a field the block does not take or one written twice skips the light, with
  a warning that says why, as any light with a value it cannot use.
- As before: an ambient light and an `area` light cast no shadow, and a `shadow` that is none of
  these forms (`shadow 0.5`) is not used.

## `falloff`

```shapescript
light {
  position 2.6 1.1 1.4
  color 1 0.55 0.25 0.5
  falloff 2 7
}
```

`falloff exponent [range]`, for a point light or a spotlight. Without it a light is the same at any
distance, as it always was.

- `exponent`, 0 to 4: the light is as bright as written 1 unit away and is divided by
  distance to that power. 2 is the inverse square, 1 is gentler, 0 does not fade.
- `range`, above 0 and up to 1 000 000, optional: the distance at which the light has faded
  smoothly to nothing. `falloff 0 5` is an even light that ends 5 units away.

Distances are the script's units, so a lamp in a scene modelled in millimetres needs a much higher
`color` alpha or `intensity` than one modelled in metres. On any other kind of light `falloff` is
named in a warning and not used.

Nearer than 1 unit the light is brighter than written: 4 times at a half with `falloff 2`, and far
more against the lamp, where a pale surface is drawn white. So write the lamp low, keep it a unit
or so from what it lights, and give it nothing close by that faces it: in the example the lantern
is 0.5, hangs 1.1 above the paving, and its glass and the cup under it face away from it. The
glass is bright by its `glow`, not by the light inside it.

The same holds for the lights that reach everything: a light of 1 shows a surface facing it in
the surface's own colour, so the example's sun (0.7, warm) and fill (0.45, blue) stay under 1
together in every channel.

## Limits

- `center`, `radius`, `size` and `falloff` are the block's own lines: a `key` cannot change them.
- A frame covers one square: there are no cascades, and nothing outside it is shadowed by that
  light.
- The frame is the script's; under Studio Lighting the script's lights are off and the studio's
  own shadow is fitted as it was.
- An exported model (STL, GLB) carries no lights, as before.
