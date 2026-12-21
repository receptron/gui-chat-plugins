// Speech made in the view (`YOMI` "view"): the site only asks YomiScript's MCP
// server for a plan of each line, and the view makes the sound of the plan.
// The server is asked at an origin of its own (`YOMI_ORIGIN`) with a service
// key: this worker serves `/mcp/yomiscript` on the site's addresses itself, and
// does not fetch from itself. Only the words and the key are sent. Nothing of a
// job is logged.
import { readerLine, type YomiSpoken } from "@gui-chat-plugin/shapescript-mcp";

export type YomiPlan =
  | { version: 2; ys: string; text: string; reading: string }
  | {
      version: 1;
      ys: string;
      ids: number[];
      steps: number[];
    };

export type Send = (address: string, init: RequestInit) => Promise<Response>;

export interface YomiPlanServer {
  address: string;
  key: string;
}

/** The addresses this worker answers at (worker/wrangler.toml). */
const OWN_HOSTS = new Set(["share.mulmocast.com", "shapescript.mulmocast.com"]);

const PLAN_MILLISECONDS = 30_000;
const MOST_LINES = 10;
const MOST_JOB_BYTES = 32 * 1024;
const MOST_ANSWER_BYTES = 2 * 1024 * 1024;

/** `/mcp` at `origin`, where that is a bare HTTPS origin of somewhere else and
 *  there is a key; else none. */
export function yomiPlanServer(
  origin: string | undefined,
  key: string | undefined,
): YomiPlanServer | undefined {
  if (!origin || !key) return undefined;
  try {
    const url = new URL(origin);
    // Compared as written, so that nothing the parser drops gets by: empty
    // credentials, `?`, `#`, a path of dots.
    const bare = origin === url.origin || origin === `${url.origin}/`;
    if (url.protocol !== "https:" || !bare) return undefined;
    if (OWN_HOSTS.has(url.hostname.replace(/\.$/, ""))) return undefined;
    return { address: new URL("/mcp", url.origin).href, key };
  } catch {
    return undefined;
  }
}

/** Whether an answer asked for with `redirect: "manual"` was a redirect.
 *  (Workers has no `redirect: "error"`.) */
export const redirected = (answered: Response): boolean =>
  answered.type === "opaqueredirect" ||
  (answered.status >= 300 && answered.status < 400);

async function textWithin(answered: Response): Promise<string> {
  const reader = answered.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > MOST_ANSWER_BYTES) {
      await reader.cancel();
      throw new Error("the speech plans are too large");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

const numbers = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((one) => Number.isFinite(one));

/** The fields a view is given, and no other. */
function planOf(value: unknown): YomiPlan {
  const { version, ys, ids, steps } = (value ?? {}) as Record<string, unknown>;
  if (
    version === 2 &&
    typeof ys === "string" &&
    ids === undefined &&
    steps === undefined
  ) {
    const { text, reading } = value as Record<string, unknown>;
    if (typeof text === "string" && typeof reading === "string")
      return { version, ys, text, reading };
  }
  if (version !== 1 || typeof ys !== "string" || !numbers(ids))
    throw new Error("the speech server answered a plan of another shape");
  if (!numbers(steps))
    throw new Error("the speech server answered a plan of another shape");
  return { version, ys, ids, steps };
}

/** A plan for each line, in order. It throws when any line has none. */
export const viewYomiHost =
  (server: YomiPlanServer, send: Send, milliseconds = PLAN_MILLISECONDS) =>
  async (lines: YomiSpoken[]): Promise<YomiPlan[]> => {
    if (!lines.length || lines.length > MOST_LINES)
      throw new Error("not 1 to 10 lines of speech");
    if (lines.length > 5) {
      const batch = viewYomiHost(server, send, milliseconds);
      const first = await batch(lines.slice(0, 5));
      return first.concat(await batch(lines.slice(5)));
    }
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "speak_japanese",
        arguments: {
          lines: lines.map(readerLine),
        },
      },
    });
    if (new TextEncoder().encode(body).length > MOST_JOB_BYTES)
      throw new Error("the lines of speech are too large");
    // No cookie or authorization of anybody's goes with it, only the key.
    const answered = await send(server.address, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "X-Yomi-Service-Key": server.key,
      },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(milliseconds),
    });
    if (redirected(answered))
      throw new Error("the speech server answered with a redirect");
    if (answered.status !== 200)
      throw new Error(`the speech server answered ${answered.status}`);
    const message = JSON.parse(await textWithin(answered)) as {
      result?: { isError?: unknown; _meta?: { plans?: unknown } };
    } | null;
    const plans = message?.result?._meta?.plans;
    if (
      message?.result?.isError ||
      !Array.isArray(plans) ||
      plans.length !== lines.length
    )
      throw new Error("the speech server answered no plan for each line");
    return plans.map(planOf);
  };
