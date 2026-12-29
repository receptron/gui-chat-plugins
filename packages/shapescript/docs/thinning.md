# Projected leaf density

```shapescript
tree {
 type oak
 height 5
 seed 37
 leafPixels 3
 wind .3
}
```

Set `leafPixels` between 0 and 64. Omitting it or using zero keeps full geometry. The renderer estimates the average width of a spray at its base in framebuffer pixels, projected at the tree block's origin. Below the threshold, each step removes one spray per group of eight. For example, with `leafPixels 3`, thinning begins below 3 pixels. It removes another eighth every 0.375 pixels until a quarter of the sprays remain below 1.125 pixels. A stable per-placement offset of up to 12% spreads the discrete changes. A block with `count` shares one decision across its trees. A bare winter oak or birch keeps all its branches.

Use smaller values if crown density changes are conspicuous. Changing the viewport height or field of view affects the decision. The same seed preserves the same subset when returning to a shot. Index lists share positions, normals and colors, so animated branches and foliage remain synchronized. This saves submitted triangles and adds six index lists. Wind still updates all vertices.

For larger distances, put a static tree with `leafPixels` inside `impostor` and choose the whole-tree threshold separately. The atlas is always generated from the full crown. In `scatter`, each placement chooses its own density and the atlas is shared.

## Smooth the transition

Add `leafFade 1` to the tree above to narrow each departing group of
sprays to its centreline before removing the triangles. At `leafPixels 3`
the first transition starts at 3.375 projected pixels and ends at 3,
before the placement offset. Branches and the last quarter of foliage
keep their width. The transition uses projected width alone, so a camera
can move backwards or jump directly to any shot. Paired vertices share
the same wind phase during bending. The rest pose of the full tree still
supplies the impostor atlas.

This option requires positive `leafPixels` and is off by default. The
six transitioning levels each store one relative position morph target
(72 additional CPU bytes per source vertex in total). These levels draw
separately for each placement. Use fading on prominent trees and retain
the default batched steps for large forests. Trees in one `count` block
still share one transition.

## Save a calibrated prototype

From this package after building the CLI and setting up Chromium, run

```sh
node scripts/calibrate-impostor.mjs --views 9 --apply Oak.shape -o oak.html
```

The default input is the oak in Grove.shape. To measure another tree, put just its static tree block in a file and pass the path before the options. `--apply` writes a checked standalone impostor block with the same prototype, resolution and view grid. It keeps the largest tested diameter that passed at every smaller sample and every tested angle. If the smallest fails, the saved block sets `pixels 0`. The report and recipe require new paths. Copy the block into a scatter prototype to share the atlas. This calibrates the whole-tree switch. Keep `leafPixels` off while measuring a full-resolution reference, as leaf thinning changes that reference.
