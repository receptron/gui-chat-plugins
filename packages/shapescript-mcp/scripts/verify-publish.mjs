// Run after yarn build. A local MCP Apps host with no external writes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import puppeteer from "puppeteer";
import { encodePng } from "../dist/index.js";

const view = readFileSync(
  new URL("../dist/view.html", import.meta.url),
  "utf8",
);
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 400, height: 500 });
  const png = await encodePng(new Uint8Array(24).fill(120), 4, 2);
  const data = Buffer.from(png).toString("base64");
  const pixels = Buffer.from(
    Array.from({ length: 8 }, () => [120, 120, 120, 255]).flat(),
  );
  const input = { width: 4, height: 2, checksum: crc32(pixels) };
  const draft = "Abcd1234efgh";
  const textureId = "a".repeat(32);
  const url = "https://share.example/artist/1234567890";
  const image =
    "https://share.example/api/textures/" +
    textureId +
    "?token=" +
    "b".repeat(32);
  await page.setRequestInterception(true);
  page.on("request", (request) =>
    request.url() === image
      ? request.respond({
          contentType: "image/png",
          body: Buffer.from(data, "base64"),
          headers: { "Access-Control-Allow-Origin": "*" },
        })
      : request.abort(),
  );
  await page.evaluate(
    ({ view, input, draft, textureId, image, url }) => {
      const frame = document.createElement("iframe");
      frame.style = "border:none;width:100%;height:480px";
      document.body.style.margin = "0";
      window.calls = [];
      window.addEventListener("message", ({ data: m, source }) => {
        if (source !== frame.contentWindow || m?.jsonrpc !== "2.0") return;
        const send = (body) =>
          source.postMessage({ jsonrpc: "2.0", ...body }, "*");
        if (m.method === "ui/initialize")
          send({
            id: m.id,
            result: {
              protocolVersion: m.params.protocolVersion,
              hostInfo: { name: "test", version: "1" },
              hostCapabilities: { serverTools: {} },
              hostContext: {
                theme: "light",
                locale: "en",
                displayMode: "inline",
              },
            },
          });
        if (m.method === "ui/notifications/initialized") {
          window.initializedBeforeBuild =
            !frame.contentDocument.body.dataset.shown;
          window.plain = () =>
            send({
              method: "ui/notifications/tool-result",
              params: {
                content: [],
                _meta: {
                  shape: { title: "Cube", script: "cube", publish: {} },
                },
              },
            });
          window.present = () =>
            send({
              method: "ui/notifications/tool-result",
              params: {
                content: [],
                _meta: {
                  shape: {
                    title: "Vase",
                    script: 'sphere { texture "texture.png" }',
                    mapAsset: { ...input, url: image },
                    publish: { author: "artist", draft, textureId },
                  },
                },
              },
            });
          window.present();
        }
        if (m.method === "tools/call") {
          window.calls.push(m.params);
          const result =
            window.calls.length === 1
              ? {
                  isError: true,
                  content: [],
                  structuredContent: {
                    conflicts: [
                      {
                        title: "Vase",
                        updated: "2026-12-01",
                        id: "1234567890",
                      },
                    ],
                  },
                }
              : {
                  content: [],
                  structuredContent: { shared: true, url, title: "Vase" },
                };
          send({ id: m.id, result });
        }
      });
      // ChatGPT may preload the bridge. Even then, acknowledge the host
      // before building a potentially expensive model on the main thread.
      frame.srcdoc = view.replace(
        "<head>",
        '<head><script>window.openai={toolResponseMetadata:{shape:{title:"Preloaded",script:"cube"}}}</script>',
      );
      document.body.append(frame);
    },
    { view, input, draft, textureId, image, url },
  );
  const frame = page.frames()[1];
  const agree = "#publication input[type=checkbox]";
  const submit = "#publication .primary";
  await frame.waitForSelector("#publish", { timeout: 8000 });
  assert.equal(await page.evaluate(() => window.initializedBeforeBuild), true);
  await frame.click("#publish");
  assert.ok(await frame.$eval(submit, (b) => b.disabled));
  await frame.click(".publish-actions button");
  await frame.waitForSelector("#publication", { hidden: true });
  assert.equal(await page.evaluate(() => window.calls.length), 0);
  await frame.click("#publish");
  await frame.click(agree);
  await frame.click(submit);
  await frame.waitForSelector("#publication select:not([hidden])", {
    timeout: 4000,
  });
  await frame.select("#publication select", "1234567890");
  assert.ok(await frame.$eval(submit, (b) => b.disabled));
  await frame.click(agree);
  await frame.click(submit);
  await frame.waitForSelector("#publication input[readonly]", {
    timeout: 4000,
  });
  assert.equal(
    await frame.$eval("#publication input[readonly]", (el) => el.value),
    url,
  );
  const calls = await page.evaluate(() => window.calls);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].name, "share_shapescript");
  const expected = {
    title: "Vase",
    draft,
    texture_id: textureId,
    acceptLicense: true,
  };
  assert.deepEqual(calls[0].arguments, expected);
  assert.deepEqual(calls[1].arguments, { ...expected, update: "1234567890" });
  await frame.click(".publish-actions button:last-child");
  await page.evaluate(() => window.present());
  await frame.waitForSelector("#open");
  assert.equal(await frame.$("#publish"), null);
  await page.evaluate(() => {
    window.calls = [];
    window.plain();
  });
  await frame.waitForSelector("#publish", { timeout: 4000 });
  await frame.click("#publish");
  await frame.click(agree);
  await frame.click(submit);
  await frame.waitForSelector("#publication select:not([hidden])", {
    timeout: 4000,
  });
  await frame.select("#publication select", "new");
  await frame.click(agree);
  await frame.click(submit);
  await frame.waitForSelector("#publication input[readonly]", {
    timeout: 4000,
  });
  assert.deepEqual(await page.evaluate(() => window.calls[1].arguments), {
    title: "Cube",
    script: "cube",
    acceptLicense: true,
    fresh: true,
  });
  console.log(
    "Publish confirmation, cancellation, texture, conflict, update and public link OK",
  );
} finally {
  await browser.close();
}
