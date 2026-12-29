# Ember Cells

Convert a local PLM1 density bake to a ShapeScript vertex animation. From this directory, with the CLI built and the optional Node WebGPU adapter available for the first step, run

```sh
node plume-bake.mjs /tmp/plume.plm 180 48
node plume-cells.mjs /tmp/plume.plm /tmp/EmberCells.json.gz 3
node ../../../dist/mulmo3d.mjs render EmberCells.shape --vertex-cache /tmp/EmberCells.json.gz -o /tmp/EmberCells.html
```

Open the HTML offline or pass the same pair to the CLI for WebGL or WebGPU frames. The ShapeScript file supplies the stage. Keep the cache alongside it. No server or solver is required for playback.

The optional stride (1–30, default 3) samples every third 30 fps frame by default and always keeps the final frame. Each of 16³ blocks has a fixed octahedron whose centre follows its density centroid with a small fixed jitter. Radius and colour encode mean concentration. Empty blocks collapse. This is a stylized visualization. The spherical obstacle may intersect the edges of nearby cells. Under the 480,000 vertex sample budget the converter retains blocks in descending peak sample order and reports omissions. It rejects empty clips, a single frame, oversized input and decoded JSON above 20 MiB. Outputs require a fresh path.
