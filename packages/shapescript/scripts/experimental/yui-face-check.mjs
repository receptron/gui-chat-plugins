// Run with node scripts/experimental/yui-face-check.mjs.
import assert from "node:assert/strict";
import { Group, Color, Vector3 } from "three";
import { addFace } from "./yui-face.mjs";
const head = new Group();
const pose = addFace(head, {
  iris: () => new Color(),
  lid: () => new Color(),
  fringe: [],
});
const surfaces = (name) =>
  head.children
    .filter((m) => m.name === name)
    .map((m) => m.geometry.attributes.position);
const caps = surfaces("YuiGlobe");
const margins = surfaces("YuiLidMargin");
assert.equal(caps.length, 2);
assert.equal(margins.length, 4);
let maxError = 0;
const point = new Vector3();
for (const state of [
  {},
  { gaze: 1 },
  { gaze: -1 },
  { elevation: 1 },
  { elevation: -1 },
  { blink: 0.5 },
  { blink: 1 },
  { wink: 1 },
  { smile: 1, blink: 1, open: 0.94 },
  { open: 1 },
]) {
  pose(state);
  for (const [i, cap] of caps.entries()) {
    const center = new Vector3(i ? 25.62 : -29.13, i ? 2.6 : 0.88, 54);
    for (let k = 0; k < cap.count; k++) {
      const radius = point.fromBufferAttribute(cap, k).distanceTo(center);
      maxError = Math.max(maxError, Math.abs(radius - 22));
    }
    for (const top of [0, 1]) {
      const margin = margins[i * 2 + top];
      const columns = margin.count / 2;
      for (let j = 0; j < columns; j++) {
        point.fromBufferAttribute(cap, top ? cap.count - columns + j : j);
        assert.ok(
          point.equals(new Vector3().fromBufferAttribute(margin, columns + j)),
        );
        if (state.blink === 1 || (i === 1 && state.wink === 1))
          assert.ok(
            point.distanceTo(new Vector3().fromBufferAttribute(cap, j)) < 1e-5,
          );
      }
    }
  }
}
assert.ok(maxError < 1e-5);
console.log("Maximum radial error", maxError);
// The crown and gingiva share the neck even at the interdental scallops.
// Only the mandibular arch moves when the mouth opens.
for (const arch of ["Upper", "Lower"]) {
  const teeth = head.getObjectByName(arch + "Teeth");
  const gums = head.getObjectByName(arch + "Gums");
  const a = teeth.geometry.attributes.position,
    b = gums.geometry.attributes.position;
  const n = teeth.geometry.parameters.widthSegments + 1;
  for (let j = 0; j < n; j++) {
    point.fromBufferAttribute(a, a.count - n + j);
    assert.ok(point.distanceTo(new Vector3().fromBufferAttribute(b, j)) < 1e-5);
  }
  pose({});
  const rest = teeth.quaternion.clone();
  pose({ smile: 1, open: 0.94 });
  assert.equal(teeth.quaternion.equals(rest), arch === "Upper");
  assert.ok(teeth.quaternion.equals(gums.quaternion));
}

// A smile opens the mandible farther at the same lip aperture. Seeking
// back to the original expression must restore both dental surfaces.
const lower = head.getObjectByName("LowerTeeth");
const gum = head.getObjectByName("LowerGums");
pose({ open: 0.8 });
const plain = lower.rotation.x;
pose({ open: 0.8, smile: 1 });
assert.ok(lower.rotation.x > plain);
assert.equal(lower.rotation.x, gum.rotation.x);
pose({ smile: 1 });
assert.equal(lower.rotation.x, 0);
pose({ open: 0.8 });
assert.equal(lower.rotation.x, plain);
assert.equal(gum.rotation.x, plain);
