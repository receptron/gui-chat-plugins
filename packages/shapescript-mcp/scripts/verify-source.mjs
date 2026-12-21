// Run after yarn build. Exercise the embedded and standalone View locally.
import puppeteer from "puppeteer";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const view = readFileSync(
  new URL("../dist/view.html", import.meta.url),
  "utf8",
);
const pixels = Buffer.alloc(800 * 400 * 4);
pixels.set([255, 0, 0, 255]);
pixels.set([0, 0, 255, 128], pixels.length - 4);
const texture = { width: 800, height: 400, rgba: pixels.toString("base64") };
const asset = { "texture.png": texture };
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const shared of [false, true]) {
    for (const mapped of [true, false]) {
      const page = await browser.newPage();
      await page.setViewport({ width: shared ? 1100 : 360, height: 550 });
      const shape = {
        title: "Test",
        script: mapped ? 'sphere { texture "texture.png" }' : "sphere",
        source: 'import "alice/ball@1.0" as Ball\nBall',
        ...(mapped ? (shared ? { asset } : { textures: asset }) : {}),
      };
      await page.evaluateOnNewDocument(
        (shape, shared) => {
          Object.defineProperty(navigator, "clipboard", {
            value: { writeText: async (value) => (window.copied = value) },
          });
          if (!shared) window.openai = { toolResponseMetadata: { shape } };
        },
        shape,
        shared,
      );
      const data = {
        ...shape,
        id: "abcdefghij",
        author: { handle: "alice", name: "Alice" },
        license: { name: "CC BY 4.0", url: "https://example.org" },
      };
      const html = shared
        ? view.replace(
            "<head>",
            () =>
              `<head><script type="application/json" id="shared">${JSON.stringify(data)}</script>`,
          )
        : view;
      await page.setRequestInterception(true);
      page.on("request", (r) =>
        r.isNavigationRequest()
          ? r.respond({ contentType: "text/html", body: html })
          : r.abort(),
      );
      await page.goto("http://localhost:18444/");
      await page.waitForSelector("#see", { timeout: 5000 });
      await page.click("#see");
      assert.equal(!!(await page.$("#texture")), mapped);
      if (mapped) {
        await page.click("#texture");
        assert.equal(
          await page.$eval("#source span", (e) => e.textContent),
          "texture.png · 800 × 400",
        );
        const canvas = "#source canvas";
        assert.deepEqual(
          await page.$eval(canvas, (c) => {
            const ctx = c.getContext("2d");
            return [
              ...ctx.getImageData(0, 0, 1, 1).data,
              ...ctx.getImageData(799, 399, 1, 1).data,
            ];
          }),
          [255, 0, 0, 255, 0, 0, 255, 128],
        );
        const fit = await page.$eval(canvas, (c) => [
          c.clientWidth,
          c.clientHeight,
        ]);
        assert.ok(
          fit[0] > 0 &&
            fit[0] <= (shared ? 800 : 360) &&
            Math.abs(fit[0] - 2 * fit[1]) <= 1,
        );
        await page.click("#source button:last-child");
        assert.deepEqual(
          await page.$eval(canvas, (c) => [c.clientWidth, c.clientHeight]),
          [800, 400],
        );
        await page.click("#texture");
      }
      await page.click("#copy");
      assert.equal(await page.evaluate(() => window.copied), shape.source);
      await page.click("#see");
      assert.equal(await page.$("#source"), null);
      await page.close();
      console.log({ shared, mapped });
    }
  }
} finally {
  await browser.close();
}
