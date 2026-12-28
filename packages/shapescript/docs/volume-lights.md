# Point lights in mist

Set `localLights 1` in a fog, steam or smoke volume to scatter light from scene point lights. The value scales the contribution from 0 (default, disabled) to 8. It leaves the surface lighting unchanged. Try [two lanterns](../demos/volume/Lanterns.shape) and compare with `localLights 0`.

```shapescript
light {
  position -2 1.45 0
  color 1 .24 .03 12
  falloff 2 5
}
volume {
  type fog
  position 0 2 0
  size 12 5 6
  density .075
  localLights 2
}
```

The renderer takes the first two visible positive-intensity point lights in scene traversal order on the camera's layers. It samples world positions once per shutter pose, including for reflected views. Distance, decay, range, color and the volume's anisotropy affect each sample. The attenuation is capped near each source. Transmission toward a lamp is estimated from the density at the sample. This approximation omits occlusion along the lamp ray, so light may leak through walls. Spotlights and cloud lighting are outside this option.

Enabling this on any volume disables temporal accumulation for the volume pass to avoid trails behind moving lights. Higher spatial quality can reduce visible noise.
