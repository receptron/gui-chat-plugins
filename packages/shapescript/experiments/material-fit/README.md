# Experiment · Fitting a reusable bark shader locally

From packages/shapescript with workspace dependencies and Puppeteer's browser installed, run `yarn build`, then

```sh
cd experiments/material-fit
node --test metrics.test.mjs
node fit.mjs /path/to/bark.jpg /tmp/new-bark-run
```

Open the resulting index.html. It embeds the reference crop, previews, the CLI render and a nine-frame slider. Only share it if the source image permits that. The standalone material.shape and far.shape contain the exported FittedBark shader and a test slab. The four controls are frequency along X, relative frequency along Y, tone contrast and projected pixel width in patch units. Zero disables detail filtering. Set the fourth to 1/64 for a front-facing unit slab spanning 64 pixels. Distance selection is manual.

The experiment uses Sharp to center-crop a square and convert to sRGB. It evaluates the same fixed Surface function in an offline Chromium WebGL2 page, with linear RGB from the photo's mean sRGB. The search compares unlit colors at 128 square after reducing 512 square samples, trying a grid followed by two coordinate sweeps. The score combines RMS errors of RGB means, luma standard deviation and horizontal and vertical luma differences at six pixel distances. Lower is better. Exact alignment is irrelevant. The original photo does not participate in rendering the exported material. A separate invocation of the built CLI checks it under lighting.

For the distance experiment the same 64-pixel patch shifts horizontally by 1/8 pixel per frame. Compare RGB deltas to corresponding deltas from a 512-pixel rendering reduced to 64 using Sharp. This measures one kind of temporal aliasing. The static error is also recorded to expose the cost of excessive smoothing.

## Example run

[Willow bark 02](https://polyhaven.com/a/bark_willow_02) by Charlotte Baglioni, Poly Haven, [CC0](https://polyhaven.com/license), [1K diffuse JPEG](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_willow_02/bark_willow_02_diff_1k.jpg). No photo or third-party shader is bundled. Inspired by [MapSynth](https://github.com/xirtus/Mapsynth).

- 51 candidates including the starting point. Distance 17.95 to 3.34. Selected settings 35, 0.192, 1, 0.
- Filtering at 64 pixels reduced static mean absolute error from 17.56 to 8.11 and frame-delta error from 20.77 to 3.17 on a 0–255 scale.

These are in-sample scores for one image. A close score can hide unnatural grooves and missing detail. This template assumes vertical grain on XY and may stretch on other surfaces. It guesses height and roughness. It cannot recover real depth, scale or species from a photograph. The experiment is separate from the CLI, MCP, and shipped renderer.

## Edge-on comparison

Run `node profile.mjs /tmp/new-bark-run/scores.json /tmp/new-bark-profile` here and open the new index.html. Requires esbuild, Chromium WebGL2 and EXT_color_buffer_float. The page embeds 21 local renders. Only the two faces visible during the orthographic sweep are modeled.

The normal-only path uses the engine's applyGlsl. The experimental path evaluates the same bark height into a floating-point target, samples it at grid vertices, computes normals and draws the surface with the bump term zeroed to avoid double counting. The plain cut face follows the displaced edge. Lighting and projection are fixed across variants. No shadow map is used.

Assuming a one-metre patch, this tests a 100 by 50 mm crop with a 12 mm backing. Read the top silhouette at the first pixel of at least 50% opacity in each central column before JPEG compression. At 90 degrees the silhouette is an envelope of visible ridges, not the cross section of one row. The coarse comparison subsamples the same heights on a 160 by 80 grid. Edge agreement alone does not measure normal accuracy or performance.

## Local frame timing

Run `node bench.mjs /tmp/new-bark-run/scores.json gpu.json` for the default adapter and append `cpu` with a different output name for SwiftShader. Check the reported adapter. Append `lite` to the profile command to compare 6,400 surface triangles instead of 25,600 against the dense reference.

Each case warms up for eight views and measures eight more sweeps from 5 to 89 degrees at 1000 × 600. The order rotates each sweep. Times include camera updates and a synchronous one-pixel readback to wait for completion. These are wall times without presentation, image encoding or shadows. A 4 × 4 grid shares one geometry and material per surface and zooms out to keep the grid in frame. Triangle counts include the cut face. Bytes count geometry arrays once. Setup measures one height bake and model construction before the first draw. The first displaced variant can pay shader compilation costs. All displaced variants sample the dense height grid once and reuse the mesh across frames.

## Published leather and tatami

The local examples wrap the public definitions of [FullGrainLeather 1.0](https://share.mulmocast.com/snakajima/Os8VV9pbA9) and [IgusaTatami 2.0](https://share.mulmocast.com/snakajima/nypzynsOYI) by snakajima, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Keep those credits with derivatives. Each file can also be checked by the existing CLI to see the original bump path.

```sh
node catalog.mjs /tmp/catalog-gpu
node catalog.mjs /tmp/catalog-software cpu
node catalog-report.mjs /tmp/catalog-gpu /tmp/catalog-software /tmp/catalog.html
```

These two static vec4 shaders use position and base color. The left panel uses the published formulas and subtracts the interpolated mesh height from the bump height before differentiation. This can produce triangle-shaped highlights. The right panel uses the Smooth derivatives with continuous noise. For displaced variants it filters height with a separable five-tap kernel, then computes object-space normals independently of triangulation. Two 641 × 321 RGBA8 maps (color and normal, about 2.1 MiB together with mipmaps) are specific to the crop. The flat variant uses only the corresponding shader. The standalone Smooth scripts do not implement mesh displacement or the map bake. The leather sample is centered at Y = 0.07 to include a fold. Tatami is rotated a quarter turn to show the rush cross sections. The solid brown cut face is an illustration. The geometric reference is a denser sampling of the same function, not a measurement of a physical object.

The benchmark measures the revised versions, excludes bake time and includes the cut face but the report labels count only surface triangles. The interactive report embeds pre-rendered PNGs and can be opened offline. It needs no accounts, service, or changes to the published parts.

## Barnacle colony

Run `node barnacle-page.mjs /tmp/barnacles.html` from this directory with workspace dependencies installed. Open the standalone file in a WebGL2 browser. A fixed seed places 84 synthetic shells on a 100 × 50 mm stone sample. Switch between a flat normal-mapped plane and four mesh resolutions. All use the same filtered height and color samples. Move the light to compare cast shadows. Triangle counts exclude the backing and cut edge. The opening is a depression, so this representation cannot model overhangs or a hollow shell. This experiment runs locally and does not change the published renderer.

The shell coverage blends pigment, roughness, specular intensity and clearcoat. Masked shell height adds to the rock height before filtering and displacement. The displaced triangles cast and receive directional shadows. Select a local image to replace the rock pigment (center crop, alpha over the rock), retaining its relief. No image leaves the browser. Run `node --test surface-layers.test.mjs` and `node barnacle-page.test.mjs /tmp/barnacles.html` after building.
