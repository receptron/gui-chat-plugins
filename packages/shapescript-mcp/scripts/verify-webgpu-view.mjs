// Run against an opt-in View build, passing the built module as argv[2].
// Without a local module the browser fetches the actual deployed asset.
import puppeteer from "puppeteer";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const html = readFileSync(
  process.env.VIEW_HTML ?? "dist/view.html",
  "utf8",
).replace("<body>", "<body data-movie>");
// Use the actual production navigation and CSP for post-deploy checks.
const live = process.env.LIVE_VIEW === "1";
const browser = await puppeteer.launch({
  headless: true,
  args: ["--enable-unsafe-webgpu", "--enable-unsafe-swiftshader"],
});
try {
  for (const name of [
    "cloud-mirror",
    "clouds-water",
    "surface",
    "focus",
    "grain",
    "coast33",
    "cloud",
    "blocked",
    "unavailable",
  ]) {
    const page = await browser.newPage();
    const errors = [];
    page.on("console", (msg) => {
      if (/GPUValidationError|GPUShaderModule.*error/i.test(msg.text()))
        errors.push(msg.text());
      if (
        msg
          .text()
          .includes(
            "copyFramebufferToTexture: Source and destination formats do not match",
          )
      )
        errors.push(msg.text());
    });
    page.on("pageerror", (e) => errors.push(String(e)));
    if (name === "unavailable")
      await page.evaluateOnNewDocument(() => {
        delete Navigator.prototype.gpu;
      });
    await page.setRequestInterception(true);
    let loads = 0;
    page.on("request", (r) => {
      if (!live && r.isNavigationRequest())
        return r.respond({ contentType: "text/html", body: html });
      if (r.url().endsWith(".mjs")) {
        loads++;
        if (name === "blocked") return r.abort();
        if (!live && process.argv[2])
          return r.respond({
            contentType: "text/javascript",
            headers: { "Access-Control-Allow-Origin": "*" },
            body: readFileSync(process.argv[2]),
          });
      }
      return r.continue();
    });
    const fixture = ["blocked", "unavailable"].includes(name)
      ? "surface"
      : name;
    const script = readFileSync(
      "../shapescript/scripts/experimental/fixtures/" + fixture + ".shape",
      "utf8",
    );
    await page.goto(
      (live
        ? "https://share.mulmocast.com/movie/open#"
        : "https://localhost/movie/open#") +
        gzipSync(JSON.stringify({ title: name, script })).toString("base64url"),
    );
    await page.waitForSelector("#backend");
    assert.equal(loads, 0);
    if (name === "cloud-mirror") {
      await page.setViewport({ width: 640, height: 420 });
      await page.evaluate(() => {
        document.querySelector("#playback[data-playing=true] button")?.click();
        const t = document.querySelector("#playback input[type=range]");
        t.value = 1;
        t.dispatchEvent(new Event("input"));
      });
    }
    await page.click("#backend");
    await page.waitForFunction(
      () =>
        !document.querySelector("#backend").disabled ||
        document.querySelector("#backend").textContent.includes("unavailable"),
    );
    if (name === "blocked" || name === "unavailable") {
      assert.match(
        await page.$eval("#backend", (b) => b.textContent),
        /^WebGL ·/,
      );
    } else {
      if (name === "clouds-water") {
        await page.waitForFunction(
          () =>
            document.querySelector("#backend").textContent.includes("β ⚠") ||
            document
              .querySelector("#backend")
              .textContent.startsWith("WebGL ·"),
        );
        assert.match(
          await page.$eval("#backend", (b) => b.textContent),
          /^WebGPU β ⚠/,
        );
        assert.match(
          await page.$eval("#backend", (b) => b.title),
          /centre-depth order/,
        );
      }
      await page.waitForSelector("#stage canvas + canvas", { timeout: 10000 });
      if (name === "cloud-mirror") {
        // Measure the white reflection against blue water. A stale inverse
        // projection stretches it across most of the frame (formerly ~70%).
        const shot = await (
          await page.$("#stage")
        ).screenshot({ encoding: "base64" });
        const width = await page.evaluate(async (data) => {
          const blob = new Blob(
            [Uint8Array.from(atob(data), (c) => c.charCodeAt(0))],
            { type: "image/png" },
          );
          const img = await createImageBitmap(blob);
          const ctx = new OffscreenCanvas(img.width, img.height).getContext(
            "2d",
          );
          ctx.drawImage(img, 0, 0);
          const w = img.width,
            h = img.height;
          const pixels = ctx.getImageData(0, 0, w, h).data;
          let left = w,
            right = 0;
          for (let y = Math.ceil(h * 0.75); y < h * 0.89; y++)
            for (let x = 0; x < w * 0.75; x++) {
              const i = (y * w + x) * 4;
              if (pixels[i] > 145 && pixels[i + 2] - pixels[i] < 65) {
                left = Math.min(left, x);
                right = Math.max(right, x);
              }
            }
          return (right - left) / w;
        }, shot);
        assert.ok(
          width > 0.23 && width < 0.5,
          "Reflected cloud width: " + width,
        );
      }
      await page.setViewport({ width: 640, height: 430 });
      await page.waitForFunction(
        () => document.querySelector("#stage canvas + canvas")?.width === 640,
      );
      await page.mouse.move(175, 180);
      await page.mouse.down();
      await page.mouse.move(240, 215, { steps: 4 });
      await page.mouse.up();
      await page.click("#backend");
    }
    assert.equal(await page.$$eval("#stage canvas", (cs) => cs.length), 1);
    assert.equal(
      await page.$eval("#stage canvas", (c) => getComputedStyle(c).opacity),
      "1",
    );
    assert.deepEqual(errors, []);
    console.log(name, "passed");
    await page.close();
  }
} finally {
  await browser.close();
}
