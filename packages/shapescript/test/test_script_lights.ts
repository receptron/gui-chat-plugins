// A script's `light` blocks: what of them the converter keeps for the
// viewers, what it reports and never refuses, that they leave the model and
// its exports alone, and how the shared lights draw them: beside the default
// lights or in place of them, and off, then back exactly, under the studio
// ones.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  MAX_SCRIPT_LIGHTS,
  astToThreeJS,
  sceneInfoOf,
  type ScriptLight,
} from "../src/shapescript/toThreeJS";
import {
  SCRIPT_LIGHT_INTENSITY,
  SCRIPT_LIGHT_NAME,
  SCRIPT_LIGHT_PENUMBRA,
  SCRIPT_LIGHT_SPREAD,
  createViewerLighting,
  shadowSizeWithin,
} from "../src/display/lighting";
import { shapeReportOf } from "../src/shapescript/report";
import { shapeScriptToStl } from "../src/export/stl";
import { shapeScriptToGlb } from "../src/export/glb";
import { at } from "../src/shapescript/at";

const model = (script: string): THREE.Group =>
  astToThreeJS(parseShapeScript(script));
const infoOf = (script: string) => sceneInfoOf(model(script));
const lightsOf = (script: string): ScriptLight[] => infoOf(script).lights ?? [];
/** The one light of a script that has one. */
const light = (script: string): ScriptLight => {
  const found = lightsOf(script);
  assert.equal(found.length, 1, "the script has one light to use");
  return at(found, 0);
};
/** A light block of these fields, one a line, before a cube. */
const lit = (...fields: string[]): string =>
  `light {\n${fields.map((field) => ` ${field}\n`).join("")}}\ncube`;

type Triple = { x: number; y: number; z: number };
const sameTriple = (
  actual: Triple | undefined,
  expected: Triple,
  what: string,
): void => {
  assert.ok(actual, `${what} is given`);
  for (const axis of ["x", "y", "z"] as const)
    assert.ok(
      Math.abs(actual[axis] - expected[axis]) <= 1e-9,
      `${what}.${axis}: ${actual[axis]}, not ${expected[axis]}`,
    );
};
const near = (actual: number, expected: number, what: string): void =>
  assert.ok(
    Math.abs(actual - expected) <= 1e-9,
    `${what}: ${actual}, not ${expected}`,
  );

describe("what kind of light a block is", () => {
  it("is ambient and white with neither a position nor an orientation, empty or not", () => {
    for (const script of ["light {}\ncube", "light {\n}\ncube", "light\ncube"])
      assert.deepEqual(
        lightsOf(script),
        [{ kind: "ambient", color: [1, 1, 1], intensity: 1 }],
        script,
      );
    assert.deepEqual(light(lit("color 1 0 0")), {
      kind: "ambient",
      color: [1, 0, 0],
      intensity: 1,
    });
    assert.deepEqual(infoOf("light {}\ncube").warnings, []);
  });

  it("is directional with an orientation alone: down -Z, turned as a camera is", () => {
    const straight = light(lit("orientation 0 0 0"));
    assert.equal(straight.kind, "directional");
    assert.equal(straight.position, undefined);
    sameTriple(straight.direction, { x: 0, y: 0, z: -1 }, "unturned");
    // Roll yaw pitch in half-turns, clockwise: a yaw toward +X, a pitch down.
    sameTriple(
      light(lit("orientation 0 0.5 0")).direction,
      { x: 1, y: 0, z: 0 },
      "a quarter turn of yaw",
    );
    sameTriple(
      light(lit("orientation 0 0 0.5")).direction,
      { x: 0, y: -1, z: 0 },
      "a quarter turn of pitch",
    );
    // A roll turns a light about the way it shines: nothing to report.
    sameTriple(
      light(lit("orientation 0.25 0 0")).direction,
      { x: 0, y: 0, z: -1 },
      "a roll",
    );
    assert.deepEqual(infoOf(lit("orientation 0.25 0 0")).warnings, []);
    // The very direction a camera with that orientation looks.
    const turn = "orientation 0.1 0.3 -0.2";
    sameTriple(
      light(lit(turn)).direction,
      infoOf(`camera {\n ${turn}\n}\ncube`).camera?.direction as Triple,
      "the camera's direction",
    );
  });

  it("is a point light with a position alone, in the script's units", () => {
    assert.deepEqual(light(lit("position 1 2 3")), {
      kind: "point",
      color: [1, 1, 1],
      intensity: 1,
      position: { x: 1, y: 2, z: 3 },
    });
    // One value is X alone, as every `position`.
    assert.deepEqual(light(lit("position 4")).position, { x: 4, y: 0, z: 0 });
    assert.deepEqual(
      light(`define far 10\n${lit("position far far / 2 -far")}`).position,
      { x: 10, y: 5, z: -10 },
    );
  });

  it("is a spotlight with both, whichever is written first", () => {
    for (const fields of [
      ["position 0 3 0", "orientation 0 0 0.5"],
      ["orientation 0 0 0.5", "position 0 3 0"],
    ]) {
      const spot = light(lit(...fields));
      assert.equal(spot.kind, "spot");
      assert.deepEqual(spot.position, { x: 0, y: 3, z: 0 });
      sameTriple(spot.direction, { x: 0, y: -1, z: 0 }, "straight down");
      // Left to the viewer, which has upstream's defaults.
      assert.equal(spot.spread, undefined);
      assert.equal(spot.penumbra, undefined);
    }
  });

  it("keeps the lights in the order written, each one its own", () => {
    const found = lightsOf(
      "light {\n color 0.2\n}\nlight {\n position 1 1 1\n}\ncube\nlight {\n orientation 0 0.5 0\n}",
    );
    assert.deepEqual(
      found.map((one) => one.kind),
      ["ambient", "point", "directional"],
    );
    assert.equal(infoOf("cube").lights, undefined);
  });
});

describe("a light's colour", () => {
  it("is any colour as a script writes one", () => {
    const colours: Array<[string, [number, number, number]]> = [
      ["color 1 0.5 0.25", [1, 0.5, 0.25]],
      ["color 0.5", [0.5, 0.5, 0.5]],
      ["color #ff0000", [1, 0, 0]],
      ["color #0f0", [0, 1, 0]],
      ["color red", [1, 0, 0]],
      ["color blue", [0, 0, 1]],
      ["colour 0 1 0", [0, 1, 0]],
    ];
    for (const [field, expected] of colours) {
      const { color, intensity } = light(lit(field));
      color.forEach((channel, index) =>
        near(channel, at(expected, index), field),
      );
      assert.equal(intensity, 1, field);
      assert.deepEqual(infoOf(lit(field)).warnings, [], field);
    }
  });

  it("has its alpha for the light's brightness, however the colour is written", () => {
    const dimmed: Array<[string, [number, number, number], number]> = [
      ["color 1 0 0 0.5", [1, 0, 0], 0.5],
      ["color 0.8 0.25", [0.8, 0.8, 0.8], 0.25],
      ["color red 0.5", [1, 0, 0], 0.5],
      ["color #ff000080", [1, 0, 0], 128 / 255],
      ["color #00f 0.25", [0, 0, 1], 0.25],
      // Brighter than a light with no alpha, too.
      ["color 1 1 1 2", [1, 1, 1], 2],
      ["color 1 1 1 0", [1, 1, 1], 0],
    ];
    for (const [field, expected, alpha] of dimmed) {
      const { color, intensity } = light(lit(field));
      color.forEach((channel, index) =>
        near(channel, at(expected, index), field),
      );
      near(intensity, alpha, field);
    }
  });

  it("is the last one written", () => {
    assert.deepEqual(light(lit("color red", "color 0 0 1 0.5")), {
      kind: "ambient",
      color: [0, 0, 1],
      intensity: 0.5,
    });
  });
});

