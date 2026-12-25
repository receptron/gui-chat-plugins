// The renderer's line: one job is done at a time and the rest wait their
// turn, first come first served. The line is bounded three ways, so nothing
// waits without end and nothing is held for somebody who has gone:
//
// - no more than `mostWaiting` jobs wait behind the one being done;
// - none waits longer than `mostWaitMs` for its turn;
// - one whose asker has gone (`signal`) leaves the line at once.
//
// A job turned away was never begun: it is told so with a `RendererBusyError`
// and how long to wait, from how long jobs have lately taken. Nothing here
// needs a browser (test/test_renderQueue.ts).
import { RendererBusyError } from "../src/animation";

/** What a job that left the line because its asker went is refused with. */
export class GivenUpError extends Error {
  constructor() {
    super("the job was given up: nobody is waiting for it");
    this.name = "GivenUpError";
  }
}

export interface RenderQueue {
  /** Does `task` in its turn. */
  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T>;
  /** How many wait, not counting the one being done. */
  waiting(): number;
  running(): boolean;
}

export function renderQueue({
  mostWaiting = 3,
  mostWaitMs = 20_000,
  typicalMs = 15_000,
  now = Date.now,
}: {
  mostWaiting?: number;
  mostWaitMs?: number;
  /** What a job is taken to last before any has been timed. */
  typicalMs?: number;
  now?: () => number;
} = {}): RenderQueue {
  const line: (() => void)[] = [];
  let running = false;
  let typical = typicalMs;

  /** Seconds until a turn is likely, with `ahead` jobs before it. */
  const wait = (ahead: number): number => (typical * Math.max(1, ahead)) / 1000;

  const turn = (signal: AbortSignal | undefined): Promise<void> =>
    new Promise((resolve, reject) => {
      // (Declared as functions, which are hoisted: each names the others,
      // and the timer that all of them stop is set once, below.)
      function settle(): void {
        clearTimeout(timer);
        signal?.removeEventListener("abort", gone);
      }
      function go(): void {
        settle();
        resolve();
      }
      function leave(cause: Error): void {
        settle();
        const at = line.indexOf(go);
        if (at >= 0) line.splice(at, 1);
        reject(cause);
      }
      function gone(): void {
        leave(new GivenUpError());
      }
      const timer = setTimeout(
        () => leave(new RendererBusyError(wait(line.indexOf(go) + 1))),
        mostWaitMs,
      );
      signal?.addEventListener("abort", gone, { once: true });
      line.push(go);
    });

  return {
    waiting: () => line.length,
    running: () => running,
    async run(task, signal) {
      if (running) {
        if (line.length >= mostWaiting)
          throw new RendererBusyError(wait(line.length));
        if (signal?.aborted) throw new GivenUpError();
        // (Whoever finishes hands the turn over: `running` stays true.)
        await turn(signal);
      } else running = true;
      let began: number | undefined;
      try {
        // (Gone in the moment the turn came: it is passed on, not taken.)
        if (signal?.aborted) throw new GivenUpError();
        began = now();
        return await task();
      } finally {
        if (began !== undefined)
          typical = typical * 0.7 + (now() - began) * 0.3;
        const next = line.shift();
        if (next) next();
        else running = false;
      }
    },
  };
}
