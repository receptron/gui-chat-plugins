# Particle shadow study

Open the self-contained study with a WebGPU browser. From `packages/shapescript` run

```sh
node scripts/experimental/shadow/standalone.mjs > shadow.html
node scripts/experimental/shadow/verify.mjs
```

The verifier uses the optional Node `webgpu` package. Set `DAWN_MODULE` to the absolute path to its `index.js` if installed elsewhere. The study runs locally. Pause and toggle shadows to see the moving gold shell darken the blue sheet.

## Projection

Pass a storage buffer holding 1 to 750,000 densely packed vec4 particles to `projection(device, points)`. XYZ is a light-space position in the cube [-2,2] and W is diameter. Light arrives from positive Z. Inputs must be finite. Nonpositive diameters and points outside the cube add no attenuation. Call `encode(encoder)` after computing the current poses and before drawing. `gain` holds one f32 transmittance per point. Recreate the projection if the input buffer changes. Call `destroy()` when done.

Each frame clears a 96 × 96 × 64 light grid. Each particle contributes a bilinear splat with optical depth capped at one and quantized to 1/4096 per tap. Even the worst single-cell sum fits in u32. One thread per column runs an exclusive depth scan. The final pass gathers bilinearly and computes exponential transmission. The demo adds a small ambient floor. No sorting or host readback is needed to draw.

Depth within a slice is unresolved. Layer crossings can cause discontinuities. Large discs still cover four cells, so very large particles need a wider footprint. The fixed bounds, light direction, additive rendering and isolated compute pass are experimental. No production particle budget or shader has changed.

## Local check

Apple Metal 3, macOS 15.6.1, Node Dawn. Median of 15 submissions after four warmups, including host encoding, submission and the queue completion wait. Motion, readback and drawing are excluded. The byte count covers grid and gain only.

| Particles | Storage bytes | Median ms |
| --------: | ------------: | --------: |
|    10,000 |     2,399,296 |     0.276 |
|   100,000 |     2,759,296 |     0.300 |
|   750,000 |     5,359,296 |     0.748 |

At each size, revisiting 3.7 and 0 seconds after seeking to 7 reproduced identical transmittance arrays. The verifier also checks two equal-depth particles, a receiver behind both, an out-of-bounds point and the allocation limit. Results do not establish performance on software adapters or equivalence across devices.