describe("a spotlight's cone", () => {
  const spot = (...fields: string[]): ScriptLight =>
    light(lit("position 0 3 0", "orientation 0 0 0.5", ...fields));

  it("has spread for its whole angle, in half-turns from 0 to 1", () => {
    assert.equal(spot("spread 0.25").spread, 45);
    assert.equal(spot("spread 0.5").spread, 90);
    assert.equal(spot("spread 1").spread, 180);
    assert.equal(spot("spread 0").spread, 0);
    assert.equal(spot("spread 1 / 3").spread, 60);
  });

  it("has penumbra from 0 to 1", () => {
    assert.equal(spot("penumbra 0").penumbra, 0);
    assert.equal(spot("penumbra 0.3").penumbra, 0.3);
    assert.equal(spot("penumbra 1").penumbra, 1);
    assert.deepEqual(
      infoOf(
        lit(
          "position 0 3 0",
          "orientation 0 0 0.5",
          "spread 0.2",
          "penumbra 0.5",
        ),
      ).warnings,
      [],
    );
  });

  it("is no part of a light that is not a spotlight, which says so and is still used", () => {
    const point = lit("position 1 2 3", "spread 0.5");
    assert.deepEqual(light(point), {
      kind: "point",
      color: [1, 1, 1],
      intensity: 1,
      position: { x: 1, y: 2, z: 3 },
    });
    assert.deepEqual(infoOf(point).warnings, [
      "`light` (line 1): `spread` is a spotlight's (a light with both a `position` and an `orientation`) and is not used",
    ]);
    const sun = lit("orientation 0 0.5 0", "penumbra 0.5", "spread 0.5");
    assert.equal(light(sun).kind, "directional");
    assert.equal("spread" in light(sun) || "penumbra" in light(sun), false);
    assert.match(
      at(infoOf(sun).warnings, 0),
      /`spread` and `penumbra` are a spotlight's .* and are not used$/,
    );
  });
});

describe("a light this viewer cannot use", () => {
  it("names the fields it does not use, and uses the rest", () => {
    const script = lit("position 1 2 3", "shadow 0.5", "color red", "name 4");
    assert.deepEqual(light(script), {
      kind: "point",
      color: [1, 0, 0],
      intensity: 1,
      position: { x: 1, y: 2, z: 3 },
    });
    assert.deepEqual(infoOf(script).warnings, [
      "`light` (line 1): `shadow`, `name` are not used by this viewer",
    ]);
    assert.deepEqual(infoOf("cube\nlight {\n shadow 1\n}").warnings, [
      "`light` (line 2): `shadow` is not used by this viewer",
    ]);
  });

  it("never stops the script: a value that is not what the field takes skips the light, with its line", () => {
    const skipped: Array<[string, RegExp]> = [
      ["position 1 2 3 4", /`position` takes up to 3 numbers/],
      ['position "here"', /`position` takes up to 3 numbers/],
      ["spread 1.5", /`spread` is from 0 to 1/],
      ["spread -0.1", /`spread` is from 0 to 1/],
      ["spread 0.2 0.3", /`spread` takes one number/],
      ["penumbra 2", /`penumbra` is from 0 to 1/],
      ['color "red"', /color/],
      ["color 1 0 0 -1", /`color` takes no negative value/],
      ["color -1 0 0", /`color` takes no negative value/],
      ["color 1 / 0", /finite/],
      ["position nowhere", /nowhere/],
    ];
    for (const [field, why] of skipped) {
      const script = `cube\n${lit("orientation 0 0 0", field)}`;
      const info = infoOf(script);
      assert.equal(info.lights, undefined, field);
      assert.equal(info.warnings.length, 1, field);
      assert.match(at(info.warnings, 0), /^`light` \(line 2\) was skipped: /);
      assert.match(at(info.warnings, 0), why, field);
      assert.equal(model(script).children.length, 2, field);
    }
  });

  it("skips a block it cannot read as fields, as every light was skipped before", () => {
    for (const block of [
      "light {\n cube { size 2 }\n}",
      "light {\n 1 2 3\n}",
      "light {\n position 1 2 3 orientation\n}",
    ]) {
      const info = infoOf(`${block}\ncube`);
      assert.equal(info.lights, undefined, block);
      assert.match(at(info.warnings, 0), /^`light` \(line 1\) was skipped: /);
      assert.equal(model(`${block}\ncube`).children.length, 1, block);
    }
    // Only a block that never closes is the script's error, as it was.
    assert.throws(
      () => parseShapeScript("cube\nlight {\n position 1 2 3\n"),
      /Unterminated `light` block/,
    );
  });

  it("uses only a light at the root, before any transform", () => {
    const why =
      /^`light` \(line \d+\) was skipped: only a light at the root of the script/;
    for (const script of [
      "group {\n light {\n position 1 1 1\n }\n cube\n}",
      "for i in 1 to 3 {\n light {\n position i 1 1\n }\n}\ncube",
      "if true {\n light {\n position 1 1 1\n }\n}\ncube",
      "define lamp {\n light {\n position 1 1 1\n }\n cube\n}\nlamp",
      "translate 1 0 0\nlight {\n position 1 1 1\n}\ncube",
      "rotate 0.25\nlight {\n orientation 0 0 0\n}\ncube",
      "scale 2\nlight\ncube",
    ]) {
      const info = infoOf(script);
      assert.equal(info.lights, undefined, script);
      assert.match(at(info.warnings, 0), why, script);
    }
    // A loop of them is reported once a line, not once a turn.
    assert.equal(
      infoOf("for i in 1 to 50 {\n light {\n position i 1 1\n }\n}\ncube")
        .warnings.length,
      1,
    );
  });

  it(`uses the first ${MAX_SCRIPT_LIGHTS} lights that are not ambient, and every ambient one`, () => {
    assert.equal(MAX_SCRIPT_LIGHTS, 8);
    const point = (index: number): string =>
      `light {\n position ${index} 0 0\n}\n`;
    const eight = Array.from({ length: 8 }, (_, index) => point(index)).join(
      "",
    );
    assert.equal(lightsOf(`${eight}cube`).length, 8);
    assert.deepEqual(infoOf(`${eight}cube`).warnings, []);
    // Ambient ones among them are not counted, before or after.
    const script = `light {\n color 0.1\n}\n${eight}${point(8)}light {\n orientation 0 0 0\n}\nlight {\n color 0.2\n}\ncube`;
    const info = infoOf(script);
    assert.deepEqual(
      (info.lights ?? []).map((one) => one.kind),
      ["ambient", ...Array.from({ length: 8 }, () => "point"), "ambient"],
    );
    assert.deepEqual(
      (info.lights ?? []).slice(1, 9).map((one) => one.position?.x),
      [0, 1, 2, 3, 4, 5, 6, 7],
    );
    assert.deepEqual(info.warnings, [
      "`light` (line 28) was skipped: only the script's first 8 lights that are not ambient are used",
      "`light` (line 31) was skipped: only the script's first 8 lights that are not ambient are used",
    ]);
    // One that was skipped for its values does not count against the eight.
    assert.equal(
      lightsOf(`light {\n position 0 0 0\n spread 4\n}\n${eight}cube`).length,
      8,
    );
  });

  it("leaves a block the script defines under that name the script's own", () => {
    const group = model("define light {\n cube\n}\nlight");
    assert.equal(sceneInfoOf(group).lights, undefined);
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    assert.equal(group.children.length, 1);
  });
});

