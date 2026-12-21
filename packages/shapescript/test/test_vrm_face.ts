// `vrm "name" { face { … } }`: a `rig`'s face keys on the model's own VRM
// expressions.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import type { MToonMaterial } from "@pixiv/three-vrm";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { animationOf, seekPose } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { loadVrmLibrary, type LoadedVrmLibrary } from "../src/vrm/index";
import { syntheticVrm } from "./syntheticVrm";

interface Draft {
  nodes: { mesh?: number }[];
  extensions: { VRMC_vrm: { expressions?: unknown } };
}

/** The synthetic VRM with expressions on its one morph, each of a weight of
 *  its own, so that the sum says which are on. `angry` colours the skin.
 *  `binary` makes `happy` on or off, and over the eyes and the mouth. */
function faceVrm(binary = false, relaxed = false): Uint8Array {
  return syntheticVrm({
    edit: (draft) => {
      const json = draft as unknown as Draft;
      const node = json.nodes.findIndex((each) => each.mesh === 0);
      const morph = (weight: number) => ({
        morphTargetBinds: [{ node, index: 0, weight }],
      });
      json.extensions.VRMC_vrm.expressions = {
        preset: {
          happy: {
            ...morph(0.5),
            ...(binary
              ? {
                  isBinary: true,
                  overrideBlink: "block",
                  overrideMouth: "block",
                }
              : {}),
          },
          ...(relaxed ? { relaxed: morph(0.4) } : {}),
          aa: morph(0.2),
          ih: morph(0.15),
          blink: morph(0.1),
          blinkLeft: morph(0.07),
          angry: {
            materialColorBinds: [
              { material: 0, type: "color", targetValue: [0, 0, 1, 1] },
            ],
          },
        },
      };
    },
  });
}

let library: LoadedVrmLibrary;

const build = (script: string, options: ConversionOptions = {}) =>
  astToThreeJS(parseShapeScript(script), { vrm: library, ...options });

const faced = (lines: string, name = "a.vrm") =>
  build(`vrm "${name}" {\nface {\n${lines}\n}\n}`);

function meshesOf(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const found: THREE.SkinnedMesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.SkinnedMesh).isSkinnedMesh)
      found.push(object as THREE.SkinnedMesh);
  });
  return found;
}

const morphOf = (root: THREE.Object3D, at = 0): number =>
  meshesOf(root)[at]?.morphTargetInfluences?.[0] ?? Number.NaN;

const near = (actual: number, expected: number, why = "") =>
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    `${why} ${actual} is not ${expected}`,
  );

const warningsOf = (root: THREE.Group) => sceneInfoOf(root).warnings.join("\n");

