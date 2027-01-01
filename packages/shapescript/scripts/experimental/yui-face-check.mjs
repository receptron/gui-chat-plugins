// Run with node scripts/experimental/yui-face-check.mjs.
import assert from "node:assert/strict";
import { Group, Color, Euler, Vector3 } from "three";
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
  { smile: 0.75, blink: 0.45, open: 0.45 },
  { smile: 1, blink: 0.9, open: 0.8 },
  { smile: 1, blink: 1, open: 0.94 },
  { open: 1 },
]) {
  pose(state);
  for (const [i, cap] of caps.entries()) {
    const center = new Vector3(
      (i ? 19.72 : -23.23) + 3 * Math.tan(0.05),
      i ? 2.6 : 0.88,
      48,
    );
    for (let k = 0; k < cap.count; k++) {
      const radius = point.fromBufferAttribute(cap, k).distanceTo(center);
      maxError = Math.max(maxError, Math.abs(radius - 26));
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
  assert.ok(!teeth.visible && !gums.visible);
  pose({ smile: 1, open: 0.94 });
  assert.equal(teeth.quaternion.equals(rest), arch === "Upper");
  assert.ok(teeth.visible && gums.visible);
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

// Sample the transition, not just its endpoints. The two lids can travel
// independently near each canthus but must never cross on the globe.
for (const smile of [0, 1]) {
  let previous;
  for (const blink of [0, 0.25, 0.5, 0.75, 1]) {
    pose({ blink, smile, open: smile * 0.94 });
    const gaps = [];
    for (const [i, cap] of caps.entries()) {
      const width = margins[2 * i].count / 2;
      for (let j = 0; j < width; j++) {
        const gap = cap.getY(cap.count - width + j) - cap.getY(j);
        assert.ok(gap >= -1e-5);
        if (!j || j === width - 1) assert.ok(Math.abs(gap) < 1e-5);
        if (previous) assert.ok(gap <= previous[gaps.length] + 1e-5);
        gaps.push(gap);
      }
    }
    previous = gaps;
  }
}

// Hand-read left/right outline pairs in the 290 × 319 portrait grid,
// y = 130..220 every 10 units. Only sample the facial skin, excluding
// hair and ears. Average five adjacent rows to reduce grid aliasing.
const skin = head.children
  .map((m) => m.geometry.attributes.position)
  .find((p) => p.count === 201 * 146);
assert.ok(skin);
function checkOutline(expression, rotation, offset, outline) {
  pose(expression);
  const rows = Array.from({ length: 319 }, () => [Infinity, -Infinity]);
  for (let i = 0; i < skin.count; i++) {
    point.fromBufferAttribute(skin, i);
    point.y += 45;
    point.applyEuler(rotation);
    const x = 145 + point.x + offset;
    const row = rows[Math.round(159.5 - 32 + 45 - point.y)];
    if (!row) continue;
    row[0] = Math.min(row[0], x);
    row[1] = Math.max(row[1], x);
  }
  const errors = outline.flatMap((pair, i) => {
    const y = 130 + 10 * i;
    const band = rows
      .slice(y - 2, y + 3)
      .filter((row) => Number.isFinite(row[0]));
    assert.ok(band.length);
    return pair.map((expected, k) =>
      Math.abs(
        expected -
          Math.round(band.reduce((sum, row) => sum + row[k], 0) / band.length),
      ),
    );
  });
  const mean = errors.reduce((sum, e) => sum + e, 0) / errors.length;
  console.log("Outline mean and maximum error", mean, Math.max(...errors));
  assert.ok(mean <= 1.25 && Math.max(...errors) <= 3);
}
checkOutline({}, new Euler(0, 0.05, 0), 0, [
  [89, 210],
  [89, 210],
  [90, 209],
  [91, 208],
  [93, 205],
  [96, 202],
  [100, 198],
  [108, 190],
  [120, 179],
  [136, 166],
]);
// Align the laughing portrait by the same 22 px at width 960 as the lip study.
checkOutline(
  { smile: 1, blink: 1, open: 0.94 },
  new Euler(-0.204, 0.211, 0.2),
  6.65,
  [
    [90, 222],
    [92, 224],
    [94, 225],
    [97, 226],
    [100, 225],
    [104, 223],
    [109, 221],
    [118, 216],
    [128, 209],
    [146, 199],
  ],
);

// A frontal outline can match even with a dent beside the ear. Measure the
// change of geometric normals along both grid axes before shading filters.
pose({});
const surface = head.children
  .find((m) => m.geometry.attributes.position === skin)
  .geometry.clone();
const cheekIndices = [];
for (let i = 0; i < skin.count; i++) {
  const { x, y, z } = point.fromBufferAttribute(skin, i);
  if (Math.abs(x) > 34 && y < -32 && y > -88 && z > 0 && z < 55)
    cheekIndices.push(i);
}
assert.ok(cheekIndices.length > 100);
// Each 48 x 14 eyelid patch ends at the rim cut from the skin grid.
// Compare all paired positions, including the two outer corners.
const patches = head.children
  .map((m) => m.geometry.attributes.position)
  .filter((p) => p.count === 49 * 15);
assert.equal(patches.length, 4);
const adjacent = new Vector3();
for (const smile of [0, 0.55, 1]) {
  pose({ smile, blink: smile, open: 0.94 * smile });
  for (const [index, patch] of patches.entries()) {
    const side = index < 2 ? -1 : 1;
    const vertical = index % 2 ? 1 : -1;
    for (let k = 0; k <= 48; k++) {
      const row = 70 + vertical * Math.min(12, k, 48 - k);
      const column = 100 + side * (5 + Math.max(0, Math.min(24, k - 12)));
      point.fromBufferAttribute(skin, row * 201 + column);
      adjacent.fromBufferAttribute(patch, 14 * 49 + k);
      assert.ok(
        point.distanceTo(adjacent) < 0.1,
        `Lid seam at smile ${smile}, patch ${index}, column ${k}`,
      );
    }
  }
  surface.attributes.position.copyArray(skin.array);
  surface.computeVertexNormals();
  const angles = [];
  const normals = surface.attributes.normal;
  for (const i of cheekIndices) {
    point.fromBufferAttribute(normals, i);
    for (const step of [1, 201]) {
      angles.push(
        (point.angleTo(adjacent.fromBufferAttribute(normals, i + step)) * 180) /
          Math.PI,
      );
    }
  }
  angles.sort((a, b) => a - b);
  const p99 = angles[Math.floor((angles.length - 1) * 0.99)];
  const peak = angles.at(-1);
  assert.ok(
    p99 < 4.5 && peak < 7,
    `Cheek bend at smile ${smile}: p99 ${p99}°, peak ${peak}°`,
  );
}
surface.dispose();
