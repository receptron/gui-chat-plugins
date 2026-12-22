// The server on this machine: `yarn dev` (after `yarn build`, which makes the
// view).
//
//   POST /mcp   the MCP server — what an assistant's host is pointed at,
//               through a tunnel for a host that is not on this machine
//   GET  /      a stand-in host: a page that calls the server as an assistant
//               would and shows the view in a frame, speaking the host's half
//               of MCP Apps, so the view can be tried without ChatGPT
//   the rest    a site around it (@gui-chat-plugin/mcp-site): sharing a model, with a
//               database in memory and a stand-in for X — whoever signs in
//               is @dev_maker, and the stand-in host can call as them
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { MOST_REQUEST_BYTES, serve } from "../src/mcp";
import { hashed, site, type Site } from "@gui-chat-plugin/mcp-site";
import { shapeKind, type Env } from "../src/site/base";
import { database, fakeX } from "./sqlite";
import { puppeteerAnimationHost } from "./animationHost";
import { localMovieHost, movieShelf } from "./movieHost";
import { STUDIO_COMPARISON, samples } from "@gui-chat-plugin/shapescript";

const PORT = Number(process.env.PORT ?? 8791);
/** The only pages that may call it: the stand-in host's own. */
const OWN = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
const VIEW = join(import.meta.dirname, "../dist/view.html");

const view = (): Promise<string> =>
  readFile(VIEW, "utf8").catch(() => {
    throw new Error("dist/view.html is not built: run `yarn build` first");
  });

// Sharing, as it is on a deployment, with nothing outside this machine: a
// database in memory, and X answered here.
const MAKER = { id: "1001", username: "dev_maker", name: "Dev Maker" };
const DEV_TOKEN = `sso_${"d".repeat(48)}`;
const db = database();
/** A site for this machine: the 3D model is its one kind, and this server
 *  its one. (The site models are shared at is packages/share-site.) */
const SITE: Site = {
  name: "ShapeScript (dev)",
  about: "3D models written as text with an assistant, on this machine.",
  scope: "shapes:share",
  key: "ss",
  servers: [{ path: "/mcp", name: "ShapeScript", about: "3D models." }],
  kinds: [shapeKind(view)],
  consent: {
    en: {
      ask: (client, handle) => `Let ${client} share 3D models as ${handle}?`,
      what: "It will be able to publish the models you ask it to, on this machine.",
      blocked: "This account cannot share models here.",
    },
  },
};
const RENDERER = join(import.meta.dirname, "../dist/animation.html");
const env: Env = {
  view,
  // A headless Chrome on this machine (puppeteer's), for render_frames and
  // animationReview.
  animation: puppeteerAnimationHost({
    page: () => readFile(RENDERER, "utf8"),
  }),
  // The movie tools, only where MOVIE_CLI names the root of the package that
  // has the movie CLI (the directory above its scripts/render-movie.ts, not
  // scripts/ itself): movies are kept in MOVIE_SHELF, or beside the
  // temporary files.
  ...(process.env.MOVIE_CLI
    ? {
        movie: localMovieHost({
          cli: resolve(process.env.MOVIE_CLI),
          ...movieShelf(resolve(process.env.MOVIE_SHELF ?? tmpdir())),
        }),
      }
    : {}),
  site: SITE,
  allowedOrigins: OWN,
  db,
  xClientId: "dev",
  adminToken: "dev-admin-token-not-a-secret",
  outside: fakeX(MAKER),
  xAuthorize: "/dev/x",
};
// @dev_maker, as if they had signed in through the stand-in host at either of
// its addresses: its "as @dev_maker" box sends this token.
const at = new Date().toISOString();
db.raw
  .prepare(
    "INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES ('devuser000000001', ?, ?, ?, ?, ?)",
  )
  .run(MAKER.username, MAKER.username, MAKER.name, at, at);
db.raw
  .prepare(
    "INSERT INTO identities (provider, provider_sub, user_id, created_at) VALUES ('x', ?, 'devuser000000001', ?)",
  )
  .run(MAKER.id, at);
