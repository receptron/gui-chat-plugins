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
          window.parts = (title, shaderParts) =>
            send({
              method: "ui/notifications/tool-result",
              params: {
                content: [],
                _meta: {
                  shape: {
                    title,
                    script: "cube",
                    publish: {
                      parts: ["Lamp", "Frost", "Borealis"].slice(
                        0,
                        shaderParts ? 3 : 1,
                      ),
                      ...(shaderParts ? { shaderParts } : {}),
                    },
                  },
                },
              },
            });
          window.present();
        }
        if (m.method === "tools/call") {
          window.calls.push(m.params);
          // (A host whose user is not connected: what the server answers.)
          if (window.signedOut)
            return send({
              id: m.id,
              result: {
                isError: true,
                content: [{ type: "text", text: "Sign in." }],
                _meta: { "mcp/www_authenticate": ['Bearer error="x"'] },
              },
            });
          const result =
            m.params.arguments.part || window.calls.length !== 1
              ? {
                  content: [],
                  structuredContent: { shared: true, url, title: "Vase" },
                }
              : {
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
  // Definitions: a shader is told from a model, and what is sent keeps its
  // shape ({name, category, tags}) whichever is chosen.
  const reuse = "#publication > label:has(+ fieldset) input";
  const part = "#publication fieldset select";
  const reuseLabel = () =>
    frame.$eval(reuse, (el) => el.parentElement.textContent);
  const kit = async (title, shaderParts) => {
    await page.evaluate(
      (title, names) => {
        window.calls = [];
        window.parts(title, names);
      },
      title,
      shaderParts,
    );
    await frame.waitForFunction(
      (title) => {
        const shown = document.querySelector("#publication input")?.value;
        if (shown === title) return true;
        if (shown === undefined) document.getElementById("publish")?.click();
        else document.querySelector(".publish-actions button").click();
        return false;
      },
      { timeout: 8000, polling: 100 },
      title,
    );
    return frame.$$eval(part + " option", (all) =>
      all.map((o) => [o.value, o.text]),
    );
  };
  await frame.click(".publish-actions button:last-child");
  assert.deepEqual(await kit("Kit"), [["Lamp", "Lamp"]]);
  assert.equal(await reuseLabel(), " Publish as a reusable part");
  assert.deepEqual(await kit("Frosted", ["Frost", "Borealis"]), [
    ["Lamp", "Lamp · model"],
    ["Frost", "Frost · shader"],
    ["Borealis", "Borealis · shader"],
  ]);
  assert.equal(await reuseLabel(), " Publish as a reusable part");
  await frame.click(reuse);
  await frame.select(part, "Frost");
  assert.equal(await reuseLabel(), " Publish as a reusable shader");
  await frame.select(part, "Lamp");
  assert.equal(await reuseLabel(), " Publish as a reusable part");
  await frame.select(part, "Borealis");
  await frame.type("#publication fieldset input", "sky");
  assert.ok(await frame.$eval(submit, (b) => b.disabled));
  await frame.click("#publication fieldset + label input");
  await frame.click(submit);
  await frame.waitForSelector("#publication input[readonly]", {
    timeout: 4000,
  });
  assert.deepEqual(await page.evaluate(() => window.calls[0].arguments), {
    title: "Frosted",
    script: "cube",
    acceptLicense: true,
    part: { name: "Borealis", category: "sky", tags: [] },
  });
  // Not connected: the dialog names the product as a host lists it.
  await frame.click(".publish-actions button:last-child");
  await kit("Unsigned");
  await page.evaluate(() => (window.signedOut = true));
  await frame.click("#publication fieldset + label input");
  await frame.click(submit);
  const status = "#publication [role=status]";
  await frame.waitForFunction(
    (status) => document.querySelector(status)?.textContent,
    { timeout: 4000 },
    status,
  );
  assert.equal(
    await frame.$eval(status, (el) => el.textContent),
    "Connect Mulmo3D with X in ChatGPT, then try again.",
  );
  assert.equal(await frame.title(), "A 3D model — Mulmo3D");
  console.log(
    "Publish confirmation, cancellation, texture, conflict, update, shader definitions, public link and sign-in prompt OK",
  );
} finally {
  await browser.close();
}
