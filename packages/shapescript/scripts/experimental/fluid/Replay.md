# Replay a density grid in a scene

Run from the ShapeScript package. Only the first command needs a local WebGPU
adapter and the optional Dawn package. Use fresh output paths.

```sh
node dist/mulmo3d.mjs fluid-bake scripts/experimental/fluid/jade/wind.json -o wind.plm
node dist/mulmo3d.mjs render scripts/experimental/fluid/jade/Mist.shape --volume-cache wind.plm -o Mist.html
node dist/mulmo3d.mjs render scripts/experimental/fluid/jade/Mist.shape --volume-cache wind.plm --times 0,1,4,5 -o frames
node dist/mulmo3d.mjs render scripts/experimental/fluid/jade/Mist.shape --volume-cache wind.plm --backend webgpu --time 4 -o gpu.png
```

The HTML embeds gzip-compressed density and plays offline in a browser with
WebGL2 and gzip DecompressionStream. The same flag works with inspect and
movie. The cache stays local. A shared ShapeScript file without the cache
renders its procedural smoke or steam.

Use exactly one smoke or steam volume, without glsl or advection. Clouds
and fog can coexist with it. The volume's position and size place the whole
grid. Set its duration explicitly. Density multiplies extinction. Colour,
scattering, local lights and camera can change without recomputing the flow.
Wind, lift, obstacles and other motion belong to the simulation. For the
example, the six-unit box maps a sphere at (0.06, 0.02, 0) of radius 0.15
to (0.36, 0.12, 0) of radius 0.9. Moving the visible sphere alone will
break the match.

PLM1 stores 2–300 samples at 30 Hz on a cubic grid with side 32, 48 or 64.
Each byte represents density divided by 3, encoded as an unsigned normalized
value. The whole sequence resides in CPU memory (up to 75 MiB plus header).
Each renderer interpolates neighbouring frames into a single R8 texture
(up to 256 KiB), samples it trilinearly and holds the last sample. Seeking
uses local volume time and never steps the fluid solver. A shorter volume
duration freezes it earlier. There is no feedback from scene objects.

## Regression check

With Puppeteer and Dawn installed next to the built CLI, run
`node scripts/experimental/verify-plume.mjs dist/mulmo3d.mjs /tmp/mist-check`
from the package directory. Choose a fresh directory. The test generates
two density frames, checks three distinct samples and compares the PNG
after rewinding to a fractional frame on each backend. It also opens the
offline page and checks the same rewind in Chromium.

## Obstacles, heat and water

These examples run the solvers locally on WebGPU. Only the camera and
visible props live in ShapeScript. Keep the JSON settings with your scene
to reproduce the simulation. The caches contain samples at 30 Hz.

```sh
demo=scripts/experimental/fluid/jade
node dist/mulmo3d.mjs fluid-bake "$demo/forge.json" -o forge.plm
node dist/mulmo3d.mjs render "$demo/Forge.shape" --volume-cache forge.plm --backend webgpu --time 1 -o forge.png
node dist/mulmo3d.mjs fluid-bake "$demo/basin.json" -o basin.json.gz
node dist/mulmo3d.mjs render "$demo/Basin.shape" --vertex-cache basin.json.gz --backend webgpu --time 1 -o basin.png
```

- Use `medium` equal to `smoke` (default), `fire` or `water`. All use a
  fixed 60 Hz step. Set `grid` to 32, 48 or 64 and `frames` to 2–300.
- `obstacles` accepts up to eight static spheres `[x,y,z,radius]` or boxes
  `[x,y,z,width,height,depth]` in a unit cube centred at the origin. Each
  radius and half extent must be at least 0.02. Keep the entire obstacle
  inside the cube. The solver samples grid centres, so allow several cells
  per wall. Supply `[]` for an empty domain. Without `obstacles`, plumes
  retain the original single `sphere` setting. Water defaults to open water
  within a closed basin. Model the visible obstacles separately.
- Smoke and fire use 3D advection and projection. Even `iterations` from
  2 to 40 set pressure solve cost (default 20). Obstacles block normal
  velocities. Avoid covering the source near (0, −0.405, 0).
  Fire uses a pulsing heat source, faster buoyancy and nonlinear cooling.
  PLM1 stores its heat proxy as density. Use lights and warm scattering
  for the glow. This approximates flames without combustion chemistry.
- Water uses a damped linear shallow-water wave equation with reflecting
  walls. `drops` lists 1–32 impulses `[seconds,x,z,height]` rounded to
  simulation ticks. Apply before the last sample and outside solids. The
  absolute height limit is 0.08. A zero-time impulse starts after the
  initial still sample. The 1×1 surface lies in XZ at Y=0. The outline
  follows the grid intersection of each obstacle with this plane.
  The solver models ripples without overturning or spray. Use a
  `.json.gz` output without `--style` and stay within 800,000 vertex
  samples and 20 MiB uncompressed. Water accepts no wind or pressure
  iteration settings.

## Moving spheres (8.109)

Use these two matching pairs of local bake settings and visible props.
The orange sphere crosses the water, the gold sphere enters and resurfaces,
and a separate example pushes a plume aside.

```sh
demo=scripts/experimental/fluid/jade
node dist/mulmo3d.mjs fluid-bake "$demo/wake.json" -o wake.json.gz
node dist/mulmo3d.mjs render "$demo/Wake.shape" --vertex-cache wake.json.gz --backend webgpu --times 0.3,1.45,2.6 -o water-shots
node dist/mulmo3d.mjs fluid-bake "$demo/sweep.json" -o sweep.plm
node dist/mulmo3d.mjs render "$demo/Sweep.shape" --volume-cache sweep.plm --backend webgpu --times 1,1.5,2.4 -o smoke-shots
```

```json
{
  "medium": "water",
  "movers": [
    {
      "radius": 0.06,
      "keys": [
        [0, -0.4, 0.02, 0],
        [1, 0.4, 0.02, 0]
      ]
    }
  ]
}
```

Up to four spheres can coexist with static obstacles. Each sphere has a
radius of 0.03 to 0.25 and 2–32 keys of the form `[seconds,x,y,z]`.
Keep the entire sphere inside the unit cube, separate from other bodies.
Use times in [0,10], at least one 60 Hz tick apart, with speed up to
1.5 units/s. The centre moves linearly and holds the nearest endpoint
outside the track. Match each visible sphere with an `animate` using
`ease linear`, diameter twice the radius and the same key positions.
Scale both positions and diameter to match the volume. Specifying movers
suppresses the default plume sphere and default water drop. Explicit
`obstacles` and `drops` still work.

Gas projection uses the sphere velocity on moving boundaries and clears
density in solid cells. Water uses the Laplacian of a moving surface
pressure footprint scaled by immersion and downward entry speed. This
produces wakes and impact rings while keeping the replay mesh continuous
under the prop. The model omits spray, fully submerged flow and feedback
forces on the author-specified trajectory. All extra computation happens
during the local bake.
