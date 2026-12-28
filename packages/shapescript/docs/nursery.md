# Nursery models

[IslandPalm](../demos/nursery/IslandPalm.shape) and [BerryBush](../demos/nursery/BerryBush.shape) are independent model exports with a single preview instance at the end of each file. They need no texture or external dependency. For a local composition copy both definitions and replace their preview calls with the following.

```shapescript
IslandPalm {
 position -1 0 0
 maturity .72
 variant 4
 sweep -.2
}
BerryBush {
 position 1 0 1
 maturity .9
 variant 11
 spread 1.25
 fruit #c03527
 foliage #739744
}
```

Both start at ground level. The `maturity` input is a continuous construction parameter clamped to 0–1. Rebuild after changing it. It controls trunk height, crown radius and frond droop on the palm, and size and branch proportions on the shrub. Zero still produces a young plant. An integer `variant` changes stem angles and leaf variations reproducibly. Use `foliage` for the leaf colour and `size` to scale the whole model.

- Palm `sweep` controls lateral offset as a fraction of trunk height, clamped to −0.5 through 0.5. Default mature height is about 7.85 units.
- Shrub `spread` scales horizontal reach between 0.2 and 2. `fruit` sets the berry colour. Default mature height is about 1.46 units.

These static examples use ordinary geometry. The palm defaults to 31 meshes and the shrub to 125. For distant stands, reuse a small set of variants as impostor prototypes. Neither sample publishes a part, bakes an atlas or animates growth automatically.

## Growth on the timeline

[GrowingPalm](../demos/nursery/GrowingPalm.shape) is a separate animated model with an eight-second preview. The trunk grows from its anchored base. The crown follows its tip, and fifteen fronds increase in length and unfold at staggered times. The animation uses 17 ordinary ShapeScript tracks with 48 intervals each. It can be scrubbed directly. The illustration uses fixed geometry and scripted growth curves.

Use the exported block alone with `GrowingPalm { seconds 5 }` to retime it. Duration is clamped to 1–20 seconds. The same `sweep`, `variant` and `foliage` options apply. The sample camera and ground are outside the export. This is a close-up model. The animation uses most of the scene key budget, so use static specimens for surrounding vegetation.
