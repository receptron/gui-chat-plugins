// The names people and models read: the product is Mulmo3D and its language
// Mulmo3DScript, in every language of the View. "ShapeScript" is left in what
// they read only for the language this one began from ("upstream
// ShapeScript"). What a program reads keeps its name: the tools, `.shape`.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { TOOL_NAME, TOOL_DEFINITION } from "../src/core/definition";
import { executePresentShapeScript } from "../src/core/plugin";
import { SHAPE_EXTENSIONS } from "../src/core/paths";
import {
  MANAGE_TOOL_NAME,
  MANAGE_DESCRIPTION,
  MANAGE_PROMPT,
  MANAGE_SCHEMA,
} from "../src/core/manage";
import {
  EXPORT_USDZ_TOOL_NAME,
  EXPORT_USDZ_DESCRIPTION,
  EXPORT_USDZ_PROMPT,
  EXPORT_USDZ_SCHEMA,
} from "../src/export/tool";
import {
  EXPORT_STL_TOOL_NAME,
  EXPORT_STL_DESCRIPTION,
  EXPORT_STL_PROMPT,
  EXPORT_STL_SCHEMA,
} from "../src/export/stlTool";
import {
  RENDER_SHAPE_SCRIPT_TOOL_NAME,
  RENDER_SHAPE_SCRIPT_DESCRIPTION,
  RENDER_SHAPE_SCRIPT_PROMPT,
  RENDER_SHAPE_SCRIPT_SCHEMA,
} from "../src/render/tool";
import de from "../src/lang/de";
import en from "../src/lang/en";
import es from "../src/lang/es";
import fr from "../src/lang/fr";
import ja from "../src/lang/ja";
import ko from "../src/lang/ko";
import ptBR from "../src/lang/ptBR";
import zh from "../src/lang/zh";

/** The old name as a word of its own (not inside `presentShapeScript`), other
 *  than of the language this one began from. */
function oldNames(text: string): string[] {
  return [...text.matchAll(/(.{0,24})\bShapeScript\b/g)]
    .filter((match) => !/upstream $/.test(match[1] ?? ""))
    .map((match) => match[0]);
}

describe("Mulmo3D naming", () => {
  it("names the language Mulmo3DScript in every language of the View", () => {
    const locales = { de, en, es, fr, ja, ko, ptBR, zh };
    for (const [locale, messages] of Object.entries(locales)) {
      assert.match(messages.editSource, /Mulmo3DScript/, locale);
      assert.match(messages.scriptEditorLabel, /Mulmo3DScript/, locale);
      assert.doesNotMatch(JSON.stringify(messages), /ShapeScript/, locale);
    }
    assert.equal(en.editSource, "Edit Mulmo3DScript Source");
    assert.equal(ja.editSource, "Mulmo3DScript を編集");
    assert.equal(ja.scriptEditorLabel, "Mulmo3DScript ソース");
  });

  it("says Mulmo3D and Mulmo3DScript in what a model reads of the tools", () => {
    const read = {
      present: JSON.stringify(TOOL_DEFINITION),
      manage:
        MANAGE_DESCRIPTION + MANAGE_PROMPT + JSON.stringify(MANAGE_SCHEMA),
      usdz:
        EXPORT_USDZ_DESCRIPTION +
        EXPORT_USDZ_PROMPT +
        JSON.stringify(EXPORT_USDZ_SCHEMA),
      stl:
        EXPORT_STL_DESCRIPTION +
        EXPORT_STL_PROMPT +
        JSON.stringify(EXPORT_STL_SCHEMA),
      render:
        RENDER_SHAPE_SCRIPT_DESCRIPTION +
        RENDER_SHAPE_SCRIPT_PROMPT +
        JSON.stringify(RENDER_SHAPE_SCRIPT_SCHEMA),
      // The Vue entry's prompt, read as text: the entry itself needs a page.
      system:
        /SYSTEM_PROMPT = `([^]*?)`;/.exec(
          readFileSync(new URL("../src/vue/index.ts", import.meta.url), "utf8"),
        )?.[1] ?? "",
    };
    for (const [tool, text] of Object.entries(read))
      assert.deepEqual(oldNames(text), [], tool);
    assert.match(TOOL_DEFINITION.description, /using Mulmo3DScript with/);
    assert.match(read.system, /## Supported Mulmo3DScript Features/);
    assert.match(MANAGE_DESCRIPTION, /Mulmo3D models/);
    // The language it began from is still named where the two are compared.
    assert.match(read.present, /upstream ShapeScript/);
  });

  it("says Mulmo3DScript in what a call answers", async () => {
    const result = await executePresentShapeScript({} as never, {
      title: "Broken",
      script: "cube {",
    });
    assert.match(result.message ?? "", /^Mulmo3DScript error: /);
    assert.match(result.instructions ?? "", /Correct the Mulmo3DScript/);
    assert.match(result.instructions ?? "", /call presentShapeScript again/);
  });

  it("keeps every name a program reads", () => {
    assert.equal(TOOL_NAME, "presentShapeScript");
    assert.equal(TOOL_DEFINITION.name, "presentShapeScript");
    assert.equal(MANAGE_TOOL_NAME, "manageShapeScript");
    assert.equal(EXPORT_USDZ_TOOL_NAME, "exportShapeScriptUsdz");
    assert.equal(EXPORT_STL_TOOL_NAME, "exportShapeScriptStl");
    assert.equal(RENDER_SHAPE_SCRIPT_TOOL_NAME, "renderShapeScript");
    assert.deepEqual([...SHAPE_EXTENSIONS], [".shape"]);
  });
});
