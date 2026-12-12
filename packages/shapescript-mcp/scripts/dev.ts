// The server on this machine: `yarn dev` (after `yarn build`, which makes the
// view).
//
//   POST /mcp   the MCP server — what an assistant's host is pointed at,
//               through a tunnel for a host that is not on this machine
//   GET  /      a stand-in host: a page that calls the server as an assistant
//               would and shows the view in a frame, speaking the host's half
//               of MCP Apps, so the view can be tried without ChatGPT
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { MOST_REQUEST_BYTES, serve } from "../src/mcp";
import { samples } from "@gui-chat-plugin/shapescript";

const PORT = Number(process.env.PORT ?? 8791);
/** The only pages that may call it: the stand-in host's own. */
const OWN = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
const VIEW = join(import.meta.dirname, "../dist/view.html");

const view = (): Promise<string> =>
  readFile(VIEW, "utf8").catch(() => {
    throw new Error("dist/view.html is not built: run `yarn build` first");
  });

const FIRST =
  (samples[0]?.args as { script?: string } | undefined)?.script ??
  "sphere {\n    size 2\n    color 1 0.5 0\n}";

/** JSON that is safe inside an inline <script>. */
const inline = (value: unknown): string =>
  JSON.stringify(value).replace(/</g, "\\u003c");

const HOST_PAGE = `<!doctype html>
<meta charset="utf-8" />
<title>ShapeScript MCP — stand-in host</title>
<style>
  body { font: 14px system-ui, sans-serif; margin: 16px; max-width: 900px; }
  textarea { width: 100%; height: 180px; font: 12px ui-monospace, monospace; }
  iframe { width: 100%; height: 480px; border: 1px solid #ccc; border-radius: 8px; }
  pre { background: #f3f3f3; padding: 8px; white-space: pre-wrap; max-height: 220px; overflow: auto; }
  input { width: 300px; }
</style>
<h3>ShapeScript MCP — stand-in host</h3>
<p><input id="title" value="Sample" /> <select id="theme"><option>light</option><option>dark</option></select>
<button id="present">present_shapescript</button> <button id="check">check_shapescript</button></p>
<textarea id="script"></textarea>
<div id="frame"></div>
<h4>What the model is told</h4>
<pre id="told"></pre>
<h4>Messages from the view</h4>
<pre id="log"></pre>
<script type="module">
  const $ = (id) => document.getElementById(id);
  $("script").value = ${inline(FIRST)};
  let next = 1;
  const rpc = async (method, params) => {
    const response = await fetch("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: next++, method, params }),
    });
    const answered = await response.json();
    if (answered.error) throw new Error(answered.error.message);
    return answered.result;
  };
  let frame;
  let pending;
  window.addEventListener("message", (event) => {
    if (!frame || event.source !== frame.contentWindow) return;
    const message = event.data;
    if (!message || message.jsonrpc !== "2.0") return;
    $("log").textContent += JSON.stringify(message).slice(0, 300) + "\\n";
    const send = (body) => frame.contentWindow.postMessage({ jsonrpc: "2.0", ...body }, "*");
    if (message.method === "ui/initialize")
      send({
        id: message.id,
        result: {
          protocolVersion: message.params.protocolVersion,
          hostInfo: { name: "stand-in-host", version: "1" },
          hostCapabilities: {},
          hostContext: { theme: $("theme").value, displayMode: "inline", availableDisplayModes: ["inline"], containerDimensions: { maxHeight: 480 } },
        },
      });
    else if (message.method === "ui/notifications/initialized") {
      send({ method: "ui/notifications/tool-input", params: { arguments: pending.args } });
      send({ method: "ui/notifications/tool-result", params: pending.result });
    } else if (message.method === "ui/notifications/size-changed") {
      if (message.params.height) frame.style.height = message.params.height + "px";
    } else if (message.id !== undefined && message.method)
      send({ id: message.id, error: { code: -32601, message: "the stand-in host does not do that" } });
  });
  const run = async (tool) => {
    const args = tool === "check_shapescript" ? { script: $("script").value } : { title: $("title").value, script: $("script").value };
    const result = await rpc("tools/call", { name: tool, arguments: args });
    $("told").textContent = (result.isError ? "[isError]\\n" : "") + result.content.map((part) => part.text).join("\\n");
    if (tool === "check_shapescript") return;
    const tools = (await rpc("tools/list", {})).tools;
    const uri = tools.find((one) => one.name === tool)._meta.ui.resourceUri;
    const resource = (await rpc("resources/read", { uri })).contents[0];
    pending = { args, result };
    $("log").textContent = "";
    frame = document.createElement("iframe");
    // As a host frames a view: scripts, and nothing of this page's origin.
    frame.setAttribute("sandbox", "allow-scripts allow-downloads");
    frame.srcdoc = resource.text;
    $("frame").replaceChildren(frame);
  };
  $("present").onclick = () => run("present_shapescript").catch((error) => ($("told").textContent = String(error)));
  $("check").onclick = () => run("check_shapescript").catch((error) => ($("told").textContent = String(error)));
</script>
`;

createServer((incoming, outgoing) => {
  const address = new URL(incoming.url ?? "/", `http://localhost:${PORT}`);
  if (address.pathname === "/" && incoming.method === "GET") {
    outgoing.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    outgoing.end(HOST_PAGE);
    return;
  }
  if (address.pathname !== "/mcp") {
    outgoing.writeHead(404).end("not found");
    return;
  }
  // Kept only up to what a request may be: past that the rest is dropped as it
  // comes, and the server is handed enough to answer 413.
  const chunks: Buffer[] = [];
  let kept = 0;
  incoming.on("data", (chunk: Buffer) => {
    if (kept > MOST_REQUEST_BYTES) return;
    kept += chunk.length;
    chunks.push(chunk);
  });
  incoming.on("end", () => {
    const method = incoming.method ?? "GET";
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers))
      if (typeof value === "string") headers.set(name, value);
    const request = new Request(address, {
      method,
      headers,
      ...(method === "POST" ? { body: Buffer.concat(chunks) } : {}),
    });
    serve(request, { view, allowedOrigins: OWN })
      .then(async (response) => {
        outgoing.writeHead(
          response.status,
          Object.fromEntries(response.headers),
        );
        outgoing.end(Buffer.from(await response.arrayBuffer()));
      })
      .catch((error: unknown) => {
        console.error(error);
        outgoing.writeHead(500).end("internal error");
      });
  });
  // This machine alone: the server builds whatever it is sent.
}).listen(PORT, "127.0.0.1", () => {
  console.log(`MCP server       http://localhost:${PORT}/mcp`);
  console.log(`Stand-in host    http://localhost:${PORT}/`);
});
