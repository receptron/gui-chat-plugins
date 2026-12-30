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
    "fog-mirror",
    "cloud-mirror",
    "gravel",
    "probes",
    "ao",
    "mist",
    "gust",
    "deform",
    "canopy",
    "impostor",
    "titles",
    "anisotropy",
    "snow",
    "fairway",
    "gym-mirror",
    "stamp-water",
    "river-shadow",
    "puddles",
    "wave-styles",
    "density",
    "volume-lights",
    "cloud-shadow",
    "cloud-overlap",
    "clouds-water",
    "puffs",
    "toon",
    "relief",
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
    // Compare the central river bed and an oblique ray that reaches fog
    // only via reflection. Neither measurement includes the View controls.
    const probeGreen = async (background = false) => {
      const data = await (
        await page.$("#stage")
      ).screenshot({ encoding: "base64" });
      return page.evaluate(
        async ({ data, y, background }) => {
          const blob = new Blob(
            [Uint8Array.from(atob(data), (c) => c.charCodeAt(0))],
            { type: "image/png" },
          );
          const img = await createImageBitmap(blob);
          const ctx = new OffscreenCanvas(1, 1).getContext("2d");
          ctx.drawImage(
            img,
            img.width * (background ? 0.08 : 0.5) - 16,
            img.height * y - 16,
            32,
            32,
            0,
            0,
            1,
            1,
          );
          return ctx.getImageData(0, 0, 1, 1).data[background ? 2 : 1];
        },
        { data, background, y: name === "fog-mirror" ? 0.29 : 0.5 },
      );
    };
    if (name === "titles")
      assert.ok((await probeGreen()) > 220, "WebGL overlay");
    const bed = name === "river-shadow" ? await probeGreen() : null;
    if (name === "fog-mirror")
      assert.ok(
        (await probeGreen()) > 150,
        "WebGL lost fog at grazing incidence",
      );
    await page.click("#backend");
    await page.waitForFunction(
      () =>
        !document.querySelector("#backend").disabled ||
        document.querySelector("#backend").textContent.includes("API missing"),
    );
    if (name === "blocked" || name === "unavailable") {
      assert.match(
        await page.$eval("#backend", (b) => b.textContent),
        /^WebGL ·/,
      );
    } else {
      if (
        ["stamp-water", "puddles", "wave-styles", "volume-lights"].includes(
          name,
        )
      )
        assert.doesNotMatch(
          await page.$eval("#backend", (b) => b.title),
          /caustics|wet masks|realistic wave shading|omits local lights/,
        );
      if (["canopy", "deform", "mist", "titles", "relief"].includes(name))
        assert.equal(await page.$eval("#backend", (b) => b.title), "");
      if (name === "clouds-water") {
        assert.doesNotMatch(
          await page.$eval("#backend", (b) => b.title),
          /centre-depth order|project cloud shadows/,
        );
      }
      await page.waitForSelector("#stage canvas + canvas", { timeout: 10000 });
      if (
        [
          "cloud-mirror",
          "cloud-shadow",
          "cloud-overlap",
          "volume-lights",
          "wave-styles",
        ].includes(name)
      ) {
        // Measure the white reflection against blue water. A stale inverse
        // projection stretches it across most of the frame (formerly ~70%).
        const shot = await (
          await page.$("#stage")
        ).screenshot({ encoding: "base64" });
        const result = await page.evaluate(
          async ({ data, name }) => {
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
            const at = (x, y) =>
              4 * (Math.floor(h * y) * w + Math.floor(w * x));
            const center = at(0.5, 0.5);
            if (name === "volume-lights" || name === "wave-styles") {
              // Red and blue fog lights, or a red lava and blue ice sheet.
              let red = 0,
                blue = 0;
              for (let y = 0; y < h * 0.85; y++)
                for (let x = 0; x < w; x++) {
                  const i = 4 * (y * w + x);
                  if (pixels[i] - pixels[i + 2] > 25) red++;
                  if (pixels[i + 2] - pixels[i] > 25) blue++;
                }
              return [red / (w * h), blue / (w * h)];
            }
            if (name === "cloud-shadow") {
              // The entire cloud is behind the camera. Only the projected
              // shadow can darken the middle of this uniform white slab.
              return pixels[at(0.1, 0.5)] - pixels[center];
            }
            if (name === "cloud-overlap") {
              // Coincident red and blue media contribute equally even when
              // opaque. Rendering them as two sorted planes loses one colour.
              return Array.from(pixels.slice(center, center + 3));
            }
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
          },
          { data: shot, name },
        );
        if (name === "volume-lights" || name === "wave-styles") {
          assert.ok(
            Math.min(...result) > 0.001,
            name + " red/blue fractions: " + result,
          );
        } else if (name === "cloud-shadow")
          assert.ok(result > 3, "Shadow contrast: " + result);
        else if (name === "cloud-overlap") {
          const [r, g, b] = result;
          assert.ok(
            Math.min(r, b) > g + 30 && Math.abs(r - b) < 40,
            "Overlapping media: " + result,
          );
        } else
          assert.ok(
            result > 0.23 && result < 0.5,
            "Reflected cloud width: " + result,
          );
      }
      if (name === "fog-mirror")
        assert.ok(
          (await probeGreen()) > 150,
          "WebGPU lost fog at grazing incidence",
        );
      if (name === "titles") {
        assert.ok((await probeGreen()) > 220, "WebGPU overlay");
        assert.ok(
          (await probeGreen(true)) > 115,
          "WebGPU lost the scene behind titles",
        );
      }
      if (bed !== null) {
        const gpu = await probeGreen();
        assert.ok(
          bed > 5 && bed < 170 && Math.abs(bed - gpu) < 12,
          "River bed shadow: " + bed + " vs " + gpu,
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
