// Run after building the View. All requests stay in the browser test.
import puppeteer from "puppeteer";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const view = readFileSync(
  new URL("../dist/view.html", import.meta.url),
  "utf8",
);
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  for (const [season, hit] of [
    ["summer", false],
    ["summer", true],
    ["winter", false],
  ]) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setRequestInterception(true);
    page.on("request", (r) =>
      r.isNavigationRequest()
        ? r.respond({ contentType: "text/html", body: view })
        : r.abort(),
    );
    const shape = {
      title: "Oak",
      source: 'import "demo/oak@1.0" as Oak\nOak',
      script: `define Oak {
 impostor {
  pixels 1000000
  resolution 48
  views 3
  tree {
   type oak
   seed 7
   season ${season}
  }
 }
}
Oak`,
    };
    await page.evaluateOnNewDocument((shape) => {
      window.openai = { toolResponseMetadata: { shape } };
      const get = IDBObjectStore.prototype.get,
        put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.get = function (...args) {
        const req = get.apply(this, args);
        if (this.name === "atlases")
          req.addEventListener("success", () => {
            window.cacheHit = !!req.result;
          });
        return req;
      };
      IDBObjectStore.prototype.put = function (...args) {
        const req = put.apply(this, args);
        if (this.name === "atlases")
          req.transaction.addEventListener("complete", () => {
            window.saved = true;
          });
        return req;
      };
    }, shape);
    await page.goto("http://localhost:18444/");
    await page.waitForFunction(() => window.saved || window.cacheHit, {
      timeout: 10000,
    });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(
      await page.evaluate(() => [window.cacheHit, !!window.saved]),
      [hit, !hit],
    );
    console.log({ season, hit });
    await page.close();
  }
} finally {
  await browser.close();
}
