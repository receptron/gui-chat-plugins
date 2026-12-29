# Cloth over a moving sphere

Run these commands in the ShapeScript package after building the local CLI.
Use a new output path on each run.

```sh
../../node_modules/.bin/tsx demos/physics/drape.ts drape.json
node dist/mulmo3d.mjs render demos/physics/drape.shape --vertex-cache drape.json -o drape.html
node dist/mulmo3d.mjs render demos/physics/drape.shape --vertex-cache drape.json --times 0,1.5,2.25,3.8,1.5 -o frames
```

The orange sphere pushes the hanging fabric towards the camera and recedes.
Look for the lifted hem at 1.5 seconds, the trailing fold at 2.25 seconds and
the fabric settling once the sphere has left. The repeated 1.5-second
sample tests a reverse seek.

The [local solver](../demos/physics/drape.ts) pins the top row of a
37 × 25 grid. It predicts motion under gravity at 90 Hz, projects stretch,
shear and bend constraints, then pushes penetrating vertices out of the
sphere after each sweep. One second of settling precedes the four-second
recording. The cache contains 121 frames at 30 Hz and a single fixed set
of 1,728 triangles. The [scene](../demos/physics/drape.shape) supplies the
sphere and its linear keys. Changing its path requires updating the
solver's centre function and baking again.

The prescribed sphere has radius 0.42. A 0.012 clearance allows for the
triangles cutting across the contact surface and for interpolation. The
regression test checks triangle distances at 60 Hz for this path. This
example omits self-collision, tearing, friction and feedback forces on the
sphere. Playback runs entirely from recorded positions.
