# Countercurrents

Local WebGPU experiment. Two jets inject dye and momentum into a closed 2D box around a circular obstacle. The interactive preview runs entirely on the client. It has no external assets or imports after packaging.

Run in this directory and open the resulting file in a WebGPU-capable browser.

```sh
node standalone.mjs > /tmp/Countercurrents.html
```

For the numerical check and optional offline bake use Node 22+ and the optional Dawn package `webgpu`. Set `DAWN_MODULE` to the absolute path to its index.js if installed elsewhere.

```sh
node verify.mjs
node bake.mjs /tmp/new-clip 30
```

The bake writes a new directory containing a manifest and 1–300 raw frames at 30 fps, from t=0. Each 256×144 frame contains interleaved native-endian float32 rightward and downward face velocity (cells per tick) and cyan and orange concentrations. This is an experimental raw cache for offline processing. The production CLI and View do not load it.

## ShapeScript relief (8.99+)

From the package directory with a built CLI and Dawn available to the baker,
choose a fresh output directory and run

```sh
demo=scripts/experimental/fluid
node "$demo/bake.mjs" clip --relief
node dist/mulmo3d.mjs vertex-pack clip/relief.json -o clip/relief.json.gz
node dist/mulmo3d.mjs render "$demo/Countercurrents.shape" --vertex-cache clip/relief.json.gz -o clip/replay.html
```

The baker averages dye concentrations in 2 × 2 blocks from the 256 × 144
simulation. Each of the 60 samples from 0 to 5.9 s stores a 128 × 72 grid
of positions and colors in [vertex cache v2](../../../docs/physika.md).
The +Z height encodes dye concentration. The motion is a visualization of
2D transport. The cylinder and lighting are ShapeScript objects. Exported
HTML runs offline in WebGL without Dawn. The CLI also renders PNGs with
WebGPU. The cache stays local and is not included in a shared script.

## Contract

- 60 fixed steps per second. Bilinear semi-Lagrangian transport, continuous injection, closed faces at walls, divergence, 20 Jacobi iterations from zero pressure and a pressure gradient correction. Projection reduces residual divergence approximately. The two dye channels dissipate over time. The approximate backtrace does not resolve thin or moving barriers.
- Height 72, 144, 216 or 288 at 16:9. State and temporary buffers use 92 bytes per cell including three one-second checkpoint slots (3.8 MiB of checkpoint storage at the preview grid of 384×216, 6.75 MiB at 512×288). GPU rendering, implementation overhead and optional readback are extra.
- The ten-second clip resets at its end. It is not a seamless loop. Seeking restores an available checkpoint or zero state and recomputes all subsequent steps. The verifier compares sequential, fresh and rewound states before and after eviction on the same device. Different adapters can round differently. A full seek may stall while replaying up to 600 steps. Slow devices show playback in slow motion.

## Ember Tide

Run `node standalone.mjs --plume > /tmp/EmberTide.html` and open in a WebGPU browser. Orbit the volume and scrub the timeline to see the plume split around a solid sphere. The solver transports velocity and density on a cubic grid with trilinear sampling and pressure projection. The 3D experiment uses local checkpoints for seeking. The 2D bake format remains unchanged. Run `node verify.mjs` to check replay and divergence reduction in both dimensions.

### Offline plume density

Run `node plume-bake.mjs /tmp/smoke.plm 90 48` with Dawn. Supply a new filename, 1–300 frames (default 30), and a cubic side of 32, 48 or 64 (default 48). The baker assembles at most 75 MiB plus a 16-byte header before writing. It refuses to replace existing files. Set `DAWN_MODULE` to the Dawn entry point and run `node --test plume-bake.test.mjs` to compare independent bakes on one adapter.

The experimental PLM1 format starts with four ASCII bytes `PLM1`, followed by three little-endian uint32 values for side N, fps (30), and frame count. Frame i samples i/30 seconds starting at zero. Byte `16 + i*N³ + x + N*(y + N*z)` encodes density at the zero-based cell center in the unit cube (+Y up). Divide by 85 for density in [0,3]. The cache omits velocity and cannot resume simulation. It is for local offline tools only. Neither View nor the production CLI reads PLM1.

Package a bake as a self-contained player with `node standalone.mjs --cache /tmp/smoke.plm > /tmp/EmberCache.html`. Open in a WebGPU browser with DecompressionStream support. The HTML contains compressed density frames and the ray marcher. Playback inflates the full sequence into host memory once, uploads one packed density frame at a time and does no fluid simulation. A 48³, 180-frame bake uses about 19 MiB of decoded host memory and 108 KiB for the GPU density buffer. The player still supports orbit and random access.

### Directing the plume

Pass the same options object to `createPlume(device, side, options)` or `bakePlume(device, count, side, options)`. The latter returns a PLM1 Buffer. For example, steer the flow to the right and move the obstacle slightly up and right.

```sh
settings='{"wind":[0.45,0.1],"sphere":[0.06,0.02,0,0.15]}'
node plume-bake.mjs /tmp/wind.plm 180 48 "$settings"
node standalone.mjs --cache /tmp/wind.plm "$settings" > /tmp/wind.html
```

`wind` sets horizontal force along X and Z in multiples of upward buoyancy, default [0,0], maximum vector length 1. `sphere` gives X, Y, Z and radius in a centered unit cube, default [0,0,0,0.13]. The radius must be 0.04–0.25, the entire sphere must fit, and its bottom must be at or above Y = −0.30 to leave room for the jet. PLM1 stores density alone. Repeat the sphere setting when packaging the player, or match its location and radius in your own scene.

For direct playback of the density inside a smoke or steam volume, see
[Replay a density grid in a scene](Replay.md).
