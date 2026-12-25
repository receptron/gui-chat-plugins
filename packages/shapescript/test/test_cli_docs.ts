// `mulmo3d docs` and `mulmo3d examples` (src/cli/docs.ts): that the reference
// they search is the tool's own, whole, that every example is a scene `check`
// builds, and what each command line answers. Nothing is read or written:
// the working directory given is one that does not exist.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TOOL_DEFINITION } from "../src/core/definition";
import { samples } from "../src/core/samples";
import { checkScript } from "../src/cli/check";
import {
  MOST_PASSAGES,
  examples,
  passages,
  runDocs,
  searchDocs,
  searchExamples,
} from "../src/cli/docs";

async function cli(
  ...argv: string[]
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await runDocs(argv, {
    cwd: "/nowhere/at/all",
    stdout: (text) => (out += text),
    stderr: (text) => (err += text),
  });
  return { code, out, err };
}

const REFERENCE = TOOL_DEFINITION.parameters.properties.script.description;
const squeezed = (text: string): string => text.replace(/\s+/g, "");

describe("the reference", () => {
  it("is the tool's own, with no line of it left out", () => {
    const from = REFERENCE.indexOf("## SYNTAX OVERVIEW");
    assert.ok(from >= 0);
    const kept = squeezed(passages.map((each) => each.text).join("\n"));
    for (const line of REFERENCE.slice(from).split("\n")) {
      if (/^#{2,3} /.test(line) || !line.trim()) continue;
      assert.ok(kept.includes(squeezed(line)), line);
    }
    assert.ok(passages.length > 100);
    assert.ok(passages.every((each) => each.section && each.text.trim()));
  });

  it("is found by every word, a section's own passages first", () => {
    const [first] = searchDocs(["paths"]);
    assert.equal(first?.section, "Paths");
    const found = searchDocs(["AURORA", "curtains"]);
    assert.ok(found.length > 0);
    for (const each of found) {
      assert.match(each.text, /aurora/i);
      assert.match(each.text, /curtains/i);
    }
    assert.deepEqual(searchDocs(["aurora", "no-such-word"]), []);
  });
});

describe("the examples", () => {
  it("are the tool's samples, each under a name of its own", () => {
    assert.equal(examples.length, samples.length);
    assert.equal(
      new Set(examples.map((each) => each.name)).size,
      examples.length,
    );
    for (const each of examples) assert.match(each.name, /^[a-z0-9-]+$/);
  });

  it("each build, as check builds them", () => {
    for (const each of examples) {
      const result = checkScript(each.script);
      assert.ok(result.ok, `${each.name}: ${JSON.stringify(result)}`);
    }
  });

  it("are found by name before anything else", () => {
    // `bevel` is in four names: the one that is exactly it is meant.
    assert.deepEqual(
      searchExamples(["bevel"]).map((each) => each.name),
      ["bevel"],
    );
    assert.deepEqual(
      searchExamples(["Basic", "Shapes"]).map((each) => each.name),
      ["basic-shapes"],
    );
    assert.ok(searchExamples(["smooth"]).length > 1);
    // In no name or title: in the scripts, then.
    const lathe = searchExamples(["lathe"]);
    assert.ok(lathe.length > 0);
    for (const each of lathe) assert.match(each.script, /lathe/);
  });
});

describe("mulmo3d docs", () => {
  it("lists the sections when asked nothing", async () => {
    const { code, out, err } = await cli("docs");
    assert.equal(code, 0);
    assert.equal(err, "");
    assert.match(out, /^ {2}Paths \(\d+\)$/m);
    assert.match(out, /mulmo3d docs --all/);
  });

  it("prints what has the words, and says when there is more", async () => {
    const { code, out } = await cli("docs", "aurora", "curtains");
    assert.equal(code, 0);
    assert.match(out, /^## /);
    assert.match(out, /aurora \{ intensity/);

    const many = await cli("docs", "color");
    const found = searchDocs(["color"]).length;
    assert.ok(found > MOST_PASSAGES);
    assert.match(
      many.out,
      new RegExp(`${found - MOST_PASSAGES} more passages have color`),
    );
    const all = await cli("docs", "color", "--all");
    assert.ok(all.out.length > many.out.length);
    assert.doesNotMatch(all.out, /more passages/);
  });

  it("prints the whole reference for --all alone", async () => {
    const { code, out } = await cli("docs", "--all");
    assert.equal(code, 0);
    for (const each of passages) assert.ok(out.includes(each.text));
  });

  it("answers 1 when nothing has the words", async () => {
    const { code, out, err } = await cli("docs", "zzzq");
    assert.equal(code, 1);
    assert.equal(out, "");
    assert.match(err, /nothing in the reference has zzzq/);
  });
});

describe("mulmo3d examples", () => {
  it("lists every example by name", async () => {
    const { code, out } = await cli("examples");
    assert.equal(code, 0);
    assert.equal(out.trimEnd().split("\n").length, examples.length);
    assert.match(out, /^basic-shapes\tBasic 3D Shapes$/m);
  });

  it("prints one example's script and nothing else on stdout", async () => {
    const { code, out, err } = await cli("examples", "basic-shapes");
    const script = examples.find((each) => each.name === "basic-shapes")
      ?.script as string;
    assert.equal(code, 0);
    assert.equal(err, "");
    assert.equal(out.trimEnd(), script.trimEnd());
    assert.ok(out.endsWith("\n"));
    assert.ok(checkScript(out).ok);
    assert.equal((await cli("examples", "Basic", "Shapes")).out, out);
  });

  it("lists the examples when the words fit several", async () => {
    const { code, out, err } = await cli("examples", "smooth");
    assert.equal(code, 0);
    assert.match(out, /^smooth-union\t/m);
    assert.match(out, /^smooth-difference\t/m);
    assert.match(err, /name one of them/);
  });

  it("answers 1 when no example has the words", async () => {
    const { code, out, err } = await cli("examples", "zzzq");
    assert.equal(code, 1);
    assert.equal(out, "");
    assert.match(err, /no example has zzzq/);
  });
});

describe("a command line that cannot be run", () => {
  it("answers 2 and says why", async () => {
    for (const argv of [
      ["docs", "--nope"],
      ["examples", "--all"],
      ["check", "scene.shape"],
      [],
    ]) {
      const { code, out, err } = await cli(...argv);
      assert.equal(code, 2, argv.join(" "));
      assert.equal(out, "");
      assert.match(err, /^mulmo3d: .*\nRun mulmo3d --help for usage\.\n$/);
    }
  });

  it("takes what follows -- as words", async () => {
    const { code, err } = await cli("docs", "--", "--zzzq");
    assert.equal(code, 1);
    assert.match(err, /--zzzq/);
  });
});
