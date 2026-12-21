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
