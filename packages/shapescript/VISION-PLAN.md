# Seeing the work: review and craft

See also [the character plan](PEOPLE-PLAN.md).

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

In 8.27.0:

- A built shape (`lathe`, `extrude`, a boolean, `bevel`, `tube`, `text` and the other builders, and a placed value) whose geometry is the same in content as one built before draws with that one and frees its own (`shareBuilt` in `src/shapescript/toThreeJS.ts`, by the sharer of `src/export/share.ts`). A loop of one primitive already shared.
- Each copy is still built, then compared: only geometries of the same vertex and index counts are read through. Its charge moves from held to drawn vertices. Lines, skinned meshes and posed vertices (`cloth`, grass) are left alone.
- `check` reports `counts.geometries`. `test/test_shared_built.ts` holds the 1,000-copy loop to one geometry, and exports to the bytes they were.
- Measured on a Mac against 3be1d3d (8.24.0): a loop of 1,000 identical `define`d `lathe` beads of 425 vertices, 768,000 triangles in all. `check`'s `memory.estimatedBytes` fell from 18,208,000 to 18,208, by 99.9%, and the PNGs at 0, 1 and 3 seconds were identical.

## Stage 4: camera focus

Focus is a distance typed by hand today (`focus 5`, `rackFocus 1 3 9`). Let it name its subject: `focus "hero"` and a rack from one name to another, following the object as it or the camera moves.

Accepted when:

- With the subject or the camera moving, the focused distance at each sampled time is within 2% of the measured camera-to-object distance.
- A name no object has is an error with its line; numeric `focus` behaves as before, byte for byte.
- `analyze-motion --subject` reports whether the subject is the focused object at each time.

In 8.27.0:

- `focus "hero"` and `rackFocus 1 3 "rival"` in `postprocess`; either end of a rack is a name or a distance. The name is found as a camera's `target` finds one, once the model is built (`finishFocus`), and one nothing has is an error with the block's line.
- The distance is the object's depth along the camera's view (`focusAt` in `src/display/postprocess.ts`), the plane a typed `focus` sets. The 2% above is measured against that depth, not the straight-line distance, which it matches only for a subject in the middle of the frame (`test/test_focus.ts`).
- `inspect` adds `focus` (`distance`, `subject`); `analyze-motion` adds `report.focus`, `focused` on each sample and `stats.focused`. Before a rack the subject is the `focus` name, and from its end the rack's. Between its two times `subject` is null and no subject is focused, unless both ends name the same object.

## Stage 5: independent review

The author of a change should not be its only judge. A reviewer that has not seen the script or the edit is given two sheets in a random order and the brief, and answers which serves it better and why. The CLI prepares the blind pair and records the answer. It calls no model itself: the host's own agent or the user is the reviewer.

Accepted when:

- The pair carries no file name, order or metadata that tells before from after, checked by a test that reads the PNG chunks.
- The order comes from a recorded seed, so a review can be replayed and unblinded.
- On a fixed set of 20 deliberate regressions (lost shadow, subject out of frame, flat lighting, clipped highlight), a reviewer picks the intact scene at least 18 times; the set lives in the tests as scripts, not pictures.

In 8.27.0:

- `mulmo3d review before.shape after.shape --brief "…" --key key.json -o pair` writes `A.png`, `B.png` and `review.json`; the order is `orderOf(seed)` (`src/cli/blind.ts`), a bit of the seed's hash, and is written with the seed only to the key, which is refused inside the pair's directory. What is printed carries neither.
- `mulmo3d verdict pair --pick A --reason "…"` records the answer once; `verdict pair --key key.json` unblinds it, and only a recorded one. A key whose order is not its seed's, or whose sheets are other pictures, is refused.
- The set is `test/fixtures/blindReview.ts`: five scenes (ball, vase, lift, cart, figure), each with one brief and four regressions, each regression the intact scene with one part written otherwise. `scripts/blind-review.ts prepare <pairs> <private>` draws it as 20 pairs in an order of the seed, and `score <pairs> <private>` unblinds the recorded verdicts and counts them.
- The skill teaches the workflow: an independent reviewer, the brief written blind, the key kept apart, the answer recorded before it is unblinded.
- Measured on 2026-12-25: the set was drawn with `scripts/blind-review.ts prepare --seed 8227651 --frames 3`. Four separate Claude Code sessions, each given only the briefs and anonymized pairs of five cases, recorded the 20 verdicts. `score` counted 20 of 20 for the intact scene, with 18 needed.

## Stage 6: visual regression

Keep reference sheets for the examples and compare on each change to the renderer.

Accepted when:

- Every example under `examples/` has a reference storyboard and a tolerance. A run fails when `meanAbsoluteError` exceeds 0.01 or `changedFraction` exceeds 0.02 at any sampled time, and names the example, the time and both numbers.
- References are made and compared on one pinned browser and software rendering, so the result does not depend on a GPU. Other machines report and do not fail.
- Updating a reference is an explicit command, and its diff sheet is part of the review.
- The whole run takes under 5 minutes in CI on one runner, and is skipped where no browser is installed.

In 8.27.0:

- `scripts/visual-regression.ts` (the run, in a real browser with `software` rendering) and `test/visualRegression.ts` (what a run does with the references, testable with a stand-in for the browser).
- All 22 examples have a reference: a small storyboard in `test/regression/<name>.png`, four frames of 192 by 108, or one frame for a still scene. `baselines.json` has each one's times, hash and tolerance (the two numbers above), and `pinned`, the browser's version, the WebGL renderer, the platform and the processor they were made on: Chrome 158 with SwiftShader, on darwin arm64. A difference fails only there; elsewhere it is reported.
- `--update` is the explicit command, and writes `<name>.diff.png` beside a reference it replaces.

## Order and risk

Stages 2 to 4 are engine work and independent of each other. Stage 6 should land before the second of them, so that each has a net under it. Stage 5 depends only on stage 1. The numbers above are starting tolerances: tighten them once the references show how much a pinned browser really varies.

8.27.0 carries stages 3 to 6. What was measured for each is recorded under its stage.
