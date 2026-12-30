# WebGPU wind and swarm poses

The browser WebGPU View and the CLI WebGPU renderer evaluate wind on
animated grass and trees with at least 4,096 vertices. All leaf LODs read
the same position buffer. Shadow and reflection passes use that buffer too.
A live windbreak exposure function keeps the sheltered mesh on the CPU.

For swarms of 128 or more, the CPU computes the deterministic neighbour
simulation and caches fixed-step samples. On a step change the renderer
uploads only the two adjacent samples. Compute interpolates positions and
headings, computes tail beats from distance and builds each part's instance
matrices. A repeated time reuses the output. Tiny groups keep the CPU path.
Device limits and a shared 64 MiB cap bound the extra storage buffers.
A block that cannot fit keeps its CPU updates. Neither path changes the
clock or requires a network request.

## Try the local CLI

From the package root with Dawn installed beside the WebGPU sidecar:

```sh
p=scripts/experimental/fixtures/population
node dist/mulmo3d.mjs render "$p/Blades.shape" --backend webgpu --times 0,0.457,1 -o blades
MULMO3D_LOCAL_CROWD=1 node dist/mulmo3d.mjs check "$p/School.shape"
MULMO3D_LOCAL_CROWD=1 node dist/mulmo3d.mjs render "$p/School.shape" --backend webgpu --times 0,0.457,1 -o school
node scripts/experimental/verify-population.mjs dist/mulmo3d.mjs new-result-directory
```

The large school requires explicit local opt-in. Shared scripts and View
retain the 500 member limit. The local limit is 10,000 members and 10,000
member-seconds across the scene, so 2,000 members can last 5 s and 10,000
can last 1 s. Per-swarm duration, model complexity and neighbour visit caps
still apply. Use a wide spawn volume for high counts. Dense swarms can hit
the neighbour bound. These local scenes can be delivered as rendered images
or movies. Leave the variable unset when checking work for publication.

The verifier runs both paths, checks that the compute dispatches were
selected, compares RGB values at 640 × 360 and checks an exact rewind.
Set `MULMO3D_POPULATION_COMPUTE=0` to compare the CPU pose path using
the same WebGPU renderer.

## One local measurement

Apple M2 Max, Metal, Dawn 0.6.2, 640 × 360, 4× MSAA. Median elapsed
time per frame after the initial frame, ten samples from 0.1 through 1 s.
Both columns include pose update, drawing and RGBA readback. No PNG
encoding, initial scene setup or shader warmup is included.

| Scene                           | CPU pose + WebGPU draw | Compute pose + WebGPU draw |
| ------------------------------- | ---------------------: | -------------------------: |
| 40,000 blades, 200,000 vertices |                16.3 ms |                     3.1 ms |
| 10,000 members, two meshes each |                 8.4 ms |                     1.8 ms |

The school still paid about 0.9 s of setup in both runs, including CPU
simulation for motion bounds. The initial grass frame took 51.9 ms with
CPU pose and 65.9 ms with compute. These are single runs on one device.
To repeat with `webgpu` and `pngjs` installed under `$deps`:

```sh
for mode in 0 1; do
  MULMO3D_LOCAL_CROWD=1 POPULATION_COMPUTE=$mode node scripts/experimental/dawn.mjs "$deps" "runs-$mode" "$p/Blades.shape" "$p/School.shape"
done
```
