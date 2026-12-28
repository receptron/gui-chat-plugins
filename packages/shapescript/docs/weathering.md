# Weathering from nearby objects

Place `weathering` on the receiving shape alongside its material. Give each source mesh or group a unique name. Forward references work. See [the three iron brackets](../demos/afterlight/Weathering.shape) for runoff on a textured wall.

```shapescript
cube {
 size 4 3 .2
 color .68 .62 .57
 weathering {
  source "sill"
  color .14 .18 .16
  length 1.6
  reach .18
  strength .7
  roughness .23
  seed 71
 }
}
cube {
 name "sill"
 position 0 1 .2
 size 1.6 .12 .32
}
```

The lowest point of each source's world bounding box starts a stain running down the negative Y axis. The footprint follows the box in XZ and fades over `reach`. Up to eight `source` lines can share a block. Overlaps keep the strongest contribution. Equal settings and seed keep streaks aligned across separate wall sections, even if their UVs differ.

| Field     | Default       | Meaning                                                  |
| --------- | ------------- | -------------------------------------------------------- |
| color     | .31 .067 .016 | Linear RGB stain tint, each channel in 0–1               |
| length    | 1             | Maximum downward distance, positive scene units          |
| reach     | .1            | Horizontal falloff and grain scale, positive scene units |
| strength  | .85           | Maximum blend into base color and roughness, 0–1         |
| roughness | .88           | Roughness of the stain, 0–1                              |
| seed      | 0             | Unsigned 32-bit integer                                  |

Use low roughness for rain marks and high roughness for oxides. The material retains its other properties and its shape. Bounds are captured once when building the scene. Use static sources and receivers. A group spanning wide gaps can stain the gaps too, so name separate brackets individually. This approximation ignores intervening objects and fluid flow. Only the WebGL color pass evaluates streaks, with no extra render target or timeline state. Geometry exports do not bake these marks.
