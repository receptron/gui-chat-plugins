# Local trail prototype for Mulmo3D 8.59.0

```sh
mulmo3d world demos/world/Island.json --html island.html > layout.json
mulmo3d world demos/world/Island.json --state trail-save.json --html resume.html
```

Open the self-contained HTML file. Use the arrow keys or buttons. 道を歩く follows the reserved route from any point on the trail. 伐採 removes a tree in the adjacent cell ahead. 保存 downloads a JSON snapshot. 読込 restores it from disk. 最初から resets the map. No network or server is needed.

The map is a rectangle of 2–96 cells per side. Rows run south (+Z), columns east (+X). Use one S for the start and one T for the destination. X reserves a building, ~ blocks water and = keeps a bridge or road clear. A dot allows a tree. Trees have stable coordinate IDs. The local planner reserves a shortest four-neighbour walk before sampling trees with density 0–1 and an unsigned 32-bit seed.

Set cell spacing in metres (3–10), step limit (0–1), and rise per row toward the north (−1 to 1). Optionally supply heights as a row-major flat list, one value per cell in metres (±1000), overriding rise. If no route exists, the CLI identifies a reachable cell close to the goal. Saved location, direction and felled IDs are checked against the exact layout and generator version. Use new output filenames.

This is a grid simulation and schematic Three.js viewer. It uses cell occupancy and height differences. It does not infer collision hulls from arbitrary imported meshes or model a continuous walker.

## Local tile streaming

For grids spanning more than 130 m along either axis, the offline viewer builds the scenery in 12 × 12 cell tiles. Moving to a new cell loads tiles within 110 m and releases their instance buffers beyond 130 m. The 20 m overlap keeps tiles resident while crossing back and forth near the boundary. Placed buildings use the same thresholds measured from their individual footprints. Smaller grids keep their full shadowed scenery.

The viewer indexes terrain tiles and building footprints in 110 m squares at startup. Moving checks only resident regions and the candidates for the new square. A long building can load when its nearest edge enters range even if its centre is several squares away.

The HTML still embeds the complete layout. Navigation, collision geometry, tree IDs, cuts, and the minimap stay available across the entire grid. Walking back to a released tile or reopening a save rebuilds the scenery with the same trees removed. This reduces resident rendering work on large maps. It does not shrink the file, fetch external data, or change the 96 × 96 limit.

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

The viewer shows the smallest axis-aligned box enclosing both endpoints. The planner reserves that entire solid box throughout the walk, including the empty corners of a diagonal sweep. It never waits for a gate to open. For a tighter fit, split a long diagonal motion into shorter sweeps. Supply zero travel for a stationary solid box. Contact blocks movement in both directions, including on sloped steps.

For a turn, give the initial XYZ `pivot` in map coordinates and signed `yawDegrees` from −360 to 360. Positive rotation around +Y turns +X toward −Z. The pivot travels linearly by the optional `travel` vector while the box rotates at constant angular speed. With the same two-by-two map this half turn crosses the direct route. Changing the angle to +180 leaves the route clear.

```json
{
  "sweeps": [
    {
      "min": [2.9, 0, -1.05],
      "max": [3.1, 2, -0.95],
      "pivot": [2, 0, -1],
      "yawDegrees": -180
    }
  ]
}
```

The planner and viewer reserve one solid box per angular interval of at most 15 degrees. Each box covers both poses plus horizontal clearance for the arc between them. This can overestimate occupied space, especially for a long arm. The report includes `yawDegrees`, the number of `segments` and the enclosing bounds of the entire turn. All sweeps share a limit of 4,096 boxes. A straight sweep uses one box.

A collision file accepts up to 1,024 sweeps alone or alongside up to 20,000 triangles. Both share the 8 MiB file limit and the 500,000 candidate cell budget. Each minimum must be strictly below the corresponding maximum. Both supplied corners and their translated endpoints must lie within 1,000,000 m of the map origin at elevation zero.

In the JSON report, `world.collision.sweeps` lists the reserved bounds relative to the map origin in input order. Each `newEdges` counts additional undirected grid edges blocked after all triangles and earlier sweeps. The browser controls and save checks use the same blocked edges.

## Check a chosen time interval

Set `window` in the collision JSON to query a closed interval in seconds. Set
`time` on a sweep to give its motion's start and end time. All times must be
finite and nonnegative. The end of the motion must be later than its start.
A window can have equal endpoints for a snapshot.

