# Changelog

## 0.1.0

- First version: ShapeScript as an MCP server with an MCP Apps view, for ChatGPT and Claude.
  `serve(request, env)` answers stateless JSON-RPC with three tools — `get_shapescript_guide`,
  `check_shapescript` and `present_shapescript` — and `view.html` is the page a host shows in the
  conversation: the model to turn, its source, and USDZ / GLB / STL downloads. Nothing is saved,
  nobody signs in.
- `worker/` and `yarn deploy`: the server as a Cloudflare Worker.
- A model that builds is answered with a picture of it in four views, drawn on the server without a
  browser (`renderSheet`), so the assistant sees what it made.
- The worker's address is `https://shapescript.mulmocast.com/mcp`.
