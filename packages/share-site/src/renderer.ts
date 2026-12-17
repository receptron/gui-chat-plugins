// The browser that draws a model in motion, where the deployment has one: a
// service binding (`ANIMATION`), or else a renderer of its own at an HTTPS
// address (shapescript-mcp's scripts/renderServer.ts), named by the secrets
// `ANIMATION_URL` and `ANIMATION_TOKEN`. With neither there is none.
import {
  serviceAnimationHost,
  type AnimationHost,
} from "@gui-chat-plugin/shapescript-mcp";

export interface RendererBindings {
  ANIMATION?: { fetch: (request: Request) => Promise<Response> };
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

export function animationOf(
  { ANIMATION, ANIMATION_URL, ANIMATION_TOKEN }: RendererBindings,
  send: (address: string, init: RequestInit) => Promise<Response> = (
    address,
    init,
  ) => fetch(address, init),
): AnimationHost | undefined {
  if (ANIMATION) return serviceAnimationHost(ANIMATION);
  const address = ANIMATION_URL ? httpsAddress(ANIMATION_URL) : undefined;
  // (The renderer refuses a shorter one.)
  if (!address || !ANIMATION_TOKEN || ANIMATION_TOKEN.length < 32)
    return undefined;
  return serviceAnimationHost({
    fetch: async (request) => {
      const headers = new Headers(request.headers);
      headers.set("authorization", `Bearer ${ANIMATION_TOKEN}`);
      // A redirect is an error, so the token and the job go nowhere else.
      // (Workers has no `redirect: "error"`: it is not followed, and refused.)
      const answered = await send(address, {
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
        throw new Error("the animation service answered with a redirect");
      return answered;
    },
  });
}
