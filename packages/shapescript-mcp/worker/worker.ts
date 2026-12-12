// The server on Cloudflare Workers: `yarn deploy` (after signing in with
// `wrangler login`). The view is this package's one HTML file, bundled into
// the worker as text (wrangler.toml), so nothing else is hosted.
//
// With a D1 database bound as `DB` it keeps shared models, and with an X
// app's id (`X_CLIENT_ID`, and `X_CLIENT_SECRET` for a web app) people sign
// in and share them; `ADMIN_TOKEN` is whoever runs the site. With none of
// these it shows models and keeps nothing.
import { serve, site, tidy, type Database, type McpEnv } from "../src/index";
import view from "../dist/view.html";

interface Bindings {
  DB?: Database;
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  ADMIN_TOKEN?: string;
}

export default {
  // Once a day (wrangler.toml), whether or not anybody calls: drafts past
  // their two days go.
  async scheduled(_event: unknown, bindings: Bindings): Promise<void> {
    if (bindings.DB) await tidy(bindings.DB);
  },
  async fetch(request: Request, bindings: Bindings): Promise<Response> {
    const env: McpEnv = {
      view: async () => view,
      ...(bindings.DB ? { db: bindings.DB } : {}),
      ...(bindings.X_CLIENT_ID ? { xClientId: bindings.X_CLIENT_ID } : {}),
      ...(bindings.X_CLIENT_SECRET
        ? { xClientSecret: bindings.X_CLIENT_SECRET }
        : {}),
      ...(bindings.ADMIN_TOKEN ? { adminToken: bindings.ADMIN_TOKEN } : {}),
    };
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp" || pathname === "/mcp/") return serve(request, env);
    return (
      (await site(request, env)) ?? new Response("not found", { status: 404 })
    );
  },
};
