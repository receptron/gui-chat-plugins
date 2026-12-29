import { test } from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { tsImport } from "tsx/esm/api";
import { prepareInk } from "./ink-port.mjs";
const { outlinesOf } = await tsImport(
  "../../src/display/outline.ts",
  import.meta.url,
);

test("shared ink is converted once and recognized on every outlined object", () => {
  const geometry = new BoxGeometry();
  const face = new MeshBasicMaterial();
  face.userData.toon = { shade: [1, 1, 1], ink: [0, 0, 0], outline: 1 };
  const pair = new Group().add(
    new Mesh(geometry, face),
    new Mesh(geometry, face),
  );
  const outlines = outlinesOf(pair);
  try {
    assert.equal(prepareInk(face), false);
    const [first, second] = outlines.group.children;
    assert.equal(first.material, second.material);
    assert.ok(prepareInk(first.material));
    const hook = first.material.setupPositionView;
    assert.equal(typeof hook, "function");
    assert.ok(prepareInk(second.material));
    assert.equal(second.material.setupPositionView, hook);
  } finally {
    outlines.dispose();
    geometry.dispose();
    face.dispose();
  }
});
