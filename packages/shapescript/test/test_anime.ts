// `rig anime`, `toon` and ink outlines (phase 21). What must hold: a toon
// material is cel-shaded and kept by its clones; outlines are drawn by the
// display beside the model and are in no export; an anime rig is built of
// its own geometry, swings its twin tails and skirt with `sway`s that no clip
// or dance moves, and its face keys (expressions, winks, blinks, vowels and
// hands) are read, checked and played on the shared timeline; a pose is of
// its time alone; what is wrong is said with its line; and the sample shows
// it all.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, seekPose } from "../src/shapescript/pose";
import { toonOf, TOON_DEFAULTS } from "../src/shapescript/toon";
import { outlinesOf } from "../src/display/outline";
import { animeSwings } from "../src/shapescript/animeBones";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToStl } from "../src/export/stl";
import { samples } from "../src/core/samples";
import { TOOL_DEFINITION } from "../src/core/definition";

const model = (script: string): THREE.Group =>
  astToThreeJS(parseShapeScript(script));

const named = (root: THREE.Object3D, name: string): THREE.Object3D => {
  const found = root.getObjectByName(name);
  assert.ok(found, `no "${name}"`);
  return found;
};

const turnOf = (root: THREE.Object3D, name: string): number =>
  2 * Math.acos(Math.min(1, Math.abs(named(root, name).quaternion.w)));

const meshes = (root: THREE.Object3D): THREE.Mesh[] => {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
  });
  return list;
};

const toonCount = (root: THREE.Object3D): number =>
  meshes(root).filter((mesh) =>
    [mesh.material].flat().some((m) => toonOf(m as THREE.Material)),
  ).length;

describe("toon", () => {
  it("cel-shades a shape and is kept by its material", () => {
    const group = model(
      "sphere { color 1 0.5 0.5\n toon shade 0.5 0.4 0.6 outline 2 gloss 0.5 }",
    );
    const [mesh] = meshes(group);
    assert.ok(mesh);
    const toon = toonOf(mesh.material as THREE.Material);
    assert.ok(toon);
    assert.deepEqual(toon.shade, [0.5, 0.4, 0.6]);
    assert.equal(toon.outline, 2);
    assert.equal(toon.gloss, 0.5);
    assert.deepEqual(toon.ink, TOON_DEFAULTS.ink);
    const copy = (mesh.material as THREE.Material).clone();
    assert.ok(toonOf(copy));
    disposeObject3D(group);
  });

  it("is left out by `toon none` and by a script that never says it", () => {
    assert.equal(toonCount(model("sphere { toon none }")), 0);
    assert.equal(toonCount(model("sphere { }")), 0);
  });

  it("refuses an outline or gloss out of range", () => {
    assert.throws(() => model("sphere { toon outline 9 }"), /outline/);
    assert.throws(() => model("sphere { toon gloss -1 }"), /gloss/);
  });

  it("draws ink outlines in the display, never in an export", async () => {
    const group = model("sphere { toon outline 1 }\ncube { position 2 0 0 }");
    const outlines = outlinesOf(group);
    assert.ok(outlines);
    assert.equal(outlines.count, 1);
    outlines.dispose();
    assert.equal(outlinesOf(model("sphere { }")), undefined);
    const stl = await shapeScriptToStl("sphere { toon }");
    const plain = await shapeScriptToStl("sphere { }");
    assert.ok(stl.length > 84);
    assert.deepEqual(stl, plain);
  });
});