// (A token is good at one address: one row for each the page may be opened at.
// Its hash is the key, so the second address has a token of its own.)
const DEV_TOKENS: Record<string, string> = {};
for (const [index, origin] of OWN.entries()) {
  const token = index === 0 ? DEV_TOKEN : `sso_${"e".repeat(48)}`;
  DEV_TOKENS[origin] = token;
  db.raw
    .prepare(
      "INSERT INTO oauth_tokens (token_hash, client_id, user_id, resource, expires_at, created_at) VALUES (?, 'dev', 'devuser000000001', ?, ?, ?)",
    )
    .run(await hashed(token), `${origin}/mcp`, 4_000_000_000, at);
}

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
<button id="present">present_shapescript</button> <button id="check">check_shapescript</button>
<button id="share">share_shapescript</button> <button id="compare" title="The scene lighting is compared with, from its fixed viewpoint">lighting comparison</button> <label><input type="checkbox" id="as" style="width:auto" /> as @dev_maker</label>
<label><input type="checkbox" id="agree" style="width:auto" /> acceptLicense</label> <input id="more" placeholder='more arguments, as JSON: {"update":"…"}' /></p>
<textarea id="script"></textarea>
<div id="frame"></div>
<h4>What the model is told</h4>
<pre id="told"></pre>
<h4>Messages from the view</h4>
<pre id="log"></pre>
<script type="module">
  const $ = (id) => document.getElementById(id);
  $("script").value = ${inline(FIRST)};
  const COMPARISON = ${inline(STUDIO_COMPARISON)};
  let next = 1;
  const rpc = async (method, params) => {
    const response = await fetch("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", ...($("as").checked ? { authorization: "Bearer " + ${inline(DEV_TOKENS)}[location.origin] } : {}) },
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
    if (tool === "share_shapescript") Object.assign(args, $("agree").checked ? { acceptLicense: true } : {}, JSON.parse($("more").value || "{}"));
    const result = await rpc("tools/call", { name: tool, arguments: args });
    $("told").textContent = (result.isError ? "[isError]\\n" : "") + result.content.map((part) => part.text).join("\\n");
    if (tool === "check_shapescript" || result.isError) return;
    // The comparison scene is seen from its own fixed viewpoint, the plugin
    // View's: the server sends no camera, a host may.
    if (args.script === COMPARISON.script && result._meta?.shape) result._meta.shape.camera = COMPARISON.camera;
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
  $("share").onclick = () => run("share_shapescript").catch((error) => ($("told").textContent = String(error)));
  $("compare").onclick = () => {
    $("title").value = COMPARISON.title;
    $("script").value = COMPARISON.script;
    run("present_shapescript").catch((error) => ($("told").textContent = String(error)));
  };
</script>
`;

createServer((incoming, outgoing) => {
  // (As the browser named this machine: a page's Origin is compared with it.)
  const address = new URL(
    incoming.url ?? "/",
    `http://${incoming.headers.host ?? `localhost:${PORT}`}`,
  );
  if (address.pathname === "/" && incoming.method === "GET") {
    outgoing.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    outgoing.end(HOST_PAGE);
    return;
  }
  // The stand-in for X's own page: whoever comes is sent straight back, as
  // if they had said yes there.
  if (address.pathname === "/dev/x") {
    const back = new URL(
      address.searchParams.get("redirect_uri") ?? "/",
      address,
    );
    back.searchParams.set("code", "dev");
    back.searchParams.set("state", address.searchParams.get("state") ?? "");
    outgoing.writeHead(302, { location: back.toString() }).end();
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
      ...(method !== "GET" && method !== "HEAD" && chunks.length > 0
        ? { body: Buffer.concat(chunks) }
        : {}),
    });
    const answered =
      address.pathname === "/mcp"
        ? serve(request, env)
        : site(request, env, SITE).then(
            (found) => found ?? new Response("not found", { status: 404 }),
          );
    answered
      .then(async (response) => {
        // (Each cookie on a line of its own: joined, a browser reads one.)
        const headers: Record<string, string | string[]> = Object.fromEntries(
          response.headers,
        );
        const cookies = response.headers.getSetCookie();
        if (cookies.length > 0) headers["set-cookie"] = cookies;
        outgoing.writeHead(response.status, headers);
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
