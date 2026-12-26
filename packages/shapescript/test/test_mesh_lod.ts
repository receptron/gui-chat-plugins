import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createModelDisplay } from "../src/display/instancing";
import { disposeObject3D } from "../src/shapescript/dispose";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

const build = (script: string) => astToThreeJS(parseShapeScript(script));

describe("LOD alternatives for geometry", () => {
  it("keeps placed parts anchored at the near geometry, switching deterministically at exact distances", () => {
    const model = build(`export define Building {
  define radius 10
  lod {
    near radius { cube { size 2 } }
    medium radius * 2 { sphere { size 2 } }
    far {}
  }
}
Building { position 500 2 -8 }
Building { position 700 2 -8 }`);
    const display = createModelDisplay(model);
    try {
      const levels: THREE.LOD[] = [];
      display.object.traverse((o) => {
        if (o instanceof THREE.LOD) levels.push(o);
      });
      assert.equal(levels.length, 2);
      display.object.updateMatrixWorld(true);
      const [first, second] = levels;
      assert.ok(first && second);
      assert.deepEqual(
        first.getWorldPosition(new THREE.Vector3()).toArray(),
        [500, 2, -8],
      );
      assert.deepEqual(
        new THREE.Box3()
          .setFromObject(first)
          .getCenter(new THREE.Vector3())
          .toArray(),
        [500, 2, -8],
      );
      const camera = new THREE.PerspectiveCamera();
      for (const [x, a, b] of [
        [500, 0, 2],
        [510, 1, 2],
        [520, 2, 2],
        [691, 2, 0],
        [519, 1, 2],
        [500, 0, 2],
      ] as const) {
        camera.position.set(x, 2, -8);
        camera.updateMatrixWorld();
        for (const lod of levels) lod.update(camera);
        assert.deepEqual(
          levels.map((lod) => lod.getCurrentLevel()),
          [a, b],
        );
        for (const lod of levels)
          assert.equal(lod.children.filter((o) => o.visible).length, 1);
      }
    } finally {
      display.dispose();
      disposeObject3D(model);
    }
  });
  it("supports two levels for absolute coordinates and preserves existing named blocks", () => {
    const model = build(`lod {
 near 50 { cube { position -150 0 20 } }
 far { sphere { position -150 0 20 } }
}
define lod { cube }
lod { size 2 }`);
    try {
      const first = model.children[0];
      assert.ok(first instanceof THREE.LOD);
      assert.deepEqual(first.position.toArray(), [-150, 0, 20]);
      assert.equal(first.levels.length, 2);
      assert.equal(model.children.length, 2);
    } finally {
      disposeObject3D(model);
    }
  });
  it("rejects missing or misordered levels and invalid thresholds", () => {
    for (const s of [
      "near 1 {}",
      "far {}",
      "medium 1 {} far {}",
      "near 0 {} far {}",
      "near -2 {} far {}",
      "near 5 {} medium 5 {} far {}",
      "near 10 {} medium 1 {} far {}",
    ]) {
      assert.throws(() => build("lod { " + s + " }"), /lod/);
    }
  });
});
