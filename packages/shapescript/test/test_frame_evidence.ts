import { it } from "node:test";
import assert from "node:assert/strict";
import { luminanceById } from "../src/cli/frameMeter";
import { frameEvidence, suggestChecks } from "../src/cli/frameEvidence";
import { inspectionOf } from "../src/cli/passData";

it("tracks visibility in draw order and compares rewinds to the first shot", () => {
  const track = frameEvidence();
  const obj = { id: 1, name: "tower", parent: null, drawables: 1 };
  const start = inspectionOf([obj], [1], 1, 1, 0);
  const hidden = inspectionOf([{ ...obj, occluded: true }], [0], 1, 1, 1);
  const outside = inspectionOf(
    [{ ...obj, outsideFrustum: true }],
    [0],
    1,
    1,
    2,
  );
  assert.deepEqual(track(start, 0, "first", "abc"), undefined);
  assert.equal(
    track(hidden, 1, "second", "def")?.previous?.visibilityChanges[0]?.to,
    "occluded",
  );
  assert.equal(
    track(outside, 2, "third", "ghi")?.previous?.visibilityChanges[0]?.to,
    "outside-frustum",
  );
  const rewind = track(start, 0, "fourth", "abc");
  assert.equal(rewind?.previous?.time, 2);
  assert.deepEqual(rewind?.repeat, { image: "first", identicalPng: true });
  assert.deepEqual(track(start, 0, "fifth", "zzz")?.repeat, {
    image: "first",
    identicalPng: false,
  });
});

it("separates geometry and lighting checks, ignoring empty groups", () => {
  const entry = { id: 1, name: "parent", parent: null, drawables: 0 };
  const frame = inspectionOf(
    [
      entry,
      { ...entry, id: 2, name: "wall", parent: 1, drawables: 1 },
      {
        ...entry,
        id: 3,
        name: "hidden",
        occluded: true,
        occlusionSample: { frontId: 2, x: 0, y: 0 },
        drawables: 1,
      },
    ],
    new Uint32Array(64).fill(2),
    8,
    8,
    0,
  );
  const wall = frame.objects[1];
  assert.ok(wall);
  wall.meanLuminance = 0;
  const checks = suggestChecks(frame, { identicalPng: false });
  assert.deepEqual(
    checks.map((c) => c.code),
    ["repeat-mismatch", "dark-subject", "occluded"],
  );
  assert.equal(checks[2]?.frontId, 2);
  assert.match(checks[2]?.advice ?? "", /wall/);
  const totals = luminanceById(
    new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]),
    new Uint32Array([2, 0, 2]),
    3,
  );
  assert.equal(totals[2], 0.2126 + 0.0722);
  assert.equal(totals[0], 0);
});
