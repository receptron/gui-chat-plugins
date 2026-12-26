// `export define Name generator { option … }`: a block said to be made from
// its named inputs. What the word changes (what is exported and what a
// catalog can say of it) and what it does not (how any other script reads),
// and the example building, called in a loop, by a scatter and as a pinned
// import.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Mesh, Vector3 } from "three";
import {
  linkParts,
  parseShapeScript,
  partDirectives,
} from "../src/shapescript/parser";
import {
  MAX_GENERATOR_INPUTS,
  checkGeneratorOverride,
  generatorCall,
  generatorInputs,
  readGeneratorInputs,
} from "../src/shapescript/generator";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import type { DefineNode } from "../src/shapescript/types";

const TOWER = `{
 option floors 3
 option footprint 8 6
 option paint #ff8800
 option label "A"
 option height floors * 3
 for i in 1 to floors {
  cube {
   position 0 (i * 3) 0
   size footprint.x 3 footprint.y
   color paint
  }
 }
}`;

const define = (source: string): DefineNode => {
  const [node] = parseShapeScript(source);
  assert.equal(node?.type, "define");
  return node as DefineNode;
};

/** Where every mesh of a built script is, rounded. */
function places(script: string): string[] {
  const root = astToThreeJS(parseShapeScript(script));
  root.updateMatrixWorld(true);
  const found: string[] = [];
  root.traverse((each) => {
    if (!(each instanceof Mesh)) return;
    const at = new Vector3().setFromMatrixPosition(each.matrixWorld);
    found.push([at.x, at.y, at.z].map((n) => n.toFixed(3)).join(" "));
  });
  return found;
}

describe("export define Name generator", () => {
  it("is a block with options, called as any block", () => {
    const node = define(`export define Tower generator ${TOWER}`);
    assert.equal(node.generator, true);
    assert.equal(node.part, "export");
    assert.equal(node.options?.length, 5);
    assert.equal(
      places(`export define Tower generator ${TOWER}\nTower { floors 2 }`)
        .length,
      2,
    );
    // The same lines without the word build the same thing.
    assert.deepEqual(
      places(`export define Tower generator ${TOWER}\nTower`),
      places(`export define Tower ${TOWER}\nTower`),
    );
  });

  it("needs an option, and is written with export only", () => {
    assert.throws(
      () => parseShapeScript("export define G generator {\n cube\n}"),
      /line 1, column 15: A generator is made from its inputs: `G` needs at least one `option`/,
    );
    // No other spelling: these read as they always did.
    for (const script of [
      "define G generator {\n option a 1\n cube\n}",
      "export define G generator",
      "export define G generator 3",
      "cube {\n export define G generator {\n option a 1\n }\n}",
    ])
      assert.throws(() => {
        partDirectives(script);
        parseShapeScript(script);
      }, script);
  });

  it("takes no name from a script that has its own generator", () => {
    assert.equal(
      places("define generator 2\ncube { size generator }").length,
      1,
    );
    assert.equal(
      places("define generator {\n option n 1\n sphere\n}\ngenerator").length,
      1,
    );
    const own = "export define generator {\n cube\n}\ngenerator";
    assert.equal(places(own).length, 1);
    assert.deepEqual(partDirectives(own).exports, [
      { name: "generator", block: "{\n cube\n}" },
    ]);
    // A plain export is as it was: no `generator` on it.
    assert.deepEqual(partDirectives(`export define Tower ${TOWER}`).exports, [
      { name: "Tower", block: TOWER },
    ]);
    assert.equal(define(`export define Tower ${TOWER}`).generator, undefined);
  });

  it("is exported as its braces alone, and imported as any part", () => {
    const { exports } = partDirectives(
      `// export define No generator { }\nexport define Tower generator ${TOWER}\nTower`,
    );
    assert.deepEqual(exports, [
      { name: "Tower", block: TOWER, generator: true },
    ]);
    const ref = "alice/tower@1.0";
    const linked = linkParts(
      `import "${ref}" as High\nHigh { floors 4 }\nHigh`,
      new Map([[ref, TOWER]]),
    );
    assert.ok(linked.includes("part define High {"));
    assert.equal(places(linked).length, 7);
    assert.throws(
      () => astToThreeJS(parseShapeScript(linked + "\nHigh { storeys 2 }")),
      /option|storeys/,
    );
  });

  it("stays a generator under the alias of a pinned import", () => {
    const ref = "alice/tower@1.0";
    const link = (script: string, generators?: Set<string>) =>
      linkParts(
        `import "${ref}" as High\n${script}`,
        new Map([[ref, TOWER]]),
        generators,
      );
    const linked = link("High { floors 4 }\nHigh", new Set([ref]));
    assert.ok(linked.includes("part define High generator {"));
    const [node] = parseShapeScript(linked);
    assert.equal((node as DefineNode).generator, true);
    assert.equal((node as DefineNode).part, "import");
    assert.equal(places(linked).length, 7);
    // Its inputs are typed there as where it was written.
    assert.throws(
      () => places(link('High { floors "four" }', new Set([ref]))),
      /`floors` of `High` takes a number, and text is given/,
    );
    // A ref not said to be one is a plain block, as before.
    assert.equal(places(link("High { label 4 }")).length, 3);
    assert.throws(
      () => parseShapeScript("part define G generator {\n cube\n}"),
      /`G` needs at least one `option`/,
    );
  });
});

