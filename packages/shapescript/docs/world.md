# Local trail prototype for Mulmo3D 8.59.0

```sh
mulmo3d world demos/world/Island.json --html island.html > layout.json
mulmo3d world demos/world/Island.json --state trail-save.json --html resume.html
```

Open the self-contained HTML file. Use the arrow keys or buttons. 道を歩く follows the reserved route from any point on the trail. 伐採 removes a tree in the adjacent cell ahead. 保存 downloads a JSON snapshot. 読込 restores it from disk. 最初から resets the map. No network or server is needed.

The map is a rectangle of 2–96 cells per side. Rows run south (+Z), columns east (+X). Use one S for the start and one T for the destination. X reserves a building, ~ blocks water and = keeps a bridge or road clear. A dot allows a tree. Trees have stable coordinate IDs. The local planner reserves a shortest four-neighbour walk before sampling trees with density 0–1 and an unsigned 32-bit seed.

Set cell spacing in metres (3–10), step limit (0–1), and rise per row toward the north (−1 to 1). Optionally supply heights as a row-major flat list, one value per cell in metres (±1000), overriding rise. If no route exists, the CLI identifies a reachable cell close to the goal. Saved location, direction and felled IDs are checked against the exact layout and generator version. Use new output filenames.

This is a grid simulation and schematic Three.js viewer. It uses cell occupancy and height differences. It does not infer collision hulls from arbitrary imported meshes, model a continuous walker, or stream tiles.

## Resume after regenerating a map

Keep the original map JSON and the downloaded save. To carry progress to a revised map, run

```sh
mulmo3d world new-map.json --state trail-save.json --migrate old-map.json --html resumed.html > migration.json
```

The planner applies the same optional terrain, placements and collision files to both maps. The old map must reproduce the saved layout key. Both maps must share the same origin and cell spacing. The CLI checks the original position and tree cuts, then preserves the facing direction and the original column and row even if the width changes. It plans a fresh route and rejects a position outside the new map or unreachable from the new start.

Only felled trees that still exist at reachable coordinates carry over. Check `migration.dropped` in the JSON report for skipped IDs. Open `resumed.html` and use 保存 to download the updated save, or extract the report’s `save` object. Future restores on the revised map use that save with `--state` alone. Ordinary restores and the browser’s 読込 button still require an exact match.

## Plan around generated parts on a survey

Save this small street corner as `corner.json`. The `origin` is the centre of the first cell in XZ metres and defaults to `[0, 0]`.

```json
{ "map": [".....T", "......", "S....."], "origin": [8, 8], "cell": 4 }
```

```sh
mulmo3d field scatter demos/fields/Blocks.json --json > lots.json
mulmo3d world corner.json --placements lots.json
mulmo3d world corner.json --placements lots.json --terrain survey.zip --html corner.html
```

The first walk turns north along the west side of the building, then east to T. The last command adds your own Mulmo3D terrain ZIP. Both flags work independently. Repeat them when resuming with `--state`.

- With `--terrain`, omit `rise` and `heights`. Cell centres must lie within the survey, in metres east and south of its centre. The planner checks every surface pixel crossed along the line between adjacent cell centres. Surface code 9 blocks the walk unless either endpoint is a bridge (`=`). A bridge still has to meet the step limit. This limit applies to the difference between the highest and lowest registered elevations anywhere along the segment, including peaks and dips between cells. Checks follow the centre line only. The viewer still draws schematic cells and moves linearly between centre heights.
- Terrain planning allows up to 1,000,000 split points across the map, counting both endpoints per checked edge and internal elevation and surface grid crossings. Crop the map or reduce survey resolution if planning exceeds that limit.
- With `--placements`, supply a [field scatter JSON report](fields.md) of up to 8 MiB and 4096 placements. Each building uses its measured `bounds` from `--verify` when available, otherwise its centred width and depth. Other scatter placements use their position and size. Any positive overlap in XZ marks a cell X, even on a bridge. Height clearance is ignored. External parts appear as schematic buildings and cannot be felled.
- A placement or surveyed water covering S or T fails planning. The save key includes the origin, effective cell symbols, centre heights and blocked survey edges. Changes to geometry that leave those values unchanged preserve the same grid.

## Check clearance between cells

For a map with `{"map":["ST",".."]}`, save the following thin wall as `mesh.json` and run `mulmo3d world map.json --collision mesh.json --html wall.html`. The route takes three steps around the wall. The viewer draws the triangle and blocks the direct crossing from either side.

```json
{
  "triangles": [
    [
      [2, 0, -1],
      [2, 0, 1],
      [2, 2, 0]
    ]
  ]
}
```

Supply static obstacle faces in XYZ metres using the same coordinates as placements and the same elevation datum as the map. Leave out walkable ground. Contact counts as a collision. The walker occupies an upright box with a 0.7 m square footprint and a height of 1.85 m. The planner checks the entire linear movement between cell centres. On slopes it checks when the moving box overlaps each face, so ceilings can follow the incline. Faces are double-sided surfaces. Closed volumes have no interior test.

The file can contain 1–20,000 nondegenerate triangles up to 8 MiB total. Each vertex must be within 1,000,000 m of the map origin at elevation zero. If the expanded triangle bounds cover more than 500,000 candidate cell visits in total, planning stops. Crop the mesh to the walk area or subdivide long diagonal faces. The viewer and save validation reuse the same blocked edges. Changing the triangle list invalidates the save.

## Reserve clearance for a moving obstacle

For the same two-by-two map, save this sliding gate as `gate.json` and run `mulmo3d world map.json --collision gate.json --html gate.html`.

```json
{
  "sweeps": [{ "min": [1.8, 0, -3], "max": [2.2, 2, -2], "travel": [0, 0, 4] }]
}
```

Each entry gives the lower and upper XYZ corners of a solid axis-aligned box at the start of a straight movement. The `travel` vector gives its total displacement in metres. The gate starts and ends clear of the direct path, but passes across it. The planner routes around it in three steps.

The viewer shows the smallest axis-aligned box enclosing both endpoints. The planner reserves that entire solid box throughout the walk, including the empty corners of a diagonal sweep. It assumes no rotation and never waits for a gate to open. For a tighter fit, split a long diagonal motion into shorter sweeps. Supply zero travel for a stationary solid box. Contact blocks movement in both directions, including on sloped steps.

A collision file accepts up to 1,024 sweeps alone or alongside up to 20,000 triangles. Both share the 8 MiB file limit and the 500,000 candidate cell budget. Each minimum must be strictly below the corresponding maximum. Both supplied corners and their translated endpoints must lie within 1,000,000 m of the map origin at elevation zero.

In the JSON report, `world.collision.sweeps` lists the reserved bounds relative to the map origin in input order. Each `newEdges` counts additional undirected grid edges blocked after all triangles and earlier sweeps. The browser controls and save checks use the same blocked edges.
