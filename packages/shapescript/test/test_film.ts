import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

function materials(s: string) {
  const found: THREE.MeshPhysicalMaterial[] = [];
  astToThreeJS(parseShapeScript(s)).traverse((o) => {
    if (
      o instanceof THREE.Mesh &&
      o.material instanceof THREE.MeshPhysicalMaterial
    )
      found.push(o.material);
  });
  return found;
}
it("sets film thickness in nm per instance and preserves conventional presets", () => {
  const films = materials(`define Shell shader {
  finish {
    filmIOR 1.46
    filmThickness 390
  }
 }
 sphere { material Shell }
 sphere {
   material Shell
   finish {
     filmThickness 510
     iridescence .6
   }
 }
 sphere { material Shell }
 sphere { material iridescent }`);
  assert.deepEqual(
    films.map((m) => [
      m.iridescence,
      m.iridescenceIOR,
      m.iridescenceThicknessMaximum,
    ]),
    [
      [1, 1.46, 390],
      [0.6, 1.46, 510],
      [1, 1.46, 390],
      [1, 1.3, 400],
    ],
  );
  assert.equal(films[0]?.iridescenceThicknessMinimum, 390);
  assert.equal(films[3]?.clearcoat, 0.5);
});
it("can disable the film and rejects invalid optics", () => {
  assert.equal(
    materials("sphere { finish {\n filmThickness 400\n iridescence 0\n} }")[0]
      ?.iridescence,
    0,
  );
  for (const spec of [
    "filmThickness 0",
    "filmThickness 2001",
    "filmIOR .8",
    "filmIOR 4",
    "iridescence 1.1",
    "filmIOR 1.4\nfilmIOR 2",
  ])
    assert.throws(
      () => materials("sphere { finish {\n" + spec + "\n} }"),
      /finish/,
    );
});
