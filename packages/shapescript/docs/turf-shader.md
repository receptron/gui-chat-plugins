# Turf shaders

Use `turfShader Name` inside `grass` or `terrain` to replace the turf finish with a local or imported GLSL shader. The surface uses the normal shader pipeline, including WebGPU. The course still owns ground elevations, cup geometry and ball physics. Removing the line restores the original appearance.

[Links.shape](../demos/materials/Links.shape) is a self-contained putt with a layered shader. Render the approach and the cup with

```sh
mulmo3d render demos/materials/Links.shape --backend webgpu --times 0,1,2 --width 640 --height 400 -o frames
```

Publish the exported shader as a shader part. Replace the definition with the pinned import returned by the registry, keeping the alias `Links`. A small example using a local shader follows.

```shapescript
define Mown shader {
 color .14 .36 .045
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base) {
  return base*(.88+.12*sin(12.*p.x+5.*p.z));
 }"
}
grass {
 type green
 size 6 8
 cup 0 0
 bunker -2 1 .6 1
 turfShader Mown
}
```

For a survey, keep the definition and replace the grass block with the following. Supply the normal terrain ZIP. The optional `turfClass` selects one mapped style after the terrain's surface remapping. Omit it to include rough, firstcut, fairway, green and tee.

```shapescript
terrain {
 heightMap "height.f32"
 surfaceMap "surface.u8"
 surface 2 firstcut
 turfShader Mown
 turfClass fairway
}
```

## Scope

- The custom shader owns the entire grass finish, including blade density, striping and motion. Built-in tufts are suppressed. Standard track darkening and blade flattening do not transfer to custom paint. Use scene time for animated shaders.
- Use GLSL shaders without texture, vertex deformation, displacement or scatter. For blades use `strands surface` to root them on the actual triangles. The regular shell and strand budgets apply.
- On grass, triangles touching the cup exclusion or sand remain with the original renderer. On terrain, triangles spanning other classes retain their survey appearance. This conservative boundary can become visible at coarse LOD. If the bounding rectangle exceeds 256 mask samples, the original paint is retained for that triangle.
- Terrain with layers pins up to four tiles to 64 subdivisions per side to keep roots attached. Larger surveys use adaptive terrain with the shader’s base pass and a warning. Use smaller patches for detailed close-ups.
