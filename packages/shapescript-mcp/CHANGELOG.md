# Changelog

## 0.2.0

- **Sharing.** A model can be published to a page of its own, `/shapes/<X handle>/<id>`, under
  CC BY 4.0. `site(request, env)` is the site around the MCP server: signing in with X, the
  authorization server an assistant's host signs somebody in through, a shared model's page (the
  view's own page, with a card picture for where its address is posted), a maker's page of models,
  reports, and what whoever runs the site may do. Two tools come with it: `share_shapescript`
  (needs the user signed in and their yes to the licence; `update` keeps the address) and
  `show_shapescript` (opens a shared model and returns its source). It needs `McpEnv.db` and
  `McpEnv.xClientId`; without them the server keeps nothing, as before. Tables in `migrations/`.
- `present_shapescript` answers somebody signed in with a `draft` id, to share by.
- The view links to a shared model's page, and is that page.
- `renderCard`: one view of a model, fitted to a 1200 × 630 card.
- The worker has its D1 database (`shapescript`) and a daily cron that takes away drafts past
  their time.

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