```json
{
  "window": [4, 4],
  "sweeps": [
    {
      "min": [1.8, 0, -3],
      "max": [2.2, 2, -2],
      "travel": [0, 0, 4],
      "time": [2, 6]
    }
  ]
}
```

In the two-by-two example the gate blocks the direct route at 4 seconds.
Change the window to `[0, 1]` or `[7, 8]` and that route is clear. Each obstacle
holds its starting pose until its motion begins and its final pose after it ends.
Translation and yaw advance together. Untimed sweeps, or all sweeps when
`window` is omitted, still reserve their full movement. Static triangles always
apply.

The planner and HTML viewer reserve the entire requested interval for every
step of the walk. The clock stays fixed during navigation. There is no waiting
or automatic search for an open interval. The report includes the selected
window and each timed sweep's `time` and normalized `from` and `to` fractions.
Changing the window changes the save key even when the route stays the same.

## Search for a crossing time (8.81)

```sh
mulmo3d world map.json --collision gate.json --schedule 0,1,6
```

Give a start in seconds, seconds per step and a maximum number of steps
(1–120, ending within the first day). Omit the collision file's fixed
`window`. Each tick the walker can wait in place or move one orthogonal
cell. Halving the interval doubles walking speed for the same cell size.
A wait checks the stationary body against the entire obstacle sweep.
A move reserves its full corridor throughout that tick, so some safe
continuous trajectories may be rejected. Untimed sweeps block their
whole travel. Terrain, buildings and standing trees remain in place.

The JSON-only query returns `schedule.path` from start through goal with a
repeated cell for each wait, plus `start`, `step`, `arrival` and `waits`.
It minimizes arrival time, then moves. No route within the horizon is an
error. Candidate collision cells are limited to 500,000 per tick and
2,000,000 across the search. This query does not accept saves, migrations
or interactive walk HTML. Run the following for a standalone gate example.

```sh
node scripts/experimental/verify-gate-schedule.mjs dist/mulmo3d.mjs /tmp/gate-example
```

## Route across or under an overpass (8.82)

Save this map as `bridge.json` and run `mulmo3d world bridge.json --html bridge.html`.
The eastbound route climbs no steps. Both banks are three metres above
the crossing and the deck connects them at that height.

```json
{
  "map": ["X.X", "S.T", "X.X"],
  "heights": [0, 0, 0, 3, 0, 3, 0, 0, 0],
  "density": 0,
  "overpasses": [{ "from": [0, 1], "to": [2, 1] }]
}
```

The path is `[3, 13, 5]`. Replace only the map with `["XSX", "...", "XTX"]`
to walk south under the same bridge along `[1, 4, 7]`. Ground IDs count from
zero in row order. Deck IDs add the map's total cell count. A walker cannot
turn from the deck onto the lower road. Both static collision checks and
`--schedule` test each level separately. Saves preserve the level, and
migration rejects a saved deck position if the new map lacks that deck.

- Supply up to 256 straight spans. Each end
  is a zero-based `[column, row]` on dry, accessible land. The ends share
  a row or column with at least one intervening cell. On explicit grids
  both ends must have the same elevation.
- Interior cells can include water or the start. They cannot contain a
  building, tower or another span's deck or endpoint. No trees grow on
  the span or at the ends. Separate spans may meet at an endpoint.
- The deck height above each intermediate cell must exceed
  `2.05 + step * (0.5 + 0.35 / cell)` metres. This reserves space for the
  walker, the 20 cm deck and a sloped exit.

### Surveyed banks (8.83)

Use the same `overpasses` array with `--terrain survey.zip`. Omit `heights`
and `rise`, and set `origin` to the survey coordinates of cell [0, 0].
The deck takes the higher bank's elevation. Endpoints may differ by at most
`step` metres. For example, banks at 3 and 3.25 m work with the default
0.3 m step and a valley floor at 0 m. Both bank centres must be dry,
including cells marked `=`.

The upper path crosses survey water and steep drops. The lower path still
obeys its own water and step checks. The planner rejects terrain above the
deck on the approaches or intruding into the 20 cm slab from halfway
between each bank and its first interior cell. It checks the registered
centre line, including elevation peaks between cells. Validate side clearance
separately for wider bridges. The HTML viewer draws a schematic grid.
