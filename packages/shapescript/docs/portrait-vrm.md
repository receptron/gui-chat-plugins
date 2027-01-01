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

## Yui character study

Run `node scripts/experimental/yui.mjs /tmp/Yui.html` from packages/shapescript and open the file locally. The procedural portrait has a swept bob, a knitted cardigan and six expression presets. Drag to orbit or select 横顔 to check the profile. 演技 plays a short facial performance. The body is static. The example is a hand-modelled study based on an original turnaround. It does not fit arbitrary images.

GLB 保存 exports the current pose as a static model with its feet at the origin. The face controls and animation stay in the page. Put the downloaded Yui.glb beside this example Yui.shape in your working directory.

```shapescript
background .76 .65 .56
camera {
 position -.42 1.57 1.1
 target 0 1.56 0
 fov .1
}
light { color 1 .9 .86 .57 }
light {
 position 3 6 5
 target 0 1.5 0
 color 1 .92 .85 .76
}
model "Yui.glb" {}
```

```sh
mulmo3d check Yui.shape --model Yui.glb
mulmo3d render Yui.shape --model Yui.glb --backend webgpu --width 640 --height 560 -o portrait.png
```

The CLI accepts one explicitly supplied local static GLB up to 12 MB with a matching basename for check, render and movie. Use embedded PNG for both renderers. Native WebGPU has no JPEG decoder. Check validates embedded image headers without decoding them. Replay HTML does not embed local GLB files.

## Motion study to follow

[Booca football export](https://github.com/marcohildebrandmh-ops/booca-all-sports/tree/main/export) pairs a 22-joint skeleton with phase markers, contact times and ball trajectories. Keep animation import separate from static GLB validation. Test a local retarget to a rigged humanoid using bind pose offsets and scale. Compare contact distance, foot sliding and landing height across two camera angles and on direct seek. Retain original keys and store corrections separately. Check attribution and third-party notices before distributing any adapted clips. No Booca assets are included.

## Still portrait review

See [the character plan](../PEOPLE-PLAN.md). Append `?still=0&samples=96` to the built Yui.html URL for a frontal portrait at 960 × 1056. Use 32 or 90 degrees for the three-quarter or side view. The static renderer integrates a disk of light directions and subpixel camera offsets in linear light. It uses the live geometry and runs entirely locally. Wait for `document.body.dataset.ready` before capturing the canvas. The standard interactive view uses simpler lighting.
