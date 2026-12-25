// Effect definitions: `define Spray particles glow { … }`, `define Surf water
// { … }` and `define Mist clouds { … }`, used as `particles Spray { … }`,
// `water Surf { … }` and `clouds Mist { … }`. The parser puts the definition's
// lines under the caller's, so what is checked is the tree: that it is the one
// the block written out in full gives, locally and through a pinned import;
// what a caller's line replaces; the line numbers kept; and what is refused.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  linkParts,
  MAX_EFFECT_EXPANSION,
  MAX_EFFECT_LINES,
  parseShapeScript,
  partDirectives,
} from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import type { ParticlesNode, SceneNode } from "../src/shapescript/types";

const spray = `particles glow {
  count 200
  burst 0
  burst 1
  color 1 0.8 0.2
  color 1 0.4 0.1
  life 2
  motion position sin(time + i) age 0
}`;
const surf = `water {
  size 8 8
  color 0.1 0.3 0.5
  foam 0.4
}`;
const mist = `clouds {
  type cirrus
  seed 7
  size 30 2 20
}`;

/** The tree without where each line was written. */
const bare = (nodes: unknown): unknown =>
  JSON.parse(
    JSON.stringify(nodes, (key, value) => (key === "line" ? undefined : value)),
  );
const used = (script: string): SceneNode[] =>
  parseShapeScript(script).filter((node) => node.type !== "define");
const particles = (script: string): ParticlesNode => {
  const node = used(script)[0];
  assert.ok(node?.type === "particles");
  return node;
};
const words = (script: string): string[] =>
  particles(script).lines.map(
    ({ name, values }) =>
      name +
      values
        .map((value) => (value.type === "number" ? " " + value.value : " …"))
        .join(""),
  );
const published = (source: string) =>
  new Map(
    partDirectives(source).exports.map((e) => [
      `alice/${e.name.toLowerCase()}@1.0`,
      e.block,
    ]),
  );
const source = `export define Spray ${spray}
export define Surf ${surf}
export define Mist ${mist}
`;

