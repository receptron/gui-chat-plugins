// The built view's strings, kept deflated (scripts/pack-strings.mjs): the
// head that is put in the page (fflate's inflater, bundled, and the table)
// against Node's own deflate, and a script that says the same thing packed
// as it did before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  inflaterSource,
  packStrings,
  tableHead,
} from "../scripts/pack-strings.mjs";

describe("the head of a packed script", () => {
  // The table that the emitted statement defines, run as a page runs it.
  const read = (head: string) => new Function(`${head}return $S`)() as unknown;
  const prose = Array.from(
    { length: 400 },
    (_, i) => `uniform vec3 colour${i % 7}; // 線 ${i * i} "quoted" \\ back\n`,
  );
  const cases: [string, string[]][] = [
    ["no strings", []],
    ["a few bytes (fixed codes)", ["abcabcabc hello hello"]],
    ["text (dynamic codes, far matches)", prose],
    // (Not zeros: a match read too short would leave zeros, and pass.)
    ["one letter, many times (the longest match)", ["a".repeat(70000)]],
    [
      "noise, more than one block of it",
      [randomBytes(150000).toString("latin1")],
    ],
    [
      "what JSON and UTF-8 spell otherwise",
      ['\u0000 \u2028 </script> \ud83d\ude00 " \\ \n', "", "`${x}`"],
    ],
  ];
  for (const [name, strings] of cases)
    it(`reads ${name}`, () => {
      assert.deepEqual(read(tableHead("$S", strings)), strings);
    });

  it("is fflate's inflater, with its licence, and makes no code", () => {
    const source = inflaterSource();
    assert.match(source, /\/\*![^]*?fflate[^]*?Licensed under MIT[^]*?\*\//);
    assert.match(source, /^var __inflater=\(\(\)=>\{/);
    const head = tableHead("$S", prose);
    assert.ok(head.includes(source));
    for (const made of [
      /\beval\b/,
      /\bFunction\b/,
      /\bimport\b/,
      /\bWorker\b/,
      /\bsetTimeout\b/,
    ])
      assert.doesNotMatch(head, made);
    // (One statement: the script after it starts where it started.)
    assert.match(head, /^const \$S=\(\(\)=>\{.*\}\)\(\);$/s);
  });

  it("is in the script that is packed, as it is", () => {
    const packed = packStrings(`export const a = "${"long ".repeat(10)}";`);
    assert.ok(packed.startsWith(tableHead("$S", ["long ".repeat(10)])));
  });

  it("refuses a table that stops short", () => {
    const head = tableHead("$S", prose);
    const [, data] = /data="([^"]+)"/.exec(head) ?? [];
    assert.ok(data);
    const short = data.slice(0, 5 * Math.floor(data.length / 10));
    assert.throws(() => read(head.replace(data, short)));
  });
});

describe("a script with its strings packed", () => {
  const LONG = "a sentence long enough to be worth keeping in the table";
  // What `source` (a function's body) returns, run.
  const run = (source: string) => new Function(source)() as unknown;
  const refs = (packed: string) => packed.match(/\$S\[\d+\]/g) ?? [];

  it("says what it said, wherever a string stood", () => {
    const source = `
      "use strict";
      const tag = (parts) => parts.raw[0];
      const awkward = "quotes \\" ' \` and a backslash \\\\ and </script> and \\n線 \\ud83d\\ude00 \\ud800 lone";
      const template = \`a template
over two lines, with a \\t tab and no substitution\`;
      const kept = { "${LONG} (a key)": 1, short: "short" };
      class Named { static label = "${LONG} (a member)"; ["${LONG} (computed)"]() { return 2; } }
      function back() { return"${LONG} (after a keyword)" }
      function chosen(which) {
        switch (which) { case"${LONG} (a case)": return typeof"${LONG}"; default: return \`\${which}: \${"${LONG} (inside a template)"}\`; }
      }
      return [
        awkward, template, Object.keys(kept), kept.short, Named.label,
        new Named()["${LONG} (computed)"](), back(),
        chosen("${LONG} (a case)"), chosen("other"),
        tag\`a tagged template, whose parts are not a string: \\n stays raw\`,
        "${LONG}", "${LONG}",
      ];`;
    const packed = packStrings(source);
    assert.deepEqual(run(packed), run(source));
    // The directive is still first after the table, and a key is still a key.
    assert.match(packed, /^const \$S=.*;\s*"use strict";/s);
    assert.ok(packed.includes(`"${LONG} (a key)":1`.replace(":1", ": 1")));
    assert.ok(packed.includes("a tagged template"));
    assert.ok(!packed.includes("after a keyword"));
    assert.ok(!packed.includes("inside a template"));
    // One string kept once, however often it is written.
    const all = refs(packed);
    assert.ok(all.length > new Set(all).size, "a string read twice");
  });

  it("leaves the short, the already packed and what an import names", () => {
    const base64 = randomBytes(600).toString("base64");
    const source = `import thing from "a-module-with-a-name-longer-than-the-least-there-is";
export * from "another-module-with-a-name-longer-than-the-least";
const lazy = () => import("a-module-imported-later-with-a-long-name-too");
export const short = "short", packed = "${base64}", long = "${LONG}";
export default [thing, lazy];`;
    const packed = packStrings(source);
    assert.equal(refs(packed).length, 1);
    for (const kept of [
      `from "a-module-with-a-name-longer-than-the-least-there-is"`,
      `from "another-module-with-a-name-longer-than-the-least"`,
      `import("a-module-imported-later-with-a-long-name-too")`,
      `"short"`,
      base64,
    ])
      assert.ok(packed.includes(kept), kept);
    assert.ok(!packed.includes(LONG));
  });

  it("is given back as it was when there is nothing to pack", () => {
    const source = `export const a = "short";`;
    assert.equal(packStrings(source), source);
  });

  it("packs from the length it is told", () => {
    const source = `"use strict"; return ["twelve chars", "${LONG}"];`;
    assert.equal(refs(packStrings(source)).length, 1);
    const all = packStrings(source, { least: 10 });
    assert.equal(refs(all).length, 2);
    assert.deepEqual(run(all), run(source));
    // (A directive is a string only to look at.)
    assert.ok(all.includes(`"use strict";`));
  });

  it("leaves a string it is told to keep where it is written", () => {
    const source = `return ["shapescript-view", "twelve chars", "shapescript-views", \`shapescript-view\`];`;
    const all = packStrings(source, { least: 12 });
    assert.equal(refs(all).length, 4);
    assert.ok(!all.includes("shapescript-view"));
    const packed = packStrings(source, {
      least: 12,
      keep: ["shapescript-view"],
    });
    // (What says it, not what contains it; and in either kind of quotes.)
    assert.equal(refs(packed).length, 2);
    assert.ok(packed.includes(`["shapescript-view",`));
    assert.ok(packed.includes("`shapescript-view`]"));
    assert.ok(!packed.includes("shapescript-views"));
    assert.deepEqual(run(packed), run(source));
    // (Kept, a long one too.)
    const long = `return ["${LONG}"];`;
    assert.equal(packStrings(long, { keep: [LONG] }), long);
  });

  it("packs a template's text between its substitutions, when told", () => {
    const source = `
      const tag = (parts, ...values) => parts.raw.join("|") + values.length;
      const n = 3, name = "arm";
      return [
        \`${LONG} (a head) \${n} ${LONG} (a middle, with a \\n line, a \\\` tick, a \\\${ and 線) \${name} ${LONG} (a tail)\`,
        \`short \${n} short \${\`inner ${LONG} (nested) \${name}\`} end\`,
        \`\${n}${LONG} (after one)\${name}\`,
        tag\`${LONG} (tagged: \\n raw) \${n} ${LONG} (tagged too)\`,
      ];`;
    // (Not unless told: a template is left as it was.)
    assert.equal(refs(packStrings(source)).length, 0);
    const packed = packStrings(source, { leastText: 16 });
    assert.deepEqual(run(packed), run(source));
    assert.equal(refs(packed).length, 5);
    for (const gone of ["a head", "a middle", "a tail", "nested", "after one"])
      assert.ok(!packed.includes(gone), gone);
    assert.ok(packed.includes("(tagged: \\n raw)"));
    assert.ok(packed.includes("(tagged too)"));
    assert.ok(packed.includes("`short ${n} short ${`${$S["));
    // (Kept by name, as a string is.)
    const kept = packStrings(source, {
      leastText: 16,
      keep: [`${LONG} (a head) `],
    });
    assert.ok(kept.includes(`\`${LONG} (a head) \${n}\${$S[`));
    assert.deepEqual(run(kept), run(source));
  });

  it("packs a long table of numbers, when told", () => {
    const table = Array.from({ length: 300 }, (_, i) => (i % 7) - 3);
    const source = `
      const fresh = () => [${table.join(",")}];
      const typed = new Int32Array([${table.join(",")}]);
      function back() { return[${table.map((n) => `[${n},.5,1e3,0x10,-2.5e-7]`).join(",")}] }
      const zero = [-0,${table.join(",")}];
      const mixed = [fresh,${table.join(",")}];
      const short = [1,2,3];
      return [fresh(), fresh() === fresh(), [...typed], back(), zero, mixed.length, short, Object.is(zero[0], -0)];`;
    assert.equal(refs(packStrings(source)).length, 0);
    const packed = packStrings(source, { leastNumbers: 400 });
    assert.deepEqual(run(packed), run(source));
    assert.equal(packed.match(/JSON\.parse\(\$S\[\d+\]\)/g)?.length, 3);
    assert.ok(packed.includes("return JSON.parse($S["));
    assert.ok(packed.includes("[-0,-3,-2,"), "minus zero stays written");
    assert.ok(
      packed.includes("[fresh,-3,-2,"),
      "and what is not numbers alone",
    );
    assert.ok(packed.includes("[1,2,3]"));
  });

  it("keeps compact keys distinct across widths, including next to keywords", () => {
    const entries = Array.from({ length: 3000 }, (_, i) => LONG + i);
    const source = `const $S=1;const keys=${JSON.stringify(entries)};
      return["${LONG}"in {}, keys, "${LONG}"instanceof String, $S];`;
    const packed = packStrings(source, { compact: true });
    assert.deepEqual(run(packed), run(source));
    assert.ok(packed.includes("$T.aaa"));
    assert.ok(packed.length < packStrings(source).length);
  });
  it("packs common member access while preserving receiver, assignments and optional chains", () => {
    const source = `class A {
      #importantValue=2;
      incrementValue(){this.importantValue+=this.#importantValue}
    }
    const a=new A();
    a.importantValue=0;
    ${"a.incrementValue();".repeat(20)}
    return [a.importantValue, null?.importantValue, a?.incrementValue()];`;
    const packed = packStrings(source, { compact: true });
    assert.ok(!packed.includes("a.incrementValue();"));
    assert.ok(packed.includes("a?.["));
    assert.deepEqual(run(packed), run(source));
  });

  it("avoids capturing nested names when shortening frequent member reads", () => {
    const source = `const a={repeatedProperty:3};
      function value(_a,\\u005fb) {return _a+_b+${"a.repeatedProperty+".repeat(32)}0}
      return value(4,5);`;
    const packed = packStrings(source, { compact: true });
    assert.equal(run(packed), 105);
    assert.match(packed, /const _c=\$S\.a/);
  });

  it("shares repeated short string values without rewriting keys or directives", () => {
    const source = `"use strict";const obj={"point":3};${'if(obj["point"]!==3)return"point";'.repeat(40)}return"point";`;
    const packed = packStrings(source, { compact: true });
    assert.equal(run(packed), "point");
    assert.ok(packed.includes('{"point":3}'));
    assert.ok(!packed.includes('return"point"'));
  });

  it("packs frequent short properties without capturing two-letter locals", () => {
    const source = `const _a=1,_b=2, items=[];
      ${"items.push(items.length+_a+_b);".repeat(64)}
      return items;`;
    const packed = packStrings(source, { compact: true });
    assert.ok(!packed.includes("items.length"));
    assert.ok(!packed.includes("items.push"));
    assert.deepEqual(run(packed), run(source));
  });

  it("takes a name the script does not use", () => {
    const source = `const $S = ["mine"]; return [$S[0], "${LONG}"];`;
    const packed = packStrings(source);
    assert.match(packed, /^const \$T=/);
    assert.deepEqual(run(packed), ["mine", LONG]);
  });

  it("refuses a script it cannot read", () => {
    assert.throws(() => packStrings(`const = "${LONG}";`), /does not parse/);
    assert.throws(
      () => packStrings(`const a = \`${LONG}\r\n\`;`),
      /carriage return/,
    );
  });

  it("makes a long script smaller, in the JSON it is answered in", () => {
    // (Long: the inflater at its head is four kilobytes, whatever it reads.)
    const messages = Array.from(
      { length: 1000 },
      (_, i) =>
        `if (x === ${i}) throw Error("cannot \\"${["bend", "turn", "lift"][i % 3]}\\" the part number ${i}: it has no joint\\n");`,
    ).join("\n");
    const source = `export function check(x) {\n${messages}\n}`;
    const size = (text: string) => Buffer.byteLength(JSON.stringify(text));
    assert.ok(size(packStrings(source)) < size(source) * 0.6);
  });
});
