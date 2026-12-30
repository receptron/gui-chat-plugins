# Strands on curved surfaces

Use WebGL for this effect. The MCP View keeps WebGL active when a model
contains shell or strand instances, even when the current camera hides them.
An explicit CLI render with `--backend webgpu` can still produce an
approximate image with a warning. Its shader translation cannot reproduce
the layered coverage, growth or matching shadows. Use the default WebGL
renderer for final frames.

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
