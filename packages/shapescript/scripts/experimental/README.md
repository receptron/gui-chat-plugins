# Compare local WebGL and Dawn WebGPU frames

This optional experiment adapts the renderer and TSL ports from `experiment/m3-dawn` (1f71788). The reference path uses the installed workspace's freshly built Mulmo3D CLI. The experimental path bundles the current engine sources in memory, and renders through Three WebGPU on Node.

Build the package as usual before running. From `packages/shapescript`, on a machine with Chromium and a Dawn-compatible adapter, run

```sh
D=$(mktemp -d)
npm install --prefix "$D/deps" --ignore-scripts webgpu@0.6.2 pngjs@7.0.0
node scripts/experimental/benchmark.mjs "$D/deps" "$D/report"
```

Use a new report directory each time. Optional additional arguments replace the default examples with local trusted self-contained `.shape` files with distinct simple names. Set `PUPPETEER_EXECUTABLE_PATH` for a custom Chromium installation. Failure to acquire an adapter stops the experiment. Inspect `webgpu/dawn.log` for unsupported features, validation errors and adapter information even when PNG output succeeds.

Open the generated offline `index.html`. Drag the divider to compare individual details, or choose the paired view. Check `metrics.json` for per-frame errors and `webgpu/dawn.json` for the costs of initialisation, the first frame and warm frames. An incomplete pair, a blank frame or a size mismatch fails the runner. Large image differences are reported for investigation. WebGL frame timing is outside this experiment.

## Local observations

Apple M2 Max, Dawn Metal, Node 24.19.0, Three r187, 640 × 360. The percentage counts pixels where the largest absolute RGB difference exceeds 10 out of 255. Alpha is excluded. The Dawn median includes posing, drawing and readback over ten frames from 0.1 to 1 second.

| Example       | 0 seconds | 1 second | Dawn median |
| ------------- | --------: | -------: | ----------: |
| sakura-dusk   |     0.26% |    0.26% |      3.9 ms |
| harbor-lights |     6.65% |    6.68% |     34.6 ms |
| coast33       |     1.40% |    1.45% |     21.4 ms |
| island33      |     1.00% |    1.00% |     52.6 ms |

The sky, sea and particle ports are all enabled. The harbor includes 738 particles. The TSL night sky uses the same seeded volume, stellar offsets and animated curtain uniforms as the engine. This includes the reflected sky in the sea pass. On island33 at one second, adding the stars, Milky Way and aurora reduced the percentage above threshold from 61.7092% to 0.9952% and the mean absolute RGB error from 32.784 to 0.2638. The sunset render stayed pixel-identical to its earlier Dawn output.

The sky lighting capture creates its own sky mesh. The Dawn adapter now converts that temporary mesh to TSL before filtering the environment map, orients each face independently and dims the lower hemisphere as in the engine's probe shader. On coast33 at one second the missing-sky ShaderMaterial error disappeared, the percentage above threshold fell from 42.2934% to 1.4457%, and mean absolute RGB error fell from 11.7797 to 1.1818. The static capture adds startup work. The live water reflection still updates on every frame.

Additional daylight checks with `examples/effects/metal33.shape` and `examples/winter/cottage-day.shape` produced four valid comparisons. At one second 9.81% and 14.06% of pixels exceeded the threshold respectively. Ambient occlusion, bloom, custom snow materials and other postprocessing still differ or are absent. These results favor keeping WebGL as the default while closing those gaps. They do not establish a speed advantage.

## Optional MCP View switch

Run `node scripts/experimental/build-browser.mjs STATIC_DIRECTORY` from shapescript. Serve the resulting hashed module as JavaScript over HTTPS with CORS. Add that origin to the worker's viewDomains. Build shapescript-mcp with MULMO_GPU_VIEW_URL set to the full module URL. Omit the variable in normal builds.

The View starts with WebGL and loads a separate scene and renderer only on request. Both scenes stay resident during preview. The visible renderer uses the existing controls, lighting mode and playback clock. Video capture switches back to WebGL. The browser needs a secure context, WebGL and WebGPU access, and the host must permit the module. Streamed scenes, avatars, external model libraries, dialogue and titles stay in WebGL.

## Water and participating media

For a focused comparison, run the benchmark above with these fixtures from the package directory.

