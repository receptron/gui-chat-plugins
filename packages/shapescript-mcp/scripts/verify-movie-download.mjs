// Run after yarn build. Use a real recorder, a sandbox with downloads blocked
// and another allowing downloads. No recording leaves the browser.
import puppeteer from "puppeteer";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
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
  await page.setRequestInterception(true);
  page.on("request", (r) => r.abort());
  const session = await browser.target().createCDPSession();
  await session.send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: dir,
  });
  const script =
    "animate {\n key 0 position 0 0 0\n key 1 position 1 0 0\n sphere\n}";
  const mount = async (allowed) => {
    await page.evaluate(
      ({ view, script, allowed }) => {
        const frame = document.createElement("iframe");
        frame.sandbox =
          "allow-scripts allow-same-origin" +
          (allowed ? " allow-downloads" : "");
        frame.style = "width:720px;height:500px";
        frame.srcdoc = view.replace(
          "<head>",
          () =>
            "<head><script>window.openai=" +
            JSON.stringify({
              toolResponseMetadata: { shape: { title: "Local", script } },
            }) +
            `;
      window.clicks=[];
      document.addEventListener("click",e=>{
        if(e.target.download)window.clicks.push([e.isTrusted,navigator.userActivation.isActive]);
      },true);
      // Simulate a shell that intercepts ordinary link clicks.
      document.addEventListener("click",e=>{if(e.target.href)e.preventDefault()});
      </script>`,
        );
        document.body.replaceChildren(frame);
      },
      { view, script, allowed },
    );
    const frame = page.frames()[1];
    await frame.waitForSelector("#movie");
    await frame.click("#movie");
    await frame.waitForSelector("a#download-movie", { timeout: 15000 });
    assert.equal(await frame.$("#upload-movie"), null);
    return frame;
  };
  const readMovie = async (frame) =>
    frame.$eval("#download-movie", async (a) => ({
      name: a.download,
      bytes: Array.from(
        new Uint8Array(await (await fetch(a.href)).arrayBuffer()),
      ),
    }));
  const blocked = await mount(false);
  await blocked.click("#download-movie");
  await blocked.waitForSelector("#local-movie:not([hidden])");
  const url = await blocked.$eval("#local-movie", (e) => e.value);
  assert.ok(url.startsWith("blob:"));
  const tab = await browser.newPage();
  await tab.goto(url, { waitUntil: "domcontentloaded" });
  await tab.waitForSelector("video", { timeout: 5000 });
  await tab.close();
  await blocked.click("#discard-movie");
  assert.equal(await blocked.$("#movie-file"), null);
  const local = await mount(true);
  const expected = await readMovie(local);
  const path = join(dir, expected.name);
  for (const selector of ["#download-movie", "#menu-movie"]) {
    if (selector === "#menu-movie") await local.click("#get");
    await local.click(selector);
    for (let i = 0; i < 50; i++) {
      try {
        if (readFileSync(path).length === expected.bytes.length) break;
      } catch {}
      await pause(100);
    }
    assert.deepEqual(readFileSync(path), Buffer.from(expected.bytes));
    rmSync(path);
  }
  assert.deepEqual(await local.evaluate(() => window.clicks), [
    [true, true],
    [true, true],
  ]);
  // Confirm the MCP path transfers the complete recording with a single click.
  await page.evaluate(() => {
    const frame = document.querySelector("iframe");
    frame.sandbox = "allow-scripts allow-same-origin";
    window.downloads = [];
    window.addEventListener("message", ({ data: m, source }) => {
      if (source !== frame.contentWindow || m?.jsonrpc !== "2.0") return;
      const reply = (result) =>
        source.postMessage({ jsonrpc: "2.0", id: m.id, result }, "*");
      if (m.method === "ui/initialize")
        reply({
          protocolVersion: m.params.protocolVersion,
          hostInfo: { name: "test", version: "1" },
          hostContext: { theme: "light", displayMode: "inline" },
          hostCapabilities: { downloadFile: {} },
        });
      if (m.method === "ui/download-file") {
        window.downloads.push(m.params.contents[0].resource);
        reply({ isError: window.downloads.length === 1 });
      }
    });
    frame.srcdoc = frame.srcdoc + " ";
  });
  await local.waitForSelector("#movie", { timeout: 7000 });
  await local.click("#movie");
  await local.waitForSelector("button#download-movie", { timeout: 15000 });
  assert.equal(await local.$("#host-movie, #local-movie, #upload-movie"), null);
  assert.equal(await page.evaluate(() => window.downloads.length), 0);
  await local.click("#download-movie");
  await local.waitForFunction(
    () => document.getElementById("movie-file").innerText.includes("retry"),
    { timeout: 5000 },
  );
  await local.click("#get");
  await local.click("button#menu-movie");
  await local.waitForFunction(
    () =>
      document
        .getElementById("movie-file")
        .innerText.includes("Download requested."),
    { timeout: 5000 },
  );
  const downloads = await page.evaluate(() => window.downloads);
  assert.equal(downloads.length, 2);
  assert.deepEqual(downloads[0], downloads[1]);
  assert.match(downloads[1].uri, /^file:\/\/\/local\.(mp4|webm)$/);
  assert.ok(Buffer.from(downloads[1].blob, "base64").length > 100);
  assert.equal(await local.$("#local-movie"), null);
  await local.click("#discard-movie");
  await local.click("#get");
  assert.equal(await local.$("#menu-movie"), null);
  console.log(
    "Host download via primary button, denial and identical menu retry OK",
  );
  console.log("Direct download on disk matches the recorded movie");
  console.log(
    "Trusted clicks, user activation, menu download and local video tab OK",
  );
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
