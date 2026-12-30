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
