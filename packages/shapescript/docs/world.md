# Local trail prototype for Mulmo3D 8.59.0

```sh
mulmo3d world demos/world/Island.json --html island.html > layout.json
mulmo3d world demos/world/Island.json --state trail-save.json --html resume.html
```

Open the self-contained HTML file. Use the arrow keys or buttons. 道を歩く follows the reserved route from any point on the trail. 伐採 removes a tree in the adjacent cell ahead. 保存 downloads a JSON snapshot. 読込 restores it from disk. 最初から resets the map. No network or server is needed.

The map is a rectangle of 2–96 cells per side. Rows run south (+Z), columns east (+X). Use one S for the start and one T for the destination. X reserves a building, ~ blocks water and = keeps a bridge or road clear. A dot allows a tree. Trees have stable coordinate IDs. The local planner reserves a shortest four-neighbour walk before sampling trees with density 0–1 and an unsigned 32-bit seed.

Set cell spacing in metres (3–10), step limit (0–1), and rise per row toward the north (−1 to 1). Optionally supply heights as a row-major flat list, one value per cell in metres (±1000), overriding rise. If no route exists, the CLI identifies a reachable cell close to the goal. Saved location, direction and felled IDs are checked against the exact layout and generator version. Use new output filenames.

This is a grid simulation and schematic Three.js viewer. It uses cell occupancy and height differences. It does not infer collision hulls from arbitrary imported meshes, model a continuous walker, or stream tiles.
