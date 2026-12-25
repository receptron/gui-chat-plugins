# Experiment: the sky gradient on WebGPU in Node, without a browser

A prototype, apart from the package: nothing in `src/` imports it, it is not built, tested in CI or
published, and it adds no dependency. It asks one question: can a Mulmo3D shader be drawn and read
back from plain Node, with no Puppeteer and no page?

**Yes, for the one shader tried.** `sky-gradient.mjs` draws the sky of
[SKY-GRADIENT.md](../../SKY-GRADIENT.md) (three stops, the sun's disc and glow, neutral tone
mapping, sRGB) with [vgpu](https://github.com/vercel-labs/vgpu) 0.7.1, whose `vgpu/node` runs on
Dawn through the `webgpu` package's prebuilt binding. Every byte of a 1280×720 frame came within 1
of a float64 reference of the same lines.

## Run it

Needs Node 22+ and, for the second half, a GPU. vgpu goes in a temporary directory, not in this
repository:

```sh
# from the repository's root
dir=$(mktemp -d)
npm view vgpu@0.7.1 repository.url dist.integrity   # vercel-labs/vgpu, sha512-nVP/R+yU…
npm install --prefix "$dir" --ignore-scripts vgpu@0.7.1
npm audit signatures --prefix "$dir"                # registry signatures and attestations
node packages/shapescript/experiments/vgpu/sky-gradient.mjs "$dir" --png "$dir/sky.png"
rm -rf "$dir"
```

Without a directory (`node sky-gradient.mjs`) it runs only what needs no GPU and no install: that
`src/shapescript/sky.ts` still has the GLSL lines the WGSL was ported from, and that the reference
draws what the document describes. `--png` is optional; the picture is written where it says, so
keep it out of the repository.

## Which package this is

Checked before installing, on 2026-12-25:

- `npm view vgpu@0.7.1` gives `repository.url` `git+https://github.com/vercel-labs/vgpu.git`
  (`directory: packages/vgpu-api`), and that file in the repository is `"name": "vgpu"`,
  `"version": "0.7.1"`.
- Its SLSA provenance (`registry.npmjs.org/-/npm/v1/attestations/vgpu@0.7.1`) names the build:
  `https://github.com/vercel-labs/vgpu`, `refs/tags/v0.7.1`, `.github/workflows/release.yml`,
  commit `3b54f8d4a5cb1add78965861cb3656b096077b2c`, for the tarball with the integrity above.
- `npm audit signatures` after installing: 16 packages with verified registry signatures, 12 with
  verified attestations.

It installs 16 packages (99 MB). The native part is `webgpu@0.4.0` (`dawn-gpu/node-webgpu`), which
ships Dawn prebuilt for macOS (universal, 19 MB), Linux x64 and arm64, and Windows x64: nothing is
compiled. Its only install script removes macOS's quarantine attribute from that file, and was not
needed here, so `--ignore-scripts` stands.

## What was measured

Apple M2 Max, macOS 15.6.1, Node 24.19.0 (arm64). Dawn reported
`apple apple-m2-max (metal-3)`, not a fallback adapter. Three runs, 1280×720, `rgba8unorm`:

| What                                                        | Time                                                |
| ----------------------------------------------------------- | --------------------------------------------------- |
| First frame: prepare the WGSL, compile, draw, read back     | 16 – 21 ms                                          |
| Warm: 300 frames drawn, the last one read back              | 0.07 – 0.09 ms a frame                              |
| Warm: each of 300 frames drawn and read back (3.7 MB each)  | median 1.4 ms, p95 2.2 – 2.6 ms, worst 3.6 – 6.1 ms |
| The reference on the CPU, for scale (one frame, one thread) | about 500 ms                                        |

The camera pans through the warm frames, so each has new uniforms and different pixels (checked).
`init()` and loading the modules are outside these numbers.

Pixels: the worst difference from the reference was 1 of 255 and none was off by more than 1; the
check allows 2. Changing one constant in the WGSL fails it (worst 21, 1.5 million bytes off), and
changing a ported line fails the check against `sky.ts`.

## Limits

- **One shader, and the cheapest one.** A fullscreen triangle with one uniform block. The numbers
  say that Dawn's start-up and reading back are cheap; they say nothing about a scene with meshes,
  shadows, VRM or post-processing.
- **Not compared with three's own picture.** The reference is this file's port of the same lines,
  checked against the GPU; the GLSL in `sky.ts` is only checked to still contain them. A WebGL
  frame from the real View was not put beside it.
- **Part of the sky.** The gradient path with the sun above the horizon. Night, stars, the Milky
  Way, aurora, clouds (a 3D noise texture), the rainbow and the `ibl` capture are not ported.
  `NeutralToneMapping` at exposure 1 only; no `aces`.
- **vgpu is not three.** Mulmo3D's renderer is three's WebGLRenderer with its materials; this
  shader was rewritten by hand in WGSL. Drawing a scene this way means a second renderer, or
  three's own WebGPURenderer on Dawn, which this did not try (nor `vgpu/three`).
- **Mac only.** Linux and Windows were not run. CI runners have no GPU: Dawn would need a
  software adapter there (vgpu ships an installer for one, untried), which is why nothing here runs
  in CI.
- **A young dependency.** vgpu is 0.x, first published in 2026, with a migration guide for each
  minor; `webgpu` is 0.4. The script refuses any version but 0.7.1.
