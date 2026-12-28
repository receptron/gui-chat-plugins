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

## Named shader parameters in 8.64.0

[Scales](../demos/solids/Scales.shape) declares four defaults in GLSL xyzw order. Density controls the number of rows, relief is a local height, shine changes roughness and metallicity, and phase offsets horizontal placement in cells. Each name and value occupies one line inside the params block. Use unique ASCII identifiers and constant arithmetic for defaults. The example below follows the Scales declaration.

```shapescript
export define FineScales shader {
 material Scales
 params {
  density 24
  relief .0005
 }
}
sphere {
 material FineScales
 params { shine .85 }
}
```

The shader still receives one vec4. A named override replaces only the listed values. Shapes can use numeric expressions in these overrides. A published named variant includes all four resolved defaults and retains the names for later imports. A positional override replaces all four values. A variant declared with positional values has no names of its own. Named overrides need a direct material reference to a shader with named defaults.

For distant fine patterns, try local colour supersampling.

```sh
mulmo3d render demos/solids/Scales.shape --width 960 --height 540 --supersample 2 -o scales.png
```

This draws 1920 × 1080 and uses browser canvas filtering to write 960 × 540. It costs four times the internal pixels. Screen-space effects and foliage selection use the larger viewport. The option also works with `--times`, with a 16 MiPixel internal limit. Diagnostic passes, movies and interactive Views keep their existing sampling.
