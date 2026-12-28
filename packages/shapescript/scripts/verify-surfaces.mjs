// Run from packages/shapescript. Compare the same camera and pose in each pair.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import puppeteer from "puppeteer";

const bundle = await build({
  entryPoints: ["src/cli/page.ts"],
  write: false,
  bundle: true,
  minify: true,
  mainFields: ["module", "main"],
  external: ["manifold-3d", "puppeteer"],
});
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const demo = (name) =>
    readFileSync("demos/surface/" + name + ".shape", "utf8");
  const compare = async (script, variants) => {
    const result = await page.evaluate(
      async ({ script, variants }) => {
        const view = window.mulmo3d;
        const sample = async (source) => {
          await view.open({ script: source, width: 384, height: 216 });
          const first = view.frame(2);
          view.frame(3);
          if (view.frame(2) !== first) throw Error("Frame changed after seek");
          return first;
        };
        const base = await sample(script);
        const changes = [];
        for (const [field, off] of variants) {
          const changed = script.replace(field, off);
          if (changed === script) throw Error("Missing control: " + field);
          changes.push((await sample(changed)) !== base);
        }
        view.close();
        return changes;
      },
      { script, variants },
    );
    for (const [i, [field]] of variants.entries())
      assert.ok(result[i], "No visible effect for " + field);
  };
  // The camera only sees the floor. Moving the bar above the frame can
  // change pixels only through the mirror, never on the dry control.
  const reflectedOnly = `camera {
 position 0 1 4
 target 0 0 0
 fov .085
}
background 0 0 0
surface {
 size 18 12
 wetness 1
 reflection 1
 reflectionBlur .28
}
animate {
 key 0 position -1 1 -4
 key 4 position 1 1 -4
 cube {
  glow 1 .3 .1
  size .3 1 .1
 }
}`;
  const changed = await page.evaluate(async (script) => {
    const view = window.mulmo3d;
    const changes = [];
    for (const source of [script, script.replace("wetness 1", "wetness 0")]) {
      await view.open({ script: source, width: 384, height: 216 });
      changes.push(view.frame(1) !== view.frame(3));
    }
    view.close();
    return changes;
  }, reflectedOnly);
  assert.deepEqual(changed, [true, false]);
  await compare(demo("../afterlight/Weathering"), [
    ["strength 1", "strength 0"],
    ["seed 104", "seed 106"],
  ]);
  // A known red probe field must actually reach the fragment shader.
  // The end-to-end test with the CLI baker is in test/test_gi.ts.
  const red = Buffer.from(
    Array.from({ length: 8 * 6 * 3 }, (_, i) => (i % 3 === 0 ? 64 : 0)),
  ).toString("base64");
  await compare(
    demo("../afterlight/Atrium") +
      '\nirradiance {\n strength 1\n data "GI1:2,2,2,-4,0,-3,8,4,6:' +
      red +
      '"\n}',
    [["strength 1", "strength 0"]],
  );
  await compare(demo("../afterlight/WetFloor"), [
    ["reflectionBlur .31", "reflectionBlur 0"],
    ["wetness .58", "wetness 1"],
    ["wetness .58", "wetness 0"],
    ["puddleScale 1.12", "puddleScale 3"],
  ]);
  await compare(demo("Rain"), [
    ["drops 2", "drops 0"],
    ["impact .32", "impact 0"],
    ["seed 196", "seed 197"],
  ]);
  await compare(demo("Mirror"), [["reflection 1", "reflection 0"]]);
  await compare(demo("Courtyard"), [
    ["refraction .93", "refraction 0"],
    ["ior 1.333", "ior 1"],
    ["absorption .84 .23 .16", "absorption 0 0 0"],
    ["density .23", "density 0"],
  ]);
  console.log("Optical controls and repeated seeks passed.");
} finally {
  await browser.close();
}
