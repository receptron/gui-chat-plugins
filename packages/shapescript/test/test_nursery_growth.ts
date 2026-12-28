import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Box3, Mesh, Vector3 } from "three";
import {
  parseShapeScript,
  linkParts,
  partDirectives,
} from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";

const source = readFileSync(
  new URL("../demos/nursery/GrowingPalm.shape", import.meta.url),
  "utf8",
);
it("anchors the growing palm, carries the crown and unfurls its fronds on independent timelines", () => {
  const root = astToThreeJS(parseShapeScript(source, { authoring: true }));
  try {
    const stem = root.getObjectByName("Stem"),
      crown = root.getObjectByName("Crown");
    assert.ok(stem && crown);
    assert.equal(animationOf(root)?.tracks.length, 17);
    const leaflets: Mesh[] = [];
    crown.traverse((o) => {
      if (o instanceof Mesh) leaflets.push(o);
    });
    assert.equal(leaflets.length, 30);
    const first = leaflets[0]?.parent,
      last = leaflets[28]?.parent;
    assert.ok(first && last);
    function sample(t: number) {
      poseModel(root, t);
      assert.ok(stem && crown && first && last);
      assert.equal(stem.position.length(), 0);
      const tip = new Vector3(0.16 * 6.06, 6.06, 0).applyMatrix4(
        stem.matrixWorld,
      );
      assert.ok(tip.distanceTo(crown.getWorldPosition(new Vector3())) < 1e-6);
      const box = new Box3().setFromObject(crown, true);
      assert.ok(box.min.y > 0);
      return {
        height: crown.position.y,
        first: first.scale.x,
        last: last.scale.x,
        angle: new Vector3(1, 0, 0).transformDirection(last.matrixWorld).y,
        box,
      };
    }
    const start = sample(0),
      early = sample(1.5),
      mid = sample(4.1),
      late = sample(6),
      end = sample(8);
    assert.ok(
      start.height < early.height &&
        early.height < mid.height &&
        mid.height < late.height &&
        late.height < end.height,
    );
    assert.ok(early.first > early.last);
    assert.ok(Math.abs(early.last - start.last) < 1e-6);
    assert.ok(
      early.angle > mid.angle &&
        mid.angle > late.angle &&
        late.angle > end.angle,
    );
    assert.ok(Math.abs(end.angle) < 1e-6);
    assert.deepEqual(sample(4.1), mid);
  } finally {
    disposeObject3D(root);
  }
});
it("keeps a configurable duration when imported as a model", () => {
  const part = partDirectives(source).exports[0];
  assert.ok(part);
  const ref = "demo/palm@1.0";
  const script = linkParts(
    'import "' + ref + '" as Plant\nPlant { seconds 5 }',
    new Map([[ref, part.block]]),
  );
  const root = astToThreeJS(parseShapeScript(script, { authoring: true }));
  try {
    assert.equal(animationOf(root)?.duration, 5);
  } finally {
    disposeObject3D(root);
  }
});
