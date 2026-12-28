import { readFileSync } from "node:fs";
import { it } from "node:test";
import assert from "node:assert/strict";
import { parseShapeScript } from "../src/shapescript/parser";
import { evaluateShade } from "../src/shapescript/shadeCpu";
import { Evaluator, type MaterialValue } from "../src/shapescript/evaluator";
it("keeps scratches across stock seams and corrodes only stripped paint", () => {
  const def = parseShapeScript(
    readFileSync(
      new URL("../demos/solids/HarborSteel.shape", import.meta.url),
      "utf8",
    ),
    { authoring: true },
  )[0];
  assert.ok(def?.type === "define" && def.value);
  const { glsl, params, color } = new Evaluator().evaluate(
    def.value,
  ) as MaterialValue;
  assert.ok(glsl && params && color);
  let bare = 0,
    intact = 0;
  for (let j = -8; j <= 8; j++) {
    const at = (
      x: number,
      offset: number,
      time: number,
    ): ReturnType<typeof evaluateShade> =>
      evaluateShade(glsl, [x, j / 10, 0.065], [0, 0, 1], color, params, time, [
        offset,
        0,
        0,
        23,
      ]);
    for (const t of [0, 2, 4, 6, 8])
      assert.deepEqual(at(0.78, -0.78, t), at(-0.78, 0.78, t));
    for (let i = -15; i <= 15; i++) {
      const worn = at(i / 10, 0, 2),
        wet = at(i / 10, 0, 4),
        dry = at(i / 10, 0, 8);
      assert.equal(worn.height, wet.height);
      assert.equal(worn.metallicity, wet.metallicity);
      if (Number(worn.metallicity) > 0.8) {
        bare++;
        assert.ok(Number(wet.roughness) < Number(worn.roughness));
        assert.ok(Number(dry.roughness) > Number(worn.roughness));
        assert.ok(Number(dry.metallicity) < Number(worn.metallicity));
        assert.ok(dry.height < worn.height);
      } else if (worn.metallicity === 0) {
        intact++;
        assert.deepEqual(dry, worn);
      }
    }
  }
  assert.ok(bare > 10 && intact > 100);
});
