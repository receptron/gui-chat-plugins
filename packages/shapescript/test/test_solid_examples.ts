import { readFileSync } from "node:fs";
import { it } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  astToThreeJS,
  parseShapeScript,
  disposeObject3D,
} from "../src/core/index";
import { evaluateShade } from "../src/shapescript/shadeCpu";
import { Evaluator, type MaterialValue } from "../src/shapescript/evaluator";

for (const name of ["Walnut", "Gneiss", "Loam", "Conglomerate"]) {
  it(name + " matches the opposed cut faces in stock space", () => {
    const ast = parseShapeScript(
      readFileSync(
        new URL("../demos/solids/" + name + ".shape", import.meta.url),
        "utf8",
      ),
      { authoring: true },
    );
    const def = ast[0];
    assert.ok(def?.type === "define" && def.shader === "material" && def.value);
    const { glsl, color, params } = new Evaluator().evaluate(
      def.value,
    ) as MaterialValue;
    assert.ok(glsl && params && color);
    const root = astToThreeJS(ast);
    try {
      const stock: number[][] = [];
      root.traverse((node) => {
        if (node instanceof T.Mesh && node.material.userData.glslStock)
          stock.push(node.material.userData.glslStock);
      });
      assert.equal(stock.length, 2);
      const colors = new Set<string>();
      for (const y of [-0.55, -0.25, 0, 0.32, 0.53])
        for (const z of [-0.42, 0.13, 0.55]) {
          const [left, right] = stock.map(
            (s, i): ReturnType<typeof evaluateShade> => {
              const sign = i === 0 ? 1 : -1;
              return evaluateShade(
                glsl,
                [sign * 0.55, y, z],
                [sign, 0, 0],
                color,
                params,
                0,
                s,
              );
            },
          );
          assert.deepEqual(left, right);
          colors.add(JSON.stringify(left?.color));
        }
      assert.ok(colors.size > 6);
    } finally {
      disposeObject3D(root);
    }
  });
}
