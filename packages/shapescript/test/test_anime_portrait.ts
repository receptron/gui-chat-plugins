import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { toonOf } from "../src/shapescript/toon";
import { disposeObject3D } from "../src/shapescript/dispose";

function portrait(lines: string) {
  const model = astToThreeJS(
    parseShapeScript(`rig anime {
 outfit "casual"
 animeHead {
  hair bob
  ${lines}
 }
}`),
  );
  try {
    const head = model.getObjectByName("anime head") as THREE.Mesh;
    const p = head.geometry.getAttribute("position");
    const h = new THREE.Box3().setFromObject(head).getSize(new THREE.Vector3());
    head.geometry.computeBoundingBox();
    const box = head.geometry.boundingBox;
    assert.ok(box);
    const section = (y: number) => {
      let zMin = 0,
        zMax = 0;
      for (let i = 0; i < p.count; i++) {
        if (
          Math.abs((p.getY(i) - box.min.y) / (box.max.y - box.min.y) - y) > 0.02
        )
          continue;
        zMin = Math.min(zMin, p.getZ(i));
        zMax = Math.max(zMax, p.getZ(i));
      }
      assert.ok(zMax > 0);
      assert.ok(Math.abs(zMin + zMax) < 1e-6);
      return zMax;
    };
    let torso = 0;
    const shapes: number[] = [];
    model.traverse((m) => {
      if (!(m instanceof THREE.Mesh)) return;
      const position = m.geometry.getAttribute("position");
      let sum = 0;
      for (let i = 0; i < position.count; i++)
        sum += Math.abs(position.getX(i)) + Math.abs(position.getZ(i));
      if (m instanceof THREE.SkinnedMesh) torso += sum;
      else shapes.push(sum);
    });
    return {
      h,
      jaw: section(0.12),
      cheeks: section(0.28),
      eyes: section(0.49),
      gloss: toonOf(head.material as THREE.Material)?.gloss,
      torso,
      shapes,
    };
  } finally {
    disposeObject3D(model);
  }
}
it("portrait controls preserve neutral geometry and adjust the two sides equally", () => {
  const base = portrait("");
  assert.deepEqual(
    portrait("jaw 0\ncheeks 0\npupil 1\nbuild 1\nskinGloss 0"),
    base,
  );
  const full = portrait("jaw -.8\ncheeks .8\nbuild 1.15\nskinGloss .24");
  assert.equal(full.gloss, 0.24);
  assert.ok(full.cheeks > base.cheeks);
  assert.ok(full.jaw < base.jaw);
  assert.equal(full.eyes, base.eyes);
  assert.ok(full.torso > base.torso);
  assert.equal(full.h.y, base.h.y);
  const pupil = portrait("pupil 1.5");
  assert.equal(pupil.torso, base.torso);
  assert.equal(pupil.shapes.filter((s, i) => s !== base.shapes[i]).length, 2);
});
it("invalid portrait options are diagnosed at the source line", () => {
  for (const line of [
    "cheeks 2",
    "jaw -1.01",
    "build .5",
    "skinGloss -1",
    "pupil 1.6",
    "jaw .5 .8",
    "build 1\nbuild 1",
  ])
    assert.throws(() => portrait(line), /animeHead.*line [56]/);
});
