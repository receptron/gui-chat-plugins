// How the Avatar Library is part of the one site: its pages, its preview, its
// API and files, the avatars and motions that were there before it, and what
// ShapeScript's server asks of it. All of it is there only where a bucket is
// bound (`avatars`), and its pages only at the address the site shows at.
import type { SiteEnv } from "@gui-chat-plugin/mcp-site";
import {
  ANI_COMMIT,
  HATENA_REF,
  HATENA_REF_010,
  ANI_FILES,
  isAvatarRef,
} from "@gui-chat-plugin/shapescript-mcp";
import { avatarPage } from "./avatarPage";
import { avatars, type AvatarBucket } from "./avatars";

export type LibraryEnv = SiteEnv & {
  /** The private bucket avatars are kept in. Left out, there is no library. */
  avatars?: AvatarBucket;
  /** The page a file is looked at in (shapescript-mcp's
   *  `avatar-preview.html`). */
  avatarPreview?: () => Promise<string>;
  /** `ShareEnv.origin`. */
  origin?: string;
};

/** Where the avatar and motions ShapeScript began with are fetched from
 *  (shapescript-mcp's `ANI_BASE`), and so the one address they answer at. */
const MEDIA_ORIGIN = "https://share.mulmocast.com";
const MEDIA = new Map(
  [...ANI_FILES, "credits.txt"].map((file) => [
    `/assets/${ANI_COMMIT}/vrm/${file}`,
    `assets/${ANI_COMMIT}/vrm/${file}`,
  ]),
);

MEDIA.set(
  "/assets/hatena/0.1.0/HatenaSensei.vrm",
  "assets/hatena/0.1.0/HatenaSensei.vrm",
);
MEDIA.set("/" + HATENA_REF_010, "assets/hatena/0.1.0/HatenaSensei.vrm");
MEDIA.set("/" + HATENA_REF, "assets/hatena/0.1.1/HatenaSensei.vrm");
const PREVIEW_CSP =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob:; connect-src blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";

const notFound = (): Response => new Response("not found", { status: 404 });
const reads = (request: Request): boolean =>
  request.method === "GET" || request.method === "HEAD";

/** A file of `MEDIA`, from the bucket and nowhere else. Its address names the
 *  commit it was read at, so it never changes. */
async function media(
  request: Request,
  bucket: AvatarBucket | undefined,
  key: string,
): Promise<Response> {
  const object = await bucket?.get(key);
  if (!object) return notFound();
  const head = request.method === "HEAD";
  if (head) await object.body.cancel();
  return new Response(head ? null : object.body, {
    headers: {
      "content-type": key.endsWith(".txt")
        ? "text/plain; charset=utf-8"
        : "model/gltf-binary",
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
    },
  });
}

async function preview(
  request: Request,
  page: () => Promise<string>,
): Promise<Response> {
  return new Response(request.method === "HEAD" ? null : await page(), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": PREVIEW_CSP,
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
    },
  });
}

/** Answers what is the library's; null for anything else, which the site
 *  answers as it did before there was one. */
export async function library(
  request: Request,
  env: LibraryEnv,
): Promise<Response | null> {
  const url = new URL(request.url);
  const key = MEDIA.get(url.pathname);
  if (key && url.origin === MEDIA_ORIGIN && reads(request))
    return media(request, env.avatars, key);
  if (!env.avatars) return null;
  if (env.origin && url.origin !== new URL(env.origin).origin) return null;
  if (url.pathname === "/avatar-preview")
    return env.avatarPreview && reads(request)
      ? preview(request, env.avatarPreview)
      : null;
  if (
    /^\/api\/avatars(\/|$)/.test(url.pathname) ||
    (url.pathname.startsWith("/avatars/") && url.pathname.endsWith(".vrm"))
  )
    return avatars(request, env);
  return avatarPage(request);
}

interface Listed {
  ref?: unknown;
  visibility?: unknown;
}

/** What ShapeScript's server asks of the library (`McpEnv.searchAvatars` and
 *  `checkAvatar`): the public API, asked with nobody signed in, so that
 *  nothing private is ever told to an assistant. Empty where there is no
 *  library. `origin` is where the site is. */
export function libraryCalls(
  env: LibraryEnv,
  origin: string,
): {
  searchAvatars?: (query: string, id?: string) => Promise<{ items: Listed[] }>;
  checkAvatar?: (ref: string) => Promise<boolean>;
} {
  if (!env.avatars || !env.db) return {};

  const listed = async (
    path: string,
    visible: readonly unknown[],
  ): Promise<{ items: Listed[] }> => {
    const answered = await avatars(new Request(new URL(path, origin)), env);
    // (An id of which nothing may be seen.)
    if (answered?.status === 404) return { items: [] };
    if (!answered?.ok) throw new Error("the avatar library did not answer");
    const { items } = (await answered.json()) as { items: Listed[] };
    return { items: items.filter((one) => visible.includes(one.visibility)) };
  };

  // An unlisted avatar is for whoever has its id: listed by id, never found.
  const versions = async (id: string): Promise<{ items: Listed[] }> =>
    /^[0-9a-f]{16}$/.test(id)
      ? listed(`/api/avatars/${id}`, ["public", "unlisted"])
      : { items: [] };

  return {
    searchAvatars: (query, id) =>
      id === undefined
        ? listed(`/api/avatars?q=${encodeURIComponent(query)}`, ["public"])
        : versions(id),
    checkAvatar: async (ref) =>
      ref === HATENA_REF ||
      ref === HATENA_REF_010 ||
      (isAvatarRef(ref) &&
        (await versions(ref.split("/")[1] ?? "")).items.some(
          (one) => one.ref === ref,
        )),
  };
}
