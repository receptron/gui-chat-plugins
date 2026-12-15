// Try the MCP view against the host's half of MCP Apps, in the installed Google
// Chrome: the handshake and every message the view sends or is sent, with the
// view in a sandboxed frame under a policy that allows no network and no
// `eval`. (The other checks hand the view its model on ChatGPT's bridge, which
// goes around all of that.) For developers: nothing ships it. Needs Google
// Chrome, and the view built (`yarn build` here and in ../shapescript-mcp).
//
//   yarn tsx scripts/verify-host.ts <output directory> [--against <view.html>] [--gpu]
//
// With another build of the page (`--against`), it is put through the same,
// and what the two say to the host and the pictures they draw must be the same
// to the byte. Into the directory: the pictures, and what was said. Exits 1
// where something is not so.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import puppeteer, { type Frame } from "puppeteer";
import { samples } from "../src/core/samples";

const { values: options, positionals } = parseArgs({
  options: {
    against: { type: "string" },
    gpu: { type: "boolean", default: false },
  },
  allowPositionals: true,
});
const out = resolve(positionals[0] ?? "host-check");
mkdirSync(out, { recursive: true });

const BUILT = join(import.meta.dirname, "../../shapescript-mcp/dist/view.html");
/** What a strict host lets the page do: run what is in it, and nothing else. */
const POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:";
/** "Swinging Desk Lamp". */
const LAMP = samples.find((one) => one.name === "Keyframes")?.args as {
  title: string;
  script: string;
};
if (!LAMP) throw new Error("the sample to show is gone");

/** The host: keeps what the view says, and answers as a host that offers full
 *  screen, downloads and links. */
const HOST = `<!doctype html><meta charset="utf-8"><style>body { margin: 0; }
iframe { width: 800px; height: 560px; border: 0; }</style><script>
window.said = [];
window.tell = (body) =>
  document.querySelector("iframe").contentWindow.postMessage({ jsonrpc: "2.0", ...body }, "*");
window.addEventListener("message", ({ data }) => {
  window.said.push(data);
  if (data.id === undefined || !data.method) return;
  window.tell({
    id: data.id,
    result: data.method === "ui/initialize"
      ? {
          protocolVersion: data.params.protocolVersion,
          hostInfo: { name: "verify-host", version: "1" },
          hostCapabilities: { downloadFile: {}, openLinks: {} },
          hostContext: {
            theme: "light",
            displayMode: "inline",
            availableDisplayModes: ["inline", "fullscreen"],
            containerDimensions: { maxHeight: 480 },
          },
        }
      : data.method === "ui/request-display-mode"
        ? { mode: data.params.mode }
        : {},
  });
});
window.open_ = (html) => {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts allow-downloads");
  frame.srcdoc = html;
  document.body.append(frame);
};
</script><body></body>`;

type Said = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
};

const failures: string[] = [];
function check(page: string, what: string, ok: boolean, saw = ""): void {
  const line = `${ok ? "ok  " : "FAIL"} ${page}: ${what}${saw ? ` (${saw})` : ""}`;
  console.log(line);
  if (!ok) failures.push(line);
}

const browser = await puppeteer.launch({
  channel: "chrome",
  headless: true,
  args: options.gpu
    ? []
    : ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"],
});
console.log(await browser.version());

