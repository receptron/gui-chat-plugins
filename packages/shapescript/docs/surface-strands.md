# Strands on curved surfaces

WebGPU and WebGL draw individual fibres near the camera, switch to shells
at middle distance and show the base alone farther away. Use the same
material on both backends. When the WebGPU module is available, the MCP
View automatically tries WebGPU for scenes with shells or strands. WebGL
keeps the scene visible during startup and if WebGPU fails.

Open [Velvet.shape](../demos/materials/Velvet.shape) to see short fibres on an
ellipsoid. Move the camera back along Z to 5 for shells or 9 for the base.
The distances in `lod 3.5 7` are measured from the mesh's bounding box.

Use `strands surface` in a six-argument Surface shader with `shells`,
`thickness`, `maxWidth` and a positive near distance in `lod`. The mesh needs
one material and static geometry with normals. Set the first number in
`params` to at least 1. For example, 20 gives about 400 candidate roots per
square model unit. Roots are distributed by scaled triangle area. Rebuilding
the same geometry produces the same roots. Changing the triangulation can
move them. Add `surfaceMask up` to the shape to keep roots where the
interpolated normal's Y component exceeds 0.5.

At close range the renderer draws crossed ribbons along the surface normal.
Both `grow` and `shade` receive that normal and the fixed root position in
the shape's axes. A grow function returns a bend in those axes and a half
width. For example, a negative multiple of `n` shortens the fibre. Keep
`maxBend` and `maxWidth` in model units.

At middle distance the shader's coverage controls the shells. Choose a
pattern with a similar density and colour to the ribbons. The two patterns
are sampled independently, so the switch may be visible. An empty patch or
a patch exceeding the remaining scene budget falls back to shells. The
50,000-root limit is checked before masking each patch. For regularly
spaced roots on cube tops, keep using `strands gridXZ`.

## Check growth and shadows

[WindShadow.shape](../demos/materials/WindShadow.shape) uses `strands gridXZ`
with five segments per blade and a four-second wind cycle. The sand-coloured
slab catches the moving shadows. From the ShapeScript package directory,
render opposite phases with the same camera and light.

```sh
for backend in webgpu webgl; do
  for t in 1 3; do
    node dist/mulmo3d.mjs render demos/materials/WindShadow.shape \
      --backend "$backend" --time "$t" --width 720 --height 510 \
      -o "wind-$backend-$t.png"
  done
done
```

Check that the roots stay fixed while the tips and the fine edges of their
shadows change direction together. At 4 seconds both should return to their
positions at 0 seconds. For the same motion at middle distance, the example
applies the wind offset to the coverage pattern in `shade` as well as the
blade vertices in `grow`.
