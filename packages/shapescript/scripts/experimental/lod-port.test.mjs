import { test } from "node:test";
import assert from "node:assert/strict";
import { Group, LOD, PerspectiveCamera, OrthographicCamera } from "three";
import { pinLodCamera } from "./lod-port.mjs";

test("shadow and reflection passes preserve main-camera levels through seeks", () => {
  const main = new PerspectiveCamera();
  const shadow = new OrthographicCamera();
  const reflection = new PerspectiveCamera();
  const lod = new LOD().addLevel(new Group(), 0).addLevel(new Group(), 10);
  const root = new Group().add(lod);
  root.updateMatrixWorld();
  pinLodCamera(root, main);
  for (const z of [2, 25, 2]) {
    main.position.z = z;
    main.updateMatrixWorld();
    lod.update(main);
    for (const auxiliary of [shadow, reflection]) {
      auxiliary.position.z = 27 - z;
      auxiliary.updateMatrixWorld();
      lod.update(auxiliary);
      assert.equal(lod.getCurrentLevel(), z === 2 ? 0 : 1);
    }
  }
});
