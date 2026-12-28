# Field Lab

Local WebGPU experiments for the [Ravine roadmap](../../../ROADMAP.md#ravine). The WGSL and browser examples live here only. No plugin, MCP worker or production renderer loads them. The scenes use procedural geometry and fixed inputs. Both comparison modes use WebGPU, so these measurements cannot establish a speedup over the shipping WebGL renderer.

From `packages/shapescript` with workspace dependencies installed, run

```sh
node scripts/experimental/ravine/run.mjs /path/to/new-directory
```

Set `PUPPETEER_EXECUTABLE_PATH` if Chromium is installed separately. Generation requires a WebGPU adapter. The runner creates a new directory and fails if it already exists. Open the resulting `index.html` locally. Switch experiments, pause and scrub the 12-second timeline, then switch between the reference, computed result and field view. At the end the timeline restarts. Each tab uses the same time for all its modes. The file contains real renders at 1.53 seconds for devices without WebGPU. No external assets or network are required.

## Interpreting metrics.json

- Each scene runs offscreen at 960 × 540. The runner records setup and first frame separately. For each mode it then measures 20 frames after six warm-ups, starting the warm-up at 3 seconds and advancing by 1/60 s. The report gives the median and nearest-rank 95th percentile in milliseconds.
- CPU time covers encoding and submission. Wall time also waits for the GPU queue to complete, including query resolution when enabled. These serialized measurements exclude presentation, decoding and pixel readback. They do not predict interactive frame rates.
- When the adapter offers timestamps, compute and render times sum pass durations within each frame. Values are quantized and a reported zero can mean below timer precision. Missing GPU values indicate no such pass or no timestamp support. Setup and one-time computations are outside the warm measurements.
- Only the test runner copies frames and selected fields back to the CPU. It compares direct evaluation with playback from 2 seconds at 30 and 60 fps, taking the maximum mean absolute channel difference at 2.5 and 3 seconds. It also seeks to 7.5 and back to 3. Any mismatch on that adapter fails. This tests sampled times in the computed mode. It makes no bitwise guarantee across devices.
- The runner checks all modes for nonblank and distinct output, exercises the controls and verifies that the fallback images decode with the adapter disabled.

## Scope

**Wind.** A fixed seed of 847 places plants. The 96 × 64 × 11 grid stores horizontal vectors in 528 KiB. Cell centres span a 24 × 16 m footprint at 25 cm spacing, with levels from 0 to 5 m every 50 cm. A prescribed wake attenuates a travelling gust behind the shed. The same deformation drives projected ground shadows. The test compares 24 samples over six seconds at 1 m height. It measures the specified attenuation, without solving flow around a building. No canopy self-shadowing or LOD switching is tested.

**Ripple.** The reference uses simple rings. The alternative precomputes a 512 × 256 response table for 96 gravity-wave bands, then accumulates impacts on a 384 × 256 grid spanning 3 × 2 m. The 60 raindrops use seed 847. Paired stone strikes revisit one location. Frames at 11.5 and 12 seconds must match. Shoreline masking omits reflected waves, bottom friction and finite depth.

**Light.** A single diffuse bounce from 96 directions per cell fills a 64 × 40 × 48 grid once, using 960 KiB at 12.5 cm spacing. The camera can move independently. Changing room geometry, lighting or wall colours requires rebuilding the scene. Probes check colour bias near opposing walls and occlusion inside a partition. These probes cannot rule out leakage near edges or across walls. Field mode slices at 81.25 cm.

**Stream.** The shallow-water solver takes 160 fixed 5 ms steps over a 192 × 108 grid at 7.5 cm spacing. It holds the resulting 0.8 s snapshot fixed and animates surface markings along the velocity field. Compare uniform flow with the computed flow and inspect the depth and velocity overlay. A startup probe checks dry cells, finite depths and velocities, and the volume balance including net boundary exchange. The bed is flat, with static banks and obstacles. This is not yet a time-varying river or a source of waterfall particles.

**Falls.** The waterfall runs the same river solver and reads the outlet column directly in the graphics shader. Water depth and discharge determine the crest and landing profile. Compare against uniform discharge. The front section uses 4,096 analytic spray and bubble instances with seed 847. It does not simulate 3D transport, underwater collisions or a diving camera.

## Resource checks

Each experiment has its own 32 MiB allowance for explicit scene buffers and textures. This is a lab setting, independent of the production texture budget. The wrapper checks sizes against the adapter and cumulative allowance before allocation. Run `node --test budget.test.mjs` without an adapter for the negative cases.

`resources` records scene allocations through the first computed frame. Texture estimates use eight bytes per RGBA16F texel and four for depth24plus. Attachments owned by the harness, allocations for diagnostics, browser caches, pipeline internals, driver padding and temporary workspace are outside the estimate. `frameUploadBytes` counts the bytes explicitly passed to queue.writeBuffer on the next computed frame. It excludes command stream overhead and transfers inside the GPU.
