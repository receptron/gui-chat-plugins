// Run after yarn build. Use a real recorder, a sandbox with downloads blocked
// and a stand-in ChatGPT bridge. No recording leaves the browser.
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
  await page.evaluate((view) => {
    const frame = document.createElement("iframe");
    frame.sandbox = "allow-scripts allow-same-origin";
    frame.style = "width:720px;height:500px";
    frame.srcdoc = view.replace(
      "<head>",
      () => `<head><script>
      window.uploads=0;
      window.blobClicks=0;
      document.addEventListener("click", e=>{if(e.target.download)window.blobClicks++});
      window.openai={
        toolResponseMetadata:{shape:{title:"Golf",script:"animate {\\n key 0 position 0 0 0\\n key 1 position 1 0 0\\n sphere\\n}" }},
        async uploadFile(file){window.uploads++;window.movieFile=file;return {fileId:"movie-1"}},
        async getFileDownloadUrl({fileId}){
          if(!window.retry){window.retry=true;throw Error("expired")}
          return {downloadUrl:"https://files.example/"+fileId}
        },
        openExternal({href}){window.opened=href}
      }
    </script>`,
    );
    document.body.append(frame);
  }, view);
  const frame = page.frames()[1];
  await frame.waitForSelector("#movie", { timeout: 7000 });
  await frame.click("#movie");
  await frame.waitForSelector("#download-movie", { timeout: 15000 });
  await frame.click("#download-movie");
  await frame.waitForSelector("#movie-confirm[open]", {visible:true});
  assert.match(await frame.$eval("#movie-confirm", e=>e.innerText), /licenses|ライセンス/);
  await page.keyboard.press("Escape");
  await frame.waitForSelector("#movie-confirm:not([open])");
  await frame.click("#get");
  assert.equal(
    await frame.$eval("#menu button", (e) => e.textContent),
    "Download Movie",
  );
  await frame.click("#menu button");
  await frame.waitForSelector("#movie-confirm[open]", {visible:true});
  assert.equal(await frame.evaluate(() => window.uploads), 0);
  assert.equal(await frame.evaluate(() => window.blobClicks), 0);
  await frame.click("#upload-movie");
  await frame.waitForSelector("#upload-movie:not([disabled])");
  assert.match(
    await frame.$eval("#movie-confirm [role=status]", (e) => e.textContent),
    /Refresh link/,
  );
  await frame.click("#upload-movie");
  await frame.waitForSelector("#open-movie:not([hidden])");
  assert.equal(
    await frame.evaluate(async () => {
      const a = document.querySelector("#movie-file a");
      const bytes = new Uint8Array(await (await fetch(a.href)).arrayBuffer());
      const file = window.movieFile;
      const uploaded = new Uint8Array(await file.arrayBuffer());
      return (
        file.name === a.download &&
        file.type.startsWith("video/") &&
        bytes.length > 100 &&
        bytes.length === uploaded.length &&
        bytes.every((v, i) => v === uploaded[i])
      );
    }),
    true,
  );
  await frame.click("#open-movie");
  assert.equal(
    await frame.evaluate(() => window.opened),
    "https://files.example/movie-1",
  );
  assert.equal(await frame.evaluate(() => window.uploads), 1);
  await frame.click("#close-movie");
  await frame.click("#discard-movie");
  assert.equal(await frame.$("#movie-file"), null);
  // A separate iframe permits a real browser download without a file bridge.
  const session = await browser.target().createCDPSession();
  await session.send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: dir,
  });
  await page.evaluate((view) => {
    const other = document.createElement("iframe");
    other.sandbox = "allow-scripts allow-same-origin allow-downloads";
    other.style = "width:720px;height:500px";
    other.srcdoc = view.replace(
      "<head>",
      () =>
        "<head><script>window.openai=" +
        JSON.stringify({
          toolResponseMetadata: {
            shape: {
              title: "Local",
              script:
                "animate {\n key 0 position 0 0 0\n key 1 position 1 0 0\n sphere\n}",
            },
          },
        }) +
        "</script>",
    );
    document.body.replaceChildren(other);
  }, view);
  const local = page.frames()[1];
  await local.waitForSelector("#movie");
  await local.click("#movie");
  await local.waitForSelector("button#download-movie", { timeout: 15000 });
  await local.click("#download-movie");
  await local.waitForSelector("#movie-confirm[open]", {visible:true});
  const expected = await local.$eval("#direct-movie", async (a) => ({
    name: a.download,
    bytes: Array.from(
      new Uint8Array(await (await fetch(a.href)).arrayBuffer()),
    ),
  }));
  await local.click("#direct-movie");
  const path = join(dir, expected.name);
  for (let i = 0; i < 50; i++) {
    try {
      readFileSync(path);
      break;
    } catch {
      await pause(100);
    }
  }
  assert.ok(readFileSync(path).equals(Buffer.from(expected.bytes)));
  console.log("Direct download on disk matches the recorded movie");
  console.log(
    "Movie recording, explicit upload, byte equality, link retry and dismissal OK",
  );
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
