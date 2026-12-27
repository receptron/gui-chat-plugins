import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer";

const file = process.argv[2] ?? process.env.BARNACLE_PAGE;
assert(file, "Usage: node barnacle-page.test.mjs path/to/barnacles.html");
const browser = await puppeteer.launch({
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setOfflineMode(true);
  await page.setViewport({ width: 1080, height: 1000 });
  await page.goto(pathToFileURL(file).href);
  assert.deepEqual(errors, []);
  const canvas = await page.waitForSelector("main canvas", { visible: true });
  const capture = async () => Buffer.from(await canvas.screenshot());
  const baseline = await capture();
  for (const id of ["shells", "shadows", "wet"]) {
    const selector = "#" + id;
    assert(
      await page.$eval(
        selector,
        (input) => input.type === "checkbox" && input.checked,
      ),
      id + " should start enabled",
    );
    await page.click(selector);
    assert(!baseline.equals(await capture()), id + " had no visible effect");
    await page.click(selector);
    assert(
      baseline.equals(await capture()),
      id + " failed to restore the image",
    );
  }
  for (const id of ["angle", "sun"]) {
    const selector = "#" + id;
    const range = await page.$eval(selector, ({ type, min, max }) => ({
      type,
      min,
      max,
    }));
    assert.equal(range.type, "range");
    if (id === "angle") assert.deepEqual([range.min, range.max], ["0", "90"]);
    await page.focus(selector);
    await page.keyboard.press("Home");
    const start = await capture();
    await page.keyboard.press("End");
    assert(!start.equals(await capture()), id + " had no visible effect");
    await page.keyboard.press("Home");
  }
  assert.deepEqual(errors, []);
  console.log(
    "Offline rendering passed for shells, shadows, wet, angle and sun.",
  );
} finally {
  await browser.close();
}
