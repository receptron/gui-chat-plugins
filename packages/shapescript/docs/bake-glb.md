# Experimental GLB vertex colour bake

From the ShapeScript package in a source checkout with dependencies installed, save the example as `fade.shape` and run

```sh
yarn tsx scripts/bake-glb.ts fade.shape fade.glb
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

The local script evaluates static `vec3 shade` at each existing vertex. It follows the renderer's scaled local coordinates, inverse-scaled unit normals and linear base colour. It writes GLB `COLOR_0` and uses a white base factor for baked meshes. Opaque standard meshes without a shader keep their ordinary material. The existing GLB reader must successfully reopen the binary with vertex colours before the script writes a new file. Existing files are protected from overwrites.

Use self-contained static triangle models with single opaque standard materials and smooth vertex normals. Limits are 2 MiB of UTF-8 source and 200,000 vertices across meshes. The engine's GLB import limits also apply. No browser or server is involved.

Colour interpolates over triangles. Increase tessellation before baking small patterns. Textures, layered materials, vertex animation, time-varying shaders, height, per-pixel `Surface` channels, rigs, instancing and transparency are outside this prototype. Camera settings, lighting, shadows and atmospheric effects are outside the mesh bake. Use the normal CLI for ordinary exports. This separate experiment only produces GLB.
