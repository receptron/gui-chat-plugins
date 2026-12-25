// Shaders as parts: `export define Frost shader { … }` (or `material { … }`)
// and `export define Borealis aurora { … }`, published as their block with its
// keyword and linked back under an alias by an exact, pinned import. What is
// checked: the block a publisher is given, that the material a mesh gets and
// the uniforms a sky gets are the ones the definition wrote, in the exporting
// script, through the import and as a local define; that an alias is used as
// often as wanted; and what is refused: a property or a field that is not the
// kind's, a value of the other kind, a duplicate, and anything read from the
// script around the definition.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  linkParts,
  parseShapeScript,
  partDirectives,
} from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { noiseOf, noiseUniforms, type Noise } from "../src/shapescript/noise";
import { grainOf } from "../src/shapescript/grain";
import { skyOf } from "../src/shapescript/sky";

const build = (script: string) => astToThreeJS(parseShapeScript(script));
const materials = (script: string): THREE.MeshStandardMaterial[] => {
  const found: THREE.MeshStandardMaterial[] = [];
  build(script).traverse((object) => {
    if (object instanceof THREE.Mesh) found.push(object.material);
  });
  return found;
};
/** Publish every export of `source` as `alice/<name>@1.0`, as the server does. */
const published = (source: string) =>
  new Map(
    partDirectives(source).exports.map((e) => [
      `alice/${e.name.toLowerCase()}@1.0`,
      e.block,
    ]),
  );
const uniforms = (script: string) => {
  const sky = skyOf(build(script));
  assert.ok(sky);
  const { aurora, curtain, shimmer } = sky.object.material.uniforms;
  sky.dispose();
  return {
    intensity: Math.round(aurora?.value.x * 1e6) / 1e6,
    curtain: curtain?.value.toArray(),
    shimmer: shimmer?.value.toArray().slice(0, 3),
  };
};

const frost = `shader {
  color 0.8 0.9 1
  roughness 0.35
  metallicity 0.2
  glow 0 0.1 0.2
  noise color 0.3 0.5 0.9 scale 2 seed 7 bump 0.4
}`;
const borealis = `aurora {
  intensity .8
  curtains 4
  altitude .32
  spread 1.4
  turbulence .6
  rays .85
  speed .4
  azimuth .5
  seed 43
}`;
const source = `define roughness_scale 9
export define Frost ${frost}
export define Oak material {
  color 0.5 0.3 0.1
  grain y scale 2
}
export define Borealis ${borealis}
export define Ball { sphere }
sphere { material Frost }
cube { material Oak }
sky { aurora Borealis }`;

const assertFrost = (material: THREE.MeshStandardMaterial | undefined) => {
  assert.ok(material);
  assert.deepEqual(
    material.color.toArray().map((c) => Math.round(c * 100) / 100),
    [0.8, 0.9, 1],
  );
  assert.equal(material.roughness, 0.35);
  assert.equal(material.metalness, 0.2);
  assert.ok(material.emissive.b > material.emissive.g);
  assert.equal(material.emissive.r, 0);
  const noise = noiseOf(material);
  assert.deepEqual(noise, {
    color: [0.3, 0.5, 0.9],
    scale: 2,
    seed: 7,
    bump: 0.4,
  });
  assert.ok(noise);
  const drawn = noiseUniforms(noise);
  assert.deepEqual(drawn.colour.toArray(), [0.3, 0.5, 0.9, 1]);
  assert.ok(drawn.shape.x > 0 && drawn.shape.y > 0);
};
const assertBorealis = (script: string) =>
  assert.deepEqual(uniforms(script), {
    intensity: 0.8,
    curtain: [4, 0.32, 1.4, 0.6],
    shimmer: [0.85, 0.4, Math.PI / 2],
  });

