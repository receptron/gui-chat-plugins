import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadFonts } from "../src/fonts";
import {
  animationOf,
  astToThreeJS,
  parseShapeScript,
  sceneInfoOf,
  shapeReportOf,
} from "@gui-chat-plugin/shapescript";

const read = async (url: string) =>
  new Response(
    await readFile(
      new URL(
        "../../share-site/worker/public" + new URL(url).pathname,
        import.meta.url,
      ),
    ),
  );
/** The page files `loadFonts` asks for, and the faces it answers with. */
const asked = async (script: string) => {
  const files: string[] = [];
  const faces = await loadFonts(script, (url) => {
    files.push(new URL(url).pathname.replace("/fonts/v1/", ""));
    return read(url);
  });
  return { files: files.sort(), faces };
};

// Found at integration: the parser takes `font "Noto Serif JP" 700` with no
// `weight` statement, and the bold pages were not asked for.
test("700 right after a Noto family loads its bold face", async () => {
  for (const [name, family] of [
    ["Noto Sans JP", "notosansjp"],
    ["Noto Serif JP", "notoserifjp"],
  ]) {
    const both = [
      `${family}-400-0.bin`,
      `${family}-400-52.bin`,
      `${family}-700-0.bin`,
      `${family}-700-52.bin`,
    ];
    const inline = await asked(
      `text {\n font "${name}" 700\n depth 0.12\n "桜"\n}`,
    );
    assert.deepEqual(inline.files, both, name);
    assert.deepEqual(Object.keys(inline.faces).sort(), [name, `${name} 700`]);
    assert.ok(inline.faces[`${name} 700`]?.["桜"]?.o, `bold 桜 in ${name}`);
    // The separate statement is still read.
    const separate = await asked(
      `text {\n font "${name}"\n weight 700\n "桜"\n}`,
    );
    assert.deepEqual(separate.files, both, name);
    // Regular, inline or unsaid, is the regular face alone.
    for (const regular of [
      `text {\n font "${name}" 400\n "桜"\n}`,
      `text {\n font "${name}"\n "桜"\n}`,
      `text {\n font "${name}"\n "桜" 700\n}`,
      `text {\n font "${name}" 7000\n "桜"\n}`,
    ]) {
      const found = await asked(regular);
      assert.deepEqual(found.files, both.slice(0, 2), regular);
      assert.deepEqual(Object.keys(found.faces), [name], regular);
    }
  }
});

test("an inline 700 is bold for its own family alone", async () => {
  const { files } = await asked(
    'text {\n font "Noto Serif JP" 700\n "a"\n}\ntext {\n font "Noto Sans JP"\n "b"\n}\ntext {\n font "Great Vibes" 700\n "c"\n}',
  );
  assert.deepEqual(files, [
    "greatvibes-400-0.bin",
    "notosansjp-400-0.bin",
    "notoserifjp-400-0.bin",
    "notoserifjp-700-0.bin",
  ]);
});

test("embedded glyphs, depth and screen lettering", async () => {
  for (const [name, weight] of [
    ["Noto Sans JP", 700],
    ["Noto Serif JP", 400],
    ["Zen Maru Gothic", 400],
    ["Great Vibes", 400],
  ]) {
    const script = `animate {
 key 0 position 0 0 0
 key 2 position 1 0 0
 cube
}
text {
 font "${name}"
 weight ${weight}
 depth 0.12
 bevel 0.003
 "${name === "Great Vibes" ? "Happy" : "メリークリスマス"}"
}
overlay {
 text "Happy Holidays!"
 font "Great Vibes"
 size 72
 color #FFD700
 align center
 start 8
 fadeIn 1
 end 12
 fadeOut 1
}`;
    const fonts = await loadFonts(script, read);
    const group = astToThreeJS(parseShapeScript(script), { fonts });
    const info = sceneInfoOf(group);
    assert.deepEqual(info.warnings, []);
    assert.equal(animationOf(group)?.duration, 12);
    assert.ok(shapeReportOf(group).triangles > 100);
    assert.equal(info.overlays?.[0]?.fadein, 1);
    assert.ok(info.overlays?.[0]?.shapes.length);
  }
});
