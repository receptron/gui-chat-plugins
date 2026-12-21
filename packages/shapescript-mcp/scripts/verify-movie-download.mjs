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
      const realFetch=window.fetch;
      window.fetch=async (url,options)=>{
        if(!String(url).startsWith("https://share.mulmocast.com/api/movies/upload/"+"a".repeat(32)+"?ext="))return realFetch(url,options);
        window.uploads++;
        window.movieFile=options.body;
        return new Response("b".repeat(32));
      };
      window.blobClicks=0;
      document.addEventListener("click", e=>{if(e.target.download)window.blobClicks++});
      window.openai={
        toolResponseMetadata:{shape:{title:"Golf",script:"animate {\\n key 0 position 0 0 0\\n key 1 position 1 0 0\\n sphere\\n}" }},
        async callTool(name){
          if(name!=="prepare_movie_download")throw Error("wrong tool");
          if(!window.retry){window.retry=true;throw Error("unavailable")}
          return {structuredContent:{ticket:"a".repeat(32)}}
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
  assert.equal(await frame.evaluate(() => window.blobClicks), 1);
  assert.equal(await frame.$("#movie-confirm"), null);
  await frame.click("#get");
  assert.equal(
    await frame.$eval("#menu button", (e) => e.textContent),
    "Download Movie",
  );
  await frame.click("#menu button");
  assert.equal(await frame.evaluate(() => window.uploads), 0);
  assert.equal(await frame.evaluate(() => window.blobClicks), 2);
  await frame.click("#upload-movie");
  await frame.waitForSelector("#upload-movie:not([disabled])");
  assert.match(
    await frame.$eval("#movie-file [role=status]", (e) => e.textContent),
    /Sign in/,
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
    "https://share.mulmocast.com/api/movies/" + "b".repeat(32),
  );
  assert.equal(await frame.evaluate(() => window.uploads), 1);
  assert.equal(
    await frame.$eval("#movie-link", (e) => e.value),
    "https://share.mulmocast.com/api/movies/" + "b".repeat(32),
  );
  await frame.evaluate(() => {
    window.openai.openExternal = () => {
      throw Error("blocked");
    };
  });
  await frame.click("#open-movie");
  assert.match(
    await frame.$eval("#movie-file [role=status]", (e) => e.innerText),
    /copy the private link/,
  );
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
  await local.waitForSelector("a#download-movie", { timeout: 15000 });
  const expected = await local.$eval("#download-movie", async (a) => ({
    name: a.download,
    bytes: Array.from(
      new Uint8Array(await (await fetch(a.href)).arrayBuffer()),
    ),
  }));
  await local.click("#download-movie");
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
  // Confirm the MCP path transfers the complete recording with a single click.
  await page.evaluate(() => {
    const frame = document.querySelector("iframe");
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
  await local.click("#download-movie");
  await local.waitForFunction(
    () =>
      document.getElementById("movie-file").innerText.includes("unconfirmed"),
    { timeout: 5000 },
  );
  await local.click("#download-movie");
  await page.waitForFunction(() => window.downloads.length === 2, {
    timeout: 5000,
  });
  const saved = await page.evaluate(() => window.downloads[1]);
  const recorded = await local.$eval("#direct-movie", async (a) =>
    Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer())),
  );
  assert.deepEqual(Buffer.from(saved.blob, "base64"), Buffer.from(recorded));
  console.log("MCP denial, retry and recorded bytes OK");
  console.log("Direct download on disk matches the recorded movie");
  console.log(
    "Movie recording, explicit upload, byte equality, link retry and dismissal OK",
  );
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
