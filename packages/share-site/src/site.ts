// The one site: what is made with these assistants' MCP servers — a 3D
// model with ShapeScript's, and whatever comes next with its own — is shared
// here by one account, and a maker's page shows all of theirs.
//
// The site began as ShapeScript's alone, at shapescript.mulmocast.com, with
// its MCP server at /mcp and a model at /shapes/<handle>/<id>. Both still
// answer: the server where the hosts that have its address call it, and a
// model's old address by sending whoever opens it on to the one it has now.
//
// The 3D server is one server at three paths: /mcp/mulmo3d (the one a new
// host is given), /mcp/shapescript and /mcp. None is sent on to another: a
// host is connected to the address it has, and a token is for that address.
import { voice, type VoiceService } from "./yomiscript";
import {
  site as around,
  loadDraft,
  userOf,
  type Kind,
  type Site,
} from "@gui-chat-plugin/mcp-site";
import {
  serve,
  draftPartMaps,
  shapeKind,
  partsCatalog,
  PARTS_API,
  type McpEnv,
} from "@gui-chat-plugin/shapescript-mcp";
import type { AvatarBucket } from "./avatars";
import { library, libraryCalls } from "./library";

/** What a deployment gives: a database, an X app, whoever runs the site
 *  (`SiteEnv`), and each kind's own. Not a renderer (`McpEnv.animation`): the
 *  site draws nothing on a server, and `answer` drops one it is handed. */
export type ShareEnv = Omit<
  McpEnv,
  "site" | "view" | "searchAvatars" | "checkAvatar" | "animation"
> & {
  /** ShapeScript's view (`@gui-chat-plugin/shapescript-mcp/view.html`). */
  shapescriptView: () => Promise<string>;
  /** The address what is shared is shown at, where the site is reached at
   *  more than one ("https://share.mulmocast.com"). */
  origin?: string;
  /** The Avatar Library's bucket. Left out, the site has no library. */
  avatars?: AvatarBucket;
  /** The page an avatar is looked at in
   *  (`shapescript-mcp/dist/avatar-preview.html`). */
  avatarPreview?: () => Promise<string>;
  yomiscript?: VoiceService;
};

export const YOMISCRIPT = "/mcp/yomiscript";
/** Where the 3D server is, for a host connected from now on: the path with
 *  the name people read (`MULMO3D`). */
export const MULMO3D_PATH = "/mcp/mulmo3d";
/** Where it was before it was called Mulmo3D; and where it was when the site
 *  was ShapeScript's alone. Both answer as they did, for the hosts that have
 *  them. */
export const SHAPESCRIPT = "/mcp/shapescript";
export const SHAPESCRIPT_BEFORE = "/mcp";
/** Every path the 3D server answers at: the same server and the same view
 *  at each, and each a resource of its own (a token got at one is not taken
 *  at another). */
const MULMO3D_PATHS: readonly string[] = [
  MULMO3D_PATH,
  SHAPESCRIPT,
  SHAPESCRIPT_BEFORE,
];

/** What the 3D server is called where people read its name (a host's
 *  connector list, the front page). Its tools, its scopes, what it says it
 *  is (`serverInfo.name`) and its two earlier addresses keep the name it
 *  began with, ShapeScript: hosts have them. */
export const MULMO3D = "Mulmo3D";

/** The site, as the parts that sign people in and keep what they share are
 *  told of it. */
