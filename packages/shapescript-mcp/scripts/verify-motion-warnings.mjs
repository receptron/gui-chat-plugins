// Run after yarn build. The View's notice of a model whose `motion` formulas
// are off what is drawn: a closed list under the other warnings, gone with
// the model it was of.
import puppeteer from "puppeteer";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const view = readFileSync(
  new URL("../dist/view.html", import.meta.url),
  "utf8",
);
/** A quarter circle read in two steps: off its formula. */
const OFF = `animate {
duration 1
steps 2
motion position cos(pi * time / 2) sin(pi * time / 2) 0
cube
}`;
const source = 'import "alice/ball@1.0" as Ball\nBall';
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  // A narrow frame: the list wraps in it.
  await page.setViewport({ width: 320, height: 480 });
  const first = {
    title: "Off",
    script: `${OFF}\n${OFF}\ntexture "nowhere.png"\ncube`,
    source,
  };
  await page.evaluateOnNewDocument((shape) => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (value) => (window.copied = value) },
    });
    window.openai = { toolResponseMetadata: { shape } };
  }, first);
  await page.setRequestInterception(true);
  page.on("request", (r) =>
    r.isNavigationRequest()
      ? r.respond({ contentType: "text/html", body: view })
      : r.abort(),
  );
  const shown = (title) =>
    page.waitForFunction((t) => document.body.dataset.shown === t, {}, title);
  const show = (shape) =>
    page.evaluate((shape) => {
      window.openai.toolResponseMetadata = { shape };
      window.dispatchEvent(new Event("openai:set_globals"));
    }, shape);
  const read = () =>
    page.evaluate(() => {
      const notice = document.getElementById("notice");
      const motion = document.getElementById("motion");
      return {
        hidden: notice.hidden,
        bad: notice.classList.contains("bad"),
        // What the notice says outside the list.
        words: [...notice.childNodes]
          .filter((node) => node !== motion)
          .map((node) => node.textContent)
          .join(""),
        motion: motion && {
          tag: motion.tagName,
          open: motion.open,
          summary: motion.querySelector("summary").textContent,
          items: [...motion.querySelectorAll("li")].map((li) => ({
            words: li.textContent,
            severity: li.dataset.severity,
          })),
        },
        wide:
          document.documentElement.scrollWidth > window.innerWidth ||
          notice.scrollWidth > notice.clientWidth,
      };
    });

  await page.goto("http://localhost:18444/");
  await shown("Off");
  let now = await read();
  // The other warning is said as before, and the formulas' are not in it.
  assert.equal(now.hidden, false);
  assert.match(now.words, /nowhere\.png/);
  assert.doesNotMatch(now.words, /goes evenly between/);
  // Closed, with a count, in a native disclosure.
  assert.equal(now.motion?.tag, "DETAILS");
  assert.equal(now.motion.open, false);
  assert.match(now.motion.summary, /^Motion precision: \d+ (warning|note)s?/);
  assert.ok(now.motion.items.length >= 1 && now.motion.items.length <= 13);
  assert.match(now.motion.items[0].words, /position/);
  // The serious before the rest.
  const order = now.motion.items.map(({ severity }) => severity ?? "");
  assert.deepEqual(
    order,
    [...order].sort(
      (a, b) => Number(b === "warning") - Number(a === "warning"),
    ),
  );
  // Opened from the keyboard, and it fits the narrow frame.
  await page.focus("#motion summary");
  await page.keyboard.press("Enter");
  now = await read();
  assert.equal(now.motion.open, true);
  assert.equal(now.wide, false);
  // The source is read and copied as before.
  await page.click("#see");
  await page.click("#copy");
  assert.equal(await page.evaluate(() => window.copied), source);
  await page.click("#see");
  assert.equal(await page.$("#source"), null);

  // The next model has none: nothing of the last is left.
  await show({ title: "Still", script: "cube" });
  await shown("Still");
  now = await read();
  assert.equal(now.motion, null);
  assert.equal(now.hidden, true);

  // Formulas alone: the closed list is all the notice has.
  await show({ title: "Moves", script: OFF });
  await shown("Moves");
  now = await read();
  assert.equal(now.hidden, false);
  assert.equal(now.words, "");
  assert.equal(now.motion?.open, false);

  // A model that cannot be drawn: its mistake, and no list of the last.
  await show({ title: "Broken", script: "cube {" });
  await page.waitForSelector("#notice.bad");
  now = await read();
  assert.equal(now.motion, null);
  assert.match(now.words, /could not be drawn/);
  console.log("motion warnings: ok");
} finally {
  await browser.close();
}
