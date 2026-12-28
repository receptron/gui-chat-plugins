# Check framing at chosen times

Use `contract` to keep a named subject in frame while editing a camera move.
The default check builds a local scene once in Node. It needs no browser,
network, part cache or remote service. Supply a self-contained UTF-8 script
with an explicit camera and unique subject names.

Save this as `scene.shape`.

```shapescript
camera {
 position 0 0 5
 target 0 0 0
}
animate {
 name "Hero"
 key 0 position 0 0 0
 key 2 position 1 0 0
 cube
}
```

Save this as `shots.json`.

```json
{
  "width": 960,
  "height": 540,
  "duration": 2,
  "shots": [
    {
      "subject": "Hero",
      "times": [0, 1, 2],
      "margin": 0.1,
      "minHeight": 0.19,
      "maxHeight": 0.2,
      "centerX": [0.45, 0.61],
      "centerY": [0.49, 0.51]
    }
  ]
}
```

```sh
mulmo3d contract scene.shape --spec shots.json
mulmo3d contract scene.shape --spec shots.json --json
```

The cube should pass at all three times. Move its last key to X = 3 and run
the command again. The last sample should fail the centerX check. A failed
contract gives a nonzero exit status. JSON includes the SHA-256 digest of the
source file as read, actual duration, global issues and individual sample
results. Each sample gives its subject, time, issues and projected bounds
`[left, top, right, bottom]`. A null box signals a failed measurement.

## Specify the checks

- `shots` must contain at least one check. Only `subject` and a nonempty
  `times` array are required on each. Use a ShapeScript `name` on a shape
  or group. Unknown and ambiguous names fail.
- Times are seconds from the timeline start. The end is included. A static
  scene has only time 0. Camera keys alone do not set the motion duration.
  Set optional `duration` to assert the total duration within one microsecond.
- Coordinates are fractions of the image, measured from the top left.
  All four sides must fit the frame. `margin` defaults to 0 and must be
  below 0.5. A margin of 0.1 reserves 10% of the width at each horizontal
  edge and 10% of the height at each vertical edge.
- `minHeight` and `maxHeight` constrain the fraction of frame height.
  `centerX` and `centerY` constrain the center of the projected box on
  each axis. Each inclusive range defaults to 0 through 1.
- The default aspect uses 960 by 540 pixels. Each dimension must be an
  integer from 1 to 8192. Allow up to 256 subject/time pairs in a spec of
  at most 1 MiB.

## Inspect occlusion and image quality

The check projects local bounding boxes into the camera at each requested
time. A long rotated shape can leave empty corners in its box. A box crossing
the camera depth limits fails. Only sampled instants are tested. Occlusion,
shader displacement, screen overlays, blur and focus can affect the picture.

Use a local browser for object ID counts and an optional visual report.

```sh
mulmo3d contract scene.shape --spec shots.json --min-pixels 100 --html review.html
```

The threshold applies to every sample. Choose a new HTML file name each
time. Previews allow up to 4096 pixels per side and 32 million pixels
across the distinct sample times. Check transparency and focus visually.

Counts include the named subject's descendants in the nearest-surface ID pass.
The standalone report embeds PNGs and needs no server or JavaScript. Times
beyond the scene duration fail without rendering those samples.

## Fit a static camera

Run from the package directory with a fresh output path.

```sh
mulmo3d reframe demos/reframe/train.shape --spec demos/reframe/train.json -o fixed.shape --attempts 8 --min-pixels 250 --max-frames 3
```

The command adjusts the target and vertical field of view while keeping the eye fixed.
Supply one static camera with only literal position, target and fov on separate lines.
For each proposal the CLI rebuilds the projection at every specified time.
It stops on a pass, repeated source, an infeasible adjustment or the attempt limit.
A shot that already passes keeps its source verbatim. The search is heuristic and
can fail even if another framing exists.

With `--min-pixels`, a geometrically passing result must also pass an object-ID
check at every requested time in Chromium. Budget one frame per distinct time.
An insufficient frame budget stops the check before rendering. Occlusions
may require manual staging. The JSON result reports elapsed milliseconds,
inspected frames and the attempt history. A failed check writes no scene.
An existing output is never overwritten.

Use `contract scene.shape --spec shot.json --html review.html --only-failures`
to render previews only at times with issues. Geometry is checked at all times.
A clean geometry-only review skips Chromium entirely. With `--min-pixels`
the CLI still inspects object IDs at every valid time to detect occlusion.
The JSON fields `inspectedFrames` and `previewFrames` count those passes separately.
