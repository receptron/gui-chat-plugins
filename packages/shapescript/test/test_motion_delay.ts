import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScene } from "../src/cli/check";
import { disposeObject3D } from "../src/shapescript/dispose";
import { linkParts, partDirectives } from "../src/shapescript/parser";
import { animationOf, poseModel } from "../src/shapescript/pose";

const harbor = readFileSync(
  new URL("../examples/rules/harbor.shape", import.meta.url),
  "utf8",
);

it("shares pinned motion rules while delaying each instance on its own clock", () => {
  const parts = partDirectives(harbor).exports;
  assert.equal(parts.length, 2);
  const source = linkParts(
    'import "demo/sway@1.0" as Sway\nimport "demo/lights@1.0" as Lights\n' +
      harbor.slice(harbor.indexOf("camera {")),
    new Map(
      parts.map((p) => ["demo/" + p.name.toLowerCase() + "@1.0", p.block]),
    ),
  );
  const model = buildScene(source);
  try {
    const animation = animationOf(model);
    assert.ok(animation);
    assert.equal(animation.duration, 8.5);
    const windows = animation.tracks.filter((t) => t.visibility);
    assert.equal(windows.length, 5);
    const coral = model.getObjectByName("coral");
    const tree = model.getObjectByName("tree");
    assert.ok(coral && tree);
    const meshes = windows.map((t) =>
      t.target.getObjectsByProperty("isMesh", true),
    );
    poseModel(model, 0.5);
    const turn = tree.quaternion.clone();
    assert.ok(coral.quaternion.angleTo(turn) > 0.05);
    poseModel(model, 1);
    assert.ok(coral.quaternion.angleTo(turn) < 1e-6);
    for (const t of [8, 0, 4, 1.499, 1.5, 4, 8]) {
      poseModel(model, t);
      windows.forEach(({ target }, i) => {
        assert.equal(target.visible, t >= 1.5 + 1.25 * i);
        const current = target.getObjectsByProperty("isMesh", true);
        assert.equal(current.length, 12);
        current.forEach((child, j) => assert.equal(child, meshes[i]?.[j]));
      });
    }
  } finally {
    disposeObject3D(model);
  }
});

it("rejects invalid motion delays and time shifts that collapse keys", () => {
  const start =
    "export define Lamps motion {\n key 0 visible 0\n key 1 visible 1\n}\nanimate {\n motion Lamps delay ";
  for (const d of ["-1", "100000000000000000000"])
    assert.throws(
      () => buildScene(start + d + "\n cube {}\n}"),
      /motion delay/,
    );
});