describe("a light and the model", () => {
  /** Every vertex of every mesh and line, in the order built. */
  const built = (group: THREE.Group): number[] => {
    const numbers: number[] = [];
    group.updateMatrixWorld(true);
    group.traverse((object) => {
      const { geometry } = object as Partial<THREE.Mesh>;
      if (!geometry) return;
      numbers.push(...object.matrixWorld.elements);
      numbers.push(...geometry.getAttribute("position").array);
    });
    return numbers;
  };
  const LIGHTS =
    "light {\n color 0.3\n}\nlight {\n position 3 4 5\n orientation 0 0.25 0.25\n spread 0.3\n penumbra 0.5\n color #ffeecc 0.9\n}\nlight {\n orientation 0 -0.25 0.1\n}\n";
  /** The same lines, commented out: every other line stays on the line it
   *  was (a GLB carries the lines of the CSG blocks). */
  const UNLIT = LIGHTS.replace(/^/gm, "// ").replace(/\/\/ $/, "");
  const BODY =
    "difference {\n cube\n sphere {\n  size 1.2\n }\n}\ncylinder {\n position 2 0 0\n color red\n}";

  it("adds nothing to the scene, and moves nothing in it", () => {
    const withLights = model(LIGHTS + BODY);
    const without = model(UNLIT + BODY);
    assert.equal(sceneInfoOf(withLights).lights?.length, 3);
    assert.deepEqual(sceneInfoOf(withLights).warnings, []);
    assert.deepEqual(built(withLights), built(without));
    assert.equal(withLights.children.length, without.children.length);
    let lights = 0;
    withLights.traverse((object) => {
      if ((object as THREE.Light).isLight) lights += 1;
    });
    assert.equal(lights, 0, "no light is part of the model");
    assert.equal(model("light {\n position 0 0 5\n}").children.length, 0);
    // The model's size and its report are the model's alone.
    assert.deepEqual(shapeReportOf(withLights), shapeReportOf(without));
  });

  it("leaves the exports byte for byte what they are without it", async () => {
    const same = (left: Uint8Array, right: Uint8Array, what: string): void =>
      assert.ok(Buffer.from(left).equals(Buffer.from(right)), what);
    same(
      await shapeScriptToStl(LIGHTS + BODY),
      await shapeScriptToStl(UNLIT + BODY),
      "the STL",
    );
    // A GLB carries the root's `userData`: the lights are not in it.
    assert.equal("lights" in model(LIGHTS + BODY).userData, false);
    same(
      await shapeScriptToGlb(LIGHTS + BODY),
      await shapeScriptToGlb(UNLIT + BODY),
      "the GLB",
    );
  });

  it("draws no random numbers from the script's sequence, and defines nothing in it", () => {
    const scatter =
      "for i in 1 to 4 {\n cube {\n position rnd rnd rnd\n size 0.2\n }\n}";
    assert.deepEqual(
      built(
        model(
          `light {\n position rnd rnd 5 + rnd\n color rnd rnd rnd\n}\n${scatter}`,
        ),
      ),
      built(model(scatter)),
    );
    // Also one that is skipped for a value read after the `rnd`.
    assert.deepEqual(
      built(model(`light {\n position 5 * rnd\n spread 3\n}\n${scatter}`)),
      built(model(scatter)),
    );
  });

  it("stands beside a camera: each is read, and neither is the other's", () => {
    const info = infoOf(
      "camera {\n position 0 0 5\n}\nlight {\n position 1 2 3\n}\ncube",
    );
    assert.deepEqual(info.camera, { position: { x: 0, y: 0, z: 5 } });
    assert.equal(info.lights?.length, 1);
    assert.deepEqual(info.warnings, []);
  });
});

/** The part of a WebGLRenderer the lights set: no context is needed here. */
function fakeRenderer(): THREE.WebGLRenderer {
  return {
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: false },
  } as unknown as THREE.WebGLRenderer;
}

function setup(makeEnvironment?: () => never) {
  const scene = new THREE.Scene();
  const renderer = fakeRenderer();
  const lighting = createViewerLighting(scene, renderer, {
    makeEnvironment:
      makeEnvironment ??
      (() => ({ texture: new THREE.Texture(), dispose: () => {} })),
  });
  const [hemisphere, key, fill] = scene.children as [
    THREE.HemisphereLight,
    THREE.DirectionalLight,
    THREE.DirectionalLight,
  ];
  assert.equal(scene.children.length, 3);
  const scripted = (): THREE.Light[] =>
    scene.children.filter(
      (one): one is THREE.Light => one.name === SCRIPT_LIGHT_NAME,
    );
  /** Which of the three default lights are lit. */
  const defaults = (): boolean[] =>
    [hemisphere, key, fill].map((one) => one.visible);
  return { scene, renderer, lighting, scripted, defaults };
}

/** Everything of the lights that decides a picture: each light in the scene
 *  with whether it is lit, and what the studio sets. */
const snapshot = (scene: THREE.Scene, renderer: THREE.WebGLRenderer) => ({
  lights: scene.children.map((one) => {
    const each = one as THREE.SpotLight;
    return {
      type: each.type,
      name: each.name,
      visible: each.visible,
      color: each.color?.toArray(),
      intensity: each.intensity,
      position: each.position.toArray(),
      target: each.target?.position.toArray(),
      angle: each.angle,
      penumbra: each.penumbra,
      castShadow: each.castShadow,
    };
  }),
  environment: scene.environment,
  environmentIntensity: scene.environmentIntensity,
  toneMapping: renderer.toneMapping,
  exposure: renderer.toneMappingExposure,
  shadows: renderer.shadowMap.enabled,
});

