import { test } from "node:test";
import assert from "node:assert/strict";
import { bakeDebris } from "./debris.mjs";

const settings = { rows: 3, columns: 3, seed: 52, seconds: 2, fps: 15 };
function tracks(mode) {
  return bakeDebris({ ...settings, mode })
    .split("animate {")
    .slice(1)
    .map((block) =>
      block
        .split("\n")
        .filter((s) => s.startsWith(" key "))
        .map((s) => {
          const [, t, ...pose] = s.trim().split(" ");
          return { time: Number(t), pose: pose.join(" ") };
        }),
    );
}

test("seeded debris bakes repeat after independent simulations", () => {
  const first = bakeDebris(settings);
  assert.notEqual(bakeDebris({ ...settings, seed: 53 }), first);
  assert.equal(first, bakeDebris(settings));
});

test("reverse and mirror use the original collision poses in reverse order", () => {
  const forward = tracks("forward"),
    reverse = tracks("reverse"),
    mirror = tracks("mirror");
  assert.equal(forward.length, 9);
  for (const [i, f] of forward.entries()) {
    const r = reverse[i],
      m = mirror[i];
    assert.equal(m[0].time, 0);
    assert.equal(m.at(-1).time, 4);
    assert.equal(m.length, 2 * f.length - 1);
    assert.notEqual(m[0].pose, m[f.length - 1].pose);
    for (const [j, s] of f.entries()) {
      assert.deepEqual(m[j], s);
      assert.equal(m.at(-1 - j).pose, s.pose);
      assert.equal(r.at(-1 - j).pose, s.pose);
      assert.ok(Math.abs(r.at(-1 - j).time + s.time - 2) < 1e-6);
      assert.ok(Math.abs(m.at(-1 - j).time + s.time - 4) < 1e-6);
    }
    assert.ok(m.every(({ time }, k) => !k || time > m[k - 1].time));
  }
});

test("rejects oversized grids, invalid settings and playback beyond key budget", () => {
  for (const invalid of [
    { rows: 0 },
    { columns: 1e8 },
    { seconds: 12, fps: 60 },
    { mode: "loop" },
    { seed: 1.3 },
    { impulse: Infinity },
    { size: [1, 0.1, 1] },
    { fake: true },
  ]) {
    assert.throws(() => bakeDebris(invalid), /debris settings/);
  }
});