export const siteOf = (
  kinds: readonly Kind[],
  origin?: string,
  withVoice = false,
): Site => ({
  name: "Mulmocast",
  tools: [{ path: "/avatars", label: "Avatar Library" }],
  about:
    "Things made by talking with an assistant — 3D models to begin with — and shared at an address of their own.",
  source: "https://github.com/receptron/gui-chat-plugins",
  scope: "works:share",
  // (What ShapeScript's hosts were given when the site was its alone.)
  formerScopes: ["shapes:share"],
  // (The letters the site began with: changed, everybody is signed out and
  // every host has to be connected again.)
  key: "ss",
  ...(origin ? { origin } : {}),
  servers: [
    {
      path: MULMO3D_PATH,
      name: MULMO3D,
      about:
        "3D models written as text, shown in the conversation to turn, read and download as USDZ, GLB or STL.",
    },
    // Kept for the hosts that have it. With no `about` it is not on the front
    // page, which gives the 3D server's address once.
    { path: SHAPESCRIPT, name: MULMO3D },
    ...(withVoice
      ? [
          {
            path: YOMISCRIPT,
            name: "YomiScript",
            about:
              "Speak Japanese in the conversation with contextual readings and browser synthesis.",
          },
        ]
      : []),
    // Kept for the hosts that have it: not offered to a new one.
    // It is also what a host means that names no server, as it was then:
    // the only one that is (`unnamed`), whichever is offered first.
    { path: SHAPESCRIPT_BEFORE, name: MULMO3D, unnamed: true },
  ],
  kinds,
  consent: {
    en: {
      ask: (client, handle) =>
        `Let ${client} share what you make with it on Mulmocast as ${handle}?`,
      what: "It will be able to publish the things you ask it to (a 3D model, for one), under your name and under CC BY 4.0, and to replace one you already shared here with a newer one (the older is not kept). It cannot read anything else of yours, and cannot post for you on X.",
      blocked: "This account cannot share here.",
    },
    ja: {
      ask: (client, handle) =>
        `${client} が、そこで作ったものを ${handle} として Mulmocast に公開することを許可しますか?`,
      what: "あなたが頼んだもの(たとえば 3D モデル)を、あなたの名前で、CC BY 4.0 のもとに公開できるようになります。ここで公開済みのものを新しいものに置き換えることもできます(古いものは残りません)。それ以外のあなたの情報を読むことも、X に投稿することもできません。",
      blocked: "このアカウントはここで公開できません。",
    },
  },
});

/** Answers every request to the site: its MCP servers, and everything
 *  around them. */
export async function answer(
  request: Request,
  env: ShareEnv,
): Promise<Response> {
  const own = await library(request, env);
  if (own) return own;
  // (The library's own are not the server's, nor the rest of the site's.)
  const {
    shapescriptView,
    origin,
    avatars: _bucket,
    avatarPreview: _preview,
    yomiscript,
    // Never the 3D server's, whoever hands one in: with none it offers
    // neither `render_frames` nor `animationReview`, and asks no browser.
    animation: _renderer,
    ...rest
  } = env as ShareEnv & { animation?: unknown };
  const kind = shapeKind(shapescriptView);
  const site = siteOf([kind], origin, !!yomiscript);
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (
    request.method === "GET" &&
    /^\/movie\/open(?:\/[A-Za-z0-9]{12})?$/.test(path)
  ) {
    const html = (await shapescriptView()).replace(
      "<body>",
      "<body data-movie>",
    );
    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": kind.csp,
        "referrer-policy": "no-referrer",
        "cache-control": "no-store",
        "x-frame-options": "DENY",
        "x-robots-tag": "noindex",
      },
    });
  }
  const movie = /^\/api\/movie\/([A-Za-z0-9]{12})$/.exec(path);
  if (movie && request.method === "GET" && rest.db) {
    const headers = {
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    };
    const user = await userOf(request, rest, site);
    if (!user) return new Response(null, { status: 401, headers });
    const draft = await loadDraft(rest.db, user, kind, movie[1]);
    if (typeof draft === "string" || user.blocked)
      return new Response(null, { status: 404, headers });
    // Resolve public pinned maps only after checking draft ownership. A
    // withdrawn part must never turn into a private asset URL or a later version.
    if (draft.source && /\bimport\b/.test(draft.source)) {
      try {
        const partMaps = await draftPartMaps(
          rest.db,
          (origin ?? new URL(request.url).origin).replace(/\/$/, ""),
          draft.source,
          draft.script,
        );
        if (partMaps) return Response.json({ ...draft, partMaps }, { headers });
      } catch {
        return new Response(null, { status: 404, headers });
      }
    }
    return Response.json(draft, { headers });
  }
  // The part catalog, for a reader that is no MCP host (the Mulmo3D CLI):
  // what `search_parts` and `get_part` answer anybody, asked of nobody in
  // particular. No sign-in, and nothing a signed-in reader would get more of.
  if (path === PARTS_API)
    return partsCatalog(request, {
      ...(rest.db ? { db: rest.db } : {}),
      ...(rest.textureStore ? { textureStore: rest.textureStore } : {}),
    });
  if (path === YOMISCRIPT)
    return yomiscript
      ? voice(request, yomiscript)
      : new Response("not found", { status: 404 });
  if (MULMO3D_PATHS.includes(path))
    return serve(request, {
      ...rest,
      ...libraryCalls(env, origin ?? new URL(request.url).origin),
      view: shapescriptView,
      site,
      // The hosted 3D server requires sign-in at all three paths. A request
      // with no token gets 401 before its body is read, and every tool
      // declares oauth2 only.
      mustSignIn: true,
    });
  return (
    (await around(request, rest, site)) ??
    new Response("not found", { status: 404 })
  );
}
