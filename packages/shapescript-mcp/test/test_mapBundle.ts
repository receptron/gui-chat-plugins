import assert from "node:assert/strict";
import { it } from "node:test";
import { packMaps, unpackMaps } from "../src/mapBundle";

const pixel = { width: 1, height: 1, data: new Uint8Array([1, 2, 3, 255]) };
it("round trips many named maps from an offset view", () => {
  const assets = Object.fromEntries(
    Array.from({ length: 300 }, (_, i) => [
      "slot-" + i + ".png",
      { ...pixel, data: new Uint8Array([i, 1, 2, 3]) },
    ]),
  );
  const packed = packMaps(assets),
    buffer = new Uint8Array(packed.length + 4);
  buffer.set(packed, 2);
  assert.deepEqual({ ...unpackMaps(buffer.subarray(2, -2)) }, assets);
});
it("checks map names, dimensions, decoded budgets and exact boundaries", () => {
  assert.throws(() => packMaps({ "../a": pixel }));
  assert.throws(() => packMaps({ a: { ...pixel, width: 2 } }));
  const big = {
    width: 2048,
    height: 2048,
    data: new Uint8Array(2048 * 2048 * 4),
  };
  assert.throws(() => packMaps({ a: big, b: big, c: pixel }), /32 MiB/);
  const bytes = packMaps({ a: pixel, b: pixel });
  for (let i = 0; i < bytes.length; i++)
    assert.throws(() => unpackMaps(bytes.subarray(0, i)));
  assert.throws(() => unpackMaps(new Uint8Array([...bytes, 0])));
  for (const [at, v] of [
    [0, 0],
    [4, 255],
    [8, 65],
    [9, 9],
    [13, 47],
    [23, 97],
  ] as const) {
    const bad = bytes.slice();
    bad[at] = v;
    assert.throws(() => unpackMaps(bad));
  }
});
