# Sample spatial fields locally

Use a field to evaluate the same rule at different world coordinates. For example, determine the tree density and the snow cover at a location using a shared elevation offset.

```sh
mulmo3d field sample demos/fields/Mountain.json
mulmo3d field sample grid.json --terrain survey.zip
```

Save this example as `grid.json` for a survey covering at least 2 × 2 metres.

```json
{
  "grid": { "x": -1, "z": -1, "columns": 3, "rows": 3, "step": 1 },
  "fields": {
    "patch": ["noise", 85, 42],
    "steep": ["smoothstep", 25, 45, "slope"],
    "trees": ["*", "patch", ["-", 1, "steep"]]
  }
}
```

The CLI outputs JSON with a `samples` array. Each record has `x`, `z`, `elevation`, `slope` and all named field values. Grid X varies fastest. No renderer, network or scene is required. This command produces data for local workflows. It does not place trees or automatically bind materials.

- Use either `points` or `grid`. Without a survey each point is `[x,z,y,slope]` in metres and degrees. A flat grid can include constant `y` and `slope` (default 0). Slopes range from 0 to 180 degrees.
- With a Mulmo3D terrain ZIP use `[x,z]` points or the grid above. Coordinates are metres east and south from the survey centre. The survey supplies registered height and slope from half-metre offsets, clipped at the survey edge. Sample adjacent tiles against the same survey. Out-of-bounds samples fail.
- Optional top-level `datum` subtracts a reference height from Y after any survey registration. It defaults to 0.
- Expressions are finite constants, field names, binary operations (`+`, `-`, `*`, `/`, `min`, `max`), `["smoothstep", low, high, value]` with increasing bounds, or `["noise", cellMetres, seed]` with literal arguments. Noise uses the engine's four octaves in world XZ. Use a positive cell size between 0.001 and 10 million metres. Results are independent of sampling order.
- Field names start with an ASCII letter and contain up to 48 letters, digits or underscores. References can point forward. Cycles, unknown names and non-finite results fail. Limits are 1 MiB of JSON, 64 fields, 512 expression nodes, depth 24 per expression and 16,384 samples per invocation.

In [Mountain.json](../demos/fields/Mountain.json), set `patch` to 0.5 and `clearing` to 0 to reproduce the neutral elevation profile. Trees thin to half density at 2100 m and disappear at 2200 m. Grass reaches half its upper limit at 2525 m. Snow covers 50% at 2800 m and 100% at 2950 m on flat ground. The 60-degree slope at 2950 m has no snow. `canopy` is an explicit coverage input for the undergrowth calculation.

## Scatter two layers from the same fields

```sh
mulmo3d field scatter demos/fields/Grove.json > Grove.shape
mulmo3d field scatter demos/fields/Grove.json --json
```

[The grove example](../demos/fields/Grove.json) uses cones and spheres as placeholders. The first command emits ordinary ShapeScript. The second prints a JSON placement list with stable IDs, layer-specific values and canopy at each lower placement. For uneven terrain omit grid Y and slope and add `--terrain survey.zip` before `--json`. Positions include the survey registration. The optional field datum shifts elevation tests only.

1. Define a grid and common fields. A candidate stands at each grid point for each layer. `scatter.seed` is an unsigned 32-bit integer. The layer and the XZ coordinates rounded to eight decimal places determine the candidate's ID. The seed and ID determine acceptance. Changing a mask leaves other candidates' random numbers intact.
2. `scatter.upper` uses only common fields. Its `accept` value is a probability from 0 to 1. Every accepted upper instance casts a circular footprint with `scatter.radius` metres of influence. Coverage falls linearly from 1 at the centre to 0 at the edge. Overlapping footprints use the largest contribution.
3. `scatter.understory` defines additional fields for `scatter.lower`. They can read common fields and `canopy`. The upper layer cannot depend on canopy. Only the requested grid owns placements, but the computation includes neighbouring crowns from outside it. For matching seams use adjacent disjoint grids with identical spacing, survey, recipe and seed.
4. Each layer needs `model`, `accept` and a positive XYZ `size`. Placeholders assume a centred origin at half height. Optional `color` sets RGB. To control a shader add `"material": "Leaf", "params": ["weeds", "patch", "canopy", 1]` to the lower layer. Each size, colour or parameter component may be a literal number or a field name. Include definitions or pinned imports for custom models and shaders in the enclosing scene. Use primitives for parameters bound directly on the shape.

