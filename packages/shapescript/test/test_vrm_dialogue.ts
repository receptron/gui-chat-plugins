// `dialogue` lines said by a `vrm` of the speaker's `name`: its mouth
// expressions follow them without any new syntax.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import { animationOf, seekPose } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { encodeLineAudio, LINE_AUDIO_RATE } from "../src/shapescript/dialogue";
import { MAX_VRM_MOTION_SECONDS } from "../src/shapescript/vrm";
import { loadVrmLibrary, type LoadedVrmLibrary } from "../src/vrm/index";
import { syntheticVrm } from "./syntheticVrm";

interface Draft {
  nodes: { mesh?: number }[];
  extensions: { VRMC_vrm: { expressions?: unknown } };
}

/** Expressions on the one morph, each of a weight of its own. */
const WEIGHTS = {
  aa: 0.2,
  ih: 0.15,
  ou: 0.12,
  ee: 0.11,
  oh: 0.13,
  blink: 0.1,
  happy: 0.5,
};

function mouthVrm(names: readonly string[]): Uint8Array {
  return syntheticVrm({
    edit: (draft) => {
      const json = draft as unknown as Draft;
      const node = json.nodes.findIndex((each) => each.mesh === 0);
      json.extensions.VRMC_vrm.expressions = {
        preset: Object.fromEntries(
          Object.entries(WEIGHTS)
            .filter(([name]) => names.includes(name))
            .map(([name, weight]) => [
              name,
              { morphTargetBinds: [{ node, index: 0, weight }] },
            ]),
        ),
      };
    },
  });
}

let library: LoadedVrmLibrary;

const build = (script: string, options: ConversionOptions = {}) =>
  astToThreeJS(parseShapeScript(script), { vrm: library, ...options });

const vrm = (name: string, body = "", file = "a.vrm") =>
  `vrm "${file}" {\nname "${name}"\n${body}\n}`;

const said = (lines: string, ...rest: string[]) =>
  build([`dialogue {\n${lines}\n}`, ...rest].join("\n"));

function morph(root: THREE.Object3D, time: number, at = 0): number {
  seekPose(root, time);
  const found: THREE.SkinnedMesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.SkinnedMesh).isSkinnedMesh)
      found.push(object as THREE.SkinnedMesh);
  });
  return found[at]?.morphTargetInfluences?.[0] ?? Number.NaN;
}

const near = (actual: number, expected: number, why = "") =>
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    `${why} ${actual} is not ${expected}`,
  );

const warningsOf = (root: THREE.Group) => sceneInfoOf(root).warnings.join("\n");
const linesOf = (root: THREE.Group) => sceneInfoOf(root).dialogue?.lines ?? [];

const tone = (seconds: number, level: number): number[] =>
  Array.from(
    { length: Math.round(seconds * LINE_AUDIO_RATE) },
    (_, i) => level * Math.sin((2 * Math.PI * 220 * i) / LINE_AUDIO_RATE),
  );