const AMBIENT = "light {\n color 0.2 0.4 0.6 0.5\n}\n";
const SUN = "light {\n orientation 0 0.5 0\n color 1 0.5 0.25\n}\n";
const LAMP = "light {\n position 1 2 3\n color #ffffff 2\n}\n";
const SPOT = "light {\n position 0 3 0\n orientation 0 0 0.5\n}\n";

describe("a script's lights under the viewers' lights", () => {
  it("adds an ambient light to the three default ones", () => {
    const { lighting, scripted, defaults } = setup();
    lighting.setScript(lightsOf(`${AMBIENT}cube`));
    assert.deepEqual(defaults(), [true, true, true]);
    const [ambient] = scripted() as THREE.AmbientLight[];
    assert.equal(scripted().length, 1);
    assert.ok(ambient?.isAmbientLight);
    assert.equal(ambient.visible, true);
    assert.deepEqual(ambient.color.toArray(), [0.2, 0.4, 0.6]);
    near(ambient.intensity, SCRIPT_LIGHT_INTENSITY * 0.5, "half as bright");
    assert.equal(SCRIPT_LIGHT_INTENSITY, Math.PI);
    // An empty block is white, at full brightness.
    lighting.setScript(lightsOf("light {}\ncube"));
    const [white] = scripted() as THREE.AmbientLight[];
    assert.deepEqual(white?.color.toArray(), [1, 1, 1]);
    assert.equal(white?.intensity, Math.PI);
    assert.deepEqual(defaults(), [true, true, true]);
  });

  it("puts any light that is not ambient in place of the three default ones", () => {
    for (const script of [SUN, LAMP, SPOT, AMBIENT + SUN, SUN + AMBIENT]) {
      const { lighting, scripted, defaults } = setup();
      lighting.setScript(lightsOf(`${script}cube`));
      assert.deepEqual(defaults(), [false, false, false], script);
      assert.ok(
        scripted().every((one) => one.visible),
        script,
      );
    }
  });

  it("shines a directional light the way it is turned, wherever the model is", () => {
    const { lighting, scripted } = setup();
    lighting.setScript(lightsOf(`${SUN}cube`));
    const [sun] = scripted() as THREE.DirectionalLight[];
    assert.ok(sun?.isDirectionalLight);
    // From its position toward its target: toward +X.
    const shines = sun.target.position.clone().sub(sun.position).normalize();
    sameTriple(shines, { x: 1, y: 0, z: 0 }, "the way it shines");
    assert.deepEqual(sun.color.toArray(), [1, 0.5, 0.25]);
    assert.equal(sun.intensity, Math.PI);
    assert.equal(sun.castShadow, false);
    lighting.setSubject(model("cube {\n position 40 0 0\n}"));
    sameTriple(
      sun.target.position.clone().sub(sun.position).normalize(),
      { x: 1, y: 0, z: 0 },
      "with a model",
    );
  });

  it("stands a point light where it is written, as bright at any distance", () => {
    const { lighting, scripted } = setup();
    lighting.setScript(lightsOf(`${LAMP}cube`));
    const [lamp] = scripted() as THREE.PointLight[];
    assert.ok(lamp?.isPointLight);
    assert.deepEqual(lamp.position.toArray(), [1, 2, 3]);
    assert.equal(lamp.intensity, Math.PI * 2);
    assert.equal(lamp.decay, 0);
    assert.equal(lamp.distance, 0);
    assert.equal(lamp.castShadow, false);
  });

  it("opens a spotlight's cone by its spread and fades it by its penumbra, with upstream's defaults", () => {
    assert.equal(SCRIPT_LIGHT_SPREAD, 45);
    assert.equal(SCRIPT_LIGHT_PENUMBRA, 1);
    const { lighting, scripted } = setup();
    lighting.setScript(lightsOf(`${SPOT}cube`));
    const [spot] = scripted() as THREE.SpotLight[];
    assert.ok(spot?.isSpotLight);
    assert.deepEqual(spot.position.toArray(), [0, 3, 0]);
    sameTriple(
      spot.target.position.clone().sub(spot.position),
      { x: 0, y: -1, z: 0 },
      "the way it shines",
    );
    // Three.js takes half the cone: a quarter of a half-turn is 45° across.
    near(spot.angle, THREE.MathUtils.degToRad(22.5), "the default cone");
    assert.equal(spot.penumbra, 1);
    assert.equal(spot.decay, 0);
    assert.equal(spot.distance, 0);
    assert.equal(spot.castShadow, false);

    lighting.setScript(
      lightsOf(
        "light {\n position 0 3 0\n orientation 0 0 0.5\n spread 0.5\n penumbra 0.2\n}\ncube",
      ),
    );
    const [wide] = scripted() as THREE.SpotLight[];
    near(wide?.angle ?? 0, Math.PI / 4, "a quarter turn across");
    assert.equal(wide?.penumbra, 0.2);
    lighting.setScript(
      lightsOf(
        "light {\n position 0 3 0\n orientation 0 0 0.5\n spread 1\n penumbra 0\n}\ncube",
      ),
    );
    const [widest] = scripted() as THREE.SpotLight[];
    near(widest?.angle ?? 0, Math.PI / 2, "a half-turn across");
    assert.equal(widest?.penumbra, 0);
  });

  it("is part of the scene and never of the model", () => {
    const { scene, lighting, scripted } = setup();
    const group = model(`${SUN}${LAMP}cube`);
    scene.add(group);
    lighting.setSubject(group);
    lighting.setScript(sceneInfoOf(group).lights ?? null);
    assert.equal(scripted().length, 2);
    assert.ok(scripted().every((one) => one.parent === scene));
    assert.equal(group.children.length, 1);
  });

  it("takes the last script's lights out when another script is drawn, and gives them back", () => {
    const { scene, renderer, lighting, scripted, defaults } = setup();
    const before = snapshot(scene, renderer);
    lighting.setScript(lightsOf(`${SUN}${LAMP}cube`));
    const first = scripted();
    assert.equal(first.length, 2);
    let disposed = 0;
    for (const one of first)
      one.addEventListener("dispose", () => {
        disposed += 1;
      });
    lighting.setScript(lightsOf(`${AMBIENT}cube`));
    assert.equal(disposed, 2);
    assert.equal(scripted().length, 1);
    assert.ok(first.every((one) => one.parent === null));
    assert.deepEqual(defaults(), [true, true, true]);
    // A script with no lights, or no script: the default lights as they were.
    for (const none of [null, [], lightsOf("cube")]) {
      lighting.setScript(lightsOf(`${SPOT}cube`));
      assert.deepEqual(defaults(), [false, false, false]);
      lighting.setScript(none);
      assert.deepEqual(snapshot(scene, renderer), before);
    }
    lighting.setScript(lightsOf(`${SUN}cube`));
    lighting.dispose();
    assert.equal(scene.children.length, 0);
  });
});

