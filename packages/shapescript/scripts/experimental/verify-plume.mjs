// Integration check with a two-frame density take. No solver or network.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer";

const [entry, directory] = process.argv.slice(2);
if (!entry || !directory)
  throw Error("usage: node verify-plume.mjs CLI.mjs NEW_DIRECTORY");
const root = resolve(directory);
mkdirSync(root);
const plume = Buffer.alloc(16 + 2 * 32 ** 3);
plume.write("PLM1");
[32, 30, 2].forEach((v, i) => plume.writeUInt32LE(v, 4 + 4 * i));
plume.fill(200, 16 + 32 ** 3);
writeFileSync(join(root, "sample.plm"), plume);
writeFileSync(
  join(root, "scene.shape"),
  `background .01 .02 .03
camera {
 position 0 0 6
 target 0 0 0
 fov .18
}
volume {
 type steam
 size 2 2 2
 position 0 0 0
 density .1
 duration 1
 quality high
}`,
);
function render(...args) {
  execFileSync(
    process.execPath,
    [
      resolve(entry),
      "render",
      "scene.shape",
      "--volume-cache",
      "sample.plm",
      "--width",
      "320",
      "--height",
      "192",
      ...args,
    ],
    { cwd: root, timeout: 120000 },
  );
}
for (const backend of ["webgl", "webgpu"]) {
  render("--backend", backend, "--times", "0.016,0,0.9,0.016", "-o", backend);
  const [a, b, c, d] = [1, 2, 3, 4].map((i) =>
    readFileSync(join(root, backend, "frame-000" + i + ".png")),
  );
  assert.ok(
    !a.equals(b) && !a.equals(c) && !b.equals(c),
    backend + " needs three distinct densities",
  );
  assert.ok(a.equals(d), backend + " subframe changed on rewind");
}
render("-o", "take.html");
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.emulateMediaFeatures([
    { name: "prefers-reduced-motion", value: "reduce" },
  ]);
  await page.goto(pathToFileURL(join(root, "take.html")).href);
  const slider = await page.waitForSelector("input");
  const canvas = await page.$("canvas");
  async function at(t) {
    await slider.evaluate((bar, time) => {
      bar.value = String(time);
      bar.dispatchEvent(new Event("input"));
    }, t);
    return Buffer.from(await canvas.screenshot());
  }
  const first = await at(0.016);
  assert.ok(!first.equals(await at(0.9)));
  assert.ok(first.equals(await at(0.016)));
} finally {
  await browser.close();
}
console.log("PLM1 replay passed on WebGL, WebGPU and offline HTML");
