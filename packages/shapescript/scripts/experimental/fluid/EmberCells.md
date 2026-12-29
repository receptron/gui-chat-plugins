# Ember Cells

Convert a local PLM1 density bake to a ShapeScript vertex animation. From this directory, with the CLI built and the optional Node WebGPU adapter available for the first step, run

```sh
node plume-bake.mjs /tmp/plume.plm 180 48
node plume-cells.mjs /tmp/plume.plm /tmp/EmberCells.json.gz 3
node ../../../dist/mulmo3d.mjs render EmberCells.shape --vertex-cache /tmp/EmberCells.json.gz -o /tmp/EmberCells.html
```

Open the HTML offline or pass the same pair to the CLI for WebGL or WebGPU frames. The ShapeScript file supplies the stage. Keep the cache alongside it. No server or solver is required for playback.

The optional stride (1–30, default 3) samples every third 30 fps frame by default and always keeps the final frame. Each of 16³ blocks has a fixed octahedron whose centre follows its density centroid with a small fixed jitter. Radius and colour encode mean concentration. Empty blocks collapse. This is a stylized visualization. The spherical obstacle may intersect the edges of nearby cells. Under the 480,000 vertex sample budget the converter retains blocks in descending peak sample order and reports omissions. It rejects empty clips, a single frame, oversized input and decoded JSON above 20 MiB. Outputs require a fresh path.

Set the size multiplier (0.1–3, default 1) after stride. A final JSON palette accepts 2–8 linear RGB triples with components in 0–1. Stops are equally spaced over mean density from 0 to 1. Higher densities use the final stop. Omitting the palette retains the original blue-to-amber curve. For example, smaller crystals can transition from indigo to jade to pale gold.

```sh
node plume-cells.mjs /tmp/plume.plm /tmp/Jade.json.gz 3 0.8 '[[0.06,0.02,0.42],[0,0.8,0.52],[1,0.9,0.45]]'
```

## Jade with the distributed CLI (8.105+)

Copy [wind.json](jade/wind.json), [jade.json](jade/jade.json) and [Jade.shape](jade/Jade.shape) into the working directory. Install `webgpu@0.6.2` next to the CLI for simulation. The density conversion works without a GPU or native dependencies.

```sh
mulmo3d fluid-bake wind.json -o wind.plm
mulmo3d fluid-bake wind.plm --style jade.json -o jade.json.gz
mulmo3d check Jade.shape --vertex-cache jade.json.gz
mulmo3d render Jade.shape --vertex-cache jade.json.gz -o Jade.html
```

For a single take, skip the intermediate file with `mulmo3d fluid-bake wind.json --style jade.json -o direct.json.gz`. Outputs require unused names. Every command runs locally. The JSON report includes the number of omitted cells so you can trade temporal sampling for spatial detail.

- Simulation settings are optional. `frames` is 2–300 at 30 fps (default 90), `grid` is 32, 48 or 64 (default 48). See [wind and obstacle coordinates](README.md) for the two force components and four sphere values. The scene spans six units. Multiply sphere position by six and radius by twelve to match ShapeScript sphere diameter. PLM1 retains density only.
- Style settings are optional. `stride` ranges from 1 to 30 (default 3), `size` from 0.1 to 3 (default 1). `palette` supplies two to eight linear RGB triples interpolated over mean density 0–1. Values above one use the final colour. Omit the palette for the original blue and gold.
- Each settings file may contain up to 16 KiB. The density grid uses one byte per voxel per frame. This converter visualizes cells as small meshes and keeps a fixed topology throughout playback.
