# Testing camera crossings

Use a saved ShapeScript camera pose to check a doorway, visibility boundary or
LOD transition for sudden changes. Inspired by [Afterlight's corridor
test](https://developers.openai.com/blog/building-afterlight-with-astra).
This runs locally in the same browser as `render`.

```sh
mulmo3d boundary demos/afterlight/Boundary.shape --axis z -o door-check
```

Place the camera exactly at the suspected discontinuity, or choose a camera
key with `--time 3`. The default time is 0 seconds. Set `--axis x` (default),
`y` or `z` for translation along a world axis. The default `--step 0.00001`
separates the central two samples by ten micrometres in a metre-scale scene.
Use a larger step where coordinate precision requires it. Translation holds
orientation fixed. The test repeats after turning 180° around camera-local Y.

Each direction samples offsets of −1.5, −0.5, +0.5, +1.5, +0.5 and −0.5
times the step. Scene time stays fixed. Film grain, motion blur and titles
are disabled. Keep the same CLI, browser, GPU, assets and resolution
(default `--width 640 --height 360`) for before/after runs.

The new output directory contains twelve frame PNGs, twelve absolute RGB
difference PNGs amplified 8×, and `boundary.json`. The command also prints
the report with the linked script digest, camera positions, directions,
vertical FOV in degrees, sampled time and metrics. Keep the input scene and
dependencies with the report to replay the same probe in a fresh directory.

- **crossing** compares opposite sides in each travel direction.
- **repeat** compares returns to the same pose to catch history dependence.
- **control** compares equal movements on each side to estimate ordinary
  parallax. These are informative and do not affect exit status.

A changed pixel differs by more than 8 of 255 in any channel. The report
includes the changed fraction, peak and mean absolute RGB differences in
8-bit levels and inclusive pixel bounds from the top left. Exit status is 1
if any crossing or repeat exceeds `--threshold 0.001` (0.1% of pixels), or
if execution fails. A flagged change warrants review. If control differences
are also large, try a smaller step. Large intentional motion, such as
`--step 0.02` in this demo, can also exceed the threshold.
