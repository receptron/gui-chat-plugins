import { build } from "esbuild";
import puppeteer from "puppeteer";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
if (process.argv.length !== 3) throw Error("Usage: node run.mjs NEW_DIRECTORY");
const dir = resolve(process.argv[2]);
const { outputFiles } = await build({
  entryPoints: [join(import.meta.dirname, "lab.mjs")],
  bundle: true,
  write: false,
  minify: true,
  platform: "browser",
});
const html = (
  await readFile(join(import.meta.dirname, "index.html"), "utf8")
).replace(
  "<!--bundle-->",
  () =>
    "<script>" +
    outputFiles[0].text.replace(/<\/script/gi, "<\\/script") +
    "</script>",
);
await mkdir(dir);
const file = join(dir, "index.html");
await writeFile(file, html);
const browser = await puppeteer.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await page.goto(pathToFileURL(file).href + "#test");
  await page.waitForFunction(() => window.measure || window.failure);
  const reports = [],
    images = [];
  for (const [i, key] of [
    "wind",
    "ripple",
    "light",
    "stream",
    "falls",
  ].entries()) {
    const result = await page.evaluate(async (i) => {
      if (window.failure) throw Error(window.failure);
      const res = await window.measure(i);
      if (window.failure) throw Error(window.failure);
      return res;
    }, i);
    if (errors.length) throw Error(errors.join("\n"));
    console.log(key, result.report);
    reports.push({
      key,
      seed: ["wind", "ripple", "falls"].includes(key) ? 847 : null,
      ...result.report,
    });
    images.push(result.images);
    for (const [mode, url] of result.images.entries())
      await writeFile(
        join(dir, key + "-" + mode + ".png"),
        Buffer.from(url.split(",")[1], "base64"),
      );
  }
  await writeFile(
    join(dir, "metrics.json"),
    JSON.stringify(reports, null, 2) + "\n",
  );
  await writeFile(
    file,
    html.replace(
      /application\/json">\s*\{\}\s*<\/script>/,
      () =>
        'application/json">' +
        JSON.stringify({ images, reports }).replaceAll("<", "\\u003c") +
        "</script>",
    ),
  );

  // Exercise both the interactive controls and the offline, no-adapter path.
  await page.goto("about:blank");
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(
    () => Number.parseFloat(document.querySelector("output").value) > 0,
  );
  await page.click("#play");
  for (let i = 1; i <= reports.length; i++) {
    await page.click("nav button:nth-child(" + i + ")");
    await page.waitForFunction(
      (n) => document.querySelector("canvas").dataset.ready === String(n),
      {},
      i - 1,
    );
    await page.click("#mode button:nth-child(3)");
    await page.click("#mode button:nth-child(2)");
    await page.waitForFunction(
      () => document.querySelector("output").value === "0.00 s",
    );
    if (await page.$eval("canvas", (c) => c.hidden))
      throw Error("Unexpected static fallback");
  }
  if (errors.length) throw Error(errors.join("\n"));
  const fallback = await browser.newPage();
  await fallback.evaluateOnNewDocument(() =>
    Object.defineProperty(navigator, "gpu", { value: undefined }),
  );
  await fallback.goto(pathToFileURL(file).href);
  const unique = await fallback.evaluate(async () => {
    const img = document.querySelector("img");
    const urls = new Set();
    for (const tab of document.querySelectorAll("nav button")) {
      tab.click();
      for (const mode of document.querySelectorAll("#mode button")) {
        mode.click();
        await img.decode();
        if (img.hidden || img.naturalWidth !== 960)
          throw Error("Missing fallback");
        urls.add(img.src);
      }
    }
    return urls.size;
  });
  if (unique !== reports.length * 3)
    throw Error("Expected distinct fallback images");
} finally {
  await browser.close();
}