```sh
node scripts/experimental/benchmark.mjs "$D/deps" "$D/water" \
  scripts/experimental/fixtures/{stamp-water,river-shadow,puddles,volume-lights,wave-styles}.shape
```

The fixtures exercise refracted caustics, shadows on the bed with reflection disabled, wet patches and impact rings, two coloured point lights in fog, and the ink, lava, neon and ice wave styles. Inspect both frames. The water surface must cast a shadow during the refraction capture even though the capture excludes the surface colour. The reflected and transmitted views can have different depth sample counts from the canvas.

For an interactive View regression, build the browser module and run the sibling MCP package's `scripts/verify-webgpu-view.mjs` with the absolute module path from that package. That check also switches back to WebGL after resizing and moving the camera. The Dawn benchmark measures pose, draw and readback. Browser frame intervals also include host playback and presentation, and are a separate measurement.

## Indirect lighting and material checks

Use `fixtures/ao.shape` for moving contact shadows and colour bounce. The screen-space pass runs before depth of field and bloom. `fixtures/probes.shape` uses a static GI1 grid from `mulmo3d gi` (remove the final irradiance block and bake with `--grid 7 --samples 256`). The browser and Dawn sample the same six directional slabs as WebGL, including the model transform and edge fade. Combined probe and custom compile hooks still require WebGL. The CLI computes the grid locally and playback only samples it.

`fixtures/anisotropy.shape` moves the eye across two brushed finishes. `fixtures/gust.shape` synchronizes tree, grass and scattered material wind. Run the pixel checks with `DAWN_DEPS=/path/to/deps node --test scripts/experimental/indirect-port.test.mjs` after building the CLI.

### 8.67 integration checks

Run `node --import tsx scripts/experimental/verify-webgpu.mjs dist/mulmo3d.mjs NEW_DIRECTORY --compare` with Dawn installed beside the CLI. The test uses 480 × 270 and checks exact 0 → 1 → 0 replay separately for each backend. All 18 cases passed locally on Apple M2 Max.

In the 640 × 360 benchmark the maximum mean absolute RGB difference across the two samples was 0.080 for AO, 0.130 for the probe grid, 0.174 for anisotropy and 1.369 for gusts (scale 0–255). Wind uses a shared analytic field. WebGPU now samples the same bounded tangent offsets for deformation normals and filters the canopy at the framebuffer resolution. No GPU timing guarantee follows from the replay check.

### Vegetation, playback and titles

The WebGPU View reuses the host's animated overlay meshes after scene grading. Node rasterizes vector titles after grading with the same glyph layouts and anchors. Supply --fonts for additional typefaces. Host images remain unsupported. [Temporal filtering](temporal.md) reprojects colour using scene depth during interactive pans, turns and gentle zooms. Seeks, long frame gaps, camera cuts and resizes reset accumulation. CLI frames remain independent.

On the M2 Max, at 640 × 360, the largest of the mean RGB errors at 0 and 1 seconds was 0.008 for `demos/vertex/Rice.shape` and 3.210 for `RiceLOD.shape`. Removing the latter's four-sample MSAA in a control run reduced this to 0.007. Leave explicit sampling choices intact. Compare both scenes using the benchmark above. The `canopy`, `deform` and `mist` fixtures isolate the three effects.

### 8.68 local checks

Run the replay check above with the built sidecar for 20 cases. For integration tests use
`DAWN_DEPS=/path/to/deps node --import tsx --test scripts/experimental/{snow-port,overlay-port,ripple-port,wind-port,wind-shelter}.test.mjs`.
The dependencies include pngjs and webgpu. The Japanese overlay test uses the font pages in share-site.

- Try `WIND_SHELTER=1` with dawn.mjs and fixtures/windbreak.shape. The stage option is windShelter. Up to eight static objects named windbreak supply ground-based world bounds at load. This reduces gusts at roots, along +X for trees and grass and along the horizontal wind direction for scatter. It does not simulate moving obstacles or fluid flow.
- Try `RIPPLE_PORT=1` with dawn.mjs or the Node WebGPU CLI and fixtures/puddles.shape. For browser experiments set it when building the module. This changes the slope response to surface drops only. Water rain is separate. The stripe comparison measures a change in reflection, with no established preference in natural scenes. Both experiments default off.

### Verify local physics replay

From packages/shapescript, after building the CLI and its WebGPU sidecar, run

