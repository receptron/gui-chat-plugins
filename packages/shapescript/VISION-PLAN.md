# Seeing the work: review and craft

An assistant improves a scene only as far as it can see it. 8.24.0 gives it a whole scene in one picture and numbers for a change. The stages after it widen what can be drawn and make the review independent of the author. Each stage ships alone and has a check that passes or fails.

Out of scope throughout: an editor, and rendering on a server. Frames are drawn on the author's machine by the CLI, or in the user's View. No stage makes an MP4 or publishes by itself.

## Stage 1: review commands and recipes (8.24.0)

- `storyboard scene.shape -o sheet.png`: sampled frames as one contact sheet.
- `compare before.shape after.shape -o pair.png`: both scenes at the same timestamps, with `changedFraction` and `meanAbsoluteError` (RGB) for each time, both 0 to 1. Each scene keeps its own camera: the author holds the camera and the seeds equal.
- `analyze-motion scene.shape [--subject NAME]`: a JSON report from sampled inspections, for the named object when one is given.
- Shared options: `--frames` (2 to 32; default 8, 16 for motion) or `--times` (1 to 32), `--width` and `--height` of a tile (384 by 216), `--columns` on the sheets (3 and 1), `--terrain`, `--offline`, `--fonts`, `--json`.
- The skill (`skills/mulmo3d/SKILL.md`) gains when to run them and recipes for materials, camera, lighting, architecture, nature, characters, particles, shaders and optimization, in syntax the engine accepts today.

Accepted when:

- Two identical scenes compare at 0 for both numbers at every time; a scene against one with a recoloured object gives a `changedFraction` above 0 and at most that object's `coverage` from `inspect`.
- The sheet's size is columns by rows of the tile size, and the same input gives the same bytes twice.
- A subject that leaves the frame, and a cut, each appear in the motion report at the sampled time.
- Every recipe line in the skill builds with `check`, and the skill stays within one default kit chunk (65,536 bytes).

## Stage 2: generic shader operations

Today a `shader` is a named material: colour, roughness, metallicity, glow, `noise` and `grain`. Add a small closed set of operations that compose, with no shader source from the script: layered noise, a mask by height, slope or curvature (wear on edges, moss on top, dust below), and a blend of two materials by a mask.

Accepted when:

- Each operation is a pure function of position, normal and seed: the same script gives the same PNG twice on one machine.
- An unknown operation or field is refused with its line, as a `shader` field is today.
- A published shader that uses them links through a pinned import unchanged, and exports show the base colour as now.
- The frame time of a 100-mesh scene grows by under 10% in `benchmark` against plain materials.

## Stage 3: instancing

`scatter` draws its copies with one geometry. Extend that to what authors write by hand: a `for` over one `define`d shape, and repeats placed on a grid, a ring or a path.

Accepted when:

- A loop of 1,000 identical copies reports one geometry in `check` and the memory estimate falls by at least 80% against 8.24.0.
- `compare` between the script before and after the change in the engine is 0 at every sampled time.
- `inspect` and `--pass object-id` still tell named copies apart, and exports (GLB, USDZ, STL) are unchanged.

## Stage 4: camera focus

Focus is a distance typed by hand today (`focus 5`, `rackFocus 1 3 9`). Let it name its subject: `focus "hero"` and a rack from one name to another, following the object as it or the camera moves.

Accepted when:

- With the subject or the camera moving, the focused distance at each sampled time is within 2% of the measured camera-to-object distance.
- A name no object has is an error with its line; numeric `focus` behaves as before, byte for byte.
- `analyze-motion --subject` reports whether the subject is the focused object at each time.

## Stage 5: independent review

The author of a change should not be its only judge. A reviewer that has not seen the script or the edit is given two sheets in a random order and the brief, and answers which serves it better and why. The CLI prepares the blind pair and records the answer. It calls no model itself: the host's own agent or the user is the reviewer.

Accepted when:

- The pair carries no file name, order or metadata that tells before from after, checked by a test that reads the PNG chunks.
- The order comes from a recorded seed, so a review can be replayed and unblinded.
- On a fixed set of 20 deliberate regressions (lost shadow, subject out of frame, flat lighting, clipped highlight), a reviewer picks the intact scene at least 18 times; the set lives in the tests as scripts, not pictures.

## Stage 6: visual regression

Keep reference sheets for the examples and compare on each change to the renderer.

Accepted when:

- Every example under `examples/` has a reference storyboard and a tolerance. A run fails when `meanAbsoluteError` exceeds 0.01 or `changedFraction` exceeds 0.02 at any sampled time, and names the example, the time and both numbers.
- References are made and compared on one pinned browser and software rendering, so the result does not depend on a GPU. Other machines report and do not fail.
- Updating a reference is an explicit command, and its diff sheet is part of the review.
- The whole run takes under 5 minutes in CI on one runner, and is skipped where no browser is installed.

## Order and risk

Stages 2 to 4 are engine work and independent of each other. Stage 6 should land before the second of them, so that each has a net under it. Stage 5 depends only on stage 1. The numbers above are starting tolerances: tighten them once the references show how much a pinned browser really varies.