The grid spacing must be at least 0.001 m. Crown radius must be positive and cover at most eight grid steps. The expanded grid is limited to 16,384 candidates per layer, with up to 4,096 emitted placements in total. This is a local generation command. The resulting scene still has to fit the selected host's source and drawing budgets.

## Reserve road space and fill city blocks

```sh
mulmo3d field scatter demos/fields/Blocks.json > City.shape
mulmo3d field scatter demos/fields/Blocks.json --json
```

The [block recipe](../demos/fields/Blocks.json) uses a flat region in metres with its minimum X and Z at (−480, −680). Each 96 × 136 m cell contains an 80 × 120 m block plus half of a 16 m road on each side. Each of four lots per block has a 4 m setback on every side. The 32 × 52 m building envelopes fit 400 times. Only complete cells participate. The gaps reserve space for roads. Add paving separately.

Add `"exclude": [{"x": -480, "z": -680, "width": 96, "depth": 136}]` inside `blocks` to reserve the first block as a plaza. An overlap with the building envelope excludes the lot. The JSON report retains skipped IDs. Centres determine lot IDs and separate seeded draws choose a weighted item and an integer floor count, so reserving a plaza leaves other buildings unchanged.

An item may specify `"generator": "Tower", "options": {"cap": 1}`. In that case prepend [Tower.shape](../demos/fields/Tower.shape) or the corresponding import to the emitted fragment. Calls receive bottom-centred position, width, depth, floors, storey, paint and up to twelve additional named numeric options. The generator author must keep the actual geometry inside the declared envelope. Validate a custom generator before relying on its dimensions. Without a generator the CLI emits coloured boxes.

Use `blocks` as the only top-level key. This mode supports 1–1024 full blocks, up to 256 exclusion rectangles and 1–32 items. Weights must be non-negative with positive total. Floors are inclusive from 1 to 512. Each floor is 0.01–100 m high. Roads must have positive width. Setbacks must leave a positive envelope.

### Check the actual building envelopes

```sh
mulmo3d field scatter demos/fields/Blocks.json --verify demos/fields/Tower.shape > City.shape
mulmo3d field scatter demos/fields/Blocks.json --verify demos/fields/StepTower.shape --json
```

Each local file must export one static generator. With one file, items without a generator name use its definition. Any explicit name must match the export. Try [StepTower](../demos/fields/StepTower.shape) to switch the same lots to a stepped profile.

To mix buildings, copy Blocks.json to Mixed.json and add a `generator` to every item. For example, set the three names to `Tower`, `StepTower` and `Tower`. Supply one file per distinct name (up to 32 files, 1 MiB total). The CLI matches export names independently of file order.

```sh
mulmo3d field scatter Mixed.json --verify demos/fields/Tower.shape --verify demos/fields/StepTower.shape --json
```

Before drawing any lots, the CLI checks the generator inputs against every item, even those with zero weight. Each generator must declare numeric `width`, `depth`, `floors` and `storey` options and a three-component `paint` vector. Extra options supplied by an item must also be declared numeric inputs. Dimensions use metres, floors are counts and paint is RGB from 0 to 1. The recipe can declare `"unit": "m"` inside `blocks` and the generator can declare `option unit "m"`. Omitted units default to metres. Other declarations fail verification. The CLI cannot infer the units of computations inside the generator.

The CLI assembles the exact output once locally, then checks the world bounds of each building against its lot footprint and the vertical range from zero to floors × storey. The first overflow reports the lot ID, axis, allowed interval and measured interval. Empty or non-finite geometry and animated scenes fail verification. The test covers static mesh geometry before shader deformation. Bounds allow for floating-point rounding. Each call must produce one top-level group.

Successful ShapeScript output includes all supplied generator definitions, so use the result directly. With `--json`, the report includes a `verified` count and each placement's measured `bounds.min` and `bounds.max` in XYZ order. Both commands leave the recipe unchanged.
