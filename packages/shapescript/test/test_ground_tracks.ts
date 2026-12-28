import { it } from "node:test";
import assert from "node:assert/strict";
import type * as THREE from "three";
import {
  snowfield,
  SNOWFIELD_MAX_VERTICES,
} from "../src/shapescript/snowfield";
import type { SceneField } from "../src/shapescript/types";

const stamp = { time: 1, x: 0.5, z: -0.5, radius: 0.3, strength: 1 };
function build(style: string, recovery = 2, events = [stamp]) {
  const fields = [{ name: "size" }, { name: "detail" }] as SceneField[];
  const { object, effect } = snowfield(
    fields,
    (name) => (name === "size" ? [2, 2] : [0.5]),
    { style, recovery, events },
  );
  assert.ok(effect);
  const geometry = (object.children[0] as THREE.Mesh).geometry;
  const pos = geometry.getAttribute("position");
  assert.ok(pos.count <= SNOWFIELD_MAX_VERTICES);
  const sample = (x: number, z: number) => {
    for (let i = 0; i < pos.count; i++)
      if (pos.getX(i) === x && pos.getZ(i) === z) return i;
    throw Error("missing grid point");
  };
  return {
    object,
    geometry,
    pos,
    sample,
    seek: (t: number) => effect.seek(t, 5),
  };
}

for (const style of ["snow", "sand", "mud", "grass", "rice"]) {
  it(
    style +
      " tracks compress the local surface and recover identically on seek",
    () => {
      const { pos, geometry, object, sample, seek } = build(style);
      const center = sample(stamp.x, stamp.z);
      const far = sample(-stamp.x, -stamp.z);
      const color = geometry.getAttribute("color");
      const rest = pos.array.slice(),
        light = color.getX(center);
      const before = pos.getY(center),
        untouched = pos.getY(far);
      seek(1);
      const pressed = pos.getY(center);
      assert.ok(pressed < before);
      assert.ok(color.getX(center) < light);
      assert.equal(pos.getY(far), untouched);
      const normal = geometry.getAttribute("normal").array.slice();
      const snapshot = pos.array.slice();
      if (style === "grass" || style === "rice") {
        const blades = (object.children[1] as THREE.Mesh).geometry.getAttribute(
          "position",
        );
        const bent = blades.array.slice();
        seek(0);
        assert.ok(
          bent.some(
            (n, i) => i % 9 === 8 && n > Number(blades.array[i]) + 0.05,
          ),
        );
        seek(1);
        assert.deepEqual(blades.array, bent);
      } else {
        assert.ok(snapshot.some((v, i) => v > Number(rest[i])));
      }
      seek(2);
      assert.ok(Math.abs(pos.getY(center) - (pressed + before) / 2) < 1e-6);
      seek(3);
      assert.deepEqual(pos.array, rest);
      assert.equal(color.getX(center), light);
      seek(1);
      assert.deepEqual(pos.array, snapshot);
      assert.deepEqual(geometry.getAttribute("normal").array, normal);
      seek(0.99);
      assert.deepEqual(pos.array, rest);
    },
  );
}

it("persistent tracks retain separate contacts without sinking repeatedly in one spot", () => {
  const { sample, pos, seek } = build("mud", 0, [
    stamp,
    { ...stamp, time: 2 },
    { ...stamp, time: 3, x: 0 },
  ]);
  const a = sample(stamp.x, stamp.z),
    b = sample(0, stamp.z);
  seek(1);
  const first = pos.getY(a),
    second = pos.getY(b);
  seek(5);
  assert.equal(pos.getY(a), first);
  assert.ok(pos.getY(b) < second);
  seek(2);
  assert.equal(pos.getY(b), second);
});

it("bounds total work even for many large contacts", () => {
  assert.throws(
    () => build("sand", 0, Array(3000).fill({ ...stamp, radius: 5 })),
    /ground contact budget/,
  );
});

it("receives contacts resolved after the mesh was built", () => {
  const events: (typeof stamp)[] = [];
  const { sample, pos, seek } = build("snow", 0, events);
  const i = sample(stamp.x, stamp.z);
  const before = pos.getY(i);
  events.push(stamp);
  seek(1);
  assert.ok(pos.getY(i) < before);
  seek(0);
  assert.equal(pos.getY(i), before);
});
