// The browser that draws a model in motion, where the deployment has one: a
// service binding (`ANIMATION`), or else a renderer of its own at an HTTPS
// address (shapescript-mcp's scripts/renderServer.ts), named by the secrets
// `ANIMATION_URL` and `ANIMATION_TOKEN`. With neither there is none.
// Speech (`yomi`) is the same HTTPS renderer's `/yomi`, only where `YOMI` is
// "on".
import {
  serviceAnimationHost,
  serviceYomiHost,
  type AnimationHost,
  type YomiHost,
} from "@gui-chat-plugin/shapescript-mcp";

export interface RendererBindings {
  ANIMATION?: { fetch: (request: Request) => Promise<Response> };
  ANIMATION_URL?: string;
  ANIMATION_TOKEN?: string;
  /** "on" to have `ANIMATION_URL`'s renderer synthesize speech. */
  YOMI?: string;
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

type Send = (address: string, init: RequestInit) => Promise<Response>;

const plainly: Send = (address, init) => fetch(address, init);

/** The HTTPS renderer at `path` under its address, where both secrets are
 *  there and safe. */
function privately(
  { ANIMATION_URL, ANIMATION_TOKEN }: RendererBindings,
  send: Send,
  path = "",
): { fetch: (request: Request) => Promise<Response> } | undefined {
  const base = ANIMATION_URL ? httpsAddress(ANIMATION_URL) : undefined;
  // (The renderer refuses a shorter one.)
  if (!base || !ANIMATION_TOKEN || ANIMATION_TOKEN.length < 32)
    return undefined;
  const url = new URL(base);
  if (path) url.pathname = `${url.pathname.replace(/\/+$/, "")}/${path}`;
  return {
    fetch: async (request) => {
      const headers = new Headers(request.headers);
      headers.set("authorization", `Bearer ${ANIMATION_TOKEN}`);
      // A redirect is an error, so the token and the job go nowhere else.
      // (Workers has no `redirect: "error"`: it is not followed, and refused.)
      const answered = await send(url.href, {
        method: request.method,
        headers,
        body: await request.text(),
        signal: request.signal,
        redirect: "manual",
      });
      if (
        answered.type === "opaqueredirect" ||
        (answered.status >= 300 && answered.status < 400)
      )
        throw new Error("the renderer answered with a redirect");
      return answered;
    },
  };
}

export function animationOf(
  bindings: RendererBindings,
  send: Send = plainly,
): AnimationHost | undefined {
  if (bindings.ANIMATION) return serviceAnimationHost(bindings.ANIMATION);
  const service = privately(bindings, send);
  return service && serviceAnimationHost(service);
}

export function yomiOf(
  bindings: RendererBindings,
  send: Send = plainly,
): YomiHost | undefined {
  if (bindings.YOMI !== "on") return undefined;
  const service = privately(bindings, send, "yomi");
  return service && serviceYomiHost(service);
}
