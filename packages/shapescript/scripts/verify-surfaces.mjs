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
