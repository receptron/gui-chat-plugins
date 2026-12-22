// An exported editor (scripts/export-editor.mjs --watch) tried in a real
// Chromium, from its file and offline: nothing is asked for but the file, the
// example opens at one press and not before, the preview draws its scenes, and
// an edit is made, undone and saved.
//
//   node scripts/verify-editor-export.mjs <file.html> [--screenshot <file.png>]
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer";

const [file, flag, shot] = process.argv.slice(2);
if (!file || (flag !== undefined && (flag !== "--screenshot" || !shot))) {
  console.error(
    "usage: node scripts/verify-editor-export.mjs <file.html> [--screenshot <file.png>]",
  );
  process.exit(1);
}
const url = pathToFileURL(resolve(file)).href;

const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 1000 });
  await page.setOfflineMode(true);
  const asked = [];
  const errors = [];
  page.on("request", (request) => asked.push(request.url()));
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(url);

  // As opened: the editor, with no movie, and the example only offered.
  const text = (selector) => page.$eval(selector, (node) => node.textContent);
  assert.match(await text("#title"), /^No movie/);
  assert.equal(await text("#open-example"), "Open example: NOVA / 01");
  assert.equal(await page.$$eval(".shot", (shots) => shots.length), 0);

  await page.click("#open-example");
  // Four scenes built and measured: none missing, none that cannot render.
  await page.waitForFunction(
    () =>
      document.querySelectorAll("#stages > div").length === 4 &&
      document.body.dataset.unrenderable === "0",
    { timeout: 120_000 },
  );
  assert.match(await text("#title"), /^NOVA \/ 01 · 24 fps · 720 frames/);
  assert.equal(await text("#notice"), "");
  assert.deepEqual(
    await page.$$eval(".shot", (shots) =>
      shots.map((shot) => shot.firstChild.textContent),
    ),
    ["macro", "assembly", "orbit", "hero"],
  );

  // The preview is a picture of each scene, not a slate: many colours.
  const seek = async (frame) => {
    await page.$eval(
      "#seek",
      (range, value) => {
        range.value = value;
        range.dispatchEvent(new Event("input"));
      },
      String(frame),
    );
    await page.waitForFunction(
      (value) => document.body.dataset.frame === value,
      {},
      String(frame),
    );
  };
  const colours = () =>
    page.$eval("#preview", (canvas) => {
      const { data } = canvas.getContext("2d").getImageData(0, 0, 960, 540);
      const seen = new Set();
      for (let at = 0; at < data.length; at += 4 * 97)
        seen.add((data[at] << 16) | (data[at + 1] << 8) | data[at + 2]);
      return seen.size;
    });
  for (const frame of [60, 250, 500, 680]) {
    await seek(frame);
    assert.ok((await colours()) > 50, `frame ${frame} is a picture`);
  }

  // Playback moves the playhead.
  await seek(0);
  await page.click("#play");
  await page.waitForFunction(() => Number(document.body.dataset.frame) > 2);
  await page.click("#play");

  // An edit, undone and made again, and the movie saved as edited.
  const set = async (selector, value) => {
    await page.$eval(
      selector,
      (field, to) => {
        field.value = to;
        field.dispatchEvent(new Event("change"));
      },
      value,
    );
  };
  await page.click('.shot[data-shot="1"]');
  await set("#frames", "200");
  assert.equal(await page.$eval("body", (body) => body.dataset.frames), "680");
  assert.match(await text("#title"), /unsaved movie/);
  await page.click("#undo");
  assert.equal(await page.$eval("body", (body) => body.dataset.frames), "720");
  await page.click("#redo");
  await page.evaluate(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => ({
      name: suggestedName,
      createWritable: async () => ({
        write: async (text) => void (window.savedMovie = text),
        close: async () => {},
      }),
    });
  });
  await page.click("#save");
  await page.waitForFunction(() => window.savedMovie);
  const saved = JSON.parse(await page.evaluate(() => window.savedMovie));
  assert.equal(saved.shots[1].frames, 200);
  await page.click("#undo");

  // The sound's code is in the file too (a chunk of its own in editor/dist):
  // a cue of a shape is rendered, and found to have no music in it.
  await page.click("#add-cue");
  await page.click("#sound");
  await page.waitForFunction(() =>
    /^No sound for macro\.shape: it has no jingle/.test(
      document.getElementById("notice").textContent,
    ),
  );
  await page.click("#sound");
  await page.click("#undo");

  if (shot) {
    await seek(600);
    await page.screenshot({ path: resolve(shot) });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual([...new Set(asked)], [url]);
  console.log(`${file}: opened from its file, offline; nothing else asked for`);
} finally {
  await browser.close();
}