describe("the studio lights and a script's lights", () => {
  it("are the studio's alone: the same with a script's lights as without", () => {
    const plain = setup();
    plain.lighting.setMode("studio");
    for (const script of [AMBIENT, SUN, AMBIENT + SUN + LAMP + SPOT]) {
      const { scene, renderer, lighting, scripted, defaults } = setup();
      lighting.setScript(lightsOf(`${script}cube`));
      lighting.setMode("studio");
      assert.ok(
        scripted().every((one) => !one.visible),
        "no script light is lit",
      );
      // The key light beside the environment map, as in any studio.
      assert.deepEqual(defaults(), [false, true, false]);
      const lit = snapshot(scene, renderer);
      const bare = snapshot(plain.scene, plain.renderer);
      assert.deepEqual(
        lit.lights.filter((one) => one.name !== SCRIPT_LIGHT_NAME),
        bare.lights,
      );
      assert.equal(lit.toneMapping, bare.toneMapping);
      assert.equal(lit.shadows, bare.shadows);
      assert.equal(lit.environmentIntensity, bare.environmentIntensity);
      assert.ok(lit.environment);
    }
  });

  it("gives the script's lights back exactly on leaving, the same lights as before", () => {
    for (const script of [AMBIENT, SUN, AMBIENT + SUN + LAMP + SPOT]) {
      const { scene, renderer, lighting, scripted } = setup();
      const group = model(`${script}cube`);
      scene.add(group);
      lighting.setSubject(group);
      lighting.setScript(sceneInfoOf(group).lights ?? null);
      const before = snapshot(scene, renderer);
      const lights = scripted();
      for (let round = 0; round < 2; round++) {
        lighting.setMode("studio");
        assert.notDeepEqual(snapshot(scene, renderer), before);
        lighting.setMode("default");
        assert.deepEqual(snapshot(scene, renderer), before, script);
        // Not made again: the very lights there were.
        assert.deepEqual(scripted(), lights);
      }
    }
  });

  it("keeps the default lights off under one part of the studio, and on again after, as the script says", () => {
    // With no environment map the studio keeps the default three lit.
    const { lighting, scripted, defaults } = setup();
    lighting.setScript(lightsOf(`${SUN}cube`));
    lighting.setMode("studio", { environment: false });
    assert.deepEqual(defaults(), [true, true, true]);
    assert.ok(scripted().every((one) => !one.visible));
    lighting.setMode("default");
    assert.deepEqual(defaults(), [false, false, false]);
    assert.ok(scripted().every((one) => one.visible));
  });

  it("holds a script drawn under the studio lights unlit, and lights it on leaving", () => {
    const { lighting, scripted, defaults } = setup();
    lighting.setMode("studio");
    lighting.setScript(lightsOf(`${SUN}${AMBIENT}cube`));
    assert.equal(scripted().length, 2);
    assert.ok(scripted().every((one) => !one.visible));
    assert.deepEqual(defaults(), [false, true, false]);
    lighting.setMode("default");
    assert.ok(scripted().every((one) => one.visible));
    assert.deepEqual(defaults(), [false, false, false]);
    // And one taken away under them leaves the default lights on leaving.
    lighting.setMode("studio");
    lighting.setScript(null);
    lighting.setMode("default");
    assert.deepEqual(defaults(), [true, true, true]);
    assert.equal(scripted().length, 0);
  });

  it("leaves the script's lights lit where the studio cannot be entered", () => {
    const { scene, renderer, lighting } = setup(() => {
      throw new Error("no context");
    });
    lighting.setScript(lightsOf(`${AMBIENT}${SPOT}cube`));
    const before = snapshot(scene, renderer);
    assert.throws(() => lighting.setMode("studio"), /no context/);
    assert.equal(lighting.mode, "default");
    assert.deepEqual(snapshot(scene, renderer), before);
  });
});

