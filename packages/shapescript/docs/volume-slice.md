# Cloud cross sections

From the ShapeScript package after building the CLI, run either example and open the resulting HTML in a WebGL 2 browser. The file contains the selected volume, shaders and viewer and works offline.

```sh
node dist/mulmo3d.mjs volume-slice demos/volume/Thunderhead.shape -o storm.html
node dist/mulmo3d.mjs volume-slice demos/volume/CumulusStudy.shape -o cloud.html --volume 1 --axis x --at .4 --time 2
```

Choose an axis perpendicular to the slice (default Z). Move the slider from 0 at the low face to 1 at the high face (default 0.5). The arrows identify the horizontal and vertical axes. The two panels follow the same plane through the cloud.

- Blue shows the raw density grid before the density multiplier. Built-in clouds use a linear scale from 0 to 1. Extended GLSL clouds use a logarithmic scale from 0 to 32.
- Gold shows light transmission from 0 to 1. The selector switches among the four channels in the renderer’s lighting grid. Compare direct sun and open sky to see where overhead cloud blocks the sky even when a low sun reaches the slice.

`--volume` counts scene volumes from 1 in declaration order, including fog. Only clouds with baked grids support this view. Fog, steam, smoke and short-form GLSL volumes have no matching pair of grids. The input should be a self-contained scene.

The report bakes the selected cloud alone at its requested quality. Built-in grids are static. The renderer adds wind and close-up detail during camera shading. For extended GLSL, `--time` sets the bake time in seconds, starting at 0 and capped at the volume duration.
