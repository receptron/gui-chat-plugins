// The site on Cloudflare Workers: `yarn deploy` (after signing in with
// `wrangler login`). Each kind's view is one HTML file, bundled into the
// worker as text (wrangler.toml), so nothing else is hosted.
//
// A D1 database is bound as `DB` and the Avatar Library's R2 bucket as
// `AVATARS`; `X_CLIENT_ID` and `X_CLIENT_SECRET` are the
// X app people sign in through, and `ADMIN_TOKEN` is whoever runs the site.
// `SHARE_ORIGIN` is the address what is shared is shown at: the worker
// answers at more than one (wrangler.toml).
import type { Database } from "@gui-chat-plugin/mcp-site";
import { tidy } from "@gui-chat-plugin/mcp-site";
import { serviceAnimationHost } from "@gui-chat-plugin/shapescript-mcp";
import avatarPreview from "../../shapescript-mcp/dist/avatar-preview.html";
import shapescriptView from "../../shapescript-mcp/dist/view.html";
import type { AvatarBucket } from "../src/avatars";
import { answer, type ShareEnv } from "../src/site";

interface Bindings {
  DB?: Database;
  /** Optional: without it the site has no Avatar Library. */
  AVATARS?: AvatarBucket;
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  ADMIN_TOKEN?: string;
  SHARE_ORIGIN?: string;
  /** Optional: a service of the deployment's own that draws a model in a
   *  browser (a service binding). wrangler.toml binds none. */
  ANIMATION?: { fetch: (request: Request) => Promise<Response> };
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
      avatarPreview: async () => avatarPreview,
      ...(bindings.AVATARS ? { avatars: bindings.AVATARS } : {}),
      ...(bindings.SHARE_ORIGIN ? { origin: bindings.SHARE_ORIGIN } : {}),
      ...(bindings.DB ? { db: bindings.DB } : {}),
      ...(bindings.X_CLIENT_ID ? { xClientId: bindings.X_CLIENT_ID } : {}),
      ...(bindings.X_CLIENT_SECRET
        ? { xClientSecret: bindings.X_CLIENT_SECRET }
        : {}),
      ...(bindings.ADMIN_TOKEN ? { adminToken: bindings.ADMIN_TOKEN } : {}),
      ...(bindings.ANIMATION
        ? { animation: serviceAnimationHost(bindings.ANIMATION) }
        : {}),
    };
    return answer(request, env);
  },
};