describe("both viewers and the script's lights", () => {
  const read = (path: string): string =>
    readFileSync(join(import.meta.dirname, path), "utf8");

  it("give the shared lights the script's own on every draw, or the MCP stage's toon lights for a VRM without any, and none for a script that does not build", () => {
    const stage = read("../../shapescript-mcp/src/view/stage.ts");
    assert.match(
      stage,
      /lighting\.setScript\(info\.lights \?\? \(vrm \? TOON_LIGHTS : null\)\);/,
    );
    const view = read("../src/vue/View.vue");
    assert.match(view, /lighting\?\.setScript\(info\.lights \?\? null\);/);
    const load = view.slice(
      view.indexOf("function loadShapeScript("),
      view.indexOf("function animate("),
    );
    assert.match(
      load,
      /clearScene\(\);[^;]*;[^;]*lighting\?\.setScript\(null\);/,
    );
    // Neither makes a light of its own for them.
    assert.doesNotMatch(stage, /new THREE\.\w*Light\(/);
    assert.doesNotMatch(view, /new THREE\.\w*Light\(/);
  });
});

describe("script shadows", () => {
  it("are opt-in and require a non-ambient light", () => {
    assert.deepEqual(
      light(lit("orientation 0", "shadow false")),
      light(lit("orientation 0")),
    );
    assert.match(at(infoOf(lit("shadow true")).warnings, 0), /ambient/);
    assert.equal(light(lit("shadow true")).shadow, undefined);
  });

  it("fit the full motion, follow staged directions and restore both rigs", () => {
    const { lighting, scripted, renderer } = setup();
    const group = model(
      lit(
        "shadow true",
        "key 0 orientation 0 0 0",
        "key 2 orientation 0 0.5 0",
      ),
    );
    const mesh = at(group.children, 0);
    const room = new THREE.Box3(
      new THREE.Vector3(9, 4, -2),
      new THREE.Vector3(11, 6, 2),
    );
    lighting.setScript(sceneInfoOf(group).lights ?? null);
    lighting.setSubject(group, group, room);
    const sun = at(scripted(), 0) as THREE.DirectionalLight;
    assert.ok(
      sun.castShadow &&
        mesh.castShadow &&
        mesh.receiveShadow &&
        renderer.shadowMap.enabled,
    );
    assert.deepEqual(sun.target.position.toArray(), [10, 5, 0]);
    assert.ok(sun.shadow.camera.right > 2);
    const before = sun.position.clone();
    lighting.setTime(2);
    assert.ok(before.distanceTo(sun.position) > 1);
    lighting.setMode("studio");
    assert.equal(mesh.receiveShadow, false);
    lighting.setMode("default");
    assert.equal(mesh.receiveShadow, true);
    lighting.setScript(null);
    assert.ok(
      !mesh.castShadow && !mesh.receiveShadow && !renderer.shadowMap.enabled,
    );
    lighting.dispose();
  });

  it("fits point and spot lights and restores preexisting flags", () => {
    for (const extra of [[], ["orientation 0"]]) {
      const { lighting, scripted, renderer } = setup();
      const group = model(lit("position 0 0 1000", ...extra, "shadow true"));
      const mesh = at(group.children, 0);
      mesh.receiveShadow = true;
      lighting.setSubject(group);
      lighting.setScript(sceneInfoOf(group).lights ?? null);
      const lamp = at(scripted(), 0) as THREE.PointLight | THREE.SpotLight;
      assert.ok(
        lamp.castShadow && lamp.shadow.camera.far > 1000 && mesh.castShadow,
      );
      lighting.dispose();
      assert.ok(
        !mesh.castShadow && mesh.receiveShadow && !renderer.shadowMap.enabled,
      );
    }
  });
});

describe("a shadow block", () => {
  // Straight down, so heights along the light are Y.
  const DOWN = "orientation 0 0 0.5";
  const framed = (...inside: string[]): string =>
    lit(DOWN, "shadow {", ...inside.map((line) => ` ${line}`), "}");

  it("reads its fields on one line or one a line, in any order", () => {
    const expected = {
      center: { x: 1, y: 2, z: 3 },
      radius: 4,
      size: 2048,
    };
    for (const script of [
      lit(DOWN, "shadow { center 1 2 3 radius 4 size 2048 }"),
      lit(DOWN, "shadow { size 2048 radius 4 centre 1 2 3 }"),
      framed("center 1 2 3", "radius 4", "size 2048"),
      framed("center 1 2 3 radius 4", "", "size 2048"),
      `define r 4\n${framed("center 1 (1 + 1) 3", "radius r", "size 2048")}`,
    ]) {
      const info = infoOf(script);
      assert.deepEqual(info.warnings, [], script);
      const sun = at(info.lights ?? [], 0);
      assert.equal(sun.kind, "directional", script);
      assert.equal(sun.shadow, true, script);
      assert.deepEqual(sun.shadowMap, expected, script);
    }
    // One value of a `center` is X alone, as every `position`.
    assert.deepEqual(light(framed("center 5")).shadowMap, {
      center: { x: 5, y: 0, z: 0 },
    });
  });

  it("leaves `shadow true` and `shadow false` what they were", () => {
    const plain = light(lit(DOWN, "shadow true"));
    assert.equal(plain.shadow, true);
    assert.equal("shadowMap" in plain, false);
    // An empty block is `shadow true`, and the last `shadow` written decides.
    assert.deepEqual(light(lit(DOWN, "shadow {}")), plain);
    assert.deepEqual(light(lit(DOWN, "shadow false", "shadow {}")), plain);
    assert.deepEqual(
      light(lit(DOWN, "shadow { radius 4 }", "shadow false")),
      light(lit(DOWN)),
    );
    assert.deepEqual(
      light(lit(DOWN, "shadow { radius 4 }", "shadow { size 512 }")).shadowMap,
      { size: 512 },
    );
    // A value that is neither is still named and not used.
    assert.deepEqual(infoOf(lit(DOWN, "shadow 0.5")).warnings, [
      "`light` (line 1): `shadow` is not used by this viewer",
    ]);
  });

  it("brings a size to a power of two the viewers can make, and says so", () => {
    const sized = (size: string) => infoOf(framed(`size ${size}`));
    for (const [asked, made] of [
      ["256", 256],
      ["1024", 1024],
      ["4096", 4096],
    ] as const) {
      assert.equal(at(sized(asked).lights ?? [], 0).shadowMap?.size, made);
      assert.deepEqual(sized(asked).warnings, [], asked);
    }
    for (const [asked, made] of [
      ["3000", 4096],
      ["1300", 1024],
      ["100000", 4096],
      ["10", 256],
      ["700.5", 512],
    ] as const) {
      const info = sized(asked);
      assert.equal(at(info.lights ?? [], 0).shadowMap?.size, made, asked);
      assert.equal(info.warnings.length, 1, asked);
      assert.ok(
        at(info.warnings, 0).includes(
          `\`size\` ${asked} was brought to ${made} `,
        ),
        at(info.warnings, 0),
      );
    }
  });

  it("skips the light, and never the script, for a value out of bounds or a block it cannot read", () => {
    const skipped: Array<[string[], RegExp]> = [
      [["radius 0"], /`radius` is from 0\.001 to 1000000/],
      [["radius -2"], /`radius` is from/],
      [["radius 2000000"], /`radius` is from/],
      [["radius 1 2"], /`radius` takes one number/],
      [["center 2000000 0 0"], /`center` is within 1000000 of the origin/],
      [["center 0 0 0 0"], /`center` takes up to 3 numbers/],
      [['center "here"'], /`center` takes up to 3 numbers/],
      [["size 0"], /`size` is its map's side in texels/],
      [["size -512"], /`size` is its map's side in texels/],
      [["size 512 512"], /`size` takes one number/],
      [["bias 0.1"], /takes center, radius, size, not `bias`/],
      [["radius 1", "radius 2"], /takes one `radius`/],
      [["radius"], /needs the values of its `radius`/],
    ];
    for (const [inside, why] of skipped) {
      const script = `cube\n${framed(...inside)}`;
      const info = infoOf(script);
      assert.equal(info.lights, undefined, inside.join());
      assert.equal(info.warnings.length, 1, inside.join());
      assert.match(at(info.warnings, 0), /^`light` \(line 2\) was skipped: /);
      assert.match(at(info.warnings, 0), why, inside.join());
      assert.equal(model(script).children.length, 2, inside.join());
    }
    // Only a block that never closes is the script's error.
    assert.throws(
      () => parseShapeScript(`light {\n ${DOWN}\n shadow {\n  radius 2\n`),
      /Unterminated `light` block/,
    );
  });

  it("keeps what a light that is not directional can use, with the warnings there were", () => {
    const lamp = lit(
      "position 0 3 0",
      "shadow { center 0 0 0 radius 2 size 2048 }",
    );
    assert.deepEqual(light(lamp).shadowMap, { size: 2048 });
    assert.deepEqual(infoOf(lamp).warnings, [
      "`light` (line 1): its shadow's `center` and `radius` are a directional light's (an `orientation` and no `position`) and are not used",
    ]);
    const spot = lit("position 0 3 0", DOWN, "shadow { radius 2 }");
    assert.equal(light(spot).shadow, true);
    assert.equal("shadowMap" in light(spot), false);
    assert.match(at(infoOf(spot).warnings, 0), /`radius` is a directional/);
    const ambient = lit("shadow { radius 2 }");
    assert.match(at(infoOf(ambient).warnings, 0), /ambient/);
    assert.equal(infoOf(ambient).warnings.length, 1);
    assert.deepEqual(light(ambient), light(lit()));
    const panel = light(
      lit("area 2 1", "position 0 4 0", DOWN, "shadow { size 512 }"),
    );
    assert.equal(panel.shadow, undefined);
    assert.equal(panel.shadowMap, undefined);
  });

  /** True where the shadow camera's clipping range holds the whole ball. */
  const holds = (
    sun: THREE.DirectionalLight,
    centre: THREE.Vector3,
    radius: number,
  ): boolean => {
    const toLight = sun.position.clone().sub(sun.target.position).normalize();
    const depth = sun.position.clone().sub(centre).dot(toLight);
    const lens = sun.shadow.camera;
    return (
      lens.near > 0 && lens.near <= depth - radius && lens.far >= depth + radius
    );
  };
  const shines = (sun: THREE.DirectionalLight): THREE.Vector3 =>
    sun.target.position.clone().sub(sun.position).normalize();

  it("projects the map about its center, as wide as its radius, wherever the model is", () => {
    const { lighting, scripted } = setup();
    const group = model(framed("center 10 0 0", "radius 2", "size 2048"));
    lighting.setScript(sceneInfoOf(group).lights ?? null);
    lighting.setSubject(group);
    const sun = at(scripted(), 0) as THREE.DirectionalLight;
    assert.ok(sun.castShadow);
    assert.equal(sun.shadow.mapSize.x, 2048);
    assert.equal(sun.shadow.mapSize.y, 2048);
    assert.deepEqual(sun.target.position.toArray(), [10, 0, 0]);
    const lens = sun.shadow.camera;
    assert.deepEqual(
      [lens.left, lens.right, lens.bottom, lens.top],
      [-2, 2, -2, 2],
    );
    // It shines the way it did: only the map's camera moved.
    sameTriple(shines(sun), { x: 0, y: -1, z: 0 }, "the way it shines");
    near(sun.position.x, 10, "above its center");
    // The frame itself, and the cube at the origin beside it.
    assert.ok(holds(sun, new THREE.Vector3(10, 0, 0), 2), "the frame");
    assert.ok(holds(sun, new THREE.Vector3(), Math.sqrt(3) / 2), "the model");
    near(sun.shadow.normalBias, 2 / 2048, "half a texel");
    lighting.dispose();
  });

  it("clips along the light for everywhere the model goes, not for the frame alone", () => {
    const { lighting, scripted } = setup();
    const group = model(framed("center 0 0 0", "radius 2"));
    // A motion that takes the model 40 units up, toward the light.
    const reach = new THREE.Box3(
      new THREE.Vector3(-1, -1, -1),
      new THREE.Vector3(1, 40, 1),
    );
    const ball = reach.getBoundingSphere(new THREE.Sphere());
    lighting.setScript(sceneInfoOf(group).lights ?? null);
    lighting.setSubject(group, group, reach);
    const sun = at(scripted(), 0) as THREE.DirectionalLight;
    assert.deepEqual(sun.target.position.toArray(), [0, 0, 0]);
    assert.equal(sun.shadow.camera.right, 2);
    assert.ok(holds(sun, ball.center, ball.radius), "the whole motion");
    assert.ok(holds(sun, new THREE.Vector3(), 2), "the frame");
    assert.ok(sun.position.y > 40, "the light's camera is above the motion");
    // A model under the frame is held as well.
    const low = new THREE.Box3(
      new THREE.Vector3(-1, -30, -1),
      new THREE.Vector3(1, 0, 1),
    );
    lighting.setSubject(group, group, low);
    const under = low.getBoundingSphere(new THREE.Sphere());
    assert.ok(holds(sun, under.center, under.radius), "below the frame");
    assert.ok(Number.isFinite(sun.shadow.camera.far));
    lighting.dispose();
  });

  it("keeps the frame as a light that turns is turned", () => {
    const { lighting, scripted } = setup();
    const group = model(
      lit(
        "shadow { center 3 0 0 radius 2 }",
        "key 0 orientation 0 0 0",
        "key 2 orientation 0 0.5 0",
      ),
    );
    const reach = new THREE.Box3(
      new THREE.Vector3(-6, -1, -6),
      new THREE.Vector3(6, 1, 6),
    );
    const ball = reach.getBoundingSphere(new THREE.Sphere());
    lighting.setScript(sceneInfoOf(group).lights ?? null);
    lighting.setSubject(group, group, reach);
    const sun = at(scripted(), 0) as THREE.DirectionalLight;
    for (const [time, way] of [
      [0, { x: 0, y: 0, z: -1 }],
      [2, { x: 1, y: 0, z: 0 }],
    ] as const) {
      lighting.setTime(time);
      sameTriple(shines(sun), way, `the way it shines at ${time} s`);
      assert.deepEqual(sun.target.position.toArray(), [3, 0, 0]);
      assert.equal(sun.shadow.camera.right, 2);
      assert.ok(holds(sun, ball.center, ball.radius), `at ${time} s`);
      assert.ok(holds(sun, new THREE.Vector3(3, 0, 0), 2), `at ${time} s`);
    }
    lighting.dispose();
  });

  it("fits the model as before with a size alone, or either of the two", () => {
    const fitted = (...inside: string[]) => {
      const { lighting, scripted } = setup();
      const group = model(
        inside.length > 0 ? framed(...inside) : lit(DOWN, "shadow true"),
      );
      lighting.setScript(sceneInfoOf(group).lights ?? null);
      lighting.setSubject(group);
      return at(scripted(), 0) as THREE.DirectionalLight;
    };
    const radius = Math.sqrt(3) / 2;
    const plain = fitted();
    assert.equal(plain.shadow.mapSize.x, 1024);
    near(plain.shadow.normalBias, radius * 0.001, "the bias there was");
    const sized = fitted("size 512");
    assert.equal(sized.shadow.mapSize.x, 512);
    assert.deepEqual(sized.position.toArray(), plain.position.toArray());
    assert.equal(sized.shadow.camera.right, plain.shadow.camera.right);
    assert.equal(sized.shadow.camera.far, plain.shadow.camera.far);
    // A radius alone is about the model's middle; a center alone is as wide
    // as the model was fitted.
    const wide = fitted("radius 9");
    sameTriple(wide.target.position, { x: 0, y: 0, z: 0 }, "its middle");
    assert.equal(wide.shadow.camera.right, 9);
    assert.ok(holds(wide, new THREE.Vector3(), 9));
    const moved = fitted("center 0 0 5");
    assert.deepEqual(moved.target.position.toArray(), [0, 0, 5]);
    assert.equal(moved.shadow.camera.right, plain.shadow.camera.right);
    assert.ok(holds(moved, new THREE.Vector3(), radius));
  });

  it("makes no map larger than the graphics card's largest texture", () => {
    assert.equal(shadowSizeWithin(4096, Infinity), 4096);
    assert.equal(shadowSizeWithin(4096, 16384), 4096);
    assert.equal(shadowSizeWithin(4096, 3000), 2048);
    assert.equal(shadowSizeWithin(512, 1024), 512);
    assert.equal(shadowSizeWithin(512, Number.NaN), 512);
    const scene = new THREE.Scene();
    const lighting = createViewerLighting(
      scene,
      {
        ...fakeRenderer(),
        capabilities: { maxTextureSize: 1024 },
      } as unknown as THREE.WebGLRenderer,
      {
        makeEnvironment: () => ({
          texture: new THREE.Texture(),
          dispose: () => {},
        }),
      },
    );
    const sizeOf = (script: string): number => {
      lighting.setScript(lightsOf(script));
      const made = scene.children.find(
        (one) => one.name === SCRIPT_LIGHT_NAME,
      ) as THREE.DirectionalLight;
      return made.shadow.mapSize.x;
    };
    assert.equal(sizeOf(framed("size 4096")), 1024);
    assert.equal(sizeOf(framed("size 512")), 512);
    // A point light's six faces are four across one texture.
    assert.equal(sizeOf(lit("position 0 3 0", "shadow { size 2048 }")), 256);
    lighting.dispose();
  });
});

describe("a light's falloff", () => {
  it("is an exponent and a range of a point light or a spotlight", () => {
    for (const fields of [
      ["position 1 2 3"],
      ["position 1 2 3", "orientation 0"],
    ]) {
      const { lighting, scripted } = setup();
      const script = lit(...fields, "falloff 2 8");
      assert.deepEqual(infoOf(script).warnings, []);
      assert.equal(light(script).falloff, 2);
      assert.equal(light(script).range, 8);
      lighting.setScript(lightsOf(script));
      const lamp = at(scripted(), 0) as THREE.PointLight | THREE.SpotLight;
      assert.equal(lamp.decay, 2);
      assert.equal(lamp.distance, 8);
      // Its brightness is the one written, at one unit from it.
      assert.equal(lamp.intensity, Math.PI);
      // An exponent alone has no limit.
      const open = lit(...fields, "falloff 1.5");
      assert.equal(light(open).falloff, 1.5);
      assert.equal("range" in light(open), false);
      lighting.setScript(lightsOf(open));
      const far = at(scripted(), 0) as THREE.PointLight | THREE.SpotLight;
      assert.equal(far.decay, 1.5);
      assert.equal(far.distance, 0);
      // 0 with a range is an even light that ends there.
      lighting.setScript(lightsOf(lit(...fields, "falloff 0 5")));
      const even = at(scripted(), 0) as THREE.PointLight | THREE.SpotLight;
      assert.equal(even.decay, 0);
      assert.equal(even.distance, 5);
      lighting.dispose();
    }
  });

  it("leaves a light without one the same at any distance, as it was", () => {
    assert.deepEqual(light(lit("position 1 2 3")), {
      kind: "point",
      color: [1, 1, 1],
      intensity: 1,
      position: { x: 1, y: 2, z: 3 },
    });
    const { lighting, scripted } = setup();
    lighting.setScript(lightsOf(`${LAMP}${SPOT}cube`));
    for (const one of scripted() as THREE.PointLight[]) {
      assert.equal(one.decay, 0);
      assert.equal(one.distance, 0);
    }
  });

  it("is no part of another kind of light, which says so and is still used", () => {
    const sun = lit("orientation 0", "falloff 2 8");
    assert.deepEqual(light(sun), light(lit("orientation 0")));
    assert.deepEqual(infoOf(sun).warnings, [
      "`light` (line 1): `falloff` is a point light's or a spotlight's (a light with a `position`) and is not used",
    ]);
    assert.match(at(infoOf(lit("falloff 2")).warnings, 0), /`falloff`/);
  });

  it("skips a light whose falloff is not one", () => {
    const skipped: Array<[string, RegExp]> = [
      ["falloff 5", /`falloff` is an exponent from 0 to 4/],
      ["falloff -1", /`falloff` is an exponent from 0 to 4/],
      ["falloff 2 0", /range is above 0/],
      ["falloff 2 -3", /range is above 0/],
      ["falloff 2 2000000", /range is above 0, up to 1000000/],
      ["falloff 1 2 3", /`falloff` takes up to 2 numbers/],
      ['falloff "fast"', /`falloff` takes up to 2 numbers/],
    ];
    for (const [field, why] of skipped) {
      const info = infoOf(lit("position 1 2 3", field));
      assert.equal(info.lights, undefined, field);
      assert.match(at(info.warnings, 0), /^`light` \(line 1\) was skipped: /);
      assert.match(at(info.warnings, 0), why, field);
    }
  });
});

describe("examples/lighting/shadows.shape", () => {
  const script = readFileSync(
    join(import.meta.dirname, "../examples/lighting/shadows.shape"),
    "utf8",
  );

  // The example once clipped to white in WebGL: a sun of 2 and a fill on
  // pale paving, and a lantern of 4 a tenth of a unit from its own glass.
  it("keeps its lights low: warm sun and lantern, blue fill, none over white", () => {
    const [sun, fill, lantern] = lightsOf(script);
    assert.ok(sun && fill && lantern, "the example has its three lights");
    // A light of 1 shows a facing surface in its own colour, so the two
    // lights that reach everything stay under 1 together, in every channel.
    for (const channel of [0, 1, 2] as const)
      assert.ok(
        at(sun.color, channel) * sun.intensity +
          at(fill.color, channel) * fill.intensity <=
          1,
        `channel ${channel} of the sun and the fill is over 1`,
      );
    assert.ok(at(sun.color, 0) > at(sun.color, 2), "the sun is warm");
    assert.ok(at(fill.color, 2) > at(fill.color, 0), "the fill is blue");
    assert.ok(
      at(lantern.color, 0) > at(lantern.color, 2),
      "the lantern is warm",
    );
    // An inverse-square light is brighter than written under 1 unit away:
    // the lantern is written under 1 and hangs 1 or more above the paving.
    assert.ok(lantern.intensity <= 1, "the lantern is written under 1");
    assert.ok((lantern.position?.y ?? 0) >= 1, "the lantern is off the paving");
  });

  it("is still a model much wider than its shadow's frame, resting on the court", () => {
    const bounds = new THREE.Box3().setFromObject(model(script));
    const [sun] = lightsOf(script);
    const radius = sun?.shadowMap?.radius ?? Infinity;
    const size = bounds.getSize(new THREE.Vector3());
    assert.ok(size.x >= 10 * radius && size.z >= 10 * radius);
    // (The court's slab is the lowest thing: 0.2 thick, its top at 0.)
    assert.ok(Math.abs(bounds.min.y + 0.2) < 1e-6, `${bounds.min.y}`);
  });

  it("builds with no warning: a framed sun, a fill and a lantern that falls off", () => {
    const info = infoOf(script);
    assert.deepEqual(info.warnings, []);
    const [sun, fill, lantern] = info.lights ?? [];
    assert.equal(sun?.kind, "directional");
    assert.deepEqual(sun?.shadowMap, {
      center: { x: 0, y: 0, z: 0 },
      radius: 4,
      size: 2048,
    });
    assert.equal(fill?.kind, "ambient");
    assert.equal(lantern?.kind, "point");
    assert.equal(lantern?.falloff, 2);
    assert.equal(lantern?.range, 7);
  });
});

it("keeps rectangular light dimensions and target", () => {
  const panel = light(`light {
 area 3 2
 position 0 4 1
 target 0 0 0
}
sphere`);
  assert.equal(panel.kind, "area");
  assert.deepEqual(panel.area, [3, 2]);
});
