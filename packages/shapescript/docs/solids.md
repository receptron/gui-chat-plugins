# Four cut surfaces

Each study opens two pre-cut pieces over six seconds. To reuse one shader, copy its complete `export define` block. The following demos use no image assets.

- [Walnut](../demos/solids/Walnut.shape) follows a wandering heart along X. Tune ring frequency and dark heartwood extent.
- [Gneiss](../demos/solids/Gneiss.shape) folds light veins through dark bands. Mica flecks change roughness.
- [Loam](../demos/solids/Loam.shape) darkens the top horizon over sediment bands. Its top plane sits at Y = 0.62.
- [Conglomerate](../demos/solids/Conglomerate.shape) samples two scales of gravel embedded in a binder. Each cut reveals a different cross section through the stones.

```sh
mulmo3d render demos/solids/Walnut.shape --times 0,1,2 --width 896 --height 560 -o cuts
```

The two 1.1-unit pieces touch at X = 0. On the left piece the exposed face samples local X = 0.55 and adds the original offset −0.55. On the right it samples −0.55 and adds 0.55. Both read the same point in the original block. Keep the seed and offsets fixed when changing the display gap. The opposite normals produce different lighting even though the material channels agree. These examples use shading relief and rectangular cut geometry. They do not fracture solids or simulate loose grains.

## Weathering across a seam

[HarborSteel](../demos/solids/HarborSteel.shape) uses the same stock coordinate system across two neighbouring enamelled panels. Render at 0, 2, 4, 6 and 8 seconds to compare fresh paint, scratches, rainfall, oxidation and drying. Worn areas expose shiny steel. Rain lowers roughness and darkens colour without changing groove depth. Oxidation follows the stripped areas, reduces metallicity, deepens relief and raises dry roughness.

The four parameters control damage, wetness and oxidation (each 0–1), then relief depth (try 0.006). Use the same seed for both panels. The plate edges and diagonal stripe assume a 3.12 × 1.72 plate facing +Z. The shader uses a fixed exposure schedule for the corrosion stage. It models appearance only and stores no water or corrosion history. Scrubbing to a time reproduces the same channels.
