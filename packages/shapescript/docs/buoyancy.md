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
sheet provide no lift. Balls, GPU wave fields, masked puddles, shader ripples,
currents, capsizing and feedback into the water are outside this model.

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
