# Anime portrait controls

Place these optional settings on separate lines in `animeHead`. Start with
the same hair and lighting on two rigs and compare their profiles.

```shapescript
background .14 .2 .26
camera {
 position .5 1.46 1.45
 target 0 1.38 0
 fov .135
}
light { color 1 1 1 .6 }
light {
 orientation 0 .15 .22
 color 1 .85 .72 2
}
rig anime {
 orientation 0 .5 0
 outfit "casual"
 animeHead {
  cheeks .7
  jaw -.55
  pupil 1.25
  skinGloss .18
  build 1.12
  hair bob
 }
}
```

| Setting   | Range      | Default | Effect                                                                              |
| --------- | ---------- | ------- | ----------------------------------------------------------------------------------- |
| cheeks    | −1 to 1    | 0       | Hollow to full cheeks, changing width and relief below the eyes                     |
| jaw       | −1 to 1    | 0       | Narrow to square lower face, independent of the chin tip                            |
| pupil     | 0.6 to 1.5 | 1       | Pupil radius multiplier, leaving the iris and glints in place                       |
| skinGloss | 0 to 1     | 0       | Strength of the toon highlight from direct lights on exposed skin                   |
| build     | 0.8 to 1.2 | 1       | Torso and fitted outfit width and depth, tapering off toward the hips and shoulders |

Bone lengths, joint positions and custom attachments stay unchanged.
Check the fit of any added coat or belt after changing build. The
illustrated head keeps its original profile. Picture-painted eyes keep
their pupils and a flat picture face receives no highlights. For maximum
control use a procedural head.
