# Local indirect light and moving receivers

The CLI traces diffuse paths through a static scene and writes an ordinary ShapeScript
file. Opening the file in View does not launch a tracer or fetch another asset.

```sh
mulmo3d gi demos/afterlight/Atrium.shape -o courtyard.shape --grid 14 --samples 192 --bounces 2
mulmo3d render courtyard.shape --time 0 -o green.png
mulmo3d render courtyard.shape --time 4 -o red.png
```

In [the courtyard](../demos/afterlight/Atrium.shape) the left tiles are green
and the right ones are red. Watch the underside of the moving sphere. For a
controlled comparison keep camera, time, lights and exposure fixed. Change
`strength 1` to `strength 0` inside the generated root `irradiance` block.
Values from 0 to 8 scale just the added light. Preserve its encoded `data`
line verbatim. Bake the original again after changing the lighting, static
geometry or materials. Output files are created exclusively.

- `--grid` (2–16, default 10) sets the longest axis in cells. The other two
  scale with scene size. Start small. At most 4,096 probes add about 96 KiB of
  base64 text and a 96 KiB RGBA8 texture. Check the final source size before sharing.
- `--samples` (8–512, default 96) sets rays per probe. `--bounces` (1–5, default 2)
  includes the first diffuse hit. The CLI rejects more than 250,000 static
  triangles or an upper estimate above 24 million rays including shadow tests.
- Supply a self-contained scene with opaque static meshes and explicit point,
  directional or spot lights or emissive geometry. Expand imports first. The
  bake approximates standard materials with their constant linear tint, metallicity
  and emission. It uses geometric normals, double-sided ray intersections and
  occlusion, even for lights with no real-time shadow map. Textures, material
  functions, sky light, area lights, refraction and specular paths are omitted.
  Different light positions during playback require a new bake.
- Instanced, skinned, morph, transparent, multi-material and keyed moving meshes
  are excluded as bounce sources. The report includes a skipped mesh count.
  Supported standard/physical WebGL surfaces still sample the probes per pixel
  at their current position. A moving object receives bounced light without
  changing it. Non-keyed procedural motion can be captured at its initial pose.
- Each probe integrates six directional irradiances. The shader interpolates the
  grid and weights directions by the surface normal. This approximates broad
  colour bleed, including from surfaces outside the camera. Thin walls can leak
  light. Small details do not receive individual lightmap texels. HDR intensity
  above 8 per channel clips in the stored grid. Leave postprocess `bounce` off
  to avoid counting the same light twice. Geometry exports do not embed this effect.

See also [wet planar surfaces](wet-floor.md), [rain and rust](weathering.md),
and [reproducible camera tests](boundary.md).
