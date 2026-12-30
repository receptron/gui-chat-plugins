# WebGPU still path tracing

Use the local CLI with its matching WebGPU sidecar and Dawn. Try
[GlassHouse](../demos/lighting/GlassHouse.shape). The vertical bars make
refraction visible through the glass. The small orange sphere appears
in the gold sphere, and the floor picks up colour from the walls.

```sh
mulmo3d render demos/lighting/GlassHouse.shape --backend webgpu --width 720 --height 432 --trace 128 -o studio.png
```

Start at 4 samples per pixel for composition. Try 128 or 512 for the final
PNG. The sampler uses fixed per-pixel and per-sample seeds. The same scene
at 720 × 432 on one Apple M2 Max took about 0.64, 3.20 and 10.66 seconds
respectively, including CLI launch, a raster frame to establish the pose,
BVH construction, GPU readback and encoding. Software adapters can take
much longer. No server changes or browser launch are required.

## Scope

- Choose a single camera time. Supply untextured, solid-colour triangle
  meshes. Use `metallicity` and `roughness` for a rough mirror approximation
  or `refraction ior 1.5` for a closed glass object with outward normals.
  Glass uses Fresnel reflection, total internal reflection and a tint at
  entry. Avoid nested glass, open meshes and very small or very large
  coordinates. Use scene units around 1 for close-up objects.
- Rectangular area lights cast soft shadows and are visible in specular
  paths. Point and directional lights contribute direct diffuse light.
  Ambient and hemisphere lights supply a uniform environment. Explicitly
  light metallic objects with area lights. Rays follow up to six surface
  interactions, including diffuse interreflection. Transparent shadow
  rays, physically accurate caustics and spectral dispersion are outside
  this approximation. Fine grain remains at low sample counts.
- Use plain materials. Instancing, skinning, textures, custom shaders,
  atmospheric effects and screen overlays are outside the supported set.
  The still uses linear exposure and sRGB output. Raster-only effects,
  environment maps and denoising are omitted. This option is local to
  the CLI and never enabled for the shared interactive viewer.
- Maximum 100,000 triangles, 32 direct lights, 4 MiPixels, 1–512 samples
  per pixel and 512 Mi total pixel-samples. The CPU constructs a median
  split BVH with at most four triangles per leaf. The GPU traverses it
  without a stack in bounded tiles and batches, with periodic queue waits.

Set `MULMO3D_GPU_CLI` to the built CLI path to include actual Metal or Vulkan
renders when running `node --test scripts/experimental/trace.test.mjs`.
