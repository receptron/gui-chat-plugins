# Dynamic indirect light and automatic exposure

[Panels](../demos/lighting/Panels.shape) moves a warm panel toward a white
sphere while a blue panel stays still. Compare 0 and 3 seconds. Use the
same scene with WebGPU or WebGL.

```sh
mulmo3d render demos/lighting/Panels.shape --backend webgpu --times 3,0,3 -o panels
```

```shapescript
postprocess {
 tone aces
 bounce 1.45
 bounces 3
 reach 1.65
 autoExposure .72
 exposure .85
}
```

- `bounce` scales diffuse colour transfer. `reach` sets its distance in scene
  units. With positive bounce, `bounces` selects 1 (default), 2 or 3 passes.
  Every frame samples the current HDR image, including moving geometry,
  lighting, textures and procedural materials. Each iteration gathers from
  the preceding result, depth-filters it and adds the reflected light to
  the original shaded frame. AO applies once to that base. Two scratch
  images are reused. Each additional iteration costs two full-screen draws.
- `autoExposure` is an optional 0–1 strength. A single GPU fragment averages
  log luminance on a 16×16 grid, weighted by opacity, with sample luminance
  limited to 1/128 through 8. Empty frames use unity gain. At strength 1 the
  meter aims for middle grey (0.18) within ±2 stops. At .5 the maximum
  adjustment is ±1 stop. This gain multiplies the authored exposure or
  interpolated exposure keys. Metering precedes bloom, grading and screen
  titles. Omit it for fixed exposure or to request keys from benchmark.
- Each frame is independent. An abrupt cut can change the gain immediately.
  For a deliberate slow adaptation, keep automatic metering off and animate
  `exposureKey` instead. For comparing bounce counts fix exposure first.
- Screen-space GI only sees the current view. Occluded or offscreen sources
  need separate lights or baked probes. Silhouettes can leak light. Try
  reducing reach before increasing the number of passes. No server-side
  rendering, remote cache or GPU readback is required.
