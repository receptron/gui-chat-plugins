import assert from "node:assert/strict";
import { it } from "node:test";
import { buildCloudForm } from "../src/display/cloudField";

it("builds distinct, bounded and repeatable cloud scaffolds from eight recipes", () => {
  const masses = new Set<number>();
  for (const type of [
    "cumulus",
    "cumulonimbus",
    "cirrus",
    "lenticular",
    "mammatus",
    "stratocumulus",
    "supercell",
    "sea",
  ]) {
    const a = buildCloudForm(type, 42);
    const b = buildCloudForm(type, 42);
    assert.deepEqual(a.offset, b.offset);
    assert.deepEqual(a.data, b.data);
    assert.equal(a.data.length, 112 * 80 * 112);
    const mass = a.data.reduce((sum, x) => sum + x, 0);
    assert.ok(mass > 0 && mass < a.data.length * 255);
    masses.add(mass);
    assert.notDeepEqual(a.data, buildCloudForm(type, 43).data);
  }
  assert.equal(masses.size, 8);
  for (const type of ["fog", "constructor", "__proto__"])
    assert.throws(() => buildCloudForm(type, 42), /Unknown cloud family/);
});
