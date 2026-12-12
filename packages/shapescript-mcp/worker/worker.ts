// The server on Cloudflare Workers: `yarn deploy` (after signing in with
// `wrangler login`). The view is this package's one HTML file, bundled into
// the worker as text (wrangler.toml), so nothing else is hosted.
import { serve } from "../src/index";
import view from "../dist/view.html";

const ABOUT =
  "ShapeScript MCP server. Add <this origin>/mcp as a custom MCP server in ChatGPT or Claude (no authentication).";

export default {
  fetch(request: Request): Promise<Response> | Response {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp" || pathname === "/mcp/")
      return serve(request, { view: async () => view });
    if (pathname === "/")
      return new Response(ABOUT, {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    return new Response("not found", { status: 404 });
  },
};
