# Bake a physics block for local playback

Use a standalone Python environment for [Physika](https://github.com/voyager-so/physika). Only the bake command starts Python. The default is python3. Set MULMO3D_PYTHON to a trusted interpreter path to choose another installation. The following example uses macOS or Linux.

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

Use one existing physics block, with balls and static or moving boxes. A ball uses unit density. The solver receives SI values in a Z-up frame. Visual geometry follows its collider. No joint, collision sound or impact query support. There is no fracture, fluid or cloth import yet. Unsupported features fail explicitly. The CLI passes data to a fixed Python program, never Python supplied by a scene.

Version 1 .physics files are JSON. They store the evaluated physical inputs, fps and position and quaternion tracks. Changing colliders, gravity or initial motion requires a fresh bake. Lighting, camera and colours are independent. Use deterministic inputs. Replaying a saved take avoids recomputing past frames. Identical new bakes on different machines are not guaranteed. Limits are 100,000 moving body samples in total, 20 MiB per take and 120 seconds for Python. Use a new output path for each bake. The bake is local and is not uploaded by the CLI.
