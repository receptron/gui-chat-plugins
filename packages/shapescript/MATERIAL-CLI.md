# Material studies in the Mulmo3D CLI

Work locally with a flat swatch photographed under even light. The material commands run in Node without a browser or a network connection.

```sh
mulmo3d material fit stripes.png --name Canvas -o Canvas.shape
mulmo3d check Canvas.shape
mulmo3d material bake Canvas.shape --size 512 -o maps
mulmo3d material compare stripes.png maps/albedo.png
```

Use a square 512 × 512 PNG for this example. The image commands read non-interlaced 8-bit RGB/RGBA PNGs up to 16 megapixels and 64 MiB. They interpret RGB as sRGB, ignoring alpha and embedded profiles.

## Fit and compare

`fit` writes a reusable `export define` shader plus a thin sample plate. It averages linear RGB onto a 64 × 64 grid and retains the five strongest nonconstant Fourier modes. The model is periodic in local XY. It works best for broad stripes, regular woven patterns and gradients. Irregular details like individual leaves, hard boundaries and grain finer than the grid can disappear. Lighting baked into a photograph will be reproduced as colour. The four shader parameters scale repetition, colour contrast, optional brightness-derived height in scene units and roughness. Height defaults to zero and roughness to 0.6. These are artistic controls. A colour photo alone does not establish physical height or roughness.

`compare` requires equal image dimensions. Its JSON reports pixel-aligned RGB root mean square error (0 means identical RGB), both mean RGB colours and directional contrast at pixel offsets 1, 4, 16 and 64 where available. Contrast is the RMS difference of sRGB luma between pixels separated by that offset. Similar contrast with different pixel positions may still yield high RGB error. Compare like outputs in the same lighting.

For shifted or regenerated tiles, also read these three distances. Each ranges from 0 (match on that measure) to 1.

- `meanRgbDistance` measures the Euclidean difference between the two mean sRGB colours, normalized by the black-to-white distance.
- `spectralDistance` compares how luminance variance is distributed across detail sizes. For example, doubling the stripe frequency moves energy to smaller scales.
- `directionalDistance` compares detail along the X and Y axes, checkerboard detail and both diagonal projections. Turning vertical stripes sideways changes this score even if the frequency stays constant.

Both texture scores use Hellinger distance on normalized energy distributions. Flat versus flat gives zero and flat versus textured gives one. Normalization removes contrast strength, so check `contrast` too. Shifting a periodic image with wraparound preserves the scores up to rounding. Different textures can share these summaries. Use matched pixel scales, and remember that opposite edges are treated as neighbours even on non-tiling photographs.

Each image's `spectrum.bands` lists the power of undecimated Haar details on sRGB luma. At each `span` in pixels (2, 4, … up to 1024), `x`, `y` and `xy` hold mean squared detail. The signed `tilt` is twice the mean product of horizontal and vertical detail. `residual` holds the remaining low-frequency variance. No second image read or browser is needed.

## Tune an existing shader

```sh
mulmo3d material fit stripes.png --template Canvas.shape --range x:0.5:2,y:0:2 -o Adjusted.shape
```

Supply a local shader with four literal numbers on its own `params` line. Use `--name` if the file has multiple shaders. Each comma-separated range names a component and finite lower and upper limits containing its current default. Omitted components stay fixed. The output preserves the rest of the source, including comments. Fit measures sRGB colour at time zero on a unit XY plane. Match the reference framing to this plane.

Three coarse-to-fine coordinate sweeps sample nine values per selected component at each pass. This deterministic search uses at most 108 candidate evaluations on a grid up to 24 × 24. The JSON report gives `before` and `after` RGB RMSE on a denser grid up to 64 × 64 and the resulting `params`. If this score does not improve, the output is an unchanged copy of the template. Only parameters that affect colour can be identified here. Check the baked full-size maps as well, especially for fine repeating patterns that can alias on a small grid.

### Fit several exposures and check a held-out swatch

```sh
mulmo3d material fit normal.png --template Canvas.shape --range x:1:5 \
  --reference shade.png --reference bright.png --validate unseen.png -o Adjusted.shape
```

Use the same framing, resolution and pattern registration throughout. Up to five additional `--reference` images and one `--validate` image are allowed. RGB images must be distinct. The first PNG anchors the absolute exposure. For each additional image, the CLI estimates a single least-squares gain in linear RGB between 0.25 and 4. This handles uniform brightness changes. White balance shifts, side lighting, shadows, clipping and glossy highlights can confound this estimate.

