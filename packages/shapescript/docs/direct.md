# Compare camera and lighting alternatives locally

With the WebGPU CLI sidecar and Dawn installed, run from the package directory.

```sh
mulmo3d direct demos/review/DuskTrain.shape --spec demos/reframe/train.json -o train
```

Open `train/index.html` to compare the train at 0, 1 and 2 seconds. Each
take has its own ShapeScript and PNGs. The JSON report on stdout and in
`report.json` includes source hashes, warnings and measurements. Read the
warnings and review the contact sheet before adopting an edit. The original
file stays untouched. Choose a new output directory for each run.

Use the [shot contract](contract.md) format. Give each subject a unique
name and supply a static camera with literal position, target and fov
on separate lines. The search starts with the original, adjusts framing
and tries horizontal orbits of ±32° and ±58°. If the best eligible camera
leaves the subject dark, it tests two fill strengths. In a bright scene
without postprocessing it can try reduced exposure.

Every subject must meet its geometric constraints and show at least
`--min-pixels` (default 16) visible pixels including children at every
specified time. The score weights visible coverage of the projected box
at 65% and luminance agreement at 35%. Each stop from `--target-luma`
(default 0.18) halves luminance credit. The final score averages the worst
sample with the sample mean. This can favor broadside views and brighten
intentional silhouettes. It cannot judge narrative intent.

The default `--max-frames 24` counts rendered views across takes, with
up to 96 views and 2,073,600 pixels per view. Each also needs inspection
passes. Incomplete takes are skipped. If none qualify, exit status is 1
and the report and gallery explain the failures. Only a qualifying take
produces `selected.shape`. No server calls or automatic publication.
