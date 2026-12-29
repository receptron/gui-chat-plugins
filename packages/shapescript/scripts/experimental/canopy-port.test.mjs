import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from "three";
import { createScatterWind } from "../../src/shapescript/scatterWind.ts";
import { prepareWind } from "./wind-port.mjs";

test("only screen LOD filters leaf normals and roughness, including when shadow materials share groveUp", () => {
  const source = new Group();
  source.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial()));
  for (const screenLod of [true, false]) {
    const plant = source.clone();
    createScatterWind(
      source,
      {
        direction: [1, 0, 0],
        amplitude: 0.25,
        period: 2,
        wavelength: 4,
        stiffness: 2,
      },
      { value: 0 },
      screenLod,
    )(plant);
    const leaf = plant.children[0];
    for (const material of [
      leaf.material,
      leaf.customDepthMaterial,
      leaf.customDistanceMaterial,
    ]) {
      assert.ok(prepareWind(leaf, material));
      assert.ok(material.positionNode.isNode);
      const filtered = screenLod && material === leaf.material;
      assert.equal(!!material.normalNode?.isNode, filtered);
      assert.equal(!!material.roughnessNode?.isNode, filtered);
    }
  }
});
