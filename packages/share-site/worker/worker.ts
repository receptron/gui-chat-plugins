import {
  textureResponse,
  sweepTextures,
  textureStore,
  type TextureBindings,
} from "../src/textureStore";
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
import { assetsCli } from "@gui-chat-plugin/shapescript-mcp";
import avatarPreview from "../../shapescript-mcp/dist/avatar-preview.html";
import shapescriptView from "../../shapescript-mcp/dist/view.html";
import type { AvatarBucket } from "../src/avatars";
import { answer, YOMISCRIPT, type ShareEnv } from "../src/site";
import { animationOf, yomiOf, type RendererBindings } from "../src/renderer";

import { yomiAsset } from "../src/yomiAssets";

interface Bindings extends RendererBindings, TextureBindings {
  ASSETS: { fetch(url: string): Promise<Response> };
  DB?: Database;
  /** Optional: without it the site has no Avatar Library. */
  AVATARS?: AvatarBucket;
  X_CLIENT_ID?: string;
  X_CLIENT_SECRET?: string;
  ADMIN_TOKEN?: string;

  YOMI_ORIGIN?: string;
  YOMI_LIMIT?: {
    limit(input: { key: string }): Promise<{ success: boolean }>;
  };
  YOMI_SERVICE_KEY?: string;
}

export default {
  // Once a day (wrangler.toml), whether or not anybody calls: drafts past
  // their two days go.
  async scheduled(_event: unknown, bindings: Bindings): Promise<void> {
    if (bindings.DB) {
      await tidy(bindings.DB);
      await sweepTextures(bindings.DB, bindings.TEXTURES);
    }
  },
  async fetch(request: Request, bindings: Bindings): Promise<Response> {
    if (new URL(request.url).pathname.startsWith("/api/textures/"))
      return textureResponse(request, bindings);
    const speech = await yomiAsset(
      request,
      bindings.AVATARS,
      bindings.SHARE_ORIGIN,
    );
    if (speech) return speech;
    // Optional (src/renderer.ts): wrangler.toml names none.
    const animation = animationOf(bindings);
    if (
      bindings.YOMI_LIMIT &&
      new URL(request.url).pathname.replace(/\/+$/, "") === YOMISCRIPT
    ) {
      const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await bindings.YOMI_LIMIT.limit({ key });
      if (!success)
        return new Response(null, {
          status: 429,
          headers: { "Retry-After": "60" },
        });
    }
    // Off unless the `YOMI` secret is "on" or "view".
    const yomi = yomiOf(bindings);
    const env: ShareEnv = {
      fontFetch: (url) => bindings.ASSETS.fetch(url),
      textureStore: textureStore(bindings),
      // The Mulmo3D CLI and its skill are static files (public/mulmo3d,
      // written by `yarn kit`), read here only when a host asks for a chunk:
      // they are never part of this script.
      cli: assetsCli({
        fetch: (path) => bindings.ASSETS.fetch(`https://assets.local${path}`),
        origin: bindings.SHARE_ORIGIN ?? new URL(request.url).origin,
      }),
      ...(bindings.YOMI_ORIGIN && bindings.YOMI_SERVICE_KEY
        ? {
            yomiscript: {
              origin: bindings.YOMI_ORIGIN,
              key: bindings.YOMI_SERVICE_KEY,
            },
          }
        : {}),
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
      ...(animation ? { animation } : {}),
      ...(yomi ? { yomi } : {}),
    };
    return answer(request, env);
  },
};