describe("rig anime", () => {
  it("is built of its own toon geometry, with outlines, and quietly", () => {
    const group = model("rig anime { }");
    const info = sceneInfoOf(group);
    assert.deepEqual(info.warnings ?? [], []);
    assert.ok(toonCount(group) > 40, `${toonCount(group)} toon meshes`);
    assert.ok((outlinesOf(group)?.count ?? 0) > 40);
    for (const bone of [
      "head",
      "index right 2",
      "thumb left 1",
      "twin tail left 1",
      "twin tail right tip",
      "skirt 1",
      "skirt 10 tip",
    ])
      named(group, bone);
    const box = new THREE.Box3().setFromObject(group);
    const height = box.max.y - box.min.y;
    assert.ok(height > 1.5 && height < 1.75, `height ${height}`);
    disposeObject3D(group);
  });

  it("knows which of its bones swing", () => {
    assert.ok(animeSwings("twin tail left 1"));
    assert.ok(animeSwings("twin tail right tip"));
    assert.ok(animeSwings("skirt 3"));
    assert.ok(animeSwings("skirt 3 2"));
    assert.ok(animeSwings("skirt 10 tip"));
    assert.ok(!animeSwings("head"));
    assert.ok(!animeSwings("index left 1"));
  });

  it("dances with its tails and skirt swung by their sways, seekably", () => {
    const group = model(
      "rig anime {\n dance {\n step bars 1 with clap\n sidestep beats 4 left\n sidestep beats 4 right\n spin bars 1 left\n }\n}",
    );
    const animation = animationOf(group);
    assert.ok(animation);
    seekPose(group, 2.5);
    const skirt = turnOf(group, "skirt 1");
    const tail = turnOf(group, "twin tail left 2");
    // A skirt strand stays near how it hangs: no more than its limit and a
    // little the seam takes out.
    assert.ok(skirt < 0.45, `skirt ${skirt}`);
    seekPose(group, 6.1);
    seekPose(group, 0.3);
    seekPose(group, 2.5);
    assert.ok(Math.abs(turnOf(group, "skirt 1") - skirt) < 1e-9);
    assert.ok(Math.abs(turnOf(group, "twin tail left 2") - tail) < 1e-9);
    disposeObject3D(group);
  });

  it("holds its tails and skirt still on a walk, which does not come back", () => {
    const group = model("rig anime {\n clip walk repeat 2\n}");
    assert.deepEqual(sceneInfoOf(group).warnings ?? [], []);
    seekPose(group, 0.7);
    assert.ok(turnOf(group, "skirt 1") < 1e-9);
    assert.ok(turnOf(group, "twin tail left 2") < 1e-9);
    disposeObject3D(group);
  });

  it("plays its face keys on the timeline, and moves for them alone", () => {
    const group = model(
      "rig anime {\n face {\n key 0 expression smile\n key 2 expression grin wink left mouth a\n key 3 blink\n }\n}",
    );
    const animation = animationOf(group);
    assert.ok(animation, "a face moves a rig that does not dance");
    assert.equal(animation.duration, 6);
    disposeObject3D(group);
  });

  it("turns its fingers as its hands keys say", () => {
    const group = model(
      "rig anime {\n face {\n key 0 hands fist right\n key 2 hands open\n }\n}",
    );
    seekPose(group, 1);
    assert.ok(turnOf(group, "index right 2") > 1.2);
    assert.ok(turnOf(group, "index left 2") < 1e-6);
    seekPose(group, 3);
    const open = turnOf(group, "index right 2");
    assert.ok(open > 0.2 && open < 0.4, `open ${open}`);
    disposeObject3D(group);
  });

  it("takes its own colours and refuses what is not one", () => {
    const group = model(
      "rig anime {\n hair 1 0.72 0.3\n eyes 0.1 0.3 0.9\n color 0.03 0.03 0.035\n accent 0.9 0.6 0.2\n }",
    );
    assert.ok(toonCount(group) > 40);
    disposeObject3D(group);
    assert.throws(() => model("rig humanoid { hair 1 1 0 }"), /hair/);
  });

  it("says what is wrong with a face, with its line", () => {
    assert.throws(
      () => model("rig anime {\n face {\n key 1 expression smug\n }\n}"),
      (error: Error) =>
        /expression/.test(error.message) && /happy/.test(error.message),
    );
    assert.throws(
      () => model("rig anime {\n face {\n key 1 mouth z\n }\n}"),
      /mouth/,
    );
    assert.throws(
      () => model("rig anime {\n face {\n key 1\n }\n}"),
      /what the face does/,
    );
    assert.throws(
      () => model("rig anime {\n face {\n blink every 0.1\n }\n}"),
      /blink every/,
    );
    assert.throws(
      () => model("rig humanoid {\n face {\n key 1 expression happy\n }\n}"),
      /face/,
    );
  });
});

describe("the Anime sample and the guide", () => {
  it("builds the sample quietly, dancing to its tune", () => {
    const sample = samples.find((each) => each.name === "Anime");
    assert.ok(sample);
    const group = model(String(sample.args.script));
    const info = sceneInfoOf(group);
    assert.deepEqual(info.warnings ?? [], []);
    assert.ok(animationOf(group));
    disposeObject3D(group);
  });

  it("is in the language guide", () => {
    const text = JSON.stringify(TOOL_DEFINITION);
    for (const word of ["rig anime", "toon", "face {", "wink", "hands peace"])
      assert.ok(text.includes(word), `the guide says ${word}`);
  });
});