async function through(name: string, path: string) {
  const html = readFileSync(path, "utf8").replace(
    "<head>",
    // (And the date stands still: a USDZ is a zip, which has in it when each
    // of its files was made.)
    `<head><meta http-equiv="Content-Security-Policy" content="${POLICY}"><script>
    Date = class extends Date {
      constructor(...given) { super(...(given.length ? given : [1.8e12])); }
    };</script>`,
  );
  const tab = await browser.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  tab.on("pageerror", (error) => errors.push(String(error)));
  tab.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  tab.on("request", (request) => {
    if (/^(https?|wss?):/.test(request.url())) requests.push(request.url());
  });
  await tab.setViewport({ width: 800, height: 560 });
  await tab.setContent(HOST);
  await tab.evaluate(`window.open_(${JSON.stringify(html)})`);

  const said = (): Promise<Said[]> =>
    tab.evaluate("window.said") as Promise<Said[]>;
  const tell = (body: object): Promise<unknown> =>
    tab.evaluate(`window.tell(${JSON.stringify(body)})`);
  /** The first thing said from `from` on that is what is looked for. */
  const heard = async (
    is: (one: Said) => boolean,
    from = 0,
  ): Promise<Said | undefined> => {
    for (let tries = 0; tries < 400; tries++) {
      const found = (await said()).slice(from).find(is);
      if (found) return found;
      await new Promise((done) => setTimeout(done, 50));
    }
    return undefined;
  };
  const calls = (method: string) => (one: Said) => one.method === method;

  const hello = await heard(calls("ui/initialize"));
  check(name, "it greets the host", hello !== undefined);
  check(
    name,
    "and says it is ready once answered",
    (await heard(calls("ui/notifications/initialized"))) !== undefined,
  );
  const frame = tab.frames().find((one) => one !== tab.mainFrame()) as Frame;
  const message = (): Promise<string> =>
    frame.$eval("#message", (each) => each.textContent ?? "");

  await tell({
    method: "ui/notifications/tool-input",
    params: { arguments: { title: LAMP.title, script: LAMP.script } },
  });
  await frame.waitForFunction(
    'document.getElementById("message")?.textContent.startsWith("Building")',
  );
  check(name, "what was asked is waited on, not drawn", true);
  await tell({
    method: "ui/notifications/tool-result",
    params: { isError: true, content: [{ type: "text", text: "line 1" }] },
  });
  await frame.waitForFunction(
    'document.getElementById("message")?.textContent.includes("not shown")',
  );
  check(name, "a refused script is said", true, await message());
  // Not a tool's answer at all: the client's schemas refuse it.
  await tell({
    method: "ui/notifications/tool-result",
    params: {
      content: "no list",
      _meta: { shape: { title: "Malformed", script: "cube" } },
    },
  });
  const before = (await said()).length;
  await tell({ id: 9001, method: "ping" });
  const pong = await heard((one) => one.id === 9001, before);
  check(name, "a ping is answered", pong?.result !== undefined);
  await tell({ id: 9002, method: "no/such" });
  const unknown = await heard((one) => one.id === 9002, before);
  check(
    name,
    "an unknown request is refused",
    unknown?.error !== undefined,
    JSON.stringify(unknown?.error),
  );
  check(
    name,
    "a malformed answer is not drawn",
    (await frame.$("canvas")) === null,
  );

  // Standing at a time, so a picture of it is one picture.
  await tell({
    method: "ui/notifications/tool-result",
    params: {
      content: [{ type: "text", text: "shown" }],
      _meta: { shape: { ...LAMP, time: 1, url: "https://example.com/lamp" } },
    },
  });
  await frame.waitForSelector("body[data-shown] canvas");
  await frame.waitForSelector("#full");
  check(name, "a model is drawn from the tool's answer", true);

  const picture = async (what: string): Promise<Buffer> => {
    // (A few frames on: the resize a new row asks for is drawn.)
    await new Promise((done) => setTimeout(done, 700));
    const taken = Buffer.from(await tab.screenshot({ type: "png" }));
    writeFileSync(join(out, `${name}-${what}.png`), taken);
    return taken;
  };
  const pictures = [await picture("light")];
  await tell({
    method: "ui/notifications/host-context-changed",
    params: { theme: "dark" },
  });
  await frame.waitForFunction(
    'document.documentElement.dataset.theme === "dark"',
  );
  check(name, "it follows the host's theme", true);
  pictures.push(await picture("dark"));

  await frame.click("#full");
  const wide = await heard(calls("ui/request-display-mode"));
  check(
    name,
    "full screen is asked of the host",
    wide?.params?.mode === "fullscreen",
  );
  await frame.click("#open");
  const link = await heard(calls("ui/open-link"));
  check(
    name,
    "a link is opened by the host",
    link?.params?.url === "https://example.com/lamp",
  );
  for (const [index, format] of ["GLB", "USDZ", "STL"].entries()) {
    const from = (await said()).length;
    await frame.click("#get");
    await frame.click(`#menu [data-format="${format}"]`);
    const file = await heard(calls("ui/download-file"), from);
    const [given] = (file?.params?.contents ?? []) as {
      resource: { blob: string };
    }[];
    const bytes = Buffer.from(given?.resource.blob ?? "", "base64");
    const begins = ["glTF", "PK", ""][index] ?? "";
    check(
      name,
      `a ${format} is handed to the host`,
      bytes.length > 1000 &&
        bytes.subarray(0, begins.length).toString() === begins,
      `${bytes.length} bytes`,
    );
    await frame.waitForSelector("#get:not([disabled])");
  }

  await tell({ id: 9003, method: "ui/resource-teardown", params: {} });
  const gone = await heard((one) => one.id === 9003);
  check(
    name,
    "taken away, it answers and gives back its canvas",
    gone?.result !== undefined && (await frame.$("canvas")) === null,
  );
  check(name, "nothing is requested", requests.length === 0, requests.join());
  check(name, "no error in the page", errors.length === 0, errors.join(" | "));

  // A file as its digest: what was said is kept to be read.
  const words = JSON.stringify(
    (await said()).filter(
      // (When a size is said depends on when a frame is drawn.)
      (one) => one.method !== "ui/notifications/size-changed",
    ),
    (key, value: unknown) =>
      key === "blob" && typeof value === "string"
        ? `sha256 ${createHash("sha256").update(value).digest("hex")}`
        : value,
    2,
  );
  writeFileSync(join(out, `${name}-said.json`), words);
  await tab.close();
  return { words, pictures };
}

try {
  const now = await through("built", BUILT);
  if (options.against) {
    const other = await through("against", resolve(options.against));
    check("both", "say the same to the host", now.words === other.words);
    for (const [index, what] of ["light", "dark"].entries())
      check(
        "both",
        `draw the same picture, ${what}`,
        other.pictures[index]?.equals(now.pictures[index] as Buffer) === true,
      );
  }
} finally {
  await browser.close();
}
console.log(failures.length ? `${failures.length} failed` : "all passed");
process.exit(failures.length ? 1 : 0);
