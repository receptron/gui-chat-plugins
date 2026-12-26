# Compacting a standalone ShapeScript source

Run the optimizer on a local scene or an individual part before sharing it.

```sh
mulmo3d optimize scene.shape -o out.shape
```

The input must be a regular UTF-8 file up to 4 MiB. The output path must be new.
Keep the original for editing. The command prints a JSON report with
`beforeBytes`, `afterBytes`, `savedBytes` and `packedMeshes`. A zero saving is valid.

The optimizer shortens redundant spaces and numeric literals outside quoted
strings and comments. It preserves line breaks and attribution comments.
Adjacent numeric `vertices` and `faces` blocks are eligible for an embedded
M3D1 `geometry` literal when the result is shorter. This preserves indices,
triangle order, UV seams and the float32 vertex values used by the renderer.
It leaves the original number of newlines after a packed block so subsequent
diagnostics still refer to the same lines.

Each proposed rewrite is parsed and compared to the original syntax tree.
The comparison ignores diagnostic columns and compares indexed vertex data
at the renderer's float32 precision. A rewrite that fails verification is
discarded. This checks source equivalence only. It does not evaluate the
scene, render pixels, merge meshes, reduce polygon counts or resize images.

No parts, images or geometry files are fetched. The command never consults
the part cache. Optimize individual part sources before assembling imports.
An external geometry reference needs to be bundled first. Texture filenames
are retained and still require the same assets when the result is drawn.
