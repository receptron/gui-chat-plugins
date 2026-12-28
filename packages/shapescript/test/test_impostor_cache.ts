import { it } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import {
  parseShapeScript,
  astToThreeJS,
  bakeImpostorBundle,
  prepareImpostorCache,
} from "../src/core/index";
import { evictions, type AtlasStore } from "../src/shapescript/impostorCache";
function scene(pixels = 64, season = "autumn") {
  return astToThreeJS(
    parseShapeScript(`scatter {
 count 6
 seed 14
 surface { cube { size 12 .1 12 } }
 impostor {
 pixels ${pixels}
 views 3
 resolution 32
 tree {
  type oak
  season ${season}
  seed 48
 }
 }
 }`),
  );
}
it("restores one cached atlas across scatter placements and threshold changes", async () => {
  const rows = new Map<string, Uint8Array>();
  const store: AtlasStore = {
    async load(keys) {
      assert.equal(keys.length, 1);
      return keys.map((key) => rows.get(key));
    },
    async save(key, bytes) {
      rows.set(key, bytes);
    },
  };
  const original = scene();
  assert.equal(await prepareImpostorCache(original, store), 0);
  assert.equal(rows.size, 0);
  const bytes = bakeImpostorBundle(original);
  await delay(5);
  assert.equal(rows.size, 1);
  const next = scene(90);
  assert.equal(await prepareImpostorCache(next, store), 1);
  assert.deepEqual(bakeImpostorBundle(next), bytes);
  assert.equal(await prepareImpostorCache(scene(64, "winter"), store), 0);
  for (const value of rows.values()) value.fill(0);
  const stale = scene();
  assert.equal(await prepareImpostorCache(stale, store), 0);
  assert.deepEqual(bakeImpostorBundle(stale), bytes);
});
it("keeps storage optional and does not wait indefinitely for reads", async () => {
  for (const load of [
    async () => {
      throw Error("blocked");
    },
    () => new Promise<unknown[]>(() => {}),
  ]) {
    const root = scene();
    assert.equal(
      await prepareImpostorCache(root, {
        load,
        async save() {
          throw Error("quota");
        },
      }),
      0,
    );
    assert.ok(bakeImpostorBundle(root).length > 0);
  }
  await delay(5);
});
it("bounds disk rows by bytes and count, accounting for replacements", () => {
  const stamp = (n: number, bytes = 1) => ({ key: String(n), time: n, bytes });
  const rows = Array.from({ length: 129 }, (_, i) => stamp(i));
  assert.deepEqual(evictions(rows, stamp(128)), ["0"]);
  assert.deepEqual(
    evictions(rows, stamp(129, 64 * 1024 * 1024 - 2)).length,
    127,
  );
});
