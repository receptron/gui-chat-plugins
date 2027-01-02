// What a deployment gives the server, and what the server is to a site
// that keeps what people share (@gui-chat-plugin/mcp-site): one of its
// kinds, the 3D model.
import type { Database, Kind, Site, SiteEnv } from "@gui-chat-plugin/mcp-site";
import type { TextureAssets } from "@gui-chat-plugin/shapescript";
import { PartError, pinnedPartFiles, resolveStream } from "../parts";
import { ANI_ORIGIN } from "../ani";
import type { AnimationHost } from "../animation";

/** What a deployment gives the server. */
export interface Env extends SiteEnv {
  /** The view's page (this package's `view.html`), read however the
   *  deployment keeps files. */
  view: () => Promise<string>;
  /** Origins the view may load from and call, for a deployment whose view is
   *  not the one self-contained file. The shipped view needs none. */
  viewDomains?: readonly string[];
  /** The origins a browser page may call the MCP server from. A request that
   *  names another `Origin` is refused (403); one that names none — an
   *  assistant's host calling from its own servers — is always taken. Left
   *  out, any page may call. */
  allowedOrigins?: readonly string[];
  /** The site this server is one of the servers of, where models are shared:
   *  it has the 3D model among its kinds (`shapeKind`). With it and `db` a
   *  shared model is opened; with an X app too, one is shared. Without it
   *  the server shows models and keeps nothing. */
  site?: Site;
  /** The pictures a script's `texture "name"` may draw, by name: pixels the
   *  deployment holds in memory (`TextureAsset`). A script reaches no other
   *  picture. Those a shown model uses go to the view with it
   *  (`_meta.shape.textures`), up to `MOST_VIEW_TEXTURE_BYTES` of pixels. */
  textures?: TextureAssets;
  /** A real browser to look at a model while it moves (src/animation.ts).
   *  With it `render_frames` and `check_shapescript`'s `animationReview` are
   *  offered; without it, neither. */
  animation?: AnimationHost;
  /** How a host's file is read (`frontImage`, `sideImage`: only from the
   *  host's own file service). Defaults to the platform's `fetch`; a test
   *  gives its own, so that none is made. */
  fetch?: typeof fetch;
}

/** The 3D model as a site keeps it: `Kind.key`. Never changed. */
export const SHAPE = "shape";

// Only the hashed, deployment-owned module may extend the page policy.
declare const __GPU_VIEW_URL__: string;
const gpuScript =
  typeof __GPU_VIEW_URL__ === "string" &&
  /^https:\/\/share\.mulmocast\.com\/mulmo3d\/view-[a-f0-9]{16}\.mjs$/.test(
    __GPU_VIEW_URL__,
  )
    ? " " + __GPU_VIEW_URL__
    : "";

/**
 * The 3D model as one of a site's kinds. `view` is this package's
 * `view.html`: a shared model's own page is that page too, with the model in
 * it.
 */
export const shapeKind = (view: () => Promise<string>): Kind => ({
  key: SHAPE,
  one: "3D model",
  many: "3D models",
  madeWith: "Mulmo3D",
  describes: "A 3D model to turn, read and download",
  page: view,
  async pageData(db, work, origin) {
    // Streaming works keep the pinned source in both columns, with no
    // bundled maps. Recheck public visibility before serving the manifest.
    if (work.assetKey || !work.source) return undefined;
    // Shared by its imports' pins, with no copy of their files (a terrain
    // part beside textured parts): the page is told where those versions
    // keep them. A work whose imports give no file is shown as it is kept,
    // whatever became of its parts.
    if (work.source !== work.script)
      return /texture\.png|part-\d+\.png|terrain/.test(work.script)
        ? pinnedPartFiles(db, origin, work.source, work.script).then(
            (files) => files && { script: work.script, ...files },
            () => undefined,
          )
        : undefined;
    try {
      const stream = await resolveStream(db, work.source, origin);
      return stream ? { script: stream.script, stream } : null;
    } catch (error) {
      if (error instanceof PartError) return null;
      throw error;
    }
  },
  // The page is one file: its script and style are in it. It asks this site
  // (who is signed in, a report) and fetches the avatars' and motions' files
  // from `ANI_ORIGIN`, which may be another of this site's addresses. The
  // speech Worker (a blob:) imports its modules from under `/yomi/v2/` there.
  csp: `default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: ${ANI_ORIGIN}/yomi/v2/${gpuScript}; style-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${ANI_ORIGIN} data: blob:; worker-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
});

/** Where this deployment keeps shared models: the site, the kind as the
 *  site has it, and the database. Null where it keeps none. */
export const sharingOf = (
  env: Env,
): { site: Site; kind: Kind; db: Database } | null => {
  const kind = env.site?.kinds.find((one) => one.key === SHAPE);
  return env.site && kind && env.db
    ? { site: env.site, kind, db: env.db }
    : null;
};
