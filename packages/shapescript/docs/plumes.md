# Rising smoke and steam

Try [RisingSteam](../demos/volume/Steam.shape) with WebGL or WebGPU.

```sh
mulmo3d render demos/volume/Steam.shape --times 0,1,2,1 --evidence --preview steam.html -o steam
```

Set `advection 1` inside a built-in smoke or steam volume to let wind carry
the plume away from a fixed source at the bottom center of the box.
Increase `lift` to move faster, `swirl` to bend the plume and `noiseScale`
to broaden the eddies. Horizontal wind and shear can carry the plume
outside the box. Leave enough room around the source. The sum of lift
and vertical wind must be positive.

Positive advection values up to 1 enable transport and control how strongly
eddies affect the flow and width. Zero or omission uses the original
density field. Each sample traces back four steps through an analytic
velocity field, using height divided by rise speed for the travel time,
capped at 12 seconds. Seeking needs no prior frames. This approximation
does not simulate pressure, obstacles or interactions between plumes.
Custom density functions supply their own motion.
