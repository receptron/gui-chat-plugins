# A buoyant board on the CPU swell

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
