# Compare local WebGL and Dawn WebGPU frames

This optional experiment adapts the renderer and TSL ports from `experiment/m3-dawn` (1f71788). The reference path uses the installed workspace's freshly built Mulmo3D CLI. The experimental path bundles the current engine sources in memory, captures the parsed glow draft in the lab bundle only, and renders through Three WebGPU on Node. Nothing in the runtime imports these scripts.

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
| sakura-dusk   |     0.26% |    0.26% |      2.0 ms |
| harbor-lights |     6.65% |    6.68% |     13.4 ms |
| coast33       |    45.42% |   42.29% |     10.3 ms |
| island33      |     1.00% |    1.00% |     21.1 ms |

The sky, sea and particle ports are all enabled. The harbor includes 738 particles. The TSL night sky uses the same seeded volume, stellar offsets and animated curtain uniforms as the engine. This includes the reflected sky in the sea pass. On island33 at one second, adding the stars, Milky Way and aurora reduced the percentage above threshold from 61.7092% to 0.9952% and the mean absolute RGB error from 32.784 to 0.2638. The coast and sunset renders stayed pixel-identical to their earlier Dawn outputs.

Bloom, most postprocessing and the sky in environment maps still differ or are absent. The coastal example reports a ShaderMaterial compatibility error. These results favor keeping WebGL as the default while closing those gaps. They do not establish a speed advantage.
