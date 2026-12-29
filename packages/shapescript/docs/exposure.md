# Exposure changes during a shot

Use the scene clock for a move from a dim room into daylight.

```shapescript
postprocess {
 tone aces
 exposure 2
 exposureKey 2 2
 exposureKey 4 .5
}
sphere
```

The first two seconds hold at 2. The next two seconds lose one stop per
second, passing through 1 at three seconds, then holding at 0.5. Seeking
and reverse playback evaluate the same curve. Keys use absolute seconds
(0–3600) and absolute exposure (0.01–16). Use up to 256 keys in increasing
order. A key at zero replaces the initial value. The final key can extend
scene duration. Omitting keys leaves exposure fixed.

## Find starting values

Start with a static exposure in a postprocess block on an animated scene.

```sh
mulmo3d benchmark scene.shape --meter --times 0,1,2,3,4 --json
```

Copy the lines from `drawing.suggestedExposureKeys` into the block, preview
the shot and adjust to taste. The CLI skips the warmup and measures the
output without overlays. It suggests half the correction toward 18% linear
luminance, limited to two stops from the initial setting and two stops per
second between samples. An initial sample at zero may change the starting
exposure. A bright sky or dark background can skew the mean. Tone mapping
and clipping also affect the estimate.

Suggestions require at least two increasing sample times within the animation
and no existing exposure keys. The command leaves the source unchanged.

## Keep a small bright sky from dominating the shot

The same `--meter --json` run also returns `drawing.trimmedExposureKeys`
when key suggestions are available. Compare these with the default
`drawing.suggestedExposureKeys` before choosing one set. Both use the same
rate and exposure limits. The alternative uses the middle 80% of samples
ranked by luminance, reducing the influence of a few bright windows or
deep shadows. A sky that covers much of the frame can still affect the
result. Check the subject in a preview before applying keys.

The HTML report shows **Trimmed Y** beside **Mean Y**. Each frame uses a
1,024-bin histogram and weights the boundary bins proportionally. No extra
frames are drawn. Brightness trends and stop changes still use the full mean.
