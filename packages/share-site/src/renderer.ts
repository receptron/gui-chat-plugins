// The site's speech (`yomi`), by the `YOMI` secret, and nothing drawn: the site
// has no renderer. Where it is "view" the view makes the sound itself, from
// plans asked of the speech server (yomiPlans.ts) at `YOMI_ORIGIN` with
// `YOMI_SERVICE_KEY`. Where it is "on" a speech endpoint makes it: `/yomi`
// under the HTTPS address `ANIMATION_URL`, asked with `ANIMATION_TOKEN`. Those
// two names are from when that server also drew; only its `/yomi` is asked.
// Without its own pair, safely set, a mode gives no speech.
import {
  serviceYomiHost,
  type YomiHost,
} from "@gui-chat-plugin/shapescript-mcp";
import {
  redirected,
  viewYomiHost,
  yomiPlanServer,
  type Send,
} from "./yomiPlans";

export interface YomiBindings {
  /** "on" to have the endpoint at `ANIMATION_URL` synthesize speech, "view" to
   *  have the view do it. */
  YOMI?: string;
  /** For "view": the bare HTTPS origin whose `/mcp` answers speech plans, and
   *  the key it is asked with. */
  YOMI_ORIGIN?: string;
  YOMI_SERVICE_KEY?: string;
  /** For "on" (legacy names): the HTTPS address whose `/yomi` synthesizes
   *  speech, and the token it is asked with. */
  ANIMATION_URL?: string;
  ANIMATION_TOKEN?: string;
}

const httpsAddress = (text: string): string | undefined => {
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
};

const plainly: Send = (address, init) => fetch(address, init);

/** `/yomi` under the HTTPS address, and no other path there, where both
 *  secrets are there and safe. */
function privately(
  { ANIMATION_URL, ANIMATION_TOKEN }: YomiBindings,
  send: Send,
): { fetch: (request: Request) => Promise<Response> } | undefined {
  const base = ANIMATION_URL ? httpsAddress(ANIMATION_URL) : undefined;
  // (The endpoint refuses a shorter one.)
  if (!base || !ANIMATION_TOKEN || ANIMATION_TOKEN.length < 32)
    return undefined;
  const url = new URL(base);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/yomi`;
  return {
    fetch: async (request) => {
      const headers = new Headers(request.headers);
      headers.set("authorization", `Bearer ${ANIMATION_TOKEN}`);
      // A redirect is an error, so the token and the lines go nowhere else.
      // (Workers has no `redirect: "error"`: it is not followed, and refused.)
      const answered = await send(url.href, {
        method: request.method,
        headers,
        body: await request.text(),
        signal: request.signal,
        redirect: "manual",
      });
      if (redirected(answered))
        throw new Error("the speech endpoint answered with a redirect");
      return answered;
    },
  };
}

export function yomiOf(
  bindings: YomiBindings,
  send: Send = plainly,
): YomiHost | undefined {
  if (bindings.YOMI === "view") {
    const server = yomiPlanServer(
      bindings.YOMI_ORIGIN,
      bindings.YOMI_SERVICE_KEY,
    );
    return server && viewYomiHost(server, send);
  }
  if (bindings.YOMI !== "on") return undefined;
  const service = privately(bindings, send);
  return service && serviceYomiHost(service);
}
