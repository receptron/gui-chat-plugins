// The movie editor (editor/) tried in a real Chromium: a movie and its shapes
// opened from files, frames and transitions read off the preview, playback,
// and each edit made by hand. Run after the workspace is built (`yarn build`
// at the root, or the packages this one depends on). Nothing leaves this
// machine: the page is served to the test browser from 127.0.0.1.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { createServer } from "vite";

const dir = mkdtempSync(join(tmpdir(), "shape-editor-"));
mkdirSync(join(dir, "shapes"));
// A red scene whose ball crosses it in 2 s, and a blue one that stands still.
writeFileSync(
  join(dir, "shapes/red.shape"),
  "background 1 0 0\nanimate {\n key 0 position -2 0 0\n key 2 position 2 0 0\n sphere\n}\n",
);
writeFileSync(join(dir, "shapes/blue.shape"), "background 0 0 1\ncube\n");
const MOVIE = {
  name: "Check",
  fps: 10,
  scenes: [
    { name: "red", source: "shapes/red.shape" },
    { name: "blue", source: "../shapes/blue.shape" },
  ],
  shots: [
    { name: "a", scene: "red", frames: 20 },
    {
      name: "b",
      scene: "blue",
      frames: 20,
      transition: { kind: "dissolve", frames: 9 },
    },
    {
      name: "c",
      scene: "red",
      in: 0.5,
      frames: 10,
      transition: { kind: "wipe", frames: 4, direction: "left" },
    },
    {
      name: "d",
      scene: "blue",
      frames: 10,
      transition: { kind: "fadeBlack", frames: 4 },
    },
  ],
};
writeFileSync(join(dir, "check.movie.json"), JSON.stringify(MOVIE));
writeFileSync(join(dir, "bad.movie.json"), '{"fps":29.97}');
writeFileSync(join(dir, "empty.movie.json"), "");
writeFileSync(join(dir, "binary.movie.json"), Buffer.from([0, 159, 146, 150]));
writeFileSync(join(dir, "list.movie.json"), "[]");
// A folder whose red.shape does not build.
mkdirSync(join(dir, "broken"));
writeFileSync(join(dir, "broken/red.shape"), "cube {\n size 1\n");
const ONE = {
  fps: 10,
  scenes: [{ name: "red", source: "red.shape", duration: 4 }],
};
writeFileSync(
  join(dir, "fit.movie.json"),
  JSON.stringify({ name: "Fit", ...ONE, shots: [{ scene: "red" }] }),
);
writeFileSync(
  join(dir, "long.movie.json"),
  JSON.stringify({ ...ONE, shots: [{ scene: "red", frames: 30 }] }),
);

