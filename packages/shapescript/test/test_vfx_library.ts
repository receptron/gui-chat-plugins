import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import {
  linkParts,
  parseShapeScript,
  partDirectives,
} from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";

const presets = ["EnergyShield", "SparkBurst", "SpiralGate"];
const source = (name: string) =>
  readFileSync(
    new URL(`../examples/vfx/${name}.shape`, import.meta.url),
    "utf8",
  );
const build = (script: string) => astToThreeJS(parseShapeScript(script));

for (const name of [
  ...presets,
  "SpiralGalaxy",
  "Fireflies",
  "EnergyTornado",
  "Starfall",
  "ChimneySmoke",
  "MagicCircle",
  "CherryDrift",
  "ShadowPearl",
  "AmberDust",
  "MagmaPulse",
  "FrostRift",
  "TideLace",
  "PhaseGhost",
  "Afterglow",
  "AshSilk",
  "RollingSurf",
  "WindRibbons",
  "NorthernVeil",
  "OrbitMorph",
  "CurlStream",
  "ReefLight",
  "PulseLattice",
  "PointVortex",
  "PlasmaRing",
  "EmberDissolve",
  "ImpactBloom",
  "EmberBeacon",
  "WaterSplash",
  "LightningBolt",
  "CampFire",
  "Whirlpool",
]) {
  it(`builds the ${name} showcase with one self-contained export`, () => {
    const file = source(name);
    const entries = partDirectives(file).exports;
    assert.deepEqual(
      entries.map((e) => [e.name, e.shader]),
      [
        [
          name,
          [
            "AshSilk",
            "EnergyShield",
            "MagmaPulse",
            "FrostRift",
            "TideLace",
            "PhaseGhost",
            "PlasmaRing",
            "EmberDissolve",
            "ReefLight",
            "PulseLattice",
          ].includes(name)
            ? "material"
            : [
                  "Afterglow",
                  "Starfall",
                  "Whirlpool",
                  "EmberBeacon",
                  "ImpactBloom",
                ].includes(name)
              ? "effect"
              : name === "RollingSurf"
                ? "surface"
                : ["ChimneySmoke", "NorthernVeil"].includes(name)
                  ? "volume"
                  : "particles",
        ],
      ],
    );
    const scene = sceneInfoOf(build(file));
    if (name === "SparkBurst") {
      assert.deepEqual(
        scene.particles?.map((p) => [p.bursts, p.seed]),
        [
          [[0], 211],
          [[0.3], 37],
        ],
      );
    }
  });
}

it("links three pinned presets without importing their showcase settings", () => {
  const catalog = new Map<string, string>();
  for (const name of presets) {
    const [entry] = partDirectives(source(name)).exports;
    assert.ok(entry);
    catalog.set(`local/${name.toLowerCase()}@1.0`, entry.block);
  }
  const linked = linkParts(
    `import "local/energyshield@1.0" as Shield
import "local/sparkburst@1.0" as Flash
import "local/spiralgate@1.0" as Gate
sphere {
 material Shield
 params 3 .08 .25 2
}
sphere {
 position 2 0 0
 material Shield
}
particles Flash {
 count 360
 burst .8
 seed 7
}
particles Flash {}
particles Gate {}
`,
    catalog,
  );
  const scene = sceneInfoOf(build(linked));
  assert.equal(scene.postprocess, undefined);
  assert.deepEqual(
    scene.particles?.map((p) => [p.instances, p.seed, p.bursts]),
    [
      [360, 7, [0.8]],
      [3240, 211, [0]],
      [4800, 97, [0]],
    ],
  );
});
