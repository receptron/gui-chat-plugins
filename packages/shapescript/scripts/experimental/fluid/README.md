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

## Contract

- 60 fixed steps per second. Bilinear semi-Lagrangian transport, continuous injection, closed faces at walls, divergence, 20 Jacobi iterations from zero pressure and a pressure gradient correction. Projection reduces residual divergence approximately. The two dye channels dissipate over time. The approximate backtrace does not resolve thin or moving barriers.
- Height 72, 144, 216 or 288 at 16:9. State and temporary buffers use 92 bytes per cell including three one-second checkpoint slots (3.8 MiB of checkpoint storage at the preview grid of 384×216, 6.75 MiB at 512×288). GPU rendering, implementation overhead and optional readback are extra.
- The ten-second clip resets at its end. It is not a seamless loop. Seeking restores an available checkpoint or zero state and recomputes all subsequent steps. The verifier compares sequential, fresh and rewound states before and after eviction on the same device. Different adapters can round differently. A full seek may stall while replaying up to 600 steps. Slow devices show playback in slow motion.