describe("a call of a generator", () => {
  const tower = `export define Tower generator ${TOWER}\n`;
  const refused = (call: string, why: RegExp) =>
    assert.throws(() => places(tower + call), why, call);

  it("gives each input a value of its type and length", () => {
    assert.equal(
      places(
        tower +
          'Tower {\n floors 2\n footprint 4 (2 + 2)\n paint #00ff00\n label "B"\n}',
      ).length,
      2,
    );
    refused(
      'Tower { floors "three" }',
      /`floors` of `Tower` takes a number, and text is given/,
    );
    refused(
      "Tower { floors 2 3 }",
      /`floors` of `Tower` takes a number, and a vector of 2 numbers is given/,
    );
    refused(
      "Tower { footprint 8 6 2 }",
      /`footprint` of `Tower` takes a vector of 2 numbers, and a vector of 3 numbers is given/,
    );
    refused(
      "Tower { footprint 8 }",
      /takes a vector of 2 numbers, and a number/,
    );
    refused("Tower { label 4 }", /`label` of `Tower` takes text, and a number/);
    refused("Tower { floors 1 / 0 }", /takes a number, and something else/);
    // In a loop too, at the call that is wrong.
    refused(
      "for i in 1 to 2 {\n Tower { label i }\n}",
      /`label` of `Tower` takes text/,
    );
    // A name that is no input is no business of this check.
    checkGeneratorOverride("Tower", [], "floors", "three");
  });

  it("leaves a block not said to be one as it was", () => {
    const plain = `define Tower ${TOWER}\n`;
    assert.equal(places(plain + "Tower {\n floors 2\n label 4\n}").length, 2);
    assert.equal(
      places(`export define Tower ${TOWER}\nTower { footprint 8 6 2 }`).length,
      3,
    );
    // Its defaults may still be of the place it is called at.
    assert.equal(
      places("define n 2\ndefine B {\n option k n + rnd\n cube\n}\nB").length,
      1,
    );
  });

  it("builds with the defaults its catalog reads, or not at all", () => {
    // Refused where it is defined, called or not.
    assert.throws(
      () =>
        places(
          "define n 2\nexport define G generator {\n option k n\n cube\n}",
        ),
      /default of `k` in `G` must be a constant/,
    );
    assert.throws(
      () => places("export define G generator {\n option k rnd\n cube\n}\nG"),
      /default of `k` in `G` must be a constant, and `rnd`/,
    );
    // An outer name the same as an input is not the input.
    assert.equal(
      places(`define floors 9\nexport define Tower generator ${TOWER}\nTower`)
        .length,
      3,
    );
  });
});

