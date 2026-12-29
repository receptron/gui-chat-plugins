# Buoyancy on animated water

From 8.82, use the bundled solver on a scene with one horizontal water
surface and a physics block containing boxes. Run locally from the package
directory after building the CLI.

```sh
node dist/mulmo3d.mjs bake-physics demos/physics/buoyancy.shape --engine buoyancy --fps 30 -o lake.physics
node dist/mulmo3d.mjs render demos/physics/buoyancy.shape --physics lake.physics -o lake.html
```

Set the box dimensions in metres and mass in kilograms. A 1 × 0.2 × 1 m
box weighing 50 kg settles 5 cm deep on still water. At 150 kg it settles
15 cm deep. Above 200 kg it sinks. Fixed boxes can act as obstacles.
The solver samples the analytic swell at four points per moving box, including
the water speed and physics start offset. It applies lift and vertical drag
at 240 Hz alongside cannon-es contacts. Only the resulting poses are needed
for playback. Rebake after changing water or physics settings.

Use stationary horizontal sheets, downward gravity and mostly upright boxes.
The vertical columns approximate displacement under small tilts. The analytic
surface can differ slightly from the tessellated mesh. Probes outside the
sheet provide no lift. GPU wave fields, masked puddles, shader ripples,
capsizing and feedback into the water are outside this model.

## Floating balls

From 8.83, use `ball` alone or with boxes. Save this as `buoy.shape`.

```shapescript
water {
 size 6 6
 amplitude .06
 duration 4
}
physics {
 duration 4
 ball {
  position 0 .3 0
  radius .2
 }
}
```

```sh
node dist/mulmo3d.mjs bake-physics buoy.shape --engine buoyancy --ball-density 750 -o buoy.physics
node dist/mulmo3d.mjs render buoy.shape --physics buoy.physics -o buoy.html
```

All balls in the take share one density in kg/m³ (50 to 25,000). Their
collision mass is density times sphere volume. The default of 500 gives
half immersion at rest in fresh water (1,000 kg/m³). At 750, three quarters
of the volume settles below the surface. Above 1,000 the balls sink.
The solver samples the water level at each ball's centre and uses the
submerged spherical cap for lift, so waves much shorter than the diameter
can give inaccurate results. Vertical drag and lift act through the centre.
Use `--json` to record `ballDensityKgPerM3` and rebake after a density change.

## Currents and vortices

From 8.84, add a steady world-space flow to a local buoyancy bake.

```sh
node dist/mulmo3d.mjs bake-physics buoy.shape --engine buoyancy --current .12,-.04 --vortex 1,0,1,.45 --json -o drift.physics
```

- `--current VX,VZ` sets horizontal water velocity in m/s, up to 50 m/s.
- `--vortex X,Z,R,V` centres a swirl at X,Z in metres. Its tangential
  speed is zero at the centre, peaks at radius R and decays outside.
  Positive V pushes a body on the +X side toward +Z. Negate V to reverse
  direction. Use a positive radius, coordinates and radius within a million
  metres, and a signed speed between −50 and 50 m/s.
- Both options add their velocity fields. Submerged probes experience
  horizontal drag relative to the flow. A box can turn as its four probes
  encounter different velocities. The ball samples at its centre.
  Outside the sheet there is no drag. Omit both flags to retain the
  original free horizontal motion. Use `--current 0,0` for drag in still water.

The flow changes baked poses only. The visible water shader and swell
remain independent. A vortex does not pull objects inward or constrain
them to a circle. The JSON report records the supplied `waterFlow` settings.

## Original four-probe experiment

The TypeScript solver example imports engine internals from the [source tree](https://github.com/receptron/gui-chat-plugins/tree/shapescript-v8.81.0/packages/shapescript/demos/physics). From a built checkout in packages/shapescript, run

```sh
yarn tsx demos/physics/buoyancy.ts board.physics
node dist/mulmo3d.mjs render demos/physics/buoyancy.shape --physics board.physics -o board.html
```

The orange board drops onto the animated water. Four probes sample the
actual deformed triangle mesh at 90 Hz. Each contributes the weight of
displaced water and drag proportional to draft and relative vertical speed.
A semi-implicit Euler step integrates heave, pitch and roll. The probes are at
±1/√12 of each span about the center to match the second moments of a
rectangular waterplane. At rest on flat water, 21 kg displaces 21 litres,
giving 7 cm of draft on the 75 × 40 cm board.

The 30 Hz take plays offline. Keep the dimensions and mass in sync with
the demo constants and rebake after changing the water. The rigid bake
signature does not track swell settings.

This small-angle experiment fixes horizontal position and yaw. It excludes
capsizing, current, short shader ripples and feedback into the water.
See `demos/physics/float.ts` for the simpler kinematic comparison.
