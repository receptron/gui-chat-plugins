import assert from "node:assert/strict";
import { it } from "node:test";
import * as T from "three";
import {
  bakeImpostor,
  validateImpostor,
} from "../src/shapescript/impostorBake";
import { vegetation } from "../src/shapescript/vegetation";

const origin = new T.Vector3();
const rgba = (data: Uint8Array, x: number, y: number, width = 32) =>
  Array.from(data.slice(4 * (y * width + x), 4 * (y * width + x + 1)));

it("bakes grouped materials, winding, local normals and depth in bottom-up cells", () => {
  const box = new T.Mesh(
    new T.BoxGeometry(1, 1, 1),
    Array.from(
      { length: 6 },
      (_, i) =>
        new T.MeshStandardMaterial({ color: new T.Color(i / 8, 0.5, 0.25) }),
    ),
  );
  box.scale.x = -1;
  box.position.set(1, 2, 3);
  const parent = new T.Group();
  parent.position.set(8, -5, 3);
  parent.add(box);
  parent.updateMatrixWorld();
  assert.equal(validateImpostor(box), 12);
  const { color, normalDepth } = bakeImpostor(box, box.position, 1, 16, 2);
  // (1,0) sees +Z. (0,1) sees -Z. (0,0) sees mirrored +X.
  assert.deepEqual(rgba(color, 24, 8), [128, 128, 64, 255]);
  assert.deepEqual(rgba(normalDepth, 24, 8), [128, 128, 255, 191]);
  assert.deepEqual(rgba(color, 8, 24), [159, 128, 64, 255]);
  assert.deepEqual(rgba(normalDepth, 8, 24), [128, 128, 0, 191]);
  assert.deepEqual(rgba(color, 8, 8), [0, 128, 64, 255]);
  assert.deepEqual(rgba(normalDepth, 8, 8), [0, 128, 128, 191]);
  assert.deepEqual(rgba(color, 18, 8), [128, 128, 64, 0]);
  assert.deepEqual(rgba(normalDepth, 18, 8), [128, 128, 255, 191]);
  assert.deepEqual(rgba(color, 17, 8), [0, 0, 0, 0]);
});

it("keeps the nearest coloured triangle and supersamples silhouettes", () => {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute([-0.6, -0.6, 0, 0.6, -0.6, 0, 0, 0.6, 0], 3),
  );
  geometry.setAttribute(
    "color",
    new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3),
  );
  const front = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({
      vertexColors: true,
      color: new T.Color(1, 1, 0.5),
    }),
  );
  front.position.z = 0.5;
  const back = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshStandardMaterial(),
  );
  const group = new T.Group().add(front, back);
  const { color, normalDepth } = bakeImpostor(group, origin, 1, 16, 2);
  const sample = rgba(color, 24, 8);
  assert.ok(sample.every((v) => v > 0));
  assert.ok(Number(sample[1]) > Number(sample[0]));
  assert.deepEqual(rgba(normalDepth, 24, 8), [128, 128, 255, 191]);
  assert.ok(color.some((v, i) => i % 4 === 3 && v > 0 && v < 255));
  assert.deepEqual(rgba(color, 8, 24), [0, 0, 0, 0]);
});

it("bakes deterministic nonempty tree silhouettes in every direction including the pole", () => {
  for (const name of ["oak", "pine"]) {
    const object = vegetation(
      "tree",
      [{ name: "type", value: { type: "identifier", name } }],
      () => [],
    ).object;
    const { center, radius } = new T.Box3()
      .setFromObject(object, true)
      .getBoundingSphere(new T.Sphere());
    const bake = () => bakeImpostor(object, center, radius, 16, 3);
    const first = bake();
    assert.deepEqual(first, bake());
    const cells = new Set<number>();
    for (let i = 3; i < first.color.length; i += 4)
      if (first.color[i])
        cells.add(
          Math.floor(((i / 4) % 48) / 16) + 3 * Math.floor(i / (4 * 48 * 16)),
        );
    assert.equal(cells.size, 9);
  }
});

it("rejects unsupported materials, dynamic meshes and excessive work before baking", () => {
  const geometry = new T.BoxGeometry();
  const custom = new T.MeshStandardMaterial();
  custom.onBeforeCompile = () => {};
  for (const m of [
    custom,
    new T.MeshStandardMaterial({ map: new T.Texture() }),
    new T.MeshStandardMaterial({ userData: { glsl: "pending" } }),
    new T.MeshStandardMaterial({ transparent: true }),
    new T.ShaderMaterial(),
  ])
    assert.throws(() => validateImpostor(new T.Mesh(geometry, m)), /impostor/);
  const material = new T.MeshStandardMaterial();
  assert.throws(
    () => validateImpostor(new T.InstancedMesh(geometry, material, 1)),
    /impostor/,
  );
  const mesh = new T.Mesh(geometry, material);
  assert.throws(() => bakeImpostor(mesh, origin, 1, 512, 5), /2048/);
  const sphere = new T.Mesh(new T.SphereGeometry(1, 100, 100), material);
  assert.throws(
    () => bakeImpostor(sphere, origin, 1, 32, 16),
    /projected triangles/,
  );
});
