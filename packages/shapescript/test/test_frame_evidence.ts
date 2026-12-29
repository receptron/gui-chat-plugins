import { it } from "node:test";
import assert from "node:assert/strict";
import { frameEvidence } from "../src/cli/frameEvidence";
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