```sh
node scripts/experimental/verify-physics.mjs dist/mulmo3d.mjs /tmp/replay-check
```

Use a new output directory. The default runs Chromium WebGL and Node WebGPU.
Append `webgl` or `webgpu` to run just one backend. The script bakes the
delayed domino fixture locally, compares PNG bytes for the JSON take, full cache
and partial cache within each backend, and checks that partial mode reads fewer
bytes. It retains inputs, frames, results.json and a self-contained index.html.

### Inspect scales and bark from near to far (C4)

From packages/shapescript, after building the CLI, run

```sh
node --import tsx scripts/experimental/verify-surface-distance.mjs dist/mulmo3d.mjs /tmp/surface-distance
```

Choose a new directory. The script takes FineScales and Cedar from demos833,
changes only the camera Z (2.4, 4.8, 9.6), and renders with Chromium WebGL.
Open index.html offline and toggle the measurement regions. The directory
also includes results.json, six ShapeScript fixtures and the PNGs.

Each 384 × 240 picture uses native sampling, `--supersample 2` or `--supersample 4`. For a dense
reference the script renders at 1536 × 960 and averages 4 × 4 blocks of PNG
channel values. It compares absolute RGB channel differences (0–255) using
the mean and 95th percentile inside a central rectangle whose dimensions
shrink with distance to avoid the panel edges and background. This measures
sensitivity to sample density. The reference can still alias, and the score
includes changes to derivative-based bump lighting and filter choice. It
cannot directly quantify temporal shimmer or perceived quality.

Append `--temporal` to also capture five far-view frames per sampling mode
and material. At camera Z 9.6, camera and target move together along X in
steps corresponding to 0.25 output pixels on the panel's front face.
The drift score averages the absolute differences between signed adjacent
frame changes in each mode and in the 4× reference, at the same screen
coordinates in the far-view measurement rectangle. This discounts changes
already present in the reference. See `rows[].drift` in results.json for
per-step MAE and p95. This short pan probes one distance, direction and
sampling phase. It does not predict flicker for arbitrary motions.
The 4× CLI uses the same sample locations as the reference. Its difference
measures filtering and rounding. Play or scrub the enlarged far crops in
index.html. The separate `change` metric includes real motion as well as noise.

Run `node scripts/experimental/verify-meter-trend.mjs dist/mulmo3d.mjs /tmp/meter.html`
to verify a brightness jump, a stable tail and nonmonotonic seeking.

For a manual distance preset, run
`node --import tsx scripts/experimental/verify-cedar-lod.mjs dist/mulmo3d.mjs /tmp/cedar.html`.
The CedarDistance example changes the pattern to retain broad ridges when
`fineDetail` is reduced. Use 1 for the original detail and 0 for the far shot.
The change metric includes actual motion. The renderer does not switch presets.

### WebGPU particle compute

Set `MULMO3D_PARTICLE_COMPUTE=1` when invoking the CLI with
`--backend webgpu`. The experimental browser stage also accepts
`particleCompute: true`. Both are opt-in. Run the following from the
ShapeScript package with the CLI built and WebGPU installed alongside it.

```sh
node scripts/experimental/verify-particle-compute.mjs dist/mulmo3d.mjs new-results
```

For each glow or trail block, a compute dispatch evaluates seeded motion,
drag, noise and attraction once per particle after each seek. The resulting
centre and age stay on the GPU for the quad corners and all views. Emission
timing and trail origins still come from the scene. Four vec4 buffers cost
64 bytes per particle plus their host arrays. Adapters exposing fewer than
four storage bindings per shader stage keep the vertex path. The CLI reports
the number of blocks using compute. Extra dispatches and memory traffic can
outweigh the arithmetic savings for small or simple effects. Compare both
paths on your target adapter before choosing. The verification script checks
exact PNG equality on the same device, including a repeated time. Other
drivers may round arithmetic differently across shader stages.

For frame costs, run `node scripts/experimental/verify-webgpu-profile.mjs dist/mulmo3d.mjs new-profile`.
It uses 50,000 particles at 640 × 360, first warming up and then seeking
forward and backward. It writes JSON for the four combinations of compute
and profiling plus an HTML report for each profiled run. Compare the
unprofiled medians to choose a path on your adapter. Repeat on your own
scene before changing defaults. A missing GPU timestamp is not a zero cost.
