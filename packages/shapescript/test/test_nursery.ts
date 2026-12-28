import assert from "node:assert/strict";
import { it } from "node:test";
import { readFileSync } from "node:fs";
import { Box3, Mesh } from "three";
import {
  linkParts,
  parseShapeScript,
  partDirectives,
} from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";

for (const name of ["BerryBush", "IslandPalm"])
  it(name + " imports with continuous, deterministic maturity controls", () => {
    const src = readFileSync(
      new URL("../demos/nursery/" + name + ".shape", import.meta.url),
      "utf8",
    );
    const { exports, imports } = partDirectives(src);
    assert.equal(imports.length, 0);
    assert.equal(exports.length, 1);
    const part = exports[0];
    assert.ok(part);
    const block = part.block;
    const ref = "demo/" + name.toLowerCase() + "@1.0";
    function measure(maturity: number, variant = 42) {
      const scene = linkParts(
        'import "' +
          ref +
          '" as Specimen\nSpecimen {\n maturity ' +
          maturity +
          "\n variant " +
          variant +
          "\n}",
        new Map([[ref, block]]),
      );
      const root = astToThreeJS(parseShapeScript(scene, { authoring: true }));
      try {
        let meshes = 0;
        root.traverse((node) => {
          if (node instanceof Mesh) meshes++;
        });
        assert.ok(meshes > 1 && meshes < 200);
        const box = new Box3().setFromObject(root, true);
        assert.ok(box.min.y >= -0.025 && box.min.y <= 0.025);
        return box;
      } finally {
        disposeObject3D(root);
      }
    }
    const small = measure(0),
      half = measure(0.5),
      large = measure(1);
    assert.ok(small.max.y < half.max.y && half.max.y < large.max.y);
    const next = measure(0.501);
    assert.ok(next.max.y > half.max.y && next.max.y - half.max.y < 0.02);
    assert.deepEqual(measure(0.5), half);
    assert.notDeepEqual(measure(0.5, 9), half);
    assert.deepEqual(measure(1.5), large);
  });
