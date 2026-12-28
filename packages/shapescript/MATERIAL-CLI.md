# Material studies in the Mulmo3D CLI

Work locally with a flat swatch photographed under even light. The three commands run in Node without a browser or a network connection.

```sh
mulmo3d material fit stripes.png --name Canvas -o Canvas.shape
mulmo3d check Canvas.shape
mulmo3d material bake Canvas.shape --size 512 -o maps
mulmo3d material compare stripes.png maps/albedo.png
```

Use a square 512 × 512 PNG for this example. Both image commands read non-interlaced 8-bit RGB/RGBA PNGs up to 16 megapixels and 64 MiB. They interpret RGB as sRGB, ignoring alpha and embedded profiles.

## Fit and compare

`fit` writes a reusable `export define` shader plus a thin sample plate. It averages linear RGB onto a 64 × 64 grid and retains the five strongest nonconstant Fourier modes. The model is periodic in local XY. It works best for broad stripes, regular woven patterns and gradients. Irregular details like individual leaves, hard boundaries and grain finer than the grid can disappear. Lighting baked into a photograph will be reproduced as colour. The four shader parameters scale repetition, colour contrast, optional brightness-derived height in scene units and roughness. Height defaults to zero and roughness to 0.6. These are artistic controls. A colour photo alone does not establish physical height or roughness.

`compare` requires equal image dimensions. Its JSON reports pixel-aligned RGB root mean square error (0 means identical RGB), both mean RGB colours and directional contrast at pixel offsets 1, 4, 16 and 64 where available. Contrast is the RMS difference of sRGB luma between pixels separated by that offset. Similar contrast with different pixel positions may still yield high RGB error. Compare like outputs in the same lighting.

## Tune an existing shader

```sh
mulmo3d material fit stripes.png --template Canvas.shape --range x:0.5:2,y:0:2 -o Adjusted.shape
```

Supply a local shader with four literal numbers on its own `params` line. Use `--name` if the file has multiple shaders. Each comma-separated range names a component and finite lower and upper limits containing its current default. Omitted components stay fixed. The output preserves the rest of the source, including comments. Fit measures sRGB colour at time zero on a unit XY plane. Match the reference framing to this plane.

Three coarse-to-fine coordinate sweeps sample nine values per selected component at each pass. This deterministic search uses at most 108 candidate evaluations on a grid up to 24 × 24. The JSON report gives `before` and `after` RGB RMSE on a denser grid up to 64 × 64 and the resulting `params`. If this score does not improve, the output is an unchanged copy of the template. Only parameters that affect colour can be identified here. Check the baked full-size maps as well, especially for fine repeating patterns that can alias on a small grid.

## Bake

Select one local GLSL shader by `--name` if the file contains several. Bake evaluates the definition's defaults on a square XY plane centered on the origin at z=0, normal +Z, y up. Set its side in scene units with `--span` (default 1), its pixel side with `--size` (2–1024, default 256), and the time in seconds with `--time` (default 0). This is a CPU swatch of the shader itself. Scene geometry, per-object overrides, lighting, emission, overlays, vertex motion and runtime effects are outside this bake. Expand any imports first.

The output directory contains the following files.

- `albedo.png` holds sRGB colour and alpha from coverage and opacity.
- `normal.png` holds OpenGL tangent-space normals derived from height by finite differences.
- `packed.png` packs normalized height, roughness and metallicity into linear RGB, respectively.
- `height.png` holds normalized height at 16-bit precision. To restore signed height, use `min + normalized * (max - min)` from `manifest.json`.
- `manifest.json` records sampling settings, height range, cache key and each map's SHA-256 digest.

Repeat the same command to verify and reuse the maps without recomputing the shader. A different source, name, time, span, size or bake format needs a new output directory. Existing outputs are never overwritten.