describe("effect definitions", () => {
  it("expands an empty use to the block written out", () => {
    assert.deepEqual(
      bare(
        used(source + "particles Spray {}\nwater Surf {}\nclouds Mist {}\n"),
      ),
      bare(parseShapeScript(`${spray}\n${surf}\n${mist}\n`)),
    );
  });

  it("works without export, and draws nothing until used", () => {
    const script = `define Spray ${spray}\ndefine Surf ${surf}\n`;
    assert.equal(astToThreeJS(parseShapeScript(script)).children.length, 0);
    assert.deepEqual(
      bare(used(script + "water Surf {}")),
      bare(parseShapeScript(surf)),
    );
  });

  it("puts a caller's lines over the definition's", () => {
    assert.deepEqual(
      words(source + "particles Spray {\n position 1 2 3\n life 5\n}"),
      [
        "count 200",
        "burst 0",
        "burst 1",
        "color 1 0.8 0.2",
        "color 1 0.4 0.1",
        "motion … … 0",
        "position 1 2 3",
        "life 5",
      ],
    );
  });

  it("replaces a repeated line as a set, and what a line stands in for", () => {
    const names = (body: string) =>
      words(`${source}particles Spray {\n${body}\n}`).filter((line) =>
        /^(burst|color|count|rate|motion)/.test(line),
      );
    assert.deepEqual(names("colour 0 0 1\nburst bar 2"), [
      "count 200",
      "motion … … 0",
      "color 0 0 1",
      "burst 2",
    ]);
    assert.deepEqual(names("rate 50"), [
      "color 1 0.8 0.2",
      "color 1 0.4 0.1",
      "motion … … 0",
      "rate 50",
    ]);
    assert.deepEqual(names("motion position 0 age 0").slice(-1), [
      "motion 0 … 0",
    ]);
    const fields = used(source + "water Surf {\n foam 0.9\n rain 0.2\n}")[0];
    assert.ok(fields?.type === "nature");
    assert.deepEqual(
      fields.fields.map((f) => f.name),
      ["size", "color", "foam", "rain"],
    );
    assert.deepEqual(fields.fields[2]?.value, { type: "number", value: 0.9 });
  });

  it("reads emitter sphere, written out and in a definition", () => {
    const ball = "rate 10\n emitter sphere\n radius 2";
    const inline = `particles glow {\n ${ball}\n}`;
    const emitter = particles(inline).lines[1];
    assert.equal(emitter?.name, "emitter");
    assert.deepEqual(bare(emitter?.values), [
      { type: "identifier", name: "sphere" },
    ]);
    assert.deepEqual(
      bare(
        used(`define Ball particles glow {\n ${ball}\n}\nparticles Ball {}`),
      ),
      bare(parseShapeScript(inline)),
    );
    for (const script of [
      inline,
      `define Ball particles glow {\n ${ball}\n}\nparticles Ball {}`,
      `${source}particles Spray {\n emitter sphere\n radius 1\n}`,
    ])
      assert.doesNotThrow(() => astToThreeJS(parseShapeScript(script)));
    // Still one word, and still one of the three.
    for (const [line, why] of [
      ["emitter sphere 2", /needs box, disk or sphere/],
      ["emitter sphere sphere", /Unexpected `sphere`/],
      ["emitter cube", /Unexpected `cube`/],
      ["emitter ring", /needs box, disk or sphere/],
    ] as const)
      assert.throws(
        () =>
          astToThreeJS(
            parseShapeScript(`particles glow {\n rate 10\n ${line}\n}`),
          ),
        why,
        line,
      );
  });

  it("drops what a caller's emitter leaves no use for", () => {
    const boxed = "define Boxed particles glow {\n rate 10\n area 1 2 3\n}\n";
    const round =
      "define Round particles glow {\n rate 10\n emitter disk\n radius 2\n}\n";
    const shape = (script: string) =>
      words(script).filter((line) => /^(emitter|area|radius)/.test(line));
    const builds = (script: string) => astToThreeJS(parseShapeScript(script));
    for (const emitter of ["disk", "sphere"]) {
      const script = `${boxed}particles Boxed {\n emitter ${emitter}\n radius 2\n}`;
      assert.deepEqual(shape(script), ["emitter …", "radius 2"], emitter);
      assert.doesNotThrow(() => builds(script), emitter);
    }
    const box = `${round}particles Round {\n emitter box\n area 1 2 3\n}`;
    assert.deepEqual(shape(box), ["emitter …", "area 1 2 3"]);
    assert.doesNotThrow(() => builds(box));
    assert.doesNotThrow(() =>
      builds(`${round}particles Round {\n emitter box\n}`),
    );
    // A round emitter over a round one keeps the definition's radius.
    assert.deepEqual(shape(`${round}particles Round {\n emitter sphere\n}`), [
      "radius 2",
      "emitter …",
    ]);
    // What the caller writes beside its emitter stays, and is refused.
    for (const [script, why] of [
      [
        `${boxed}particles Boxed {\n emitter sphere\n area 1 1 1\n}`,
        /area needs a box emitter/,
      ],
      [
        `${round}particles Round {\n emitter box\n radius 1\n}`,
        /radius needs emitter disk or sphere/,
      ],
      // No emitter of the caller's: the definition's lines all stand.
      [`${round}particles Round {\n area 1 1 1\n}`, /area needs a box emitter/],
      [
        `${boxed}particles Boxed {\n radius 1\n}`,
        /radius needs emitter disk or sphere/,
      ],
    ] as const)
      assert.throws(() => builds(script), why, script);
  });

  it("keeps the line of the use and of each line", () => {
    const node = particles(source + "\nparticles Spray {\n life 5\n}");
    assert.equal(node.line, 21);
    assert.deepEqual(
      node.lines.map(({ line }) => line),
      [2, 3, 4, 5, 6, 8, 22],
    );
    // The converter names the definition's own line for what is wrong in it.
    assert.throws(
      () =>
        astToThreeJS(
          parseShapeScript(
            "define Bad particles glow {\n count 10\n spin 2\n}\n\nparticles Bad {}",
          ),
        ),
      /`particles` \(line 6\).*`spin` \(line 3\)/,
    );
  });

  it("builds what the written-out blocks build, as often as used", () => {
    const count = (script: string): number => {
      let objects = 0;
      astToThreeJS(parseShapeScript(script)).traverse(() => objects++);
      return objects;
    };
    assert.equal(
      count(
        source +
          "particles Spray {}\nparticles Spray {\n position 2 0 0\n}\n" +
          "water Surf {}\nclouds Mist {}\nclouds Mist {\n seed 9\n}\n",
      ),
      count(
        `${spray}\n${spray.replace("count 200", "count 200\n position 2 0 0")}\n` +
          `${surf}\n${mist}\n${mist.replace("seed 7", "seed 9")}\n`,
      ),
    );
    assert.ok(count(source + "water Surf {}") > count(source));
    // The converter's own limits still count each use.
    assert.throws(
      () =>
        astToThreeJS(parseShapeScript(source + "clouds Mist {}\n".repeat(4))),
      /up to three clouds/,
    );
  });

  it("publishes and links each kind under an alias", () => {
    const { exports, sceneOnly } = partDirectives(source);
    assert.deepEqual(
      exports.map(({ name, shader }) => [name, shader]),
      [
        ["Spray", "particles"],
        ["Surf", "water"],
        ["Mist", "clouds"],
      ],
    );
    assert.deepEqual(
      exports.map(({ block }) => block),
      [spray, surf, mist],
    );
    assert.equal(sceneOnly, true);
    assert.equal(partDirectives(`export define Mist ${mist}`).sceneOnly, false);
    const linked = linkParts(
      'import "alice/spray@1.0" as Sparks\nimport "alice/surf@1.0" as Sea\nimport "alice/mist@1.0" as Haze\n' +
        "particles Sparks {}\nwater Sea {}\nclouds Haze {}\n",
      published(source),
    );
    assert.match(linked, /part define Sparks particles glow \{/);
    assert.deepEqual(
      bare(used(linked)),
      bare(parseShapeScript(`${spray}\n${surf}\n${mist}\n`)),
    );
    // Linked source links to itself: it has no import left.
    assert.equal(linkParts(linked, new Map()), linked);
    assert.throws(
      () => partDirectives("export define Spray particles {\n count 2\n}"),
      /Export a top-level block/,
    );
  });

  it("refuses an alias used as another kind, or as a shape", () => {
    const refused = (body: string, why: RegExp) =>
      assert.throws(() => parseShapeScript(source + body), why);
    refused("particles Surf {}", /`Surf` is a `water` definition/);
    refused("water Spray {}", /`Spray` is a `particles` definition/);
    refused("clouds Surf {}", /write `water Surf \{ … \}`/);
    refused("Spray { position 1 0 0 }", /write `particles Spray \{ … \}`/);
    refused("Mist", /`Mist` is a `clouds` definition/);
    refused("clouds Fog {}", /Unknown `clouds` definition `Fog`/);
    // A use is read as the block it stands for.
    refused("water Surf {\n 3\n}", /Expected a field name/);
  });

  it("refuses a definition made from a definition, and itself", () => {
    assert.throws(
      () => parseShapeScript(source + "define More particles Spray {\n}"),
      /needs a kind of `particles`.*not the definition `Spray`/,
    );
    assert.throws(
      () => parseShapeScript("define Loop particles Loop {\n}"),
      /not the definition `Loop`/,
    );
    // Nothing outside a definition's braces, or a part's, has a meaning in it.
    assert.throws(
      () =>
        astToThreeJS(
          parseShapeScript(
            source + "export define Boat {\n water Surf {}\n}\nBoat",
          ),
        ),
      /Unknown `water` definition `Surf`/,
    );
  });

  it("refuses a block a definition cannot hold", () => {
    const refused = (script: string, why: RegExp) =>
      assert.throws(() => parseShapeScript(script), why);
    refused("define A water {\n foam 1\n foam 0\n}", /`foam` twice/);
    refused("define A particles glow {\n life 1\n life 2\n}", /`life` twice/);
    refused("define A particles glow {\n 3\n}", /a word a line/);
    refused("define A clouds {\n 3\n}", /Expected a field name/);
    refused("define A water {\n foam 1", /Unterminated `water` block/);
    refused("export define A particles {\n}", /unique block name/);
    refused(
      `define A water {\n${"foam 1\n".repeat(MAX_EFFECT_LINES + 1)}}`,
      /holds up to 64/,
    );
    refused(`define A ${surf}\ndefine water 2\ndefine B ${surf}`, /./);
    refused(`export define A ${surf}\nexport define A ${mist}`, /Duplicate/);
  });

  it("limits what all the uses expand to", () => {
    const uses = Math.ceil(MAX_EFFECT_EXPANSION / 4) + 1;
    assert.throws(
      () => parseShapeScript(source + "water Surf {}\n".repeat(uses)),
      /more than 4096 lines/,
    );
  });

  it("leaves the words to a script that defines them", () => {
    assert.doesNotThrow(() =>
      parseShapeScript("define water 2\ndefine Surf water\nprint Surf"),
    );
    // A name defined again is no longer the effect.
    assert.doesNotThrow(() =>
      parseShapeScript(`define Surf ${surf}\ndefine Surf 3\nprint Surf`),
    );
    assert.deepEqual(bare(parseShapeScript("particles glow {\n count 3\n}")), [
      {
        type: "particles",
        kind: "glow",
        lines: [{ name: "count", values: [{ type: "number", value: 3 }] }],
      },
    ]);
  });
});
