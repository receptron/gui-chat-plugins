# Bake a physics block for local playback

Choose a solver with `bake-physics --engine`. Ordinary rendering without a take keeps its automatic choice of the built-in ball solver or cannon-es. Baking saves poses on a regular grid, so use a higher fps for fast contacts. Different solvers can give visibly different results even with identical inputs.

| Engine            | Bodies                                        | Runtime during baking    |
| ----------------- | --------------------------------------------- | ------------------------ |
| builtin           | Balls and fixed boxes                         | Bundled                  |
| cannon            | Balls and boxes, including hinges and springs | Bundled cannon-es        |
| physika (default) | Balls and boxes without joints                | Local Python and Physika |

```sh
node dist/mulmo3d.mjs bake-physics examples/physics/engine-ramp.shape --engine builtin --fps 60 -o ramp.physics --preview ramp.html
node dist/mulmo3d.mjs bake-physics examples/physics/physika-domino.shape --engine cannon --fps 60 -o tiles.physics --preview tiles.html
```

## Physika

Use a standalone Python environment for [Physika](https://github.com/voyager-so/physika). Only Physika baking starts Python. The default is python3. Set MULMO3D_PYTHON to a trusted interpreter path to choose another installation. The following example uses macOS or Linux.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install physika==0.4.2
export MULMO3D_PYTHON="$PWD/.venv/bin/python"
node dist/mulmo3d.mjs bake-physics examples/physics/physika-domino.shape \
  --fps 30 -o domino.physics --preview domino.html
node dist/mulmo3d.mjs render examples/physics/physika-domino.shape \
  --physics domino.physics --time 1.4 -o frame.png
```

The optional HTML contains the source, motion, credits, local renderer and supplied fonts or textures. Open it offline in a WebGL2 browser. Scrub, pause or change speed. It is a silent 1280 × 720 preview and does not embed terrain. Check redistribution rights before sharing.

Use --physics with render, inspect or movie. Normal rendering dependencies still apply. Render and movie also support --backend webgpu. Export fps is independent of the bake rate (integer 1–60, default 24). The original physics start delay is applied on playback. Removing --physics restores the built-in simulation, which can give different results.

Use one existing physics block, with balls and static or moving boxes. A ball uses unit density. The solver receives SI values in a Z-up frame. Visual geometry follows its collider. Physika cannot bake joints. All pose-only takes exclude collision sounds and impact queries. There is no fracture, fluid or cloth import yet. Unsupported features fail explicitly. The CLI passes data to a fixed Python program, never Python supplied by a scene.

Version 1 .physics files are JSON. They store the evaluated physical inputs, fps and position and quaternion tracks. Changing colliders, gravity or initial motion requires a fresh bake. Lighting, camera and colours are independent. Use deterministic inputs. Replaying a saved take avoids recomputing past frames. Identical new bakes on different machines are not guaranteed. Limits are 100,000 moving body samples in total, 20 MiB per take and 120 seconds of solver time. Use a new output path for each bake. The bake is local and is not uploaded by the CLI.

## External solvers

Use `--inputs-only` to evaluate a scene and write JSON without invoking a solver. Run your own program separately. This Python example uses the closed-form trajectory of one freely moving ball and only needs the standard library.

```sh
node dist/mulmo3d.mjs bake-physics examples/physics/flight.shape --inputs-only --fps 30 -o inputs.json
python3 examples/physics/flight.py inputs.json flight.physics
node dist/mulmo3d.mjs render examples/physics/flight.shape --physics flight.physics --time 0.5 -o flight.png
```

Keep `version`, `scene` and `fps` unchanged. Replace the top-level `times` array with `paths`, one entry per ball in declaration order followed by boxes of positive mass in declaration order. Each entry contains these flat arrays.

- `times` copies the exported local seconds exactly, including the final duration even between frames.
- `positions` contains three numbers per sample in XYZ order in the physics block's Y-up coordinates.
- `quaternions` contains four numbers per sample in XYZW order, normalized to unit length.

Use double precision for JSON round trips. Replay validates structure, finite samples, timing, rotations and scene compatibility. External programs remain responsible for the physics of the trajectory.
