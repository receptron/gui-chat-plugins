import assert from "node:assert/strict";
import { it } from "node:test";
import { parseShapeScript, partDirectives } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf } from "../src/shapescript/pose";
import { normalizeDensity } from "../src/shapescript/glsl";

const build = (script: string) => astToThreeJS(parseShapeScript(script));
const density =
  "float densityAt(vec3 p, vec4 params, float time) { float h = exp(-abs(p.y)); return h * (.5+.5*sin(time+params.x)); }";

it("keeps legacy clouds and resolves the sky even after volumetric forms", () => {
  const legacy = sceneInfoOf(build("clouds { type cirrocumulus }"));
  assert.equal(legacy.volumes, undefined);
  assert.equal(legacy.postprocess, undefined);
  for (const form of [
    "cumulus",
    "cumulonimbus",
    "cirrus",
    "lenticular",
    "mammatus",
    "stratocumulus",
    "supercell",
    "sea",
  ]) {
    const model = build(`clouds { method volumetric
 type ${form}
 size 200 100 180
 density 1.2
 wind 2 0 .3
 duration 30
 quality high
 }
 sky { sun 0 0 -4 }`);
    const info = sceneInfoOf(model);
    assert.ok(info.postprocess);
    const v = info.volumes?.[0];
    assert.equal(v?.type, form);
    assert.equal(v?.quality, "high");
    assert.deepEqual(v?.sun, [0, 0, -1]);
    assert.deepEqual(v?.wind, [2, 0, 0.3]);
    assert.equal(animationOf(model)?.duration, 30);
  }
});

it("keeps volume presets independent and preserves explicit postprocess", () => {
  const script = `export define MorningMist volume {
 type fog
 density .15
 color #ddeeff
 noiseScale 4
 glsl "${density}"
 }
 volume MorningMist { params 1 2 3 4 }
 volume MorningMist { density .3 }
 volume { type steam }
 postprocess { exposure .5 }`;
  const info = sceneInfoOf(build(script));
  const [first, second, third] = info.volumes ?? [];
  assert.deepEqual(first?.params, [1, 2, 3, 4]);
  assert.deepEqual(first?.color, [221 / 255, 238 / 255, 1]);
  assert.equal(first?.density, 0.15);
  assert.equal(first?.glsl, normalizeDensity(density));
  assert.deepEqual(second?.params, [0, 0, 0, 0]);
  assert.equal(second?.density, 0.3);
  assert.equal(third?.type, "steam");
  assert.equal(info.postprocess?.exposure, 0.5);
  assert.equal(partDirectives(script).exports[0]?.shader, "volume");
});

it("keeps 100 clouds plus mist and smoke outside the legacy nature count", () => {
  const model = build(
    `for row in 0 to 9 {
      for col in 0 to 9 {
        clouds { method volumetric
          position col 10 row
          duration 30
        }
      }
    }
    ` +
      "volume { type fog }\nvolume { type smoke }\n" +
      "clouds { type cirrocumulus }\n".repeat(3),
  );
  assert.equal(sceneInfoOf(model).volumes?.length, 102);
  assert.deepEqual(sceneInfoOf(model).volumes?.[99]?.position, [9, 10, 9]);
  assert.equal(animationOf(model)?.duration, 30);
  assert.throws(
    () => build("clouds { type cirrocumulus }\n".repeat(4)),
    /three clouds blocks/,
  );
});

it("charges volumes to the scene node budget and keeps loops at the root", () => {
  const loop = "for i in 0 to 3 { volume { position i 0 0 } }";
  assert.throws(() => build(`group { ${loop} }`), /root/);
  assert.throws(
    () => astToThreeJS(parseShapeScript(loop), { maxNodes: 3 }),
    /more than 3 objects/,
  );
});

it("rejects malformed fields and unsafe GLSL", () => {
  for (const field of [
    "seed .3",
    "type unknown",
    "quality ultra",
    "anisotropy 1",
    "size 0 1 2",
    "noiseScale 0",
    "params 1 2 3",
    "wind 0 0",
    "density -1",
    "duration 301",
    "unknown 0",
    "density 1\ndensity .5",
    "glsl Name",
  ])
    assert.throws(() => build(`volume { ${field} }`), /volume/);
  assert.throws(() => build("clouds { method unknown }"), /method/);
  assert.throws(() => build("group { clouds { method volumetric } }"), /root/);
  assert.throws(() => build("group { volume {} }"), /root/);
  assert.equal(
    normalizeDensity(normalizeDensity(density)),
    normalizeDensity(density),
  );
  for (const bad of [
    density + density,
    density.replace("float densityAt", "vec3 densityAt"),
    density.replace("abs(p.y)", "n.x"),
    density.replace("abs(p.y)", "dFdx(p.y)"),
    density.replace("return h", "discard; return h"),
    density.replace("return h", "return p"),
    density.replace(", vec4 params, float time", ""),
  ])
    assert.throws(() => build(`volume { glsl "${bad}" }`), /volume/);
});

it("restricts actual clouds blocks to playback, including presets", () => {
  for (const source of [
    "clouds { type cumulus }",
    "clouds { method volumetric\n type sea }",
    "export define Mist clouds { type cumulus }",
  ]) {
    assert.doesNotThrow(() => parseShapeScript(source));
    assert.throws(
      () => parseShapeScript("// archive\n" + source, { authoring: true }),
      /line 2.*clouds.*volume/,
    );
  }
  assert.doesNotThrow(() =>
    parseShapeScript(
      '// clouds {}\ntext { "clouds {}" }\nvolume { type cumulus }',
      { authoring: true },
    ),
  );
});