describe("shaders as parts", () => {
  it("gives a publisher each block with its keyword, and a shape's as before", () => {
    const { exports } = partDirectives(source);
    assert.deepEqual(
      exports.map(({ name, shader }) => [name, shader]),
      [
        ["Frost", "material"],
        ["Oak", "material"],
        ["Borealis", "aurora"],
        ["Ball", undefined],
      ],
    );
    assert.equal(exports[0]?.block, frost);
    assert.match(exports[1]?.block ?? "", /^material \{[^]*\}$/);
    assert.equal(exports[2]?.block, borealis);
    assert.equal(exports[3]?.block, "{ sphere }");
    assert.ok(!("shader" in (exports[3] ?? {})));
    // A word in a string or a comment is not a keyword.
    assert.deepEqual(
      partDirectives('// export define A shader {}\nprint "aurora {"').exports,
      [],
    );
    assert.throws(
      () => partDirectives("group {\nexport define A shader { }\n}"),
      /top-level/,
    );
    assert.throws(
      () => partDirectives("export define A shader 1"),
      /top-level/,
    );
  });

  it("uses an export where it is written", () => {
    const [sphere, cube] = materials(source);
    assertFrost(sphere);
    assert.ok(cube);
    assert.equal(grainOf(cube)?.axis, "y");
    assert.equal(grainOf(cube)?.scale, 2);
    assertBorealis(source);
  });

  it("links exact pinned imports to the same material and uniforms, reused", () => {
    const parts = published(source);
    const linked = linkParts(
      `import "alice/frost@1.0" as Ice
import "alice/borealis@1.0" as Lights
import "alice/ball@1.0" as Ball
sphere { material Ice }
group {
  material Ice
  cube
  Ball
}
cube { color 1 0 0 }
sky {
  aurora Lights
  duration 6
}`,
      parts,
    );
    assert.match(linked, /part define Ice shader \{/);
    assert.match(linked, /part define Lights aurora \{/);
    assert.deepEqual(partDirectives(linked).imports, []);
    const [first, second, third, plain] = materials(linked);
    assertFrost(first);
    assertFrost(second);
    assertFrost(third);
    assert.equal(plain && noiseOf(plain), undefined);
    assertBorealis(linked);
    // The same published block under two aliases, and an alias in two skies'
    // worth of scripts: one definition, however often it is named.
    const twice = linkParts(
      `import "alice/frost@1.0" as A
import "alice/frost@1.0" as B
sphere { material A }
sphere { material B }`,
      parts,
    );
    materials(twice).forEach(assertFrost);
    assert.throws(
      () => linkParts('import "alice/frost@2.0" as A', parts),
      /Missing part alice\/frost@2\.0/,
    );
    // A shader in a shape part: the nested import is linked inside it.
    const nested = linkParts(
      `export define Orb {
  import "alice/frost@1.0" as Ice
  sphere { material Ice }
}
Orb`,
      parts,
    );
    assertFrost(materials(nested)[0]);
  });

  it("carries a noise's pattern through an export, an import and a local define", () => {
    const cracked = `shader {
  color 0.62 0.84 0.96
  roughness 0.12
  noise pattern cells color 0.95 0.98 1 scale 4 seed 5 bump 0.3
}`;
    const cells = {
      pattern: "cells",
      color: [0.95, 0.98, 1],
      scale: 4,
      seed: 5,
      bump: 0.3,
    };
    const assertCracked = (
      material: THREE.MeshStandardMaterial | undefined,
    ) => {
      assert.ok(material);
      assert.equal(material.roughness, 0.12);
      assert.deepEqual(noiseOf(material), cells);
      assert.ok("NOISE_CELLS" in (material.defines ?? {}));
      assert.ok("NOISE_BUMP" in (material.defines ?? {}));
      // The edges are cut in: the bump's height is below the surface.
      assert.ok(noiseUniforms(cells as Noise).shape.y < 0);
    };
    const exporting = `export define CrackedIce ${cracked}
export define Frost ${frost}
sphere { material CrackedIce }
cube { material CrackedIce }
cube { material Frost }`;
    const { exports } = partDirectives(exporting);
    assert.deepEqual(
      exports.map(({ name, shader }) => [name, shader]),
      [
        ["CrackedIce", "material"],
        ["Frost", "material"],
      ],
    );
    assert.equal(exports[0]?.block, cracked);
    const [sphere, cube, plain] = materials(exporting);
    assertCracked(sphere);
    assertCracked(cube);
    // The plain noise beside it is as it was.
    assertFrost(plain);
    assert.ok(!("NOISE_CELLS" in (plain?.defines ?? {})));
    const linked = linkParts(
      `import "alice/crackedice@1.0" as Ice
import "alice/frost@1.0" as Frost
sphere { material Ice }
group {
  material Ice
  cube
}
cube { material Frost }`,
      published(exporting),
    );
    assert.match(linked, /part define Ice shader \{[^}]*noise pattern cells /);
    const [first, second, third] = materials(linked);
    assertCracked(first);
    assertCracked(second);
    assertFrost(third);
    // Defined locally and used on two shapes alike, it is one material.
    const [one, other] = materials(
      `define Ice ${cracked}\ncube { material Ice }\ncube { material Ice }`,
    );
    assertCracked(one);
    assert.equal(one, other);
    // An importer's own `pattern` and `cells` are not the definition's.
    assertCracked(
      materials(
        linkParts(
          `import "alice/crackedice@1.0" as Ice
define pattern 2
define cells 3
cube {
  size pattern cells 1
  material Ice
}`,
          published(exporting),
        ),
      )[0],
    );
    // A definition's pattern is checked as any noise's is.
    assert.throws(
      () => build("export define F shader { noise pattern vein }"),
      /`noise pattern` needs `cells`/,
    );
    assert.throws(
      () =>
        build(
          "define cells 1\nexport define F shader { noise pattern cells scale cells }",
        ),
      /Undefined|Unknown/,
    );
  });

  it("defines one locally, without reserving the words", () => {
    assertFrost(
      materials(`define Frost ${frost}\nsphere { material Frost }`)[0],
    );
    assertBorealis(`define B ${borealis}\nsky {\n aurora B\n stars 2\n}`);
    // `shader` and `aurora` stay names a script may give a meaning.
    const [m] = materials(
      `define shader 0.25
define aurora 2
define half shader * aurora
define Mat material { roughness half }
sphere { material Mat }`,
    );
    assert.equal(m?.roughness, 0.5);
    assert.equal(
      uniforms("define aurora 0.5\nsky { aurora aurora * 2 }").intensity,
      1,
    );
    // A script's own block or function of that name is still its own.
    assert.equal(materials("define shader { cube }\nshader { }").length, 1);
    assert.equal(
      materials(
        "define shader(a) { a / 4 }\ndefine r shader(2)\ncube { roughness r }",
      )[0]?.roughness,
      0.5,
    );
    assert.throws(
      () => build("define shader { cube }\ndefine F shader { roughness 1 }"),
      /after a statement/,
    );
    // A plain `define … material { … }` still reads the script around it.
    assert.equal(
      materials(
        "define r 0.75\ndefine M material { roughness r }\ncube { material M }",
      )[0]?.roughness,
      0.75,
    );
  });

  it("reads nothing from the script around a definition", () => {
    for (const script of [
      "define r 0.5\nexport define F shader { roughness r }",
      "define r 0.5\ndefine F shader { roughness r }",
      "define r 0.5\npart define F material { roughness r }",
      "define r(a) { a }\nexport define F shader { roughness r(0.5) }",
      "define tint 1 0 0\nexport define F shader { noise color tint }",
      "define k 0.5\nexport define B aurora { intensity k }",
      "define k 0.5\ndefine B aurora { intensity k }",
      "for i in 1 to 2 {\n define B aurora { intensity i }\n}",
    ])
      assert.throws(() => build(script), /Undefined|Unknown/, script);
    // Built-ins are everyone's; and a definition leaves the caller's alone.
    const [m] = materials(
      `define roughness 5
export define F shader {
  color red
  roughness min(0.25 1)
}
define r 0.75
sphere { material F }`,
    );
    assert.equal(m?.roughness, 0.25);
    assert.deepEqual(m?.color.toArray(), [1, 0, 0]);
  });

  it("refuses what is not the kind's, the other kind and a duplicate", () => {
    for (const [script, message] of [
      ["export define F shader { position 1 0 0 }", /cannot take `position`/],
      ["export define F material { size 2 }", /cannot take `size`/],
      ["define F shader { detail 8 }", /cannot take `detail`/],
      ['export define F shader { name "x" }', /cannot take `name`/],
      ["export define F shader { material gold }", /cannot take `material`/],
      ["export define F shader { typo 1 }", /RBRACE/],
      ["export define F shader { cube }", /RBRACE/],
      ["export define F shader { noise scale 0 }", /noise/],
      ["export define F shader { roughness }", /./],
      ["export define B aurora { stars 2 }", /cannot take `stars`/],
      ["export define B aurora { glow 1 }", /cannot take `glow`/],
      [
        "export define B aurora {\n intensity 1\n intensity 2\n}",
        /cannot take `intensity`/,
      ],
      ["export define B aurora { intensity 4 }", /invalid aurora.intensity/],
      ["export define B aurora { curtains 2.5 }", /integer/],
      ["export define B aurora { intensity 1 2 }", /one number/],
      ['export define B aurora { intensity "x" }', /one number/],
      ["export define B aurora { intensity 1 }\nsky { aurora B stars 2 }", /./],
      [
        "export define B aurora { }\nsky {\n aurora B\n aurora 1\n}",
        /duplicate aurora/,
      ],
      [
        "export define B aurora { }\nsky {\n aurora B\n aurora B\n}",
        /duplicate aurora/,
      ],
      ["export define F shader { }\nsky { aurora F }", /one number/],
      ["export define B aurora { }\nsphere { material B }", /material/],
      ["export define F shader { }\nexport define F shader { }", /Duplicate/],
      ["export define F shader { }\ndefine F aurora { }", /Duplicate/],
      ["export define F { cube }\nexport define F aurora { }", /Duplicate/],
      ["define F 1\nexport define F shader { }", /unique/],
      ["export define F shader", /unique/],
      ["export define F aurora 1", /unique/],
    ] as const)
      assert.throws(() => build(script), message, script);
    // Each is a definition on its own: an empty one is the defaults.
    assert.equal(
      uniforms("export define B aurora { }\nsky { aurora B }").intensity,
      1,
    );
    assert.equal(
      materials("export define F shader { }\ncube { material F }").length,
      1,
    );
  });
});
