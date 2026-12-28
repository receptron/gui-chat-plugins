# Compare local WebGL and Dawn WebGPU frames

This optional experiment adapts the renderer and TSL ports from `experiment/m3-dawn` (1f71788). The reference path uses the installed workspace's freshly built Mulmo3D CLI. The experimental path bundles the current engine sources in memory, and renders through Three WebGPU on Node. The CLI preview shares the stage and the shader ports.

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

## Opt-in CLI preview (8.66.0)

Build the engine, then copy both dist/mulmo3d.mjs and dist/mulmo3d-webgpu.mjs to a clean directory. Install webgpu@0.6.2 there. For a Linux x64 host with no GPU, use the tested diagnostic kit's sw directory and node_modules instead. Set LD_LIBRARY_PATH and VK_ICD_FILENAMES to the absolute sw directory and its vk_swiftshader_icd.json respectively. SwiftShader runs on the CPU.

```sh
node mulmo3d.mjs render scene.shape --backend webgpu --times 0,1,0 -o frames
```

Compare frames 1 and 3 to check seeking. The local movie command accepts the same backend and still requires ffmpeg. WebGL remains the default and the MCP View uses WebGL. To serve the preview from an isolated MCP worker, pass --webgpu to scripts/cli-kit.mjs in shapescript-mcp. The production kit leaves it out.

The preview translates validated colour, height and Surface expressions and GLSL stacks. It supports local PNG textures, survey ZIPs, fonts, geometry, 2× supersampling, wind, volumes and HDR bloom, grading and focus. Check stderr for limitations. Volume lighting and foliage normals are approximate. Use WebGL for diagnostic passes, impostors and final comparisons. On Apple Metal the stage primes its first pose once before readback to stabilize replay. This adds work to the first frame.

Run from packages/shapescript with webgpu installed beside the CLI. Use a new output directory for each run. Add --compare to run Chromium WebGL as well.

```sh
node --import tsx scripts/experimental/verify-webgpu.mjs dist/mulmo3d.mjs /tmp/preview-check --compare
```

The check writes 480×270 PNGs at 0, 1 and 0 seconds, tests exact RGB repeatability and reports cross-backend errors separately. Times include process startup and PNG writing. coast33 exercises legacy playback. cloud uses the current volume syntax.

## Optional MCP View switch

Run `node scripts/experimental/build-browser.mjs STATIC_DIRECTORY` from shapescript. Serve the resulting hashed module as JavaScript over HTTPS with CORS. Add that origin to the test worker's viewDomains. Build shapescript-mcp with MULMO_GPU_VIEW_URL set to the full module URL. Omit the variable in normal builds.

The test View starts with WebGL and loads a separate scene and renderer only on request. Both scenes stay resident during preview. The visible renderer uses the existing controls, lighting mode and playback clock. Video capture switches back to WebGL. The browser needs a secure context, WebGL and WebGPU access, and the host must permit the module. Streamed scenes, avatars, external model libraries, dialogue and titles stay in WebGL.
