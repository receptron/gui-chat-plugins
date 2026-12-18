// The renderer's speech: YomiScript's MCP server makes a plan of each line,
// and its player page's worker makes the sound of a plan, run here in a
// browser of its own. Only where renderServer.ts is asked for it. Nothing of
// a job is logged, and every error's words are ours.
import {
  encodeLineAudio,
  LINE_AUDIO_RATE,
  MAX_LINE_AUDIO_SECONDS,
} from "@gui-chat-plugin/shapescript";
import { readerLine } from "../src/yomi";
import type { YomiHost, YomiSpoken } from "../src/yomi";

export const YOMI_SERVER = "https://share.mulmocast.com/mcp/yomiscript";
export const YOMI_PLAYER =
  "https://yomiscript-mcp-830257137330.asia-northeast1.run.app/player.html";

const PLAN_MILLISECONDS = 30_000;
/** For all of a job's lines. */
const SOUND_MILLISECONDS = 80_000;
const MOST_ANSWER_BYTES = 2 * 1024 * 1024;
const MOST_WAV_BYTES = 4 * 1024 * 1024;
const MOST_SAMPLES = MAX_LINE_AUDIO_SECONDS * LINE_AUDIO_RATE;

export class YomiError extends Error {}

/** The sound of each plan, as samples at 16 kHz. */
export type Synthesize = (plans: object[]) => Promise<number[][]>;

async function textWithin(answered: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of answered.body ?? []) {
    bytes += chunk.length;
    if (bytes > MOST_ANSWER_BYTES)
      throw new YomiError("the plans are too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** A plan for each line. */
async function plansFor(
  lines: YomiSpoken[],
  send: typeof fetch,
): Promise<object[]> {
  const answered = await send(YOMI_SERVER, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "speak_japanese",
        arguments: { lines: lines.map(readerLine) },
      },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(PLAN_MILLISECONDS),
  });
  if (answered.status !== 200)
    throw new YomiError(`the speech server answered ${answered.status}`);
  let message: {
    result?: { isError?: unknown; _meta?: { plans?: unknown } };
  };
  try {
    message = JSON.parse(await textWithin(answered)) as typeof message;
  } catch (cause) {
    if (cause instanceof YomiError) throw cause;
    throw new YomiError("the speech server did not answer JSON");
  }
  const plans = message?.result?._meta?.plans;
  if (
    message?.result?.isError ||
    !Array.isArray(plans) ||
    plans.length !== lines.length ||
    !plans.every((plan) => typeof plan === "object" && plan !== null)
  )
    throw new YomiError("the speech server answered no plan for each line");
  return plans as object[];
}

/** The player page's worker, in a browser used for this job alone. */
const inPlayer: Synthesize = async (plans) => {
  const { default: puppeteer } = await import("puppeteer");
  const browser = await puppeteer.launch({
    protocolTimeout: SOUND_MILLISECONDS + 10_000,
  });
  try {
    const page = await browser.newPage();
    const origin = new URL(YOMI_PLAYER).origin;
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const url = new URL(request.url());
      const allowed =
        url.origin === origin &&
        request.method() === "GET" &&
        !request.redirectChain().length;
      void (allowed ? request.continue() : request.abort()).catch(() => {});
    });
    await page.goto(YOMI_PLAYER, { timeout: PLAN_MILLISECONDS });
    if (page.url() !== YOMI_PLAYER)
      throw new YomiError("the player page is elsewhere");
    // (tsx names functions with a helper the page does not have.)
    await page.evaluate("globalThis.__name = (made) => made");
    return await page.evaluate(
      async (jobs, milliseconds, mostBytes, rate, mostSamples) => {
        const until = Date.now() + milliseconds;
        const sounds: number[][] = [];
        const worker = new Worker("./prosody_worker.mjs", { type: "module" });
        try {
          for (const job of jobs) {
            const wav = await new Promise<Blob>((resolve, reject) => {
              setTimeout(
                () => reject(new Error("timeout")),
                until - Date.now(),
              );
              worker.onerror = () => reject(new Error("worker"));
              worker.onmessage = ({ data }) =>
                data.error || !(data.wav instanceof Blob)
                  ? reject(new Error("no sound"))
                  : resolve(data.wav);
              worker.postMessage(job);
            });
            if (wav.size > mostBytes) throw new Error("too large");
            // (Decoding resamples to the context's rate.)
            const heard = await new OfflineAudioContext(
              1,
              1,
              rate,
            ).decodeAudioData(await wav.arrayBuffer());
            if (heard.length > mostSamples) throw new Error("too long");
            sounds.push(Array.from(heard.getChannelData(0)));
          }
        } finally {
          worker.terminate();
        }
        return sounds;
      },
      plans,
      SOUND_MILLISECONDS,
      MOST_WAV_BYTES,
      LINE_AUDIO_RATE,
      MOST_SAMPLES,
    );
  } finally {
    await browser.close();
  }
};

export function puppeteerYomiHost({
  send = fetch,
  synthesize = inPlayer,
}: { send?: typeof fetch; synthesize?: Synthesize } = {}): YomiHost {
  return async (lines) => {
    const sounds = await synthesize(await plansFor(lines, send));
    if (
      sounds.length !== lines.length ||
      !sounds.every(
        (sound) =>
          sound.length >= LINE_AUDIO_RATE / 20 &&
          sound.length <= MOST_SAMPLES &&
          sound.every(Number.isFinite),
      )
    )
      throw new YomiError("the sound is not one a line may have");
    return sounds.map(encodeLineAudio);
  };
}
