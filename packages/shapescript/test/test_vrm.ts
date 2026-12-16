// `vrm "name"`: a locally supplied VRM 1.0 placed by a script.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { MToonMaterial } from "@pixiv/three-vrm";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { disposeObject3D } from "../src/shapescript/dispose";
import { loadVrmLibrary, type LoadedVrmLibrary } from "../src/vrm/index";
import { sceneToGlb, shapeScriptToGlb } from "../src/export/glb";
import { sceneToStl } from "../src/export/stl";
import { sceneToUsdz } from "../src/export/usdz";
import { glbOf, syntheticVrm, type GltfDraft } from "./syntheticVrm";

let library: LoadedVrmLibrary;

const build = (script: string, options: ConversionOptions = {}) =>
  astToThreeJS(parseShapeScript(script), { vrm: library, ...options });

function skinnedOf(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const found: THREE.SkinnedMesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.SkinnedMesh).isSkinnedMesh)
      found.push(object as THREE.SkinnedMesh);
  });
  return found;
}

describe("vrm", () => {
  before(async () => {
    library = await loadVrmLibrary({
      "a.vrm": syntheticVrm({ collider: true }),
    });
  });
  after(() => library.dispose());

  it("keeps MToon and its outline, the skeleton, the morphs and the pose", () => {
    const model = build(`vrm "a.vrm"\ncube`);
    assert.equal(model.children.length, 2);
    const [mesh] = skinnedOf(model);
    assert.ok(mesh);
    const materials = [mesh.material].flat();
    assert.equal(materials.length, 2);
    assert.ok(materials.every((each) => each instanceof MToonMaterial));
    assert.equal((materials[1] as MToonMaterial).isOutline, true);
    assert.equal(mesh.skeleton.bones.length, 15);
    assert.deepEqual(mesh.morphTargetInfluences, [0.25]);
    const arm = model.getObjectByName("leftUpperArm");
    assert.ok(arm && Math.abs(arm.quaternion.z + Math.SQRT1_2) < 1e-6);
    // The hand hangs below the shoulder, and the skin goes with it.
    model.updateMatrixWorld(true);
    const hand = model.getObjectByName("leftHand");
    assert.ok(hand && hand.getWorldPosition(new THREE.Vector3()).y < 0.8);
    disposeObject3D(model);
  });

  // (A cloned spring bone collider has no shape, and threw from here.)
  it("can be framed, with spring bone colliders in the file", () => {
    const model = build(`vrm "a.vrm"`);
    const size = new THREE.Box3()
      .setFromObject(model)
      .getSize(new THREE.Vector3());
    assert.ok(size.y > 1.5 && size.y < 2);
    disposeObject3D(model);
  });

  it("places it with position, orientation, size and the transforms in force", () => {
    const model = build(
      `translate 1 0 0\ncolor 1 0 0\nvrm "a.vrm" {\n  position 0 2 0\n  orientation 0 1 0\n  size 2\n}`,
    );
    const placed = model.children[0] as THREE.Object3D;
    assert.deepEqual(placed.position.toArray(), [1, 2, 0]);
    assert.deepEqual(placed.scale.toArray(), [2, 2, 2]);
    assert.ok(Math.abs(placed.quaternion.y) > 0.999);
    const [mesh] = skinnedOf(model);
    const skin = [
      (mesh as THREE.SkinnedMesh).material,
    ].flat()[0] as MToonMaterial;
    assert.ok(skin.color.g > 0.2, "the script's colour is not applied");
    disposeObject3D(model);
  });

  it("makes each instance its own", () => {
    const model = build(`vrm "a.vrm"\nvrm "a.vrm" { position 2 0 0 }`);
    const [one, two] = skinnedOf(model);
    assert.ok(one && two);
    assert.notEqual(one.skeleton, two.skeleton);
    assert.notEqual(one.skeleton.bones[0], two.skeleton.bones[0]);
    const second = model.children[1] as THREE.Object3D;
    assert.ok(
      two.skeleton.bones.every((bone) => second.getObjectById(bone.id)),
    );
    assert.notEqual([one.material].flat()[0], [two.material].flat()[0]);
    assert.notEqual(one.morphTargetInfluences, two.morphTargetInfluences);
    assert.equal(one.geometry, two.geometry);
    disposeObject3D(model);
  });

  it("says when a model was not supplied", () => {
    assert.throws(
      () => astToThreeJS(parseShapeScript(`vrm "a.vrm"`)),
      /no VRM model of that name/,
    );
    assert.throws(() => build(`vrm "b.vrm"`), /supplied: a\.vrm/);
  });

  it("is placed, never read as a shape", () => {
    for (const script of [
      `union { cube\n vrm "a.vrm" }`,
      `hull { vrm "a.vrm" }`,
      `mesh { vrm "a.vrm" }`,
      `mirror { axis x\n vrm "a.vrm" }`,
      `define s {\n vrm "a.vrm"\n }\ndifference { cube\n s }`,
    ])
      assert.throws(() => build(script), /VRM|vrm|mirror/i, script);
    assert.equal(build(`define s {\n vrm "a.vrm"\n }\ns`).children.length, 1);
  });

  it("bounds the number of instances and the drawn vertices", () => {
    assert.throws(() => build(`for 1 to 17 { vrm "a.vrm" }`), /more than 16/);
    assert.throws(
      () => build(`vrm "a.vrm"`, { maxDrawnVertices: 10 }),
      /drawn vertices/,
    );
  });

  it("parses only its own properties, and leaves the word to the script", () => {
    assert.throws(
      () => parseShapeScript(`vrm "a.vrm" { color 1 0 0 }`),
      /keeps its own materials/,
    );
    assert.equal(build(`define vrm 2\ncube { size vrm }`).children.length, 1);
  });

  it("is not silently left out of an export", async () => {
    const model = build(`vrm "a.vrm"`);
    for (const write of [sceneToGlb, sceneToStl, sceneToUsdz])
      await assert.rejects(write(model), /does not support `vrm "a\.vrm"`/);
    await assert.rejects(shapeScriptToGlb(`vrm "a.vrm"`), /do not support VRM/);
    disposeObject3D(model);
  });
});

