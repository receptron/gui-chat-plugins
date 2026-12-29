// The skill an assistant is handed with the CLI (skills/mulmo3d/SKILL.md):
// that it fits in one chunk of the kit, that it names the review commands
// with the options they take and promises no more of them, and that every
// script it shows as a recipe builds.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";

const skill = readFileSync(
  new URL("../skills/mulmo3d/SKILL.md", import.meta.url),
  "utf8",
);
/** The fenced blocks with no language: scripts, not shell. */
const scripts = [...skill.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)]
  .filter((match) => !match[1])
  .map((match) => match[2] ?? "");

describe("the mulmo3d skill", () => {
  it("fits in one default chunk of the kit", () => {
    // CLI_CHUNK of shapescript-mcp's src/cli.ts.
    assert.ok(Buffer.byteLength(skill) < 65_536);
  });

  it("routes presentation to the current host before CLI setup", () => {
    const intro = skill.split("## Get the CLI")[0] ?? "";
    assert.match(
      intro,
      /MulmoTerminal Canvas:.*`presentShapeScript`.*`script`.*`path`/,
    );
    assert.match(intro, /ChatGPT View:.*`present_shapescript`/);
    assert.match(intro, /Never fall back to remote upload automatically/);
  });

  it("names the three review commands as they are run", () => {
    assert.match(skill, /mulmo3d storyboard scene\.shape -o sheet\.png/);
    assert.match(
      skill,
      /mulmo3d compare before\.shape after\.shape -o pair\.png/,
    );
    assert.match(skill, /mulmo3d analyze-motion scene\.shape --subject \w+/);
    assert.match(skill, /`--frames N` \(2 to 32; default 8, or 16 for/);
    assert.match(skill, /`--times 0,1\.5,3` \(1 to 32 times/);
    assert.match(skill, /default 384 by 216/);
    assert.match(skill, /default 3 for `storyboard`, 1 for `compare`/);
  });

  it("says what compare does not do for the author", () => {
    assert.match(skill, /Each scene is drawn with its own camera/);
    assert.match(
      skill,
      /keep the `camera` block and every `seed` identical in both files yourself/,
    );
    assert.match(skill, /no video, and nothing is published/);
  });

  it("shows recipes that build", () => {
    assert.ok(scripts.length >= 2);
    for (const script of scripts) {
      assert.doesNotThrow(
        () => astToThreeJS(parseShapeScript(script)),
        `this recipe does not build:\n${script}`,
      );
    }
  });
});