const server = await createServer({
  configFile: new URL("../editor/vite.config.ts", import.meta.url).pathname,
  server: { port: 0, host: "127.0.0.1" },
  logLevel: "error",
});
await server.listen();
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage();
try {
  await page.setViewport({ width: 1200, height: 900 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("pageerror", (error) => console.error("page:", error.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("#open");

  const text = (selector) => page.$eval(selector, (e) => e.textContent);
  const frames = (count) =>
    page.waitForSelector(`body[data-frames="${count}"]`, { timeout: 5000 });
  /** The preview's colour at a place, as shares of its width and height. */
  const pixel = (x, y) =>
    page.evaluate(
      (x, y) => {
        const canvas = document.getElementById("preview");
        const at = canvas
          .getContext("2d")
          .getImageData(x * canvas.width, y * canvas.height, 1, 1).data;
        return [at[0], at[1], at[2]];
      },
      x,
      y,
    );
  const near = (got, want, what) =>
    assert.ok(
      got.every((value, index) => Math.abs(value - want[index]) <= 12),
      `${what}: ${got} is not ${want}`,
    );
  const seek = async (frame) => {
    await page.$eval(
      "#seek",
      (slider, frame) => {
        slider.value = frame;
        slider.dispatchEvent(new Event("input"));
      },
      String(frame),
    );
    assert.equal(await page.$eval("body", (b) => b.dataset.frame), `${frame}`);
  };
  const set = async (selector, value) => {
    await page.$eval(
      selector,
      (field, value) => {
        field.value = value;
        field.dispatchEvent(new Event("change"));
      },
      value,
    );
  };
  const box = async (selector) => (await page.$(selector)).boundingBox();
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, to.y, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 3 });
    await page.mouse.up();
  };
  const names = () =>
    page.$$eval(".shot", (blocks) =>
      blocks.map((block) => block.firstChild.textContent).join(""),
    );

  // A movie that does not compile is refused, and says why.
  await (await page.$("#movie-file")).uploadFile(join(dir, "bad.movie.json"));
  await page.waitForFunction(() =>
    document.getElementById("notice").textContent.includes("not opened"),
  );
  assert.match(await text("#notice"), /fps/);
  assert.equal(await page.$(".shot"), null);

  // The movie alone: its shots are on the track, its scenes are slates.
  await (await page.$("#movie-file")).uploadFile(join(dir, "check.movie.json"));
  await frames(43);
  assert.equal(await names(), "abcd");
  assert.match(await text("#notice"), /No shape for red .*blue/);
  near(await pixel(0.02, 0.02), [28, 32, 39], "a slate");

  // Its shapes, chosen as a folder: matched by name, drawn on real stages.
  await (await page.$("#shape-files")).uploadFile(join(dir, "shapes"));
  await page.waitForFunction(
    () => !document.getElementById("notice").textContent.includes("No shape"),
  );
  near(await pixel(0.02, 0.02), [255, 0, 0], "shot a");
  const ball = await pixel(0.5, 0.5);
  await seek(8);
  near(await pixel(0.02, 0.02), [255, 0, 0], "shot a, later");
  const moved = await pixel(0.5, 0.5);
  assert.notDeepEqual(moved, ball, "the ball moves with the frame");
  // The same source time through another shot: c starts 0.5 s in, at 27.
  await seek(25);
  near(await pixel(0.02, 0.02), [0, 0, 255], "shot b");
  // Half way through the dissolve (frames 11..19).
  await seek(15);
  near(await pixel(0.02, 0.02), [128, 0, 128], "the dissolve");
  // The wipe (27..30) at 0.4: c over the right 40%, its edge going left.
  await seek(28);
  near(await pixel(0.02, 0.5), [0, 0, 255], "left of the wipe");
  near(await pixel(0.98, 0.02), [255, 0, 0], "right of the wipe");
  near(await pixel(0.55, 0.02), [0, 0, 255], "before the wipe's edge");
  near(await pixel(0.65, 0.02), [255, 0, 0], "past the wipe's edge");
  // The fade through black (33..36) at 0.4: a fifth of c, none of d.
  await seek(34);
  near(await pixel(0.02, 0.02), [51, 0, 0], "the fade");
  await seek(35);
  near(await pixel(0.02, 0.02), [0, 0, 51], "the fade, coming back");
  assert.match(await text("#clock"), /c → d · frame 35 \/ 42 · 3\.50 s/);

  // Played from there to the end, where it stops.
  await page.click("#play");
  assert.equal(await text("#play"), "Pause");
  await page.waitForFunction(() => document.body.dataset.frame === "42");
  assert.equal(await text("#play"), "Play");
  near(await pixel(0.02, 0.02), [0, 0, 255], "the last frame");
  // And from the start again, through a transition.
  await page.click("#play");
  await page.waitForFunction(() => Number(document.body.dataset.frame) > 2);
  await page.click("#play");
  const paused = await page.$eval("body", (b) => b.dataset.frame);
  await new Promise((done) => setTimeout(done, 300));
  assert.equal(await page.$eval("body", (b) => b.dataset.frame), paused);

  // Speed: the same source in more frames. One the compiler refuses (b's
  // transitions are longer than it would be) changes nothing and says why.
  await page.click('.shot[data-shot="1"]');
  assert.match(await text("#shot-name"), /^b · blue/);
  await set("#speed", "4");
  assert.match(await text("#notice"), /shots\[\d\]\.transition/);
  await frames(43);
  assert.equal(await page.$eval("#undo", (b) => b.disabled), true);
  await set("#speed", "0.5");
  await frames(63);
  assert.equal(await text("#notice"), "");
  assert.match(await text("#title"), /unsaved/);
  assert.equal(await page.$eval("#frames", (field) => field.value), "40");
  // Undo and redo, by button and by key.
  await page.click("#undo");
  await frames(43);
  await page.click("#redo");
  await frames(63);
  await page.keyboard.down("Control");
  await page.keyboard.press("z");
  await page.keyboard.up("Control");
  await frames(43);

  // Trim: d's tail dragged right by 5 frames, then its head by 2.
  const track = await box("#track");
  const perFrame = () => track.width / 43;
  let d = await box('.shot[data-shot="3"]');
  await drag(
    { x: d.x + d.width - 3, y: d.y + 20 },
    { x: d.x + d.width - 3 + 5 * perFrame(), y: d.y + 20 },
  );
  await frames(48);
  assert.equal(await page.$eval("#frames", (field) => field.value), "15");
  d = await box('.shot[data-shot="3"]');
  await drag(
    { x: d.x + 3, y: d.y + 20 },
    { x: d.x + 3 + (2 * track.width) / 48, y: d.y + 20 },
  );
  await frames(46);
  assert.equal(await page.$eval("#in", (field) => field.value), "0.2");
  await page.click("#undo");
  await frames(48);

  // Reorder: d dragged to the front, where it cuts in (its fade is gone).
  d = await box('.shot[data-shot="3"]');
  await drag(
    { x: d.x + d.width / 2, y: d.y + 20 },
    { x: track.x + 4, y: d.y + 20 },
  );
  await frames(52);
  assert.equal(await names(), "dabc");
  assert.match(await text("#shot-name"), /^d · blue/);
  assert.equal(await page.$eval("#kind", (field) => field.disabled), true);
  await page.click("#later");
  assert.equal(await names(), "adbc");
  assert.match(await text("#shot-name"), /^d · blue/);
  await page.click("#undo");
  assert.equal(await names(), "dabc");

  // Transitions: a (now second) wipes in, then for fewer frames, upwards.
  await page.click('.shot[data-shot="1"]');
  await set("#kind", "wipe");
  await frames(41);
  await set("#overlap", "5");
  await frames(47);
  await set("#direction", "up");
  await seek(12);
  // (10..14: the third of five frames, a over the lower half of d.)
  near(await pixel(0.02, 0.25), [0, 0, 255], "above the wipe");
  near(await pixel(0.02, 0.75), [255, 0, 0], "below the wipe");
  await set("#kind", "cut");
  await frames(52);
  await page.click("#undo");
  await frames(47);

  // The same join as a luma dissolve, half way (frame 12 of 10..14): the
  // bright cube of d has gone to a, and d's dark blue ground has not.
  const shown = () => page.$eval("#order", (field) => !field.hidden);
  assert.equal(await shown(), false);
  await seek(5);
  const cube = await pixel(0.5, 0.5);
  await seek(17);
  const after = await pixel(0.5, 0.5);
  await set("#kind", "luma");
  await frames(47);
  assert.equal(await shown(), true);
  assert.equal(await page.$eval("#softness", (field) => field.value), "0.25");
  await set("#softness", "0");
  await seek(12);
  near(await pixel(0.02, 0.02), [0, 0, 255], "the dark ground, bright first");
  near(await pixel(0.5, 0.5), after, "the bright cube, bright first");
  // Darkest first, it is the other way about.
  await set("#order", "dark");
  near(await pixel(0.02, 0.02), [255, 0, 0], "the dark ground, dark first");
  near(await pixel(0.5, 0.5), cube, "the bright cube, dark first");
  assert.match(await text("#notice"), /^$/);
  for (let step = 0; step < 3; step++) await page.click("#undo");
  assert.equal(await page.$eval("#kind", (field) => field.value), "wipe");
  assert.equal(await shown(), false);

  // Delete, and save: the file is the movie as edited.
  await page.click('.shot[data-shot="3"]');
  await page.click("#remove");
  assert.equal(await names(), "dab");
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
  assert.deepEqual(
    saved.shots.map((shot) => [shot.name, shot.frames, shot.transition]),
    [
      ["d", 15, undefined],
      ["a", 20, { kind: "wipe", frames: 5, direction: "up" }],
      ["b", 20, { kind: "dissolve", frames: 9 }],
    ],
  );
  assert.deepEqual(saved.scenes, MOVIE.scenes);
  await page.waitForFunction(
    () => !document.getElementById("title").textContent.includes("unsaved"),
  );

  // A file that is no movie, opened over one: told, and the movie stays.
  for (const [name, why] of [
    ["empty.movie.json", /empty/],
    ["binary.movie.json", /not JSON/],
    ["list.movie.json", /object with fps/],
  ]) {
    await (await page.$("#movie-file")).uploadFile(join(dir, name));
    await page.waitForFunction(
      (name) =>
        document
          .getElementById("notice")
          .textContent.startsWith(`${name} was not opened`),
      {},
      name,
    );
    assert.match(await text("#notice"), why);
    assert.equal(await names(), "dab");
  }

  // Past the end of a shape as measured (red plays 2 s): the file has no
  // duration to refuse it by, so the edit is kept, and the shot is marked.
  const flagged = (count) =>
    page.waitForSelector(`body[data-unrenderable="${count}"]`, {
      timeout: 5000,
    });
  await flagged(0);
  await page.click('.shot[data-shot="1"]');
  await set("#frames", "25");
  await frames(46);
  await flagged(1);
  assert.match(await text("#notice"), /kept, but a cannot render now/);
  assert.match(
    await text("#notice"),
    /Cannot render, shot "a": The shot plays to 2\.4s, past the 2s of scene "red"/,
  );
  assert.deepEqual(
    await page.$$eval(".shot.unrenderable", (blocks) =>
      blocks.map((block) => [block.dataset.shot, block.title]),
    ),
    [
      [
        "1",
        'wipe, 5 frames\nThe shot plays to 2.4s, past the 2s of scene "red".',
      ],
    ],
  );
  // Still marked after another edit, which is not blamed for it.
  await page.click("#later");
  assert.equal(await names(), "dba");
  await flagged(1);
  assert.doesNotMatch(await text("#notice"), /kept, but/);
  assert.match(await text("#notice"), /Cannot render, shot "a"/);
  await page.click("#undo");
  await page.click("#undo");
  await frames(41);
  await flagged(0);
  assert.equal(await text("#notice"), "");

  // Rename: typed, refused where another shot has the name, and given back.
  await page.click('.shot[data-shot="1"]');
  assert.equal(await page.$eval("#name", (field) => field.value), "a");
  await set("#name", " opening ");
  assert.equal(await names(), "dopeningb");
  assert.match(await text("#shot-name"), /^opening · red/);
  await set("#name", "d");
  assert.match(await text("#notice"), /both named "d"/);
  assert.equal(await names(), "dopeningb");
  assert.equal(await page.$eval("#name", (field) => field.value), "opening");
  await set("#name", "");
  assert.equal(await names(), "dshot-2b");
  assert.equal(
    await page.$eval("#name", (field) => field.placeholder),
    "shot-2",
  );
  await page.click("#undo");
  assert.equal(await names(), "dopeningb");

  // Duplicate: the copy follows, selected, arriving as the shot did.
  await page.click("#duplicate");
  await frames(56);
  assert.deepEqual(
    await page.$$eval(".shot", (blocks) =>
      blocks.map((block) => block.firstChild.textContent),
    ),
    ["d", "opening", "opening copy", "b"],
  );
  assert.match(await text("#shot-name"), /^opening copy · red/);
  assert.equal(await page.$eval("#kind", (field) => field.value), "wipe");

  // Insert: a second of the chosen scene after the selected shot, cut in.
  assert.deepEqual(
    await page.$$eval("#scene option", (all) => all.map((one) => one.value)),
    ["red", "blue"],
  );
  await set("#scene", "blue");
  await page.click("#insert");
  await frames(66);
  assert.match(await text("#shot-name"), /^blue · blue · source 0\.00–1\.00 s/);
  assert.equal(await page.$eval("#frames", (field) => field.value), "10");
  assert.equal(await page.$eval("#kind", (field) => field.value), "cut");
  // (The copy plays 25..44; the new shot cuts in at 45.)
  await seek(44);
  near(await pixel(0.02, 0.02), [255, 0, 0], "the copy's last frame");
  await seek(45);
  near(await pixel(0.02, 0.02), [0, 0, 255], "the new shot");
  assert.match(await text("#clock"), /^blue · frame 45 /);
  await page.click("#save");
  await page.waitForFunction(() => window.savedMovie.includes("opening copy"));
  const edited = JSON.parse(await page.evaluate(() => window.savedMovie));
  assert.deepEqual(
    edited.shots.map((shot) => [shot.name, shot.scene, shot.frames]),
    [
      ["d", "blue", 15],
      ["opening", "red", 20],
      ["opening copy", "red", 20],
      ["blue", "blue", 10],
      ["b", "blue", 20],
    ],
  );
  await flagged(0);

  // A shape that does not build: its scene's shots cannot render, and say so.
  await (await page.$("#shape-files")).uploadFile(join(dir, "broken"));
  await flagged(2);
  assert.match(
    await text("#notice"),
    /Cannot render, shot "opening": The shape of scene "red" does not build: /,
  );
  assert.match(await text("#notice"), /No shape for blue/);
  await (await page.$("#shape-files")).uploadFile(join(dir, "shapes"));
  await flagged(0);
  await page.waitForFunction(
    () => document.getElementById("notice").textContent === "",
  );

  // A shot that plays to its scene's end is as long as the shape measures
  // (2 s), which is what renders: not the 4 s the file says.
  await (await page.$("#movie-file")).uploadFile(join(dir, "fit.movie.json"));
  await frames(20);
  assert.match(await text("#title"), /^Fit · 10 fps · 20 frames/);
  await seek(19);
  near(await pixel(0.02, 0.02), [255, 0, 0], "the last frame of the fit");
  // And one the measure leaves no room for is marked as soon as it is open.
  await (await page.$("#movie-file")).uploadFile(join(dir, "long.movie.json"));
  await frames(30);
  await flagged(1);
  assert.match(await text("#notice"), /Cannot render, shot "shot-1": /);

  assert.deepEqual(errors, []);
  console.log(
    "Movie editor OK: files, preview, transitions, play, edits, undo, save, " +
      "malformed files, measured lengths, rename, duplicate, insert.",
  );
} catch (error) {
  // What the page said, for whoever reads the failure.
  console.error(
    await page.evaluate(() => [
      document.getElementById("notice").textContent,
      document.getElementById("title").textContent,
      document.body.dataset.frame,
    ]),
  );
  throw error;
} finally {
  await browser.close();
  await server.close();
  rmSync(dir, { recursive: true, force: true });
}