describe("a generator's inputs", () => {
  it("are its options: name, type and constant default, in order", () => {
    const inputs = generatorInputs(
      define(`export define Tower generator ${TOWER}`),
    );
    assert.deepEqual(inputs, [
      { name: "floors", type: "number", default: 3 },
      { name: "footprint", type: "vector", default: [8, 6] },
      { name: "paint", type: "vector", default: [1, 136 / 255, 0, 1] },
      { name: "label", type: "string", default: "A" },
      // (From the inputs above it.)
      { name: "height", type: "number", default: 9 },
    ]);
    assert.deepEqual(
      readGeneratorInputs(JSON.parse(JSON.stringify(inputs))),
      inputs,
    );
    const call = generatorCall("Tower", inputs);
    assert.equal(
      call,
      'Tower {\n floors 3\n footprint 8 6\n paint 1 0.5333 0 1\n label "A"\n height 9\n}',
    );
    assert.equal(
      places(`export define Tower generator ${TOWER}\n${call}`).length,
      3,
    );
  });

  it("refuses what is not a typed constant", () => {
    const refused = (body: string, why: RegExp) =>
      assert.throws(
        () =>
          generatorInputs(define(`export define G generator {\n${body}\n}`)),
        why,
      );
    // Nothing outside its braces, and nothing below the line.
    refused(
      "option a b\noption b 1\ncube",
      /default of `a` in `G` must be a constant/,
    );
    refused(
      "option a 1 / 0\ncube",
      /default of `a` in `G` must be a finite number/,
    );
    // Nothing of the place it is called at: the evaluator would answer these.
    refused(
      "option a rnd\ncube",
      /must be a constant, and `rnd` is a different/,
    );
    refused(
      "option a 1\noption b floor(a + rand() * 3)\ncube",
      /default of `b` in `G` must be a constant, and `rand\(\)` is a different/,
    );
    refused(
      "option a if 1 > 0 { RAND() } else { 2 }\ncube",
      /must be a constant, and `rand\(\)`/i,
    );
    refused("option a 1 rnd\ncube", /must be a constant, and `rnd`/);
    refused("option a cube\noption b 1", /must be a constant/);
    refused("option a 1 2 3 4 5\ncube", /vector of 2 to 4 numbers/);
    refused(`option a "${"x".repeat(201)}"\ncube`, /text of at most 200/);
    refused("option a 1\noption a 2\ncube", /option `a` twice/);
    refused(
      Array.from(
        { length: MAX_GENERATOR_INPUTS + 1 },
        (_, i) => `option a${i} ${i}`,
      ).join("\n"),
      /33 options, and a generator takes up to 32/,
    );
    // A block that is not said to be one.
    assert.throws(
      () => generatorInputs(define("export define G {\n option a 1\n cube\n}")),
      /`G` is not a generator/,
    );
  });

  it("are read back as data, or not at all", () => {
    for (const bad of [
      undefined,
      [],
      "floors",
      [{ name: "a", type: "number", default: "1" }],
      [{ name: "a", type: "vector", default: [1] }],
      [{ name: "a b", type: "number", default: 1 }],
      [{ name: "a", type: "number", default: true }],
      [{ name: "a", type: "shape", default: 1 }],
      [{ name: "a", type: "number", default: null }],
      Array.from({ length: 33 }, (_, i) => ({
        name: "a" + i,
        type: "number",
        default: 0,
      })),
    ])
      assert.equal(readGeneratorInputs(bad), undefined, JSON.stringify(bad));
  });
});

describe("examples/world/blocks.shape", () => {
  const source = readFileSync(
    join(import.meta.dirname, "../examples/world/blocks.shape"),
    "utf8",
  );
  const [exported] = partDirectives(source).exports;

  it("exports one generator with typed inputs", () => {
    assert.equal(exported?.name, "Building");
    assert.equal(exported?.generator, true);
    assert.deepEqual(
      generatorInputs(define(source)).map((each) => [each.name, each.type]),
      [
        ["floors", "number"],
        ["footprint", "vector"],
        ["storey", "number"],
        ["paint", "vector"],
        ["variant", "number"],
      ],
    );
  });

  it("builds a street by a loop and a park by a scatter, the same every time", () => {
    const built = places(source);
    // Ten lots of 2 to 5 floors and a roof each, twelve pavilions of one
    // floor and a roof, and the lawn.
    const street = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].reduce(
      (sum, lot) => sum + 2 + (lot % 4) + 1,
      0,
    );
    assert.equal(built.length, street + 12 * 2 + 1);
    assert.deepEqual(places(source), built);
    // Every lot is where the loop put it, whatever is built on it.
    const lots = new Set(
      built.filter((at) => at.endsWith(" 0.000")).map((at) => at.split(" ")[0]),
    );
    assert.deepEqual(
      [...lots].map(Number).sort((a, b) => a - b),
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((lot) => lot * 12 - 54),
    );
  });

  it("builds the same from a pinned import of the generator", () => {
    const ref = "alice/building@1.0";
    const start = source.indexOf("export define");
    const end = start + "export define Building generator ".length;
    assert.equal(source.slice(end).startsWith(exported?.block ?? "?"), true);
    const importing =
      `import "${ref}" as Building\n` +
      source.slice(end + (exported?.block.length ?? 0));
    assert.equal(partDirectives(importing).exports.length, 0);
    assert.deepEqual(
      places(linkParts(importing, new Map([[ref, exported?.block ?? ""]]))),
      places(source),
    );
  });
});
