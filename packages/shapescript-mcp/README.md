# @gui-chat-plugin/shapescript-mcp

ShapeScript for an assistant that is not a GUI Chat Protocol host: an **MCP server** with one
**MCP Apps view**, so ChatGPT or Claude can write a 3D model as ShapeScript, have it checked, and
show it in the conversation. The engine is [`@gui-chat-plugin/shapescript`](../shapescript); this
package is the way in, built the way MulmoGames' server is.

This is not a plugin: it has no `ToolPlugin` and no Vue View, and MulmoChat and MulmoGlass do not
load it.

## What an assistant gets

| Tool                    | Does                                                                                                   | View |
| ----------------------- | ------------------------------------------------------------------------------------------------------ | ---- |
| `get_shapescript_guide` | Returns the language reference (the engine's own, from `TOOL_DEFINITION`) under a few notes for here.  | no   |
| `check_shapescript`     | Builds a script and returns the mistake with its line, or the report of what was built. Shows nothing. | no   |
| `present_shapescript`   | Builds a script and shows the model. A script that does not build is not shown (`isError`).            | yes  |

Every tool only reads: nothing is saved, nothing is published, nobody signs in.

## The picture

An assistant cannot see the view. With a report alone it shows a train whose body lies at an angle
to its doors and says the model is done. So `check_shapescript` and `present_shapescript` answer a
model that builds with a **picture of it** as well (an `image` part, PNG, about 770 x 580): four
orthographic views — three-quarter, front, right side, top — which the sentences beside it name,
with their axes. The instructions and the guide tell the assistant to look at it and to correct what
is turned, floating or out of place before it answers.

It is drawn by `src/render.ts` without a browser: a z-buffer rasteriser over the model's triangles
and a PNG written by hand (the platform's `CompressionStream`), so it runs in a worker. Flat
shading, each triangle its material's or its vertices' colour; transparency and bare paths are left
out. A model of over 400,000 triangles, or one whose faces cover more pixels than about a second's work (`MOST_SHEET_PIXEL_TESTS`), gets the report without a picture, and is told so. The model is built
once for both.

Whether a host hands the picture to its model is the host's: MCP allows an image in a tool's
answer, and that ChatGPT passes it on has not been seen yet.

The answer of `present_shapescript` is in three parts, each for one reader:

- `content` — sentences for the model: that the model is shown, the report (`describeShapeReport`:
  size, counts, what each CSG block did, warnings), and what to do next. Then the picture.
- `structuredContent` — `{ title, report }`, the same as data.
- `_meta.shape` — `{ title, script }`, for the view alone. The model wrote the script and is not
  sent it again.

## The view

`dist/view.html` is one file with everything in it (the engine, three, the MCP Apps client:
about 1.7 MB, 420 kB gzipped), so it fetches nothing and asks a host to allow no origin. It
builds the script again with the same engine that checked it on the server and draws it with the
plugin View's lights. It has the model to orbit and zoom, the report's one-line summary, warnings
and skipped commands as a notice, the source with a copy button, **Download** (USDZ, GLB, STL —
made in the page, handed over through the host's `downloadFile` where it offers that), and full
screen where the host offers it. It follows the host's light or dark theme.

A script is drawn only once the tool has answered that it builds. On ChatGPT the view also reads
`window.openai.toolResponseMetadata`, which may fill after the standard messages or in place of
them.

## Serving it

```ts
import { serve } from "@gui-chat-plugin/shapescript-mcp";

// Anywhere a Request is answered with a Response. `view` reads this package's
// view.html however the deployment keeps files.
export const onRequest = (context) =>
  serve(context.request, { view: () => readViewHtml() });
```

`serve` is stateless JSON-RPC over HTTP: one POST, one JSON answer, no session and no stream. It
answers `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, and
empty lists for prompts and resource templates.

`McpEnv.allowedOrigins` names the origins a browser page may call the server from; a request that
names another `Origin` gets 403, and one with none (an assistant's host, calling from its servers)
is always taken. Left out, any page may call, which suits a public server that keeps nothing. The
dev server names its own and listens on this machine alone.

`McpEnv.viewDomains` lists origins for the view's content security policy, for a deployment that
serves a view of its own that loads from somewhere. The shipped view needs none.

The view is declared both ways: the MCP Apps fields (`_meta.ui.resourceUri`, `_meta.ui.csp`) and
ChatGPT's own keys (`openai/outputTemplate`, `openai/widgetCSP`, `openai/widgetDomain`,
`openai/toolInvocation/*`). The view's address carries the package version
(`ui://shapescript/view-<version>.html`), so a host that keeps a view by its address fetches a
new release.

## Trying it

```bash
yarn build   # the view, then the server
yarn dev     # http://localhost:8791
```

- `http://localhost:8791/` is a **stand-in host**: a page that calls the server as an assistant
  would and shows the view in a sandboxed frame, speaking the host's half of MCP Apps. Use it to
  work on the view without ChatGPT.
- `http://localhost:8791/mcp` is the server. To try it in ChatGPT, put it behind an HTTPS tunnel
  and add `https://<tunnel>/mcp` as a custom MCP server (developer mode), with no authentication.

## On Cloudflare

The server is live at **`https://shapescript.mulmocast.com/mcp`**. To use it, add that address as a
custom MCP server in ChatGPT (developer mode) or Claude, with no authentication.

```bash
yarn deploy   # yarn build, then wrangler deploy --config worker/wrangler.toml
```

`worker/` is the server as a Cloudflare Worker named `shapescript-mcp`: `worker.ts` answers `/mcp`
with `serve`, the view is bundled into it as text, and `manifold-3d` is left out (the server never
calls it). It needs `wrangler` installed and signed in (`wrangler login`); the maintainer deploys
by hand. The upload is about 3 MB (680 kB gzipped). Its address is a custom domain of the worker
(`routes` in `worker/wrangler.toml`): the `mulmocast.com` zone must be in the account that deploys,
and Cloudflare makes the DNS record and the certificate.

## Limits, and what is not here

- **Where it runs.** A build is CPU work: a plain model takes milliseconds, a `difference` of 41
  shapes took ten seconds on Cloudflare. The worker allows a request 30 s of CPU (`cpu_ms`, which
  needs the Workers Paid plan) and is stopped there. The engine's own thirty-second budget does not
  act in a worker, where the clock stands still while code runs.
- **Not tried in ChatGPT or Claude yet.** The tests ask the server as a host does, and the view
  was run against the stand-in host. Whether a host takes a 1.7 MB view, and whether its frame
  allows the downloads, is to be found there.
- **No sharing.** A model has no address outside the conversation. Publishing to the gallery
  (`manageShapeScript`) needs the user signed in to mulmoserver and is left for later.
- **No printable STL.** The view's STL is the model as displayed. The watertight export
  (`exportShapeScriptStl`, manifold) is not offered.
- **English only.**

## Scripts

```bash
yarn build      # view (one HTML file) + server + d.ts
yarn dev        # the server and the stand-in host on this machine
yarn typecheck
yarn test       # the server, asked as a host asks it
```
