// Run after yarn build. A local MCP Apps host with no external writes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import puppeteer from "puppeteer";
import { shapeScriptToGlb } from "@gui-chat-plugin/shapescript";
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
  // A publication carrying a model ID must carry the matching model URL.
  // Serve a minimal local GLB for the stand-in host.
  const modelUrl =
    "https://share.example/api/textures/" +
    "c".repeat(32) +
    "?token=" +
    "d".repeat(32);
  const model = Buffer.from(await shapeScriptToGlb("cube"));
  const serveModel = (request) =>
    request.url() === modelUrl
      ? request.respond({
          contentType: "model/gltf-binary",
          body: model,
          headers: { "Access-Control-Allow-Origin": "*" },
        })
      : request.abort();
  await page.setRequestInterception(true);
  page.on("request", (request) =>
    request.url() === image
      ? request.respond({
          contentType: "image/png",
          body: Buffer.from(data, "base64"),
          headers: { "Access-Control-Allow-Origin": "*" },
        })
      : serveModel(request),
  );
  await page.evaluate(
    ({ view, input, draft, textureId, image, url, modelUrl }) => {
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
          window.parts = (title, shaderParts, shaderTypes, ruleTypes) =>
            send({
              method: "ui/notifications/tool-result",
              params: {
                content: [],
                _meta: {
                  shape: {
                    title,
                    script: "cube",
                    publish: {
                      parts: [
                        "Lamp",
                        ...(shaderParts ?? []),
                        ...Object.keys(ruleTypes ?? {}),
                      ],
                      ...(ruleTypes ? { ruleTypes } : {}),
                      ...(shaderParts ? { shaderParts } : {}),
                      ...(shaderTypes ? { shaderTypes } : {}),
                    },
                  },
                },
              },
            });
          // A model whose file is published with it, as the server says so.
          window.filed = (title, publish) =>
            send({
              method: "ui/notifications/tool-result",
              params: {
                content: [],
                _meta: {
                  shape: {
                    title,
                    script: "cube",
                    publish,
                    ...(publish.modelId ? { modelUrl } : {}),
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
            m.params.arguments.part ||
            window.unshared ||
            window.calls.length !== 1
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
    { view, input, draft, textureId, image, url, modelUrl },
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
  /** The dialog of the model now shown, once it is the one with this title. */
  const opened = (title) =>
    frame.waitForFunction(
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
  const kit = async (title, shaderParts, shaderTypes, ruleTypes) => {
    await page.evaluate(
      (title, names, types, rules) => {
        window.calls = [];
        window.parts(title, names, types, rules);
      },
      title,
      shaderParts,
      shaderTypes,
      ruleTypes,
    );
    await opened(title);
    return frame.$$eval(part + " option", (all) =>
      all.map((o) => [o.value, o.text]),
    );
  };
  await frame.click(".publish-actions button:last-child");
  assert.deepEqual(await kit("Kit"), [["Lamp", "Lamp"]]);
  assert.equal(await reuseLabel(), " Publish as a reusable part");
  // Materials and effects are said by name where the server says what
  // each shader is. Unknown types keep the generic shader label.
  assert.deepEqual(
    await kit(
      "Effects",
      ["Frost", "Spray", "Surf", "Mist", "Fog", "toString"],
      {
        Frost: "material",
        Spray: "particles",
        Surf: "water",
        Mist: "clouds",
        Fog: "volume",
        toString: "constructor",
      },
    ),
    [
      ["Lamp", "Lamp · model"],
      ["Frost", "Frost · material"],
      ["Spray", "Spray · particles"],
      ["Surf", "Surf · water"],
      ["Mist", "Mist · clouds"],
      ["Fog", "Fog · volume"],
      ["toString", "toString · shader"],
    ],
  );
  await frame.click(reuse);
  for (const [name, label] of [
    ["Spray", " Publish as reusable particles"],
    ["Surf", " Publish as reusable water"],
    ["Mist", " Publish as reusable clouds"],
    ["Fog", " Publish as reusable volume"],
    ["Frost", " Publish as reusable material"],
    ["toString", " Publish as a reusable shader"],
    ["Lamp", " Publish as a reusable part"],
  ]) {
    await frame.select(part, name);
    assert.equal(await reuseLabel(), label);
  }
  assert.deepEqual(
    await kit("Rules", undefined, undefined, {
      Grove: "scatter",
      Rise: "motion",
      Flock: "behavior",
      Tap: "sound",
    }),
    [
      ["Lamp", "Lamp · model"],
      ["Grove", "Grove · scatter pattern"],
      ["Rise", "Rise · motion"],
      ["Flock", "Flock · swarm behavior"],
      ["Tap", "Tap · sound"],
    ],
  );
  await frame.click(reuse);
  for (const [name, label] of [
    ["Grove", "scatter pattern"],
    ["Rise", "motion"],
    ["Flock", "swarm behavior"],
    ["Tap", "sound"],
  ]) {
    await frame.select(part, name);
    assert.equal(await reuseLabel(), " Publish as reusable " + label);
  }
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
  // A file published with the model is said whole. An imported part's
  // terrain is the server's to copy: no id is sent for it, whatever came.
  const disclosure = "#publication > p";
  const filed = async (title, publish) => {
    await frame.click(".publish-actions button:last-child");
    await page.evaluate(
      (title, publish) => {
        window.calls = [];
        // (Nothing of this title is shared yet: no conflict is answered.)
        window.unshared = true;
        window.filed(title, publish);
      },
      title,
      publish,
    );
    await opened(title);
    const words = await frame.$eval(disclosure, (el) => el.textContent);
    await frame.click(agree);
    await frame.click(submit);
    await frame.waitForSelector("#publication input[readonly]", {
      timeout: 4000,
    });
    const sent = await page.evaluate(() => window.calls);
    assert.equal(sent.length, 1);
    return [words, sent[0].arguments];
  };
  const modelId = "c".repeat(32);
  const round = { title: "Round", draft, acceptLicense: true };
  assert.deepEqual(
    await filed("Round", { author: "artist", draft, partTerrain: true }),
    [
      "@artist · Anyone can download the imported part's entire terrain ZIP, with routing metadata, and view the source.",
      round,
    ],
  );
  // (Beside textured parts no copy of either file is kept: said before consent.)
  assert.deepEqual(
    await filed("Pair", {
      author: "artist",
      draft,
      partTerrain: true,
      pinnedFiles: true,
    }),
    [
      "@artist · No copy of the imported parts' terrain ZIP or textures is kept: the page draws them from those parts, and stops drawing if one is withdrawn. Anyone can view the source.",
      { ...round, title: "Pair" },
    ],
  );
  assert.deepEqual((await filed("Links", { partTerrain: true, modelId }))[1], {
    title: "Links",
    script: "cube",
    acceptLicense: true,
  });
  assert.deepEqual(
    await filed("Course", { author: "artist", partTerrain: false, modelId }),
    [
      "@artist · Anyone can download the entire terrain ZIP, with routing metadata, and view the source.",
      {
        title: "Course",
        script: "cube",
        acceptLicense: true,
        model_id: modelId,
      },
    ],
  );
  assert.deepEqual(await filed("Chair", { author: "artist", modelId }), [
    "@artist · Anyone can download the entire GLB, .physics file or terrain ZIP and view the source.",
    { title: "Chair", script: "cube", acceptLicense: true, model_id: modelId },
  ]);
  assert.deepEqual(await filed("Box", { author: "artist" }), [
    "@artist · Anyone can view the model and its source.",
    { title: "Box", script: "cube", acceptLicense: true },
  ]);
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

  // A stand-in for ChatGPT: it answers the MCP Apps handshake with a host
  // context, says whether it proxies tools (`serverTools`), and may have its
  // own bridge (`window.openai.callTool`). Every call either way is counted.
  const chatgpt = async ({
    serverTools = false,
    bridge = "",
    native = "ok",
    locale = "en",
    fast = false,
    publish = {},
  }) => {
    const page = await browser.newPage();
    await page.setViewport({ width: 400, height: 500 });
    await page.setRequestInterception(true);
    page.on("request", serveModel);
    await page.evaluate(
      ({
        view,
        url,
        serverTools,
        bridge,
        native,
        locale,
        fast,
        publish,
        modelUrl,
      }) => {
        const frame = document.createElement("iframe");
        frame.style = "border:none;width:100%;height:480px";
        document.body.style.margin = "0";
        window.nativeCalls = [];
        window.bridgeCalls = [];
        const shape = {
          title: "Cube",
          script: "cube",
          publish,
          ...(publish.modelId ? { modelUrl } : {}),
        };
        const shared = {
          title: "Cube",
          shared: true,
          updated: false,
          id: "1234567890",
          url,
          license: "CC BY 4.0",
        };
        const words = '"Cube" is shared at ' + url;
        // window.openai.callTool, as the view's frame reaches it.
        window.bridgeCall = (name, args) => {
          window.bridgeCalls.push({ name, arguments: args });
          if (bridge === "hang") return new Promise(() => {});
          if (bridge === "reject")
            return Promise.reject(Error("upstream 502 secret-token-abc"));
          // The structured output alone, published; and one whose link is
          // not an https address.
          if (bridge === "direct") return Promise.resolve(shared);
          if (bridge === "badlink")
            return Promise.resolve({
              ...shared,
              url: "http://share.example/x",
            });
          // First the tool's structured output alone, then the whole answer
          // as ChatGPT documents it.
          return Promise.resolve(
            window.bridgeCalls.length === 1
              ? {
                  conflicts: [
                    {
                      title: "Cube",
                      updated: "2026-12-01T00:00:00.000Z",
                      id: "1234567890",
                    },
                  ],
                }
              : {
                  structuredContent: shared,
                  content: [{ type: "text", text: words }],
                  result: words,
                  isError: false,
                  _meta: {},
                },
          );
        };
        window.addEventListener("message", ({ data: m, source }) => {
          if (source !== frame.contentWindow || m?.jsonrpc !== "2.0") return;
          const send = (body) =>
            source.postMessage({ jsonrpc: "2.0", ...body }, "*");
          if (m.method === "ui/initialize")
            send({
              id: m.id,
              result: {
                protocolVersion: m.params.protocolVersion,
                hostInfo: { name: "chatgpt", version: "1" },
                hostCapabilities: serverTools ? { serverTools: {} } : {},
                hostContext: { theme: "light", locale, displayMode: "inline" },
              },
            });
          if (m.method === "ui/notifications/initialized")
            send({
              method: "ui/notifications/tool-result",
              params: { content: [], _meta: { shape } },
            });
          if (m.method === "tools/call") {
            window.nativeCalls.push(m.params);
            if (native === "ok")
              send({
                id: m.id,
                result: {
                  content: [{ type: "text", text: words }],
                  structuredContent: shared,
                },
              });
          }
        });
        // (`fast`: the two-minute wait for an answer passes in 400 ms.)
        frame.srcdoc = view.replace(
          "<head>",
          "<head><script>" +
            (fast
              ? "{const wait=window.setTimeout;window.setTimeout=(run,ms,...rest)=>wait(run,ms>=100000?400:ms,...rest)}"
              : "") +
            "window.openai={locale:" +
            JSON.stringify(locale) +
            ",toolResponseMetadata:{shape:" +
            JSON.stringify(shape) +
            "}" +
            (bridge
              ? ",callTool:(name,args)=>parent.bridgeCall(name,args)"
              : "") +
            "}</script>",
        );
        document.body.append(frame);
      },
      {
        view,
        url,
        serverTools,
        bridge,
        native,
        locale,
        fast,
        publish,
        modelUrl,
      },
    );
    const frame = page.frames()[1];
    await frame.waitForSelector("#publish", { timeout: 8000 });
    await frame.click("#publish");
    await frame.click(agree);
    await frame.click(submit);
    const counts = () =>
      page.evaluate(() => [
        window.bridgeCalls.length,
        window.nativeCalls.length,
      ]);
    /** Where it stopped and what it said, once nothing more can be sent. */
    const stopped = async () => {
      await frame.waitForSelector(status + "[data-stage]", { timeout: 4000 });
      await new Promise((done) => setTimeout(done, 1000));
      return frame.$eval(status, (el) => [el.dataset.stage, el.textContent]);
    };
    const link = async () => {
      await frame.waitForSelector("#publication input[readonly]", {
        timeout: 4000,
      });
      return frame.$eval("#publication input[readonly]", (el) => el.value);
    };
    return { page, frame, counts, stopped, link };
  };
  const cube = { title: "Cube", script: "cube", acceptLicense: true };

  // Hybrid: a host context, no `serverTools`, and the bridge. The bridge is
  // called, and both shapes of its answer are read.
  let host = await chatgpt({ bridge: "ok" });
  await host.frame.waitForSelector("#publication select:not([hidden])", {
    timeout: 4000,
  });
  assert.equal(
    await host.frame.$eval(status, (el) => el.dataset.stage),
    "conflict",
  );
  await host.frame.select("#publication select", "new");
  await host.frame.click(agree);
  await host.frame.click(submit);
  assert.equal(await host.link(), url);
  assert.deepEqual(await host.counts(), [2, 0]);
  assert.deepEqual(await host.page.evaluate(() => window.bridgeCalls), [
    { name: "share_shapescript", arguments: cube },
    { name: "share_shapescript", arguments: { ...cube, fresh: true } },
  ]);
  await host.page.close();

  // The bridge answers with the structured output alone, already published.
  host = await chatgpt({ bridge: "direct" });
  assert.equal(await host.link(), url);
  assert.deepEqual(await host.counts(), [1, 0]);
  await host.page.close();

  // Published, it says, but at no link to trust: unconfirmed, not sent again,
  // and the agreement is taken back.
  host = await chatgpt({ bridge: "badlink" });
  let [stage, said] = await host.stopped();
  assert.equal(stage, "unconfirmed");
  assert.match(said, /^The answer could not be read.*Check your shared works/);
  assert.deepEqual(await host.counts(), [1, 0]);
  assert.equal(await host.frame.$("#publication input[readonly]"), null);
  assert.ok(await host.frame.$eval(submit, (b) => b.disabled));
  assert.equal(await host.frame.$eval(agree, (el) => el.checked), false);
  await host.page.close();

  // Standard: `serverTools` and a bridge both there. The standard path is used.
  host = await chatgpt({ serverTools: true, bridge: "ok" });
  assert.equal(await host.link(), url);
  assert.deepEqual(await host.counts(), [0, 1]);
  await host.page.close();

  // No answer from the bridge: said once, with what to do, and not sent again.
  host = await chatgpt({ bridge: "hang", fast: true });
  [stage, said] = await host.stopped();
  assert.equal(stage, "timeout");
  assert.equal(
    said,
    "No answer came in time, so it may or may not be published. Check your shared works first; if it is not there, ask ChatGPT to publish it.",
  );
  assert.deepEqual(await host.counts(), [1, 0]);
  // (Agreement is taken back: another try is a new decision.)
  assert.ok(await host.frame.$eval(submit, (b) => b.disabled));
  assert.equal(await host.frame.$eval(agree, (el) => el.checked), false);
  await host.page.close();

  // The bridge rejects: once, in the user's language, with nothing of what
  // the host said.
  host = await chatgpt({ bridge: "reject", locale: "ja" });
  [stage, said] = await host.stopped();
  assert.equal(stage, "rejected");
  assert.equal(
    said,
    "応答を受け取る前にリクエストが失敗しました。まず公開済みの作品を確認し、無ければ ChatGPT に公開を依頼してください。",
  );
  assert.doesNotMatch(said, /secret|502/);
  assert.deepEqual(await host.counts(), [1, 0]);
  await host.page.close();

  // No answer on the standard path: the same, and one `tools/call`.
  host = await chatgpt({ serverTools: true, native: "hang", fast: true });
  [stage, said] = await host.stopped();
  assert.equal(stage, "timeout");
  assert.match(said, /ask ChatGPT to publish it\.$/);
  assert.deepEqual(await host.counts(), [0, 1]);
  await host.page.close();

  // Neither way to call: nothing is sent, and it says who can publish.
  host = await chatgpt({});
  [stage, said] = await host.stopped();
  assert.equal(stage, "unavailable");
  assert.match(said, /Nothing was sent: ask ChatGPT to publish this model\.$/);
  assert.deepEqual(await host.counts(), [0, 0]);
  await host.page.close();

  // The whole archive is said in the user's language too, and on the bridge
  // no id goes for an imported part's terrain.
  for (const [publish, words] of [
    [
      { partTerrain: true, modelId },
      "公開にはXでログインしてください。部品の地形ZIP（ルーティング情報を含む）の全内容とソースコードが公開されます。",
    ],
    [
      { partTerrain: false, modelId },
      "公開にはXでログインしてください。地形ZIP（ルーティング情報を含む）の全内容とソースコードが公開されます。",
    ],
  ]) {
    host = await chatgpt({ locale: "ja", publish });
    await host.stopped();
    assert.equal(
      await host.frame.$eval(disclosure, (el) => el.textContent),
      words,
    );
    await host.page.close();
    host = await chatgpt({ bridge: "direct", locale: "ja", publish });
    assert.equal(await host.link(), url);
    assert.deepEqual(await host.page.evaluate(() => window.bridgeCalls), [
      {
        name: "share_shapescript",
        arguments: publish.partTerrain ? cube : { ...cube, model_id: modelId },
      },
    ]);
    await host.page.close();
  }

  console.log(
    "Publish confirmation, cancellation, texture, conflict, update, shader definitions, terrain archive disclosure, public link, sign-in prompt, ChatGPT bridge routing and single-call failures OK",
  );
} finally {
  await browser.close();
}
