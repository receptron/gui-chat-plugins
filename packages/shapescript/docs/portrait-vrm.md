# Local portrait study

From packages/shapescript run `node scripts/experimental/portrait-vrm.mjs /tmp/VRM.html` and open the generated file in a browser. The page bundles the viewer. Supply your own licensed VRM with embedded textures using VRM を開く. The page makes no network requests. Keep sharing permissions in mind before distributing a capture.

Use WebGPU for the first comparison and WebGL to check rendering differences. The studio opts into experimental VRM 0.x loading alongside VRM 1.0. The default loader still requires VRM 1.0. Inspect the profile and three-quarter view as well as front views. Available expressions depend on the avatar.

The built-in rig is the starting view. Return to it with 標準リグに戻す. Use 参考画を顔に重ねる to align a local reference with the portrait. Adjust opacity, scale and translation and compare the eye line, nose, lips and chin. PNG export captures the two rendered views without the reference. The overlay does not change geometry.

## Modelling next steps

The [Anime Character AI Guide](https://github.com/toyxyz/Anime-Character-AI-Guide/blob/main/Guide.md)
and its [Face Lab fitting notes](https://github.com/toyxyz/Anime-Character-AI-Guide/blob/main/Face_Lab/README.md)
suggest a useful workflow for a future character asset.

1. Record landmarks in aligned front and side references. Keep the observations separate from editable fit settings and solved geometry.
2. Fit a licensed base cage, subdivide once, measure the silhouette again and inspect an unseen three-quarter angle.
3. Check eyelids against the eyeballs during blink and gaze, and check the lip seam in a smile and open-mouth pose. Reopen the exported asset and compare those poses.
4. Verify skeleton, expression names and weights in the VRM viewer. A GLB with shape keys alone does not provide those VRM mappings.

No Face Lab models or code are bundled.
