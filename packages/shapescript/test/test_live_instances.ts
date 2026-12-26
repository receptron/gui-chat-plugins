import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";
import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createModelDisplay } from "../src/display/instancing";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeReportOf } from "../src/shapescript/report";

it("keeps live instance transforms when static scenery is batched", () => {
  const model = new THREE.Group();
  const scenery = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial(),
  );
  const moving = new THREE.InstancedMesh(scenery.geometry, scenery.material, 5);
  moving.computeBoundingBox();
  moving.computeBoundingSphere();
  model.add(scenery, scenery.clone(), moving);
  const display = createModelDisplay(model);
  try {
    assert.equal(display.stats.batches, 1);
    const drawn = display.object.children.find(
      (child) => display.sourceOf(child) === moving,
    );
    assert.ok(drawn instanceof THREE.InstancedMesh);
    moving.setMatrixAt(0, new THREE.Matrix4().makeTranslation(8, 0, 0));
    moving.instanceMatrix.needsUpdate = true;
    moving.computeBoundingBox();
    moving.computeBoundingSphere();
    display.sync();
    const matrix = new THREE.Matrix4();
    drawn.getMatrixAt(0, matrix);
    assert.equal(matrix.elements[12], 8);
    assert.deepEqual(drawn.boundingSphere, moving.boundingSphere);
    assert.deepEqual(drawn.boundingBox, moving.boundingBox);
  } finally {
    display.dispose();
    disposeObject3D(model);
  }
});

it("reports all drawn triangles and frees the instance buffers", () => {
  const model = new THREE.Group();
  const moving = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial(),
    5,
  );
  model.add(moving);
  let releases = 0;
  moving.addEventListener("dispose", () => {
    releases++;
  });
  const report = shapeReportOf(model);
  disposeObject3D(model);
  assert.equal(report.triangles, 60);
  assert.equal(releases, 1);
});

it("seeks a scripted swarm alongside batched scenery", () => {
  const model = astToThreeJS(
    parseShapeScript(`define Fish { cube { size .2 .05 .05 } }
cube
cube { position 4 0 0 }
swarm Shoal {
  model Fish
  count 7
}`),
    {},
  );
  const display = createModelDisplay(model);
  try {
    assert.ok(display.stats.batches > 0);
    const frame = (time: number) => {
      seekPose(model, time);
      display.sync();
      const values: number[] = [];
      display.object.traverse((item) => {
        if (item instanceof THREE.InstancedMesh && item.count === 7)
          values.push(...item.instanceMatrix.array);
      });
      assert.equal(values.length, 7 * 16);
      return values;
    };
    const first = frame(0);
    assert.notDeepEqual(frame(1), first);
    assert.deepEqual(frame(0), first);
  } finally {
    display.dispose();
    disposeObject3D(model);
  }
});
