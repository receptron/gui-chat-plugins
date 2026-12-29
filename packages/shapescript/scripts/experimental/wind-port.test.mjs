import assert from "node:assert/strict";
import { test } from "node:test";
import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from "three";
import { createScatterWind } from "../../src/shapescript/scatterWind.ts";
import { prepareWind } from "./wind-port.mjs";
import { deformWGSL } from "./wgsl-shade.mjs";

const deform =
  "vec3 deform(vec3 p,vec3 root,vec3 n,vec4 params,float time,float seed){return vec3(params.x*p.y*sin(time+seed+root.x),0.,0.);}";
test("validated world-space deformation and ordinary wind install vertex nodes", () => {
  assert.match(deformWGSL(deform), /^fn deform\(/);
  assert.throws(() => deformWGSL(deform + " void main(){}"));
  const group = new Group();
  const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  group.add(mesh);
  assert.equal(
    prepareWind(mesh, mesh.material, () => {}),
    false,
  );
  for (const source of [undefined, deform]) {
    const copy = group.clone();
    createScatterWind(
      group,
      {
        direction: [1, 0, 0],
        amplitude: 0.25,
        period: 2,
        wavelength: 4,
        stiffness: 2,
        deform: source,
      },
      { value: 0 },
    )(copy);
    const tree = copy.children[0];
    assert.ok(prepareWind(tree, tree.material, assert.fail));
    assert.ok(tree.material.positionNode.isNode);
  }
  assert.equal(mesh.material.positionNode, undefined);
});

test("WebGPU isolates rice and bamboo roots even with identical wind settings", () => {
  const keys = [0.7, 3.2].map((height) => {
    const group = new Group();
    const stem = new Mesh(
      new BoxGeometry(0.1, height, 0.1),
      new MeshStandardMaterial(),
    );
    stem.position.y = height / 2;
    group.add(stem);
    const plant = group.clone();
    createScatterWind(
      group,
      {
        direction: [1, 0, 0],
        amplitude: 0.28,
        period: 6,
        wavelength: 15,
        stiffness: 2.5,
        gust: 1,
      },
      { value: 0 },
    )(plant);
    const mesh = plant.children[0];
    const key = mesh.material.customProgramCacheKey();
    assert.ok(prepareWind(mesh, mesh.material, assert.fail));
    const gpuKey = mesh.material.customProgramCacheKey();
    assert.ok(prepareWind(mesh, mesh.material, assert.fail));
    assert.equal(mesh.material.customProgramCacheKey(), gpuKey);
    return { key, gpuKey };
  });
  assert.equal(keys[0].key, keys[1].key);
  assert.notEqual(keys[0].gpuKey, keys[1].gpuKey);
});
