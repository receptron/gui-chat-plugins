# Experimental GLB and USDZ colour bake

Save the example as `fade.shape` and use the 8.60.0+ CLI with new output paths

```sh
mulmo3d bake fade.shape fade.glb
mulmo3d bake fade.shape fade.usdz
```

```shapescript
export define Glaze shader {
 color .42 .28 .11
 params .18 .09 0 0
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
  return base + vec3(params.x*sin(9.*p.y+2.*p.x),params.y*n.y,.04*p.z);
 }"
}
sphere {
 size 2
 detail 64
 material Glaze
}
```

The local script evaluates static `vec3 shade` at each existing vertex. It follows the renderer's scaled local coordinates, inverse-scaled unit normals and linear base colour. For GLB it writes `COLOR_0` and uses a white base factor for baked meshes. Opaque standard meshes without a shader keep their ordinary material. The existing GLB reader must successfully reopen the binary with vertex colours before the script writes a new file. Existing files are protected from overwrites.

Use self-contained static triangle models with single opaque standard materials and smooth vertex normals. Limits are 2 MiB of UTF-8 source and 200,000 vertices across meshes. The engine's GLB import limits also apply. No browser or server is involved.

Colour interpolates over triangles. Increase tessellation before baking small patterns. Textures, layered materials, vertex animation, time-varying shaders, height, per-pixel `Surface` channels, rigs, instancing and transparency are outside this prototype. Camera settings, lighting, shadows and atmospheric effects are outside the mesh bake. Use the normal CLI for ordinary exports.

## USDZ and face colours

The USDZ path starts with the same vertex samples and computes a mean linear RGB per triangle. It uses an adaptive palette of up to 64 colours per baked mesh, splitting the bucket with the greatest weighted colour range at its median. The package's USDZ writer assigns a plain diffuse material to each group. This makes colour visible in viewers that ignore vertex `displayColor`. Each triangle has a single shade, so curved surfaces can appear faceted. Large gradients can show banding. Use GLB for interpolation between vertices.

USDZ export stops at 200,000 total triangles or 1,024 material groups. Before writing, the script reopens the archive in Three.js USDLoader and compares triangle counts by linear diffuse colour rounded to three decimals. This checks the exported palette and mesh counts. Quick Look appearance still requires a manual viewing check.

## Embedded colour textures in 8.63.0

For detail finer than the triangles, request a square PNG per shaded mesh.

```sh
mulmo3d bake fade.shape fine.glb --texture 512
mulmo3d bake fade.shape fine.usdz --texture 512
```

Choose 64, 128, 256, 512 or 1024 pixels per side. The CLI samples interpolated local positions and normals at texel centres, then encodes linear colour as sRGB. Both formats embed the same PNG. This option applies only to the bake command. The static opaque shader restrictions above still apply, including the restriction on input textures.

The baker tries the original UV layout first. Missing or invalid UVs, detected overlapping interiors or excessive raster work trigger a padded triangle atlas. Repacking can duplicate vertices but preserves triangle count. Overlap detection samples texel centres, so very small features can disappear. If a triangle cannot fit an eight-pixel cell, increase the resolution or simplify the model. Check `textureSize`, `repacked` (mesh count), `vertices` and `outputVertices` in the JSON report.

Texture mode allows up to 32 maps, 4,194,304 total texels and 200,000 triangles per export. For example, four 1024 maps exhaust the pixel budget. Before creating the output file, the CLI reopens the in-memory export, follows the material bindings and decodes each baked PNG. It compares the image dimensions, RGB bytes and UV coordinates against the bake, accounting for USDZ's vertical UV convention. The JSON field `verifiedMaps` counts the checked maps. A mismatch stops the export. These checks cover the CLI's own static encodings. Check final colours and filtering in your target viewer.

## Standard export and Vue download menu (8.65.0)

Use the same static texture baker from the package in a browser or Node.

```ts
import {
  shapeScriptToGlb,
  shapeScriptToUsdz,
} from "@gui-chat-plugin/shapescript";
const glb = await shapeScriptToGlb(script, { bakeTextureSize: 512 });
const usdz = await shapeScriptToUsdz(script, { bakeTextureSize: 512 });
```

Omit the option for the original export. The size is the edge length in pixels and must be 64, 128, 256, 512 or 1024. Do not pass a pose time or request animation with a bake. The same mesh checks and limits apply as for CLI texture mode. The additional PNG readback check runs only in the CLI.

For eligible static models the Vue plugin offers **GLB + PNG** and **USDZ + PNG**. Each embeds the maps at 512 pixels per side. Eligibility checks the scene and budget when opening the menu. UV packing can still fail during export. For dense models try the CLI with a larger size within the total texel limit.
