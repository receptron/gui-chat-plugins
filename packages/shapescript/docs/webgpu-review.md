# Inspecting a WebGPU shot

Use the local CLI with Dawn. The renderer and all evidence stay on the
author's machine. Try [Eclipse](../demos/review/Eclipse.shape).

```sh
mulmo3d render demos/review/Eclipse.shape --backend webgpu --times 0,1,2,0 --evidence --preview review.html -o frames
mulmo3d inspect demos/review/Eclipse.shape --backend webgpu --time 1 --json
```

Open the report and select Amber. At 0 seconds the sphere is visible.
At 1 second the orange point identifies a pixel where Pillar hides Amber.
At 2 seconds Amber lies outside the frustum. The last shot compares its
PNG hash with the first shot. The HTML draws its annotations separately.

For a machine review, read each JSON beside its PNG. Match `objectId` and
`frontId` to the frame's objects. Check intended visibility at that time
before changing anything. `checks` suggests a camera adjustment for a
named subject outside the view or visible in fewer than nine pixels.
A visible subject covering at least 64 pixels with mean linear luminance
below 0.005 prompts a lighting check. A repeated timestamp with a different
PNG prompts a fresh-process comparison. Preserve deliberate silhouettes,
exits and occlusions. Render the same times after editing and compare
pixel counts, bounds, luminance and the original composition.

The CLI draws a single-sample ID buffer at the colour pose. A second pass
without visible surfaces confirms occlusion only where a hidden object
reappears behind a foreground ID. Zero pixels alone are inconclusive.
The mask uses original geometry and approximates transparency and custom
vertex programs. It excludes overlays and volumetric effects. Luminance
samples the final colour under that mask, including postprocessing.
`exposure` records the authored exposure before automatic gain.
Passes and supersampling cannot be combined with evidence.
`inspect` and `--evidence` opt into extra draws and readback. Normal
playback and rendering pay no ID pass cost.

To rerun the integration test, set `MULMO3D_GPU_CLI` to the built
`mulmo3d.mjs` with its matching sidecar and webgpu package, then run
`node --test scripts/experimental/webgpu-evidence.test.mjs`.
