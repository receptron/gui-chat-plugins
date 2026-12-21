// Run after yarn build. All requests stay in the test browser.
import puppeteer from "puppeteer";
import assert from "node:assert/strict";
import {
  readFileSync,
  mkdtempSync,
  rmSync,
  readdirSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

const view = readFileSync(
  new URL("../dist/view.html", import.meta.url),
  "utf8",
);
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
const dir = mkdtempSync(join(tmpdir(), "shape-movie-"));
try {
  const page = await browser.newPage();
  const session = await browser.target().createCDPSession();
  await session.send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: dir,
  });
  const model = {
    title: "Local",
    script:
      "animate {\n key 0 position 0 0 0\n key 1 position 1 0 0\n sphere\n}",
  };
  const large = process.argv.includes("--large");
  if (large) {
    model.script = Array.from({ length: 100 }, (_, i) => {
      const angle = i * 0.047;
      return `animate {
 key 0 orientation ${angle} 0 0
 key 30 orientation ${angle + 2} 2 0
 cube {
  position ${(i % 10) - 4.5} ${Math.floor(i / 10) - 4.5} 0
  size 0.65
  color hsb(${i / 100} 0.85 1)
 }
}`;
    }).join("\n");
  }
  const draft = "Ab1234567890";
  const origin = "https://share.mulmocast.com";
  const tab = await browser.newPage();
  tab.on("pageerror", (e) => console.error(e.message));
  await tab.setRequestInterception(true);
  let signedIn = false;
  tab.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path === "/api/movie/" + draft && !signedIn)
      return r.respond({ status: 401 });
    if (path === "/api/movie/" + draft)
      return r.respond({
        contentType: "application/json",
        body: JSON.stringify(model),
      });
    if (path.startsWith("/movie/open"))
      return r.respond({
        contentType: "text/html",
        body: view.replace("<body>", "<body data-movie>"),
      });
    return r.abort();
  });
  await page.evaluate(() => {
    window.addEventListener("message", ({ data: m, source }) => {
      if (m?.jsonrpc !== "2.0") return;
      const reply = (result) =>
        source.postMessage({ jsonrpc: "2.0", id: m.id, result }, "*");
      if (m.method === "ui/initialize")
        reply({
          protocolVersion: m.params.protocolVersion,
          hostInfo: { name: "test", version: "1" },
          hostContext: { theme: "light", displayMode: "inline" },
          hostCapabilities: { downloadFile: {}, openLinks: {} },
        });
      if (m.method === "ui/open-link") {
        window.opened = m.params.url;
        reply({ isError: false });
      }
      if (m.method === "ui/download-file") window.downloaded = true;
    });
  });
  for (const extra of [
    { url: origin + "/test/aaaaaaaaaa" },
    { textures: { "texture.png": { width: 1, height: 1, rgba: "/wAA/w==" } } },
    { publish: { draft }, time: 0.5 },
    { publish: { draft } },
  ]) {
    await page.bringToFront();
    await page.evaluate(
      ({ view, shape }) => {
        window.opened = null;
        const frame = document.createElement("iframe");
        frame.sandbox = "allow-scripts allow-same-origin";
        frame.style = "width:720px;height:500px";
        frame.srcdoc = view.replace(
          "<head>",
          () =>
            "<head><script>window.openai=" +
            JSON.stringify({ toolResponseMetadata: { shape } }) +
            ";</script>",
        );
        document.body.replaceChildren(frame);
      },
      { view, shape: { ...model, ...extra } },
    );
    const frame = page.frames()[1];
    await frame.waitForSelector("#open");
    assert.equal(await frame.$("#movie,#movie-size,#download-movie"), null);
    await frame.click("#open");
    await page.waitForFunction(() => window.opened);
    const url = await page.evaluate(() => window.opened);
    if (extra.url) {
      assert.equal(url, extra.url);
      continue;
    }
    if (extra.time)
      assert.ok(url.startsWith(origin + "/movie/open/" + draft + "?data#"));
    else if (extra.publish) assert.equal(url, origin + "/movie/open/" + draft);
    else assert.ok(url.startsWith(origin + "/movie/open#"));
    await tab.bringToFront();
    await tab.goto(url);
    if (extra.time) {
      await tab.waitForSelector("#message a");
      const next = await tab.$eval("#message a", (a) =>
        new URL(a.href).searchParams.get("next"),
      );
      assert.equal(next, "/movie/open/" + draft + "?data");
      signedIn = true;
      await tab.goto(origin + next);
    }
    await tab.waitForSelector('body[data-shown="Local"] #movie');
    assert.equal(await tab.$("#open,#publish"), null);
    assert.equal(await tab.$eval("#movie-size", (e) => e.value), "720");
    if (extra.time) {
      assert.equal(await tab.evaluate(() => location.href), url);
      continue;
    }
    if (extra.textures) continue;
    await tab.click("#movie");
    for (let i = 0; i < (large ? 650 : 150); i++) {
      if (readdirSync(dir).some((name) => /\.(mp4|webm)$/.test(name))) break;
      await pause(100);
    }
    const file = readdirSync(dir).find((name) =>
      /^local\.(mp4|webm)$/.test(name),
    );
    assert.ok(file, await tab.$eval("#notice", (e) => e.textContent));
    const bytes = statSync(join(dir, file)).size;
    console.log(file, bytes);
    assert.ok(bytes > (large ? 8 * 1024 * 1024 : 100));
  }
  assert.equal(await page.evaluate(() => !!window.downloaded), false);
  console.log(
    "Shared, anonymous and private links OK. Movie saved on disk outside the host.",
  );
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
