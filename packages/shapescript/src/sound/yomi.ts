// The sound of a `dialogue`'s `yomi` plans, made in the page: a worker served
// by share.mulmocast.com takes one plan and answers a WAV, decoded here to the
// µ-law a line's recording is, and kept in memory alone. Nothing is made until
// it is asked for (./index asks from a press of the sound button).
import {
  LINE_AUDIO_RATE,
  MAX_LINE_AUDIO_SECONDS,
  muLawByte,
} from "../shapescript/dialogue";
import { yomiPlanKey, type YomiPlan } from "../shapescript/yomiPlan";

/** The speech worker's module. A deployment's CSP has to allow it, and a
 *  `blob:` worker. */
export const YOMI_WORKER_URL =
  "https://share.mulmocast.com/yomi/v2/prosody_worker.mjs";
/** How long one plan may take: the first also loads the voice. */
const PLAN_MILLISECONDS = 120_000;
const MOST_WAV_BYTES = 4 * 1024 * 1024;
/** Past the most lines a dialogue has, the oldest sound is let go. */
const MOST_KEPT = 128;

export interface YomiWorker {
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  postMessage(plan: YomiPlan): void;
  terminate(): void;
}

export interface YomiVoiceOptions {
  /** Makes the speech worker. */
  worker?: () => YomiWorker;
  /** A WAV as mono samples at `LINE_AUDIO_RATE`. */
  decode?: (wav: Blob) => Promise<Float32Array>;
  /** How long one plan may take. */
  milliseconds?: number;
}

export interface YomiVoices {
  /** The sound made so far, by `yomiPlanKey`: what a viewer builds its model
   *  with (`yomiAudio`), so the mouths follow it. */
  readonly audio: ReadonlyMap<string, Uint8Array>;
  /** Makes the sound of each plan that has none, one at a time, telling
   *  `progress` how many are done. Throws where one cannot be made, or on
   *  `signal`; what was made before stays. */
  say(
    plans: readonly YomiPlan[],
    signal: AbortSignal,
    progress: (done: number, total: number) => void,
  ): Promise<void>;
}

/** The blob worker's source. It imports the hosted module when the first plan
 *  arrives, because a `worker-src blob:` CSP blocks a static import there. The
 *  module replaces `onmessage`, and is then handed that first plan. */
const BOOTSTRAP = `self.onmessage = async function bootstrap(event) {
  try {
    await import(${JSON.stringify(YOMI_WORKER_URL)});
    if (self.onmessage === bootstrap || !self.onmessage) throw Error();
    await self.onmessage(event);
  } catch {
    self.postMessage({ error: "Cannot load the speech engine" });
  }
};`;

/** A module worker of this page's own that imports the hosted one, which a
 *  page of another origin could not start directly. */
function blobWorker(): YomiWorker {
  const url = URL.createObjectURL(
    new Blob([BOOTSTRAP], { type: "text/javascript" }),
  );
  let made: Worker;
  try {
    made = new Worker(url, { type: "module" });
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  const worker: YomiWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (plan) => made.postMessage(plan),
    terminate: () => {
      made.terminate();
      URL.revokeObjectURL(url);
    },
  };
  made.onmessage = (event) => worker.onmessage?.(event);
  made.onerror = (event) => worker.onerror?.(event);
  return worker;
}

async function decodeWav(wav: Blob): Promise<Float32Array> {
  // (Decoding resamples to the context's rate.)
  const heard = await new OfflineAudioContext(
    1,
    1,
    LINE_AUDIO_RATE,
  ).decodeAudioData(await wav.arrayBuffer());
  return heard.getChannelData(0);
}

/** One plan's WAV from the worker. */
const asked = (
  worker: YomiWorker,
  plan: YomiPlan,
  signal: AbortSignal,
  milliseconds: number,
): Promise<Blob> =>
  new Promise((resolve, reject) => {
    const settle = (end: () => void): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", aborted);
      worker.onmessage = null;
      worker.onerror = null;
      end();
    };
    const fail = (why: string): void => settle(() => reject(new Error(why)));
    const aborted = (): void => fail("the speech was cancelled");
    const timer = setTimeout(
      () => fail("the speech took too long: press the sound button to retry"),
      milliseconds,
    );
    signal.addEventListener("abort", aborted);
    worker.onerror = () => fail("the speech could not be loaded");
    worker.onmessage = ({ data }) => {
      const { wav, error } = (data ?? {}) as { wav?: unknown; error?: unknown };
      if (error || !(wav instanceof Blob) || wav.size > MOST_WAV_BYTES)
        return fail("the speech could not be made");
      settle(() => resolve(wav));
    };
    worker.postMessage(plan);
  });

export function createYomiVoices(options: YomiVoiceOptions = {}): YomiVoices {
  const audio = new Map<string, Uint8Array>();
  const make = options.worker ?? blobWorker;
  const decode = options.decode ?? decodeWav;
  const milliseconds = options.milliseconds ?? PLAN_MILLISECONDS;
  return {
    audio,
    async say(plans, signal, progress) {
      const missing = new Map(
        plans
          .map((plan) => [yomiPlanKey(plan), plan] as const)
          .filter(([key]) => !audio.has(key)),
      );
      let worker: YomiWorker | undefined;
      let done = 0;
      try {
        for (const [key, plan] of missing) {
          if (signal.aborted) throw new Error("the speech was cancelled");
          progress(done, missing.size);
          worker ??= make();
          const samples = await decode(
            await asked(worker, plan, signal, milliseconds),
          );
          if (signal.aborted) throw new Error("the speech was cancelled");
          if (samples.length === 0) throw new Error("the speech has no sound");
          if (
            plan.version === 2 &&
            samples.length > MAX_LINE_AUDIO_SECONDS * LINE_AUDIO_RATE
          )
            throw new Error(
              "the synthesized line is longer than the 12 second limit",
            );
          const bytes = new Uint8Array(
            Math.min(samples.length, MAX_LINE_AUDIO_SECONDS * LINE_AUDIO_RATE),
          );
          for (let i = 0; i < bytes.length; i++)
            bytes[i] = muLawByte(samples[i] as number);
          audio.set(key, bytes);
          for (const oldest of audio.keys()) {
            if (audio.size <= MOST_KEPT) break;
            audio.delete(oldest);
          }
          done++;
        }
      } finally {
        worker?.terminate();
      }
    },
  };
}