describe("vrm dialogue", () => {
  before(async () => {
    library = await loadVrmLibrary({
      "a.vrm": mouthVrm(Object.keys(WEIGHTS)),
      "only-a.vrm": mouthVrm(["aa"]),
      "bare.vrm": syntheticVrm(),
    });
  });
  after(() => library.dispose());

  it("speaks by `name` alone, to a second past the last line", () => {
    const model = said(`line "lead" at 1 for 1 "あい"`, vrm("lead"));
    assert.equal(animationOf(model)?.duration, 3);
    near(morph(model, 0.5), 0, "shut before the line");
    near(morph(model, 1.3), 0.2);
    near(morph(model, 1.8), 0.15);
    near(morph(model, 2.1), 0);
    assert.equal(warningsOf(model), "");
    const [line] = linesOf(model);
    assert.equal(line?.lips, "text");
    assert.equal(line?.mouths, 2);
    disposeObject3D(model);
  });

  it("fades in 50 ms and reaches every rapid syllable", () => {
    const model = said(
      `line "lead" at 1 for 0.28 "x" vowels "a i a i"`,
      vrm("lead"),
    );
    [0.2, 0.15, 0.2, 0.15].forEach((weight, i) =>
      near(morph(model, 1 + 0.07 * i + 0.055), weight, `syllable ${i}`),
    );
    near(morph(model, 1.095), 0.175, "halfway");
    near(morph(model, 1.331), 0, "shut 50 ms after the line");
    disposeObject3D(model);
  });

  it("is shut in a recording's silences, in any order of seeks", () => {
    const audio = encodeLineAudio([
      ...tone(0.3, 0),
      ...tone(0.3, 0.5),
      ...tone(0.4, 0),
      ...tone(0.3, 0.5),
      ...tone(0.3, 0),
    ]);
    const model = said(
      `line "lead" at 1 "x" vowels "a i" audio "${audio}"`,
      vrm("lead"),
    );
    const times = [1.15, 1.45, 1.66, 1.8, 2.15, 2.36, 2.5];
    const weights = [0, 0.2, 0, 0, 0.15, 0, 0];
    const forward = times.map((time) => morph(model, time));
    forward.forEach((got, i) => near(got, weights[i] as number, `${times[i]}`));
    const backward = [...times].reverse().map((time) => morph(model, time));
    assert.deepEqual(backward.reverse(), forward);
    assert.equal(linesOf(model)[0]?.lips, "audio");
    disposeObject3D(model);
  });

  it("keeps the face's blink and emotion, and gives its mouth back", () => {
    const model = said(
      `line "lead" at 1 for 1 "x" vowels "i"
       line "lead" at 3 for 0.5 "x" vowels "- a"`,
      vrm(
        "lead",
        `face {\nblink none\nkey 0 expression happy mouth o weight 0.5\nkey 1.5 mouth u\nkey 1.6 blink\n}`,
      ),
    );
    near(morph(model, 0.5), 0.5 + 0.5 * 0.13);
    near(morph(model, 1.3), 0.5 + 0.15);
    near(morph(model, 1.68), 0.5 + 0.15 + 0.1, "the line's mouth, blinking");
    near(morph(model, 2.2), 0.5 + 0.12, "the key inside the line, after it");
    near(morph(model, 3.4), 0.5 + 0.2);
    near(morph(model, 4), 0.5 + 0.12);
    assert.equal(animationOf(model)?.duration, 6);
    disposeObject3D(model);
  });

  it("keeps each speaker to its own lines", () => {
    const model = said(
      `line "one" at 0.5 for 1 "x" vowels "a"
       line "two" at 2 for 1 "x" vowels "i"`,
      vrm("one"),
      vrm("two"),
      vrm("other"),
    );
    assert.equal(animationOf(model)?.duration, 4);
    near(morph(model, 1, 0), 0.2);
    near(morph(model, 1, 1), 0);
    near(morph(model, 2.5, 0), 0);
    near(morph(model, 2.5, 1), 0.15);
    near(morph(model, 2.5, 2), 0.25, "no lines, the file's own weight");
    assert.equal(warningsOf(model), "");
    disposeObject3D(model);
  });

  it("leaves a VRM with no lines without a timeline", () => {
    const model = said(`line "lead" at 0 "Hi"`, vrm("other"));
    assert.equal(animationOf(model), undefined);
    near(morph(model, 0), 0.25);
    assert.match(warningsOf(model), /not played/);
    disposeObject3D(model);
  });

  it("warns of missing presets, and does not fail without any", () => {
    const some = said(
      `line "lead" at 0 "x" vowels "a i"`,
      vrm("lead", "", "only-a.vrm"),
    );
    assert.match(warningsOf(some), /no `ih` expression.*`dialogue`/);
    assert.doesNotMatch(warningsOf(some), /`aa`|blink/);
    disposeObject3D(some);
    const script = (file: string) =>
      `dialogue {\nline "lead" at 7 for 1 "Hi"\n}\n${vrm("lead", "", file)}`;
    for (const model of [
      build(script("bare.vrm")),
      build(script("a.vrm"), {
        vrm: { names: ["a.vrm"], create: () => new THREE.Group() },
      }),
    ]) {
      assert.match(warningsOf(model), /no VRM expressions.*`dialogue`/);
      assert.doesNotMatch(warningsOf(model), /`rig`/);
      assert.equal(animationOf(model)?.duration, 9);
      assert.equal(linesOf(model)[0]?.lips, "none");
      assert.equal(linesOf(model)[0]?.mouths, 0);
      disposeObject3D(model);
    }
  });

  it("keeps to another motion's length", () => {
    const model = said(
      `line "lead" at 1 for 20 "x"`,
      vrm("lead", "dance {\ntempo 120\ntap beats 4\n}"),
    );
    assert.equal(animationOf(model)?.duration, 2);
    assert.match(warningsOf(model), /past the motion's end/);
    assert.equal(linesOf(model)[0]?.end, 2);
    disposeObject3D(model);
  });

  it("runs past a still `rig anime`'s face to the last line", () => {
    for (const order of [
      ["drawn", "lead"],
      ["lead", "drawn"],
    ]) {
      const lines = order
        .map((who, i) => `line "${who}" at ${1 + i * 9} for 1 "x" vowels "a"`)
        .join("\n");
      const model = said(lines, `rig anime {\nname "drawn"\n}`, vrm("lead"));
      // The rig's face loops in 6 s for an early line, or covers a late one.
      assert.equal(animationOf(model)?.duration, 12, order.join());
      assert.equal(warningsOf(model), "");
      assert.deepEqual(
        linesOf(model).map((line) => line.end),
        [2, 11],
      );
      seekPose(model, order.indexOf("lead") * 9 + 1.5);
      const lead = model.getObjectByName("lead");
      const mouths: number[] = [];
      lead?.traverse((object) => {
        const mesh = object as THREE.SkinnedMesh;
        if (mesh.isSkinnedMesh)
          mouths.push(mesh.morphTargetInfluences?.[0] ?? Number.NaN);
      });
      near(mouths[0] ?? Number.NaN, 0.2);
      disposeObject3D(model);
    }
  });

  it("does not run past an explicit motion beside a still rig", () => {
    for (const motion of [
      `animate {\nkey 0 position 0 0 0\nkey 2 position 1 0 0\ncube\n}`,
      `rig anime {\nclip walk\n}`,
    ]) {
      const model = said(
        `line "lead" at 10 for 1 "x"`,
        `rig anime {\nname "drawn"\n}`,
        vrm("lead"),
        motion,
      );
      assert.ok((animationOf(model)?.duration ?? 0) < 10, motion);
      assert.match(warningsOf(model), /never said/);
      disposeObject3D(model);
    }
  });

  it("holds a still rig's timeline no longer than a VRM's longest", () => {
    const model = said(
      `line "lead" at ${MAX_VRM_MOTION_SECONDS - 1} for 5 "x"`,
      `rig anime {\nname "drawn"\n}`,
      vrm("lead"),
    );
    assert.equal(animationOf(model)?.duration, MAX_VRM_MOTION_SECONDS);
    disposeObject3D(model);
  });

  it("keeps to the limits and the order", () => {
    const long = said(`line "lead" at 500 "Hi"`, vrm("lead"));
    assert.equal(animationOf(long)?.duration, MAX_VRM_MOTION_SECONDS);
    assert.match(warningsOf(long), /never said/);
    disposeObject3D(long);
    const many = Array.from(
      { length: 6 },
      (_, i) =>
        `line "lead" at ${i * 10} for 9 "x" vowels "${"a i ".repeat(50)}"`,
    ).join("\n");
    assert.throws(() => said(many, vrm("lead")), /mouth shapes, past the most/);
    assert.throws(
      () => build(`${vrm("lead")}\ndialogue {\nline "lead" at 0 "Hi"\n}`),
      /write the `dialogue` above the VRMs/,
    );
  });
});
