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
