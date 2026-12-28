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

Set `leafPixels` between 0 and 64. Omitting it or using zero keeps full geometry. The renderer estimates the average width of a spray at its base in framebuffer pixels, projected at the tree block's origin. Below the threshold it draws approximately half the sprays. Below half the threshold it draws about one quarter. A stable per-placement offset of up to 12% spreads the discrete changes. A block with `count` shares one decision across its trees. A bare winter oak or birch keeps all its branches.

Use smaller values if crown density changes are conspicuous. Changing the viewport height or field of view affects the decision. The same seed preserves the same subset when returning to a shot. Index lists share positions, normals and colors, so animated branches and foliage remain synchronized. This saves submitted triangles and adds two index lists. Wind still updates all vertices.

For larger distances, put a static tree with `leafPixels` inside `impostor` and choose the whole-tree threshold separately. The atlas is always generated from the full crown. In `scatter`, each placement chooses its own density and the atlas is shared.
