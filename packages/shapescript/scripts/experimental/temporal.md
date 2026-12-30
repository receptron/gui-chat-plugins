# WebGPU temporal filtering

The View supplies the previous playback time to the lens pass. With temporal
filtering enabled, consecutive frames reuse HDR colour and depth before bloom
and grading. Camera pans, turns and gentle zooms reproject each pixel into the
previous view. Each of the four neighbouring samples contributes only if the
projected depth matches to within 1% in eye space. Sky and geometry never mix.
The current 3×3 colour range bounds the result. Independently moving objects
have no motion vectors, so similar-depth surfaces can still leave trails.

A jump of one scene unit, a turn of about 15 degrees, a zoom change of 5%,
a projection type change, a gap over 150 ms, a seek or a resize starts fresh.
Moving 4× MSAA frames skip jitter and suppress history at high-contrast edges.
CLI draws without a previous time skip the resolve entirely.

From the package directory, use the optional Dawn installation described in
[the benchmark instructions](README.md) for the pixel check.

```sh
DAWN_DEPS="$D/deps" node --test scripts/experimental/temporal*.test.mjs
```

The pixel check pans by one pixel across a thin stripe, then repeats with a
foreground surface removed. Both single sampling and 4× MSAA must blend the
first case and match an independent frame in the second.