describe("loadVrmLibrary", () => {
  const rejects = (
    bytes: Uint8Array,
    why: RegExp,
    options?: Parameters<typeof loadVrmLibrary>[1],
  ) => assert.rejects(loadVrmLibrary({ "x.vrm": bytes }, options), why);

  it("takes an ArrayBuffer or a view into one, and leaves it alone", async () => {
    const bytes = syntheticVrm();
    const shifted = new Uint8Array(bytes.length + 8);
    shifted.set(bytes, 8);
    const loaded = await loadVrmLibrary(
      new Map<string, ArrayBuffer | Uint8Array>([
        ["view.vrm", shifted.subarray(8)],
        ["buffer.vrm", bytes.slice().buffer],
      ]),
    );
    assert.deepEqual(loaded.names, ["view.vrm", "buffer.vrm"]);
    assert.deepEqual(shifted.subarray(8), bytes);
    loaded.dispose();
    assert.throws(() => loaded.create("view.vrm"));
  });

  it("refuses what refers outside the file, and fetches nothing", async (t) => {
    const fetched = t.mock.method(globalThis, "fetch");
    for (const edit of [
      (json: GltfDraft) =>
        (json.images = [{ uri: "https://example.com/a.png" }]),
      (json: GltfDraft) => (json.buffers = [{ byteLength: 4, uri: "a.bin" }]),
    ])
      await rejects(syntheticVrm({ edit }), /outside itself/);
    assert.equal(fetched.mock.callCount(), 0);
  });

  it("refuses other formats, broken files and oversized ones", async () => {
    await rejects(new TextEncoder().encode("{}".repeat(20)), /binary glTF/);
    await rejects(syntheticVrm().subarray(0, 100), /binary glTF/);
    await rejects(glbOf({ asset: { version: "2.0" } }), /not a VRM 1\.0/);
    await rejects(glbOf({ extensions: { VRM: {} } }), /VRM 0\.x/);
    await rejects(
      syntheticVrm({ edit: (json) => (json.accessors = [{ count: 1e9 }]) }),
      /accessor/,
    );
    for (const count of [1.5, -1, "3"])
      await rejects(
        syntheticVrm({
          edit: (json) => (json.accessors = [{ count: count as number }]),
        }),
        /whole number/,
      );
    for (const specVersion of ["1.01", "1.0-beta", "1.1"])
      await rejects(
        glbOf({ extensions: { VRMC_vrm: { specVersion } } }),
        /not a VRM 1\.0/,
      );
    await rejects(syntheticVrm(), /too large/, { maxFileBytes: 100 });
    await rejects(syntheticVrm(), /too large/, { maxTotalBytes: 100 });
  });
});
