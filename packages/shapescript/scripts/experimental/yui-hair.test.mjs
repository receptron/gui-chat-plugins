import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { hairMotion } from "./yui-hair.mjs";

test("hair guides preserve the root, segment lengths and cross sections", () => {
  const geo = new T.BufferGeometry();
  const vertices = [],
    normals = [];
  for (let y = 60; y >= -60; y -= 10)
    for (const x of [78, 82]) {
      vertices.push(x, y, -20);
      normals.push(0, 0, 1);
    }
  const pos = new T.Float32BufferAttribute(vertices, 3);
  const normal = new T.Float32BufferAttribute(normals, 3);
  geo.setAttribute("position", pos);
  geo.setAttribute("normal", normal);
  const bend = hairMotion(geo, [{ start: 0, m: 12, n: 2 }]);
  for (const sign of [1, -1]) {
    bend(1.2, sign * 0.6);
    assert.deepEqual(Array.from(pos.array.slice(0, 6)), vertices.slice(0, 6));
    let previous;
    for (let i = 0; i < pos.count; i += 2) {
      const a = new T.Vector3().fromBufferAttribute(pos, i);
      const b = new T.Vector3().fromBufferAttribute(pos, i + 1);
      assert.ok(Math.abs(a.distanceTo(b) - 4) < 1e-4);
      const center = a.lerp(b, 0.5);
      if (previous)
        assert.ok(Math.abs(previous.distanceTo(center) - 10) < 1e-4);
      previous = center;
    }
    assert.ok((previous.x - 80) * sign > 1);
    const sample = pos.array.slice();
    bend(3.6, sign * 0.6);
    assert.notDeepEqual(pos.array, sample);
    bend(1.2, sign * 0.6);
    assert.deepEqual(pos.array, sample);
  }
  bend(2, 0);
  assert.deepEqual(Array.from(pos.array), vertices);
  assert.deepEqual(Array.from(normal.array), normals);
});
