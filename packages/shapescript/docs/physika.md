# Bake a physics block for local playback

Choose a solver with `bake-physics --engine`. Ordinary rendering without a take keeps its automatic choice of the built-in ball solver or cannon-es. Baking saves poses on a regular grid, so use a higher fps for fast contacts. Different solvers can give visibly different results even with identical inputs.

| Engine                  | Bodies                                        | Runtime during baking    |
| ----------------------- | --------------------------------------------- | ------------------------ |
| builtin                 | Balls and fixed boxes                         | Bundled                  |
| cannon                  | Balls and boxes, including hinges and springs | Bundled cannon-es        |
| [buoyancy](buoyancy.md) | Balls and boxes on one water surface          | Bundled cannon-es        |
| physika (default)       | Balls and boxes without joints                | Local Python and Physika |

```sh
node dist/mulmo3d.mjs bake-physics demos/physics/engine-ramp.shape --engine builtin --fps 60 -o ramp.physics --preview ramp.html
node dist/mulmo3d.mjs bake-physics demos/physics/physika-domino.shape --engine cannon --fps 60 -o tiles.physics --preview tiles.html
```

## Physika

Use a standalone Python environment for [Physika](https://github.com/voyager-so/physika). Only Physika baking starts Python. The default is python3. Set MULMO3D_PYTHON to a trusted interpreter path to choose another installation. The following example uses macOS or Linux.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install physika==0.4.2
export MULMO3D_PYTHON="$PWD/.venv/bin/python"
node dist/mulmo3d.mjs bake-physics demos/physics/physika-domino.shape \
  --fps 30 -o domino.physics --preview domino.html
node dist/mulmo3d.mjs render demos/physics/physika-domino.shape \
  --physics domino.physics --time 1.4 -o frame.png
```

The optional HTML contains the source, motion, credits, local renderer and supplied fonts or textures. Open it offline in a WebGL2 browser. Scrub, pause or change speed. It is a silent 1280 × 720 preview and does not embed terrain. Check redistribution rights before sharing.

Use --physics with render, inspect or movie. Normal rendering dependencies still apply. Render and movie also support --backend webgpu. Export fps is independent of the bake rate (integer 1–60, default 24). The original physics start delay is applied on playback. Removing --physics restores the built-in simulation, which can give different results.

Use one existing physics block, with balls and static or moving boxes. A ball uses unit density. The solver receives SI values in a Z-up frame. Visual geometry follows its collider. Physika cannot bake joints. All pose-only takes exclude collision sounds and impact queries. The CLI solver bridge handles rigid poses only. See the separate fracture example below. Unsupported features fail explicitly. The CLI passes data to a fixed Python program, never Python supplied by a scene.

Version 1 .physics files are JSON. They store the evaluated physical inputs, fps and position and quaternion tracks. Changing colliders, gravity or initial motion requires a fresh bake. Lighting, camera and colours are independent. Use deterministic inputs. Replaying a saved take avoids recomputing past frames. Identical new bakes on different machines are not guaranteed. Limits are 100,000 moving body samples in total, 20 MiB per take and 120 seconds of solver time. Use a new output path for each bake. The bake is local and is not uploaded by the CLI.

## External solvers

Use `--inputs-only` to evaluate a scene and write JSON without invoking a solver. Run your own program separately. This Python example uses the closed-form trajectory of one freely moving ball and only needs the standard library.

```sh
node dist/mulmo3d.mjs bake-physics demos/physics/flight.shape --inputs-only --fps 30 -o inputs.json
python3 demos/physics/flight.py inputs.json flight.physics
node dist/mulmo3d.mjs render demos/physics/flight.shape --physics flight.physics --time 0.5 -o flight.png
```

Keep `version`, `scene` and `fps` unchanged. Replace the top-level `times` array with `paths`, one entry per ball in declaration order followed by boxes of positive mass in declaration order. Each entry contains these flat arrays.

- `times` copies the exported local seconds exactly, including the final duration even between frames.
- `positions` contains three numbers per sample in XYZ order in the physics block's Y-up coordinates.
- `quaternions` contains four numbers per sample in XYZW order, normalized to unit length.

Use double precision for JSON round trips. Replay validates structure, finite samples, timing, rotations and scene compatibility. External programs remain responsible for the physics of the trajectory.

## Local verification

Save a separate record alongside the take with a fresh output path.

```sh
mulmo3d bake-physics demos/physics/flight.shape --engine builtin -o flight.physics --json > flight.manifest.json
```

The SHA-256 covers the exact output file bytes. The record identifies the file format version, engine, units, local duration in seconds, sampling rate and sample count including the endpoint. The last interval may be shorter than one frame. `packedFloat64Bytes` counts just the eight numbers per pose including time. Allow extra memory for JSON parsing, object storage and geometry. With `--inputs-only` the digest describes the exported input file and no pose storage is reported.

For a kinematic water contact example from this source checkout, run:

```sh
yarn tsx demos/physics/float.ts float.physics
node dist/mulmo3d.mjs render demos/physics/float.shape --physics float.physics --time .65 -o float.png
```

The box follows the CPU water mesh at its centre and tilts according to four samples at its edges. Fine shader ripples, buoyancy and feedback into the water are excluded.

## Local fracture conversion experiment

With Physika 0.4.2 and NumPy in a local Python environment, convert a trusted
Z-up standalone take with rigid piece meshes. The input is a native take,
not a GLB. Use fresh output paths.

```sh
python3 demos/physics/fracture.py hit.vsim hit.shape
node dist/mulmo3d.mjs render hit.shape --times 0,.5,2.958333,.5 --evidence -o wall
```

The sample camera and lighting come from the adjacent fracture.shape.
Each integer piece ID names one animated mesh. XYZ maps to X,Z,−Y.
From 8.73, `animate` accepts `key 0 visible 0` and `key 1 visible 1 position 0 2 0`.
Write visibility immediately after the key time. The first value also
applies before its key. Each value holds until the next visibility key,
independently of transform easing. Hidden groups keep their identity and
scale. This controls drawing only. Exported transform clips do not encode
visibility. Missing fracture poses use these visibility keys. Euler interpolation between sampled
poses can differ from simulation. The converter accepts up to 512 ticks,
100,000 body samples and 16 MiB of mesh data before Base64. The resulting
script can exceed sharing limits. Run it locally. No native solver runs
in the viewer.

## Random access to local poses (8.74+)

```sh
mulmo3d physics-pack flight.physics -o flight.m3p --seconds 0.5
mulmo3d physics-sample flight.m3p --time 0.75
```

Packing validates the entire version 1 take. Choose a positive chunk duration
up to 30 seconds (default 2). The interval rounds to the nearest whole
number of frames, minimum one. Each independently compressed chunk stores
float64 positions and XYZW quaternions in the original Y-up frame and
includes the next boundary pose. Both files are limited to 20 MiB.

Sampling reads the index and one chunk. Time is local to the physics block
in seconds, including its final instant. Pose IDs are zero-based in take
order. Positions use linear interpolation and rotations use spherical
interpolation. The JSON reports bytes read and the original file's SHA-256.
The reader checks the index and selected chunk digests. Corruption in other
chunks is detected only when those chunks are accessed.

From 8.76, `physics-pack` writes M3P2 with the scene inputs embedded. Use
`mulmo3d render flight.shape --physics flight.m3p --time .75 -o flight.png`.
The same file works with `inspect` and `movie`. The CLI verifies the directory,
every chunk, overlap samples and scene before playback. Playback expands the
full take locally. Sampling alone reads one interval. M3P1 remains readable
with `physics-sample`. Pack the original take again for playback.
Use the original .physics JSON for sharing.

### Partial local playback (8.77+)

```sh
mulmo3d render flight.shape --physics flight.m3p --physics-window --time .75 -o sample.png
mulmo3d render flight.shape --physics flight.m3p --physics-window --times 1.5,.75,1.5 -o samples
```

This opt-in flag also works with inspect and movie. Times use the scene clock.
The CLI checks the physics block start in a separate scene build, handles the
motion blur shutter and includes interpolation padding and both endpoint chunks.
Movies load a continuous interval. From 8.82, render with `--times` loads each
required chunk once and skips gaps between requests. Images follow the order
given, including repeated times. Endpoints preserve the starting pose and
timeline length. The CLI reports chunk counts and bytes
read on stderr. This reduces pose I/O for short selections in long takes. The
extra build can cost more than reading the whole file for a short take.

Only loaded chunks are verified. Run without the flag to check every chunk or
to evaluate paths outside the requested interval, including whole-trajectory
diagnostics. Auto-framing and shadow bounds may change because they use only
the retained poses. Internal sparse tracks cannot be uploaded or reused as a full take.

## Colored vertex replay (8.99+)

Version 2 uses the version 1 top-level fields. Set `version` to 2 and
include a flat `colors` array in **every** frame alongside `positions`
and `time`. Supply one linear RGB triple per vertex in the same order,
each channel in [0,1]. RGB and positions interpolate together. The
top-level color multiplies the vertex colors, so use [1,1,1] for neutral
tint. Lighting still applies. The existing byte and sample limits include
the color payload within the same file. The
[fluid demo](../scripts/experimental/fluid/README.md) generates a full example.

## Vertex replay (8.78+)

Use one fixed triangle mesh with a position for each vertex at each sample.
For example, from the ShapeScript package directory, with the built CLI on PATH:

```sh
node demos/physics/fabric.mjs fabric.json
mulmo3d check demos/physics/fabric.shape --vertex-cache fabric.json --json
mulmo3d render demos/physics/fabric.shape --vertex-cache fabric.json -o fabric.html
mulmo3d render demos/physics/fabric.shape --vertex-cache fabric.json --time 1.137 -o fabric.png
```

The generator runs a pinned cloth simulation locally. The scene supplies its
stand, camera and lighting. Neither the generator nor the check needs a GPU.
The offline HTML viewer uses WebGL and embeds the full take. It also accepts a
full rigid `--physics` take. HTML replay is visual only, with no terrain,
impostor atlas, supersampling, passes, evidence or partial physics windows.
PNG and movie rendering support WebGL and WebGPU. Inspect, storyboard and
analyze-motion use WebGL. The CLI reads the external cache locally and does
not publish it with the scene.

From 8.79 the CLI can also read gzipped JSON in every `--vertex-cache` command.

```sh
mulmo3d vertex-pack fabric.json -o fabric.json.gz --json
mulmo3d render demos/physics/fabric.shape --vertex-cache fabric.json.gz -o compact.html
```

Packing validates the full take and preserves the sample data losslessly.
Both stored and expanded files must fit within 20 MiB. Playback still loads
the full take into memory. When given a .gz or .m3p input, the HTML exporter
compresses embedded motion data if it saves space after base64 encoding.
Compressed HTML needs a browser with gzip DecompressionStream support.
Use plain JSON inputs to export a replay for older browsers.

For moving attachment points, try the windblown tassels. The scene animates
the rail. The local solver pins 54 cords to the same trajectory and simulates
their response to gravity, wind and inertia. Cords can pass through one another.

```sh
node demos/physics/tassels.mjs cords.json
mulmo3d vertex-pack cords.json -o cords.json.gz
mulmo3d render demos/physics/tassels.shape --vertex-cache cords.json.gz -o cords.html
```

A minimal take looks like this.

```json
{
  "version": 1,
  "name": "Sail",
  "color": [0.7, 0.24, 0.08],
  "indices": [0, 1, 2],
  "frames": [
    { "time": 0, "positions": [-1, 0, 0, 1, 0, 0, 0, 1, 0] },
    { "time": 1, "positions": [-1, 0, 0, 1, 0, 0, 0, 1, 0.5] }
  ]
}
```

Use linear RGB in [0,1], zero-based triangle indices, a nonblank name up to
128 UTF-16 units and world XYZ positions with Y up. Maintain the same vertex
ordering throughout. Times in seconds start at zero and increase strictly.
The renderer interpolates positions linearly, updates normals and bounds,
and holds the final pose if the scene runs longer. The longer duration wins.
There is no per-frame topology, UV stream, tear detection or fluid meshing.
Exporters must preserve vertex identity even when the number of vertices
happens to stay constant.

The limits are 20 MiB of JSON, 2–18,001 frames, 300 seconds, 3–100,000
vertices, 200,000 triangles and 1,000,000 vertex samples across all frames.
Coordinates have absolute value at most 1,000,000. The entire take is read
up front. `check --json` reports sampled position storage and motion bounds
under `vertexCache`. Script resource accounting remains separate.

Run `node scripts/experimental/verify-fabric.mjs dist/mulmo3d.mjs NEW_DIRECTORY`
to exercise both backends, subject inspection and the offline viewer.

## Import rigid motion from a local solver

Export JSON with one fixed triangle mesh per body and one sample per tick.
For example, save this as `take.json`.

```json
{
  "version": 1,
  "up": "+Z",
  "fps": 2,
  "bodies": [
    {
      "id": "1152921504606846976",
      "vertices": [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1]
      ],
      "faces": [[0, 1, 2]],
      "poses": [null, [0, 0, 0, 0, 0, 0, 1], [1, 0, 0, 0, 0, 0, 1]]
    }
  ]
}
```

```sh
mulmo3d rigid-import take.json -o pieces.shape
mulmo3d render pieces.shape --times 0,0.5,1,0.5 -o frames
```

Append the generated blocks to a scene with a camera and lights. Body
names are `piece-<id>`. Supply unique text IDs of 1–64 ASCII letters,
digits, hyphens or underscores to preserve large integers. Vertices are
body-local XYZ positions. Faces use zero-based indices. A sample is either
`null` for hidden or seven numbers for world XYZ followed by quaternion
XYZW. Tick zero starts at zero seconds. All tracks have equal length and
at least one visible pose. The converter maps +Z up to (X,Z,−Y) for
vertices, positions and quaternion vector parts. Use +Y for data already
converted to Y up. Rotations use unwrapped Euler keys with linear interpolation
between ticks. Increase the sample rate for fast rotation.

The CLI accepts 1–240 fps, 2–512 frames, up to 512 bodies and 100,000
body samples including hidden ticks. The JSON limit is 20 MiB and the
combined binary geometry limit is 16 MiB. Normal scene limits still apply.
The CLI checks the generated scene before writing a new file. This local
conversion omits solver state, materials and UVs. It does not read GLB
or a solver's native checkpoints.

### Reuse rigid geometry (8.88.0)

For repeated pieces, put local geometry in a top-level `meshes` dictionary.
Use a `mesh` key on each instance and keep its own ID and pose track.

```json
{
  "version": 1,
  "up": "+Y",
  "fps": 2,
  "meshes": {
    "tile": {
      "vertices": [
        [0, 0, 0],
        [1, 0, 0],
        [0, 1, 0]
      ],
      "faces": [[0, 1, 2]]
    }
  },
  "bodies": [
    {
      "id": "A",
      "mesh": "tile",
      "poses": [
        [0, 0, 0, 0, 0, 0, 1],
        [1, 0, 0, 0, 0, 0, 1]
      ]
    },
    { "id": "B", "mesh": "tile", "poses": [null, [0, 1, 0, 0, 0, 0, 1]] }
  ]
}
```

Mesh keys follow the body ID character and length rules. Each body selects
either a local key or its own vertices and faces. Both forms can appear in
one take. The CLI emits one local `define` per referenced key, named
`RigidMesh0`, `RigidMesh1` and so on in first-use order. Keep those names
free in the destination scene. The 16 MiB geometry budget counts every
instance after expansion. The dictionary only reduces file size.
