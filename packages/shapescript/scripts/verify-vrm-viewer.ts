// Opens the page `vrm-viewer.ts` makes from disk in a real browser, and checks
// that the script's VRM is drawn, that dragging orbits and the wheel zooms,
// and that nothing is asked of the network.
//
//   tsx scripts/verify-vrm-viewer.ts <out-dir> [model.vrm]
//
// Without a model it makes a synthetic one with a texture. The screenshots are
// written to <out-dir>, to look at.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer, { type Page } from "puppeteer";
import { encodeRgbaPng } from "../src/export/png";
import { syntheticVrm } from "../test/syntheticVrm";
import { syntheticVrma } from "../test/syntheticVrma";
import { viewerHtml } from "./vrm-viewer";

/** A checker, so a picture that is not drawn shows. */
function checker(): Promise<Uint8Array> {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const light = ((x >> 4) + (y >> 4)) % 2 === 0;
      pixels.set(
        light ? [255, 255, 255, 255] : [80, 140, 255, 255],
        (y * size + x) * 4,
      );
    }
  return encodeRgbaPng(pixels, size, size);
}

async function shot(page: Page, path: string): Promise<Uint8Array> {
  await new Promise((done) => setTimeout(done, 600));
  return page.screenshot({ path: path as `${string}.png` });
}

const [out, file] = process.argv.slice(2);
if (!out) throw new Error("usage: verify-vrm-viewer <out-dir> [model.vrm]");
await mkdir(out, { recursive: true });
const bytes = file
  ? await readFile(file)
  : syntheticVrm({ png: await checker(), collider: true });
const script = `background 0.9 0.92 0.95
vrm "model.vrm"
vrm "model.vrm" {
  position -1.2 0 0
  orientation 0 0.25 0
}
color 0.8 0.3 0.2
cube {
  position 1 0.2 0
  size 0.4
}
color 0.6 0.6 0.6
cylinder {
  position 0 -0.03 0
  size 3 0.05 3
}
`;
const html = join(resolve(out), "viewer.html");
await writeFile(html, await viewerHtml(script, { "model.vrm": bytes }));

const browser = await puppeteer.launch({
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 700 });
  const problems: string[] = [];
  const requests: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warn")
      problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => {
    const url = request.url();
    if (!/^(file|data|blob):/.test(url)) requests.push(url);
  });
  await page.goto(pathToFileURL(html).href);
  await page.waitForSelector("body[data-state]", { timeout: 60_000 });
  const status = await page.$eval("#status", (node) => node.textContent);
  const state = await page.$eval("body", (node) => node.dataset.state);
  assert.equal(state, "ready", `${status}\n${problems.join("\n")}`);

  const home = await shot(page, join(out, "home.png"));
  await page.mouse.move(450, 350);
  await page.mouse.down();
  await page.mouse.move(150, 360, { steps: 10 });
  await page.mouse.up();
  const orbited = await shot(page, join(out, "orbited.png"));
  await page.mouse.wheel({ deltaY: -600 });
  const zoomed = await shot(page, join(out, "zoomed.png"));
  const same = (a: Uint8Array, b: Uint8Array) =>
    Buffer.from(a).equals(Buffer.from(b));
  assert.ok(!same(home, orbited), "dragging did not orbit");
  assert.ok(!same(orbited, zoomed), "the wheel did not zoom");

  // A dancing model: it moves, stands while paused, and can still be orbited.
  const moving = join(resolve(out), "dance.html");
  await writeFile(
    moving,
    await viewerHtml(
      `vrm "model.vrm" {\n  dance {\n    step beats 4\n    spin beats 4\n  }\n}\n`,
      { "model.vrm": bytes },
    ),
  );
  await page.goto(pathToFileURL(moving).href);
  await page.waitForSelector("body[data-state=ready]", { timeout: 60_000 });
  const first = await shot(page, join(out, "dance-1.png"));
  const later = await shot(page, join(out, "dance-2.png"));
  assert.ok(!same(first, later), "the dance did not play");
  await page.click("#play");
  const paused = await shot(page, join(out, "paused-1.png"));
  const still = await shot(page, join(out, "paused-2.png"));
  assert.ok(same(paused, still), "pause did not stop the dance");
  await page.mouse.move(450, 350);
  await page.mouse.down();
  await page.mouse.move(250, 350, { steps: 10 });
  await page.mouse.up();
  const turned = await shot(page, join(out, "paused-orbited.png"));
  assert.ok(!same(still, turned), "a paused dance could not be orbited");
  await page.click("#play");
  const resumed = await shot(page, join(out, "resumed.png"));
  assert.ok(!same(turned, resumed), "the dance did not resume");

  // A model playing a VRM Animation given beside it.
  const motion = join(resolve(out), "motion.html");
  await writeFile(
    motion,
    await viewerHtml(`vrm "model.vrm" {\n  motion "walk.vrma" repeat 2\n}\n`, {
      "model.vrm": bytes,
      "walk.vrma": syntheticVrma(),
    }),
  );
  await page.goto(pathToFileURL(motion).href);
  await page.waitForSelector("body[data-state=ready]", { timeout: 60_000 });
  const stepped = await shot(page, join(out, "motion-1.png"));
  const onward = await shot(page, join(out, "motion-2.png"));
  assert.ok(!same(stepped, onward), "the motion did not play");

  assert.deepEqual(requests, []);
  console.log(`ready: ${status}\n${problems.join("\n")}`);
} finally {
  await browser.close();
}
