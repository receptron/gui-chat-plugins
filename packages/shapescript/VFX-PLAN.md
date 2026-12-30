# Mulmo3D reusable visual effects

Reference [12 demos](https://x.com/nagi_aiwatch/status/2137854143179989061). Use original ShapeScript and engine code. Check attribution and licenses per upstream before importing code. Keep simulation, baking and rendering on the client. MCP stores and validates source and metadata.

## Status in 8.107.0 development

[Direct replay](scripts/experimental/fluid/Replay.md) now samples a local PLM1
in a smoke or steam volume on both renderers. [CrownFall](demos/physics/CrownFall.shape)
covers concave slab outlines. [Ricochet](demos/physics/Ricochet.shape) uses the
8.106 sound feature to drive noise and sparks from the same recorded collisions.
Arbitrary 3D solid fracture, stress propagation, public density assets and live
particle shadows remain open.

## Status in 8.105.0 development

[Jade](scripts/experimental/fluid/EmberCells.md) runs the plume solver through the CLI and supports local restyling of saved density. Playback uses vertex caches. Particle morphs can use 2–8 shadow samples. Static shading attributes share one WebGPU vertex buffer. General volume playback and live shadow projection remain open.

## Status in 8.104.0 development

[ContactFlare, EmberBanner and AmberOrbit](examples/vfx/README.md) use recorded contact placement, seam-driven burn and four sampled morph shadows. [Ember Cells](scripts/experimental/fluid/EmberCells.md) converts density bakes to bounded vertex caches for ordinary local playback. Stress and heat simulation, live particle shadow projection in general scenes and direct volume cache integration remain open.

## Status in 8.103.0 development

[MirrorLagoon and PrismFall](examples/vfx/README.md) cover underwater planar reflection and convex slab fracture. Check rewind with the same backend. The [3D plume](scripts/experimental/fluid/README.md) and [dynamic particle shadows](scripts/experimental/shadow/README.md) run locally as separate WebGPU studies. Particle shadows now support adjustable light direction. The plume also plays from a compressed density cache. General scene integration remains open.

## Status in 8.102.0 development

[Afterglow, ShapeDrift, BlueDepth and ShatterGlass](examples/vfx/README.md)
cover overlapping effect phases, mesh correspondence by spatial rank,
underwater extinction from depth and local fracture of rectangular slabs.
Open questions include matching animated surfaces, resolving transparent
layers below waves and splitting arbitrary solids. No server simulation.

## Status in 8.101.0 development

Item 5 now has four independent [studies](examples/vfx/README.md).
BrushHarbor fixes strokes to the canvas. ReverseRuin replays one local box
simulation in both directions. TornBanner splits a seeded seam on the
timeline. AshSilk is the 23rd public part and uses a radial cutout mask.
Arbitrary fracture, stress propagation, advected brush strokes and coupling
a burn front to cloth topology remain open.

## Status in 8.100.0 development

22 public presets including NorthernVeil and WindRibbons. RollingSurf and
UnderGlass cover directional wave crests and submerged views in WebGL and
WebGPU. Overturning waves, full internal reflection and volumetric underwater
fog are still open.

## Status in 8.99.0 development

Twenty public presets with TideLace and PhaseGhost. The local
[fluid experiment](scripts/experimental/fluid/README.md) now exports animated
relief for CLI and offline HTML playback. Baking runs separately from
playback. Full 3D flow and publishing cached mesh data remain open.

### Verify the WebGPU adapter

From packages/shapescript, run a single 96 × 54 frame with the actual Node CLI before recording software performance. Use the same Dawn sidecar and environment for all samples. On Linux with an installed SwiftShader Vulkan ICD:

```sh
export VK_ICD_FILENAMES=/absolute/path/to/vk_swiftshader_icd.json
export VFX_REQUIRE_SWIFTSHADER=1
node scripts/experimental/benchmark-vfx.mjs --preflight /path/to/mulmo3d.mjs
node scripts/experimental/benchmark-vfx.mjs NEW_DIR dist/mulmo3d.mjs /path/to/mulmo3d.mjs
```

The guard checks the actual adapter description and fails before timing if it does not identify SwiftShader. The full run writes environment.json and verifies every WebGPU sample against the probe. This does not establish which GPU Chromium uses for WebGL. Omit the environment variables for default adapter measurements. The local Mac selected Metal even with the SwiftShader ICD and provided no Dawn Vulkan fallback, so Linux software timings are still open.

## Status in 8.98.0 development

Eighteen public presets with MagmaPulse and FrostRift. Directional particle
attenuation uses a bounded projection of initial burst samples. Dynamic
self-shadowing after deformation remains open. Repeated WebGPU views can
reuse compute output. Six interleaved runs per version on Metal at 640 × 360
with 100k points gave 12.48 → 12.27 ms (OrbitMorph) and 13.23 → 13.41 ms
(CurlStream). No consistent improvement for advancing frames.

## Status in 8.97.0 development

Sixteen public presets with ReefLight and PulseLattice. Expression-based
morph targets and bounded analytic curl displacement run on WebGL and WebGPU.
Next steps include particle self-shadowing and SwiftShader measurements. Mesh correspondence and fluid integration are open.

### Particle measurements

Run `node scripts/experimental/benchmark-vfx.mjs NEW_DIR WEBGL_CLI WEBGPU_CLI`
from the package directory. These local macOS results use Chromium for WebGL
and Dawn on Apple Metal for WebGPU. Each row takes the median of three fresh
CLI runs, each with eight timed frames at 640 × 360. RSS covers Node only,
excluding the browser, so it cannot compare total renderer memory.

| Example    | Points | Backend | First frame ms | Median frame ms | Node peak MiB |
| ---------- | -----: | ------- | -------------: | --------------: | ------------: |
| OrbitMorph |  10000 | webgl   |          28.43 |            6.73 |           166 |
| OrbitMorph |  10000 | webgpu  |          78.09 |            8.26 |           216 |
| OrbitMorph | 100000 | webgl   |          37.41 |            8.72 |           180 |
| OrbitMorph | 100000 | webgpu  |           81.2 |            11.4 |           214 |
| CurlStream |  10000 | webgl   |          27.75 |            5.25 |           177 |
| CurlStream |  10000 | webgpu  |          71.66 |            6.79 |           199 |
| CurlStream | 100000 | webgl   |          33.33 |            8.57 |           183 |
| CurlStream | 100000 | webgpu  |          77.48 |           12.46 |           212 |

Both 750,000-point tests were rejected before rendering by the 131,072
point limit. Neither the client nor the service limits were changed.

## Status in 8.96.0 development

Fourteen public presets including EmberDissolve and PlasmaRing. Both physics solvers
now record contact positions. PointVortex compares horizontal and spatial pull with
the same seed. Next up are particle morph targets, curl and self-shadowing.

## Status in 8.95.0 development

Twelve pinned public presets. ImpactBloom coordinates light, geometry,
smoke and sparks from one recorded impact. Start and duration bound the
whole instance. The impact site is still supplied by the author.
[Countercurrents](scripts/experimental/fluid/README.md) runs a bounded
2D WebGPU solver with checkpoint replay and raw frame export. It is a
standalone experiment. Connecting its output to ShapeScript and testing
obstacles in three dimensions remain open.

## Status in 8.94.0 development

Nine public parts now include lightning, flame and splash. Pinned imports passed on 8.91.
EmberBeacon combines particles with local geometry, point lighting and volume.
These additions follow the instance position and remain visible throughout the shot.
A common active interval, impacts and timed transitions are still pending.

## Status in 8.93.0 development

The [gallery](examples/vfx/README.md) contains six released presets and two compound examples. All six pinned versions were read back from the catalog. Compound publication was tested with a local database. Wait for production support before sharing Starfall or Whirlpool. The field is an analytic horizontal warp around a 3D centre. Hydrodynamics and collision response remain future work.

## First delivery

- Author independent, version-pinnable effects using existing particle and material exports. Start with a shield, a spark burst and a spiral. Test standalone previews, parameter overrides, two instances and round trips through the part resolver. Provide a visual index and explain timing, cost and coordinate conventions.
- Add analytic force fields to particle motion. Share semantics between the CPU reference and WebGPU. Check zero strength, finite output at the centre, direction, deterministic seeking and fallback.
- Prototype a compound effect that groups multiple emitters under one name. Preserve existing part kinds and never let an effect change the host camera or scene settings. Exercise validation and reopening before enabling publication.

## Next increments

1. Expand compound effects to geometry, volumes and local lights with bounded lifetime and local transforms. Add explicit start, impact and end events. Combine fire jet, barrier and sparks without hard-coded names (03, 04, 12).
2. Extend particle flow with attraction, morph targets, curl and self-shadowing (06, 07, 10). Benchmark 10k, 100k and 750k separately on hardware and SwiftShader. Record frame time, memory, quality and seek error.
3. Prototype bounded GPU advection, pressure and obstacles (01, 03). Use fixed steps, checkpoint budgets and an offline bake path. Compare direct seek with sequential playback.
4. Explore rolling breakers, foam and underwater transmission (02), volumetric aurora (09) and stylized wind (11). Reuse water, volume and vegetation systems.
5. Separate reversible local debris baking from a painterly post pass (05). Test reverse playback and stable brush strokes. Evaluate cloth tearing and burn masks (08) separately.

## Library rollout

Curate lightning, campfire, smoke, galaxy, splash, portal and dissolve next. Document controls, preview, renderer support and measured costs for each. Publish only with author approval. Verify pinned imports in CLI and View. Do not publish demo assets as part of engine tests.