describe("vrm face", () => {
  before(async () => {
    library = await loadVrmLibrary({
      "a.vrm": faceVrm(),
      "native.vrm": faceVrm(false, true),
      "bare.vrm": syntheticVrm(),
      "binary.vrm": faceVrm(true),
    });
  });
  after(() => library.dispose());

  it("plays expression and mouth on channels of their own, with fades", () => {
    const model = faced(
      `blink none
       key 0 expression happy mouth a
       key 1 mouth i
       key 2 expression neutral
       key 3 mouth rest`,
    );
    assert.equal(animationOf(model)?.duration, 6);
    near(morphOf(model), 0.7, "a key at 0 is there from the start");
    seekPose(model, 1.05);
    near(morphOf(model), 0.5 + 0.1 + 0.075, "halfway between mouths");
    seekPose(model, 1.5);
    near(morphOf(model), 0.65);
    seekPose(model, 2.5);
    near(morphOf(model), 0.15, "the mouth outlasts the expression");
    seekPose(model, 3.5);
    near(morphOf(model), 0);
    assert.equal(warningsOf(model), "");
    disposeObject3D(model);
  });

  it("gives the same face at a time, however it is reached", () => {
    const model = faced(
      `blink every 0.5
       key 0.5 expression happy
       key 0.55 expression angry mouth a
       key 1 wink left`,
    );
    const times = [0, 0.52, 0.58, 0.8, 1.1, 1.7, 3.33, 5.9];
    const read = (time: number) => {
      seekPose(model, time);
      return morphOf(model);
    };
    const forward = times.map(read);
    const backward = [...times].reverse().map(read).reverse();
    assert.deepEqual(backward, forward);
    assert.ok(new Set(forward).size > 3);
    disposeObject3D(model);
  });

  it("blinks, winks and blinks by itself, unless told not to", () => {
    const keyed = faced(`blink none\nkey 1 blink\nkey 2 wink left`);
    seekPose(keyed, 1.08);
    near(morphOf(keyed), 0.1);
    seekPose(keyed, 2.3);
    near(morphOf(keyed), 0.07);
    seekPose(keyed, 3);
    near(morphOf(keyed), 0);
    disposeObject3D(keyed);
    const most = (lines: string) => {
      const model = faced(lines);
      let found = 0;
      for (let time = 0; time < 6; time += 0.02) {
        seekPose(model, time);
        found = Math.max(found, morphOf(model));
      }
      disposeObject3D(model);
      return found;
    };
    near(most("blink every 2"), 0.1);
    near(most(""), 0.1);
    near(most("blink none"), 0);
  });

  it("keeps to the model's `isBinary` and overrides", () => {
    const model = faced(
      `blink none\nkey 1 expression happy\nkey 2 blink mouth a`,
      "binary.vrm",
    );
    seekPose(model, 1.03);
    near(morphOf(model), 0, "binary, below half");
    seekPose(model, 1.07);
    near(morphOf(model), 0.5, "binary, above half");
    seekPose(model, 2.11);
    near(morphOf(model), 0.5, "blink and mouth are overridden");
    disposeObject3D(model);
  });

  it("keeps each instance to itself", () => {
    const model = build(
      `vrm "a.vrm" {\nface {\nblink none\nkey 1 expression angry mouth a\n}\n}
       vrm "a.vrm"`,
    );
    const skin = (at: number) =>
      [meshesOf(model)[at]?.material].flat()[0] as MToonMaterial;
    const before = skin(1).color.clone();
    seekPose(model, 2);
    near(morphOf(model, 0), 0.2);
    near(morphOf(model, 1), 0.25, "the other keeps the file's own weight");
    near(skin(0).color.b, 1);
    near(skin(0).color.r, 0);
    assert.ok(skin(1).color.equals(before));
    const fresh = build(`vrm "a.vrm"`);
    near(morphOf(fresh), 0.25);
    assert.equal(animationOf(fresh), undefined);
    disposeObject3D(model);
    disposeObject3D(fresh);
  });

  it("takes `beat` and `bar`, and says of a key past the motion", () => {
    const model = faced(`blink none\nkey beat 2 mouth a\nkey bar 1 mouth i`);
    seekPose(model, 1.5);
    near(morphOf(model), 0.2);
    seekPose(model, 2.5);
    near(morphOf(model), 0.15);
    disposeObject3D(model);
    const danced = build(
      `vrm "a.vrm" {\ndance {\ntempo 120\ntap beats 2\n}\nface {\nkey 9 mouth a\n}\n}`,
    );
    assert.match(warningsOf(danced), /after the model's motion/);
    disposeObject3D(danced);
  });

  it("prefers relaxed and only approximates it with continuous happy", () => {
    for (const [file, expected] of [
      ["native.vrm", 0.2],
      ["a.vrm", 0.075],
    ] as const) {
      const model = faced(
        "blink none\nkey 0 expression relaxed weight 0.5",
        file,
      );
      assert.doesNotMatch(warningsOf(model), /relaxed/);
      near(morphOf(model), expected);
      disposeObject3D(model);
    }
    const binary = faced("key 0 expression relaxed", "binary.vrm");
    assert.match(warningsOf(binary), /no `relaxed` expression/);
    disposeObject3D(binary);
  });

  it("warns of what a model has no expression for", () => {
    const model = faced(
      `blink none
       key 0 expression sad mouth o
       key 1 wink right
       key 2 expression smile mouth rest`,
    );
    for (const name of ["sad", "oh", "blinkRight"])
      assert.match(warningsOf(model), new RegExp(`no \`${name}\` expression`));
    assert.doesNotMatch(warningsOf(model), /`smile`|`happy`/);
    seekPose(model, 2.5);
    near(morphOf(model), 0.25, "`smile` is half of `happy`");
    disposeObject3D(model);
  });

  it("does not fail for a model, or a stand-in, without expressions", () => {
    const bare = faced("key 1 expression happy", "bare.vrm");
    assert.match(warningsOf(bare), /no VRM expressions/);
    near(morphOf(bare), 0.25);
    disposeObject3D(bare);
    const standIn = build(`vrm "x" {\nface {\nkey 8 mouth a\n}\n}`, {
      vrm: { names: ["x"], create: () => new THREE.Group() },
    });
    assert.match(warningsOf(standIn), /no VRM expressions/);
    assert.equal(animationOf(standIn)?.duration, 10);
    disposeObject3D(standIn);
  });

  it("takes a `weight` for each, held and faded on its own channel", () => {
    const model = faced(
      `blink none
       key 0 expression happy weight 0.6 mouth a weight 0.35
       key 1 mouth a
       key 2 expression happy weight 0.2
       key 3 mouth i weight 0`,
    );
    near(morphOf(model), 0.6 * 0.5 + 0.35 * 0.2, "weighted from the start");
    seekPose(model, 1.05);
    near(morphOf(model), 0.3 + 0.675 * 0.2, "fades from the weight before");
    seekPose(model, 1.5);
    near(morphOf(model), 0.3 + 0.2, "no `weight` is 1, expression held");
    seekPose(model, 2.5);
    near(morphOf(model), 0.1 + 0.2, "mouth held");
    seekPose(model, 3.5);
    near(morphOf(model), 0.1);
    assert.equal(warningsOf(model), "");
    disposeObject3D(model);
  });

  it("weights the `smile` fallback and leaves neutral and rest empty", () => {
    const model = faced(
      `blink none
       key 0 expression smile weight 0.6
       key 1 expression neutral weight 0.6 mouth rest weight 0.6`,
    );
    near(morphOf(model), 0.6 * 0.5 * 0.5);
    seekPose(model, 2);
    near(morphOf(model), 0);
    assert.equal(warningsOf(model), "");
    disposeObject3D(model);
  });

  it("refuses a `weight` out of place or out of bounds", () => {
    for (const bad of ["-0.1", "1.1", "(1 / 0)"])
      for (const what of ["expression happy", "mouth a"])
        assert.throws(
          () => faced(`key 0 ${what} weight ${bad}`),
          /`weight` \(line \d+\) from 0 to 1/,
        );
    const parse =
      (lines: string, rig = `vrm "a.vrm"`) =>
      () =>
        parseShapeScript(`${rig} {\nface {\n${lines}\n}\n}`);
    assert.throws(parse("key 0 mouth a weight"), /needs a number/);
    assert.throws(parse("key 0 weight 0.5 mouth a"), /not `weight`/);
    assert.throws(parse("key 0 wink left weight 0.5"), /not `weight`/);
    assert.throws(parse("key 0 mouth a weight 1 weight 1"), /not `weight`/);
    assert.throws(
      parse("key 0 mouth a weight 0.5", "rig anime"),
      /not `weight`/,
    );
  });

  it("refuses what it does not take", () => {
    const parse = (lines: string) => () =>
      parseShapeScript(`vrm "a.vrm" {\nface {\n${lines}\n}\n}`);
    assert.throws(parse("key 0 hands peace"), /takes no `hands`/);
    assert.throws(parse("key 0 expression grin"), /is one of neutral/);
    assert.throws(parse("key 0 mouth x"), /is one of rest/);
    assert.throws(parse("key expression happy"), /`key`/);
    assert.throws(
      () => parseShapeScript(`vrm "a.vrm" {\nface {\n}\nface {\n}\n}`),
      /one `face`/,
    );
    assert.throws(
      () =>
        parseShapeScript(`rig anime {\nface {\nkey 0 expression relaxed\n}\n}`),
      /is one of calm/,
    );
    assert.throws(() => faced("key -1 blink"), /time from 0 to 300/);
    assert.doesNotThrow(() => faced("key 300 blink"));
    assert.throws(() => faced("key 300.01 blink"), /time from 0 to 300/);
    assert.throws(() => faced("key 1000 blink"), /time from 0 to 300/);
    assert.throws(() => faced("blink every 0.1"), /0\.5 to 60/);
  });
});
