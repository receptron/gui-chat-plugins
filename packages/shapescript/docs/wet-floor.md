# Wet paving and blurred mirrors

Use one optical `surface` across a floor. A seeded mask divides its local plane into dry paving and reflective patches. [WetFloor.shape](../demos/afterlight/WetFloor.shape) shows a passing train reflected in the platform at 4 seconds.

```shapescript
export define Asphalt surface {
 color .042 .054 .087
 roughness .41
 reflection .39
 reflectionBlur .31
 wetness .58
 puddleScale 1.12
 seed 42
}
surface Asphalt {
 size 12 8
}
```

| Control          | Range      | Default | Effect                                                                                                                                                        |
| ---------------- | ---------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wetness`        | 0–1        | 1       | 0 gives a dry, rough floor. 1 covers the whole plane. Intermediate values move the waterline through the seeded pattern. They are not exact area percentages. |
| `puddleScale`    | .001–10000 | 1       | Length of the largest noise cells in local surface units.                                                                                                     |
| `reflectionBlur` | 0–1        | 0       | Softens the captured image when `reflection` is positive. Try .2–.4 for paving. `roughness` still controls lighting highlights.                               |

Changing `seed` changes both patches and drop positions. The patch mask stays still during playback. It attenuates reflection, refraction, ripple normals and foam. Dry areas keep the surface color and a roughness of at least .82. The mask leaves geometry, opacity and falling streaks alone. Keep `amplitude` at zero for a level floor.

Reflection updates with the camera and scene. The filter reads nine taps from the existing planar capture, using mip levels for wide blur. Volume-composited reflections use a narrower single-level filter. A dry sheet skips both planar captures. As with other optical surfaces, nested reflections are suppressed and the reflective side faces local +Y.
