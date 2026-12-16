// The site on Cloudflare Workers: `yarn deploy` (after signing in with
// `wrangler login`). Each kind's view is one HTML file, bundled into the
// worker as text (wrangler.toml), so nothing else is hosted.
//
// A D1 database is bound as `DB`; `X_CLIENT_ID` and `X_CLIENT_SECRET` are the
// X app people sign in through, and `ADMIN_TOKEN` is whoever runs the site.
// `SHARE_ORIGIN` is the address what is shared is shown at: the worker
// answers at more than one (wrangler.toml).
import type { Database } from "@gui-chat-plugin/mcp-site";
import { tidy } from "@gui-chat-plugin/mcp-site";
import shapescriptView from "../../shapescript-mcp/dist/view.html";
import type { Assets } from "../src/ani";
import { answer, type ShareEnv } from "../src/site";

interface Bindings {
  DB?: Database;
  ASSETS?: Assets;
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  ADMIN_TOKEN?: string;
  SHARE_ORIGIN?: string;
}

export default {
  // Once a day (wrangler.toml), whether or not anybody calls: drafts past
  // their two days go.
  async scheduled(_event: unknown, bindings: Bindings): Promise<void> {
    if (bindings.DB) await tidy(bindings.DB);
  },
  async fetch(request: Request, bindings: Bindings): Promise<Response> {
    const env: ShareEnv = {
      shapescriptView: async () => shapescriptView,
      ...(bindings.SHARE_ORIGIN ? { origin: bindings.SHARE_ORIGIN } : {}),
      ...(bindings.DB ? { db: bindings.DB } : {}),
      ...(bindings.ASSETS ? { assets: bindings.ASSETS } : {}),
      ...(bindings.X_CLIENT_ID ? { xClientId: bindings.X_CLIENT_ID } : {}),
      ...(bindings.X_CLIENT_SECRET
        ? { xClientSecret: bindings.X_CLIENT_SECRET }
        : {}),
      ...(bindings.ADMIN_TOKEN ? { adminToken: bindings.ADMIN_TOKEN } : {}),
    };
    return answer(request, env);
  },
};
