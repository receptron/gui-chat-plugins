import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  const script = `background #102538
camera {
 position 0 0 7
 target 0 0 0
 fov 0.19
}
text {
 font "Noto Sans JP"
 weight 700
 depth 0.12
 bevel 0.003
 position -4 0.15 0
 color #FFE8C0
 "メリークリスマス"
}
overlay {
 text "Happy Holidays!"
 font "Great Vibes"
 size 152
 color #FFD700
 y 0.68
 align center
 start 0
 fadeIn 1
 end 10
}`;
  await page.setViewport({ width: 900, height: 560 });
  await page.evaluateOnNewDocument((script) => {
    window.openai = {
      toolResponseMetadata: { shape: { script, time: 2, title: "Holiday" } },
    };
  }, script);
  const requests = [];
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (r.isNavigationRequest())
      return r.respond({
        contentType: "text/html",
        body: readFileSync("dist/view.html"),
      });
    if (/^\/fonts\/v1\/[a-z0-9-]+\.bin$/.test(path)) {
      requests.push(path);
      return r.respond({
        headers: { "Access-Control-Allow-Origin": "*" },
        body: readFileSync("../share-site/worker/public" + path),
      });
    }
    return r.abort();
  });
  await page.goto("http://localhost:18444/");
  await page
    .waitForSelector("body[data-shown]", { timeout: 8000 })
    .catch(() => {});
  console.log(
    requests,
    errors,
    await page.evaluate(() => document.body.innerText.slice(0, 450)),
  );
  await page.screenshot({ path: join(tmpdir(), "shapescript-fonts.png") });
  assert.ok(
    requests.length && !errors.length && (await page.$("body[data-shown]")),
  );
} finally {
  await browser.close();
}