With either flag, `before` and `after` report the equally weighted mean training score. Lower is better. Each score adds `12.75 × (spectralDistance + directionalDistance)` to the exposure-adjusted RGB RMSE, allowing up to 10% of the full RGB error range for pattern differences. The report shows the components and gain for each image. Only training scores can select or reject a parameter update. The separate `validation` object scores the original and returned shader on the held-out image using its own exposure gain. If validation gets worse, inspect the images before adopting the result. For a baseline, rerun with the same validation image and omit the extra training images.

## Bake

Select one local GLSL shader by `--name` if the file contains several. Bake evaluates the definition's defaults on a square XY plane centered on the origin at z=0, normal +Z, y up. Set its side in scene units with `--span` (default 1), its pixel side with `--size` (2–1024, default 256), and the time in seconds with `--time` (default 0). This is a CPU swatch of the shader itself. Scene geometry, per-object overrides, lighting, emission, overlays, vertex motion and runtime effects are outside this bake. Expand any imports first.

The output directory contains the following files.

- `albedo.png` holds sRGB colour and alpha from coverage and opacity.
- `normal.png` holds OpenGL tangent-space normals derived from height by finite differences.
- `packed.png` packs normalized height, roughness and metallicity into linear RGB, respectively.
- `height.png` holds normalized height at 16-bit precision. To restore signed height, use `min + normalized * (max - min)` from `manifest.json`.
- `manifest.json` records sampling settings, height range, cache key and each map's SHA-256 digest.

Repeat the same command to verify and reuse the maps without recomputing the shader. A different source, name, time, span, size or bake format needs a new output directory. Existing outputs are never overwritten.

## Calibrate a light from registered references

```sh
mulmo3d material lighting normal.png albedo.png left.png right.png
```

Use 1–6 lit photographs or linear renders encoded in sRGB, with the same orthographic view, crop and dimensions as the two maps. Supply a known albedo in sRGB and a raw tangent-space RGB normal map (0–255 encodes −1 to +1, green up, blue towards the camera). The maps can come from a previous bake. Capture the same surface under one white directional light per photograph with no tone mapping. Flat normals cannot constrain a direction. Clipped highlights, deep shadows, changing materials and strong interreflection can bias the estimate.

The local solver samples a grid up to 32 × 32, skips saturated RGB values, invalid normals and dark albedo, and requires at least 32 valid samples with normals spanning three dimensions. It searches the front hemisphere for the unit vector towards each light and fits nonnegative ambient, Lambert diffuse and Blinn–Phong specular gains in linear luminance. These gains include exposure. A shared exponent from 4 through 256 in powers of two describes the highlight width. Higher values mean narrower highlights. This exponent is specific to the calibration model and does not directly specify PBR roughness.

The JSON compares `rmse` with `diffuseOnlyRmse` in linear luminance. An improvement in mean squared error must exceed both 2% and 0.000001 to retain the highlight. Otherwise `exponent` is null and the diffuse-only solution is returned. Negligible directional contributions yield a null direction. Inspect the residual before using a result. The command writes no files.

### Check capture quality

Review each light's `capture` before relying on its direction. Counts describe the sampled grid. Each rejected point contributes to its first applicable count in order — `clipped` (any channel at 255), `darkAlbedo` (linear luminance below 0.001), then `invalidNormals`. These counts plus `samples` equal `gridSamples`. The `nearBlack` count includes usable points where all channels are at most 5. Warnings suggest checking exposure at 5% clipped grid points or 10% near-black usable points.

`ambientOnlyRmse` measures how well a single gain on the known albedo explains the photograph. The CLI flags a weak directional signal if adding the light fails to reduce mean squared error by more than both 2% and 0.000001. Otherwise it flags a large residual if the fitted RMSE exceeds half the ambient-only RMSE. These warnings leave the fit unchanged. Their thresholds are heuristics tested on synthetic images.

For a camera check, lock exposure and white balance, measure the light position relative to the centre of the swatch and record the corresponding unit vector in the normal map's coordinate system. Repeat each shot at lower exposure. Compare the recovered directions against the recorded vector and each other. A large change in direction as clipping decreases warrants another capture even when the residual is small.

### Probe intermediate values

Run `mulmo3d material probe shader.shape samples.json [--name ShaderName]` with 1–256 local samples (64 KiB total).

```json
[
  { "p": [0, 0, 0] },
  {
    "p": [0.25, 0, 0],
    "n": [0, 1, 0],
    "time": 2,
    "params": [1, 0, 0, 0],
    "layer": 0.5
  }
]
```

Each scaled local position uses the shader's base colour, default controls, +Z normal and zero time and layer unless overridden. Normals are normalized. The CPU evaluator reports the validated shader with numbered locals, each intermediate vector and the raw return before clamping. Non-finite components appear as null and their vectors are listed under nonFinite. The output field shows the sanitized material values. This tests standalone shader arithmetic only. GPU precision, filtering, derivatives, lighting and tone mapping can differ.
