// An `AnimationHost` for a machine with a Chrome: puppeteer opens
// dist/animation.html, hands it the job as data and reads back the answer.
// For `yarn dev` and the smoke script (puppeteer is a dev dependency): not
// part of the published package.
//
// The page reaches no network. Its requests are answered here, and only two
// kinds are: the page itself, and the avatars' files (the bundled ones at the
// pinned commit, and Avatar Library references). A job runs in a browser of its own, one at a time, for so long at
// most, and the browser is closed whatever comes of it. Others wait their turn
// in a bounded line (renderQueue.ts), and one past its bounds is refused as
// busy without having begun.
import puppeteer, { type Browser, type HTTPRequest } from "puppeteer";
import {
  fromWire,
  type AnimationHost,
  type AnimationJob,
  type AnimationResult,
  type WireResult,
} from "../src/animation";
import { ANI_BASE, ANI_FILES, ANI_ORIGIN, isAvatarRef } from "../src/ani";
import { GivenUpError, renderQueue } from "./renderQueue";

const PAGE = "https://renderer.invalid/";
const MOST_FILE_BYTES = 64 * 1024 * 1024;

const addressOf = (name: string): string =>
  isAvatarRef(name) ? `${ANI_ORIGIN}/${name}` : `${ANI_BASE}${name}`;

/** The name of the file at `address`, where it is one the page may have. */
const nameAt = (address: string): string | undefined => {
  const ref = address.slice(ANI_ORIGIN.length + 1);
  if (isAvatarRef(ref) && address === addressOf(ref)) return ref;
  return ANI_FILES.find((one) => address === addressOf(one));
};

const fetchPinned = async (name: string): Promise<Uint8Array> => {
  const answered = await fetch(addressOf(name), {
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  });
  if (!answered.ok) throw new Error(`${name}: HTTP ${answered.status}`);
  const bytes = new Uint8Array(await answered.arrayBuffer());
  if (bytes.length > MOST_FILE_BYTES) throw new Error(`${name} is too large`);
  return bytes;
};

export function puppeteerAnimationHost({
  page: html,
  file = fetchPinned,
  timeoutMs = 120_000,
  mostWaiting = 3,
  mostWaitMs = 20_000,
}: {
  /** dist/animation.html. */
  page: () => Promise<string>;
  /** A bundled file by name, or an Avatar Library file by its reference
   *  (the page checks its SHA-256). */
  file?: (name: string) => Promise<Uint8Array>;
  /** The longest one job is drawn for. With `mostWaitMs` and the few seconds
   *  a browser takes to close, under what an asker waits
   *  (`SERVICE_TIMEOUT_MS`) and what a platform in front allows a request. */
  timeoutMs?: number;
  /** Jobs that may wait behind the one being drawn, and how long each may
   *  wait for its turn (renderQueue.ts). */
  mostWaiting?: number;
  mostWaitMs?: number;
}): AnimationHost {
  const kept = new Map<string, Uint8Array>();
  const queue = renderQueue({ mostWaiting, mostWaitMs });

  const answer = async (request: HTTPRequest, body: string): Promise<void> => {
    const address = request.url();
    if (address === PAGE)
      return request.respond({ contentType: "text/html", body });
    if (/^(data|blob):/.test(address)) return request.continue();
    const name = nameAt(address);
    if (!name) return request.abort();
    let bytes = kept.get(name);
    if (!bytes) {
      bytes = await file(name);
      // (The bundled files alone are kept: references are without end.)
      if (!isAvatarRef(name)) kept.set(name, bytes);
    }
    await request.respond({
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/octet-stream",
      body: bytes,
    });
  };

  /** Closes a browser, and ends its process where it will not close: a page
   *  busy in a loop may not let go. Never waits past the kill. */
  const shut = async (open: Browser): Promise<void> => {
    let kill: NodeJS.Timeout | undefined;
    const killed = new Promise<void>((done) => {
      kill = setTimeout(() => {
        open.process()?.kill("SIGKILL");
        done();
      }, 5_000);
    });
    await Promise.race([open.close().catch(() => {}), killed]);
    clearTimeout(kill);
  };

  const run = async (
    job: AnimationJob,
    signal: AbortSignal | undefined,
  ): Promise<AnimationResult> => {
    const body = await html();
    let browser: Browser | undefined;
    let late = false;
    const work = async (): Promise<WireResult> => {
      const launched = await puppeteer.launch({
        headless: true,
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
      });
      // (Launched after the job was over: nobody else will close it.)
      if (late) {
        await shut(launched);
        throw new Error("timed out");
      }
      browser = launched;
      const page = await launched.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await page.setViewport({
        width: job.width,
        height: job.height,
        deviceScaleFactor: 1,
      });
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        answer(request, body).catch(() => request.abort().catch(() => {}));
      });
      await page.goto(PAGE, { timeout: timeoutMs });
      await page.waitForFunction("window.shapescriptAnimation", {
        timeout: timeoutMs,
      });
      // (The job goes as an argument: nothing of it is made into code.)
      return (await page.evaluate(
        (given) =>
          (
            window as unknown as {
              shapescriptAnimation: (job: unknown) => Promise<unknown>;
            }
          ).shapescriptAnimation(given),
        job,
      )) as WireResult;
    };
    let stop: (cause: Error) => void = () => {};
    const stopped = new Promise<never>((_, reject) => {
      stop = (cause) => {
        late = true;
        reject(cause);
      };
    });
    const timer = setTimeout(
      () => stop(new Error(`took more than ${timeoutMs / 1000} s`)),
      timeoutMs,
    );
    // Whoever asked has gone: the browser is not kept for nobody.
    const giveUp = (): void => stop(new GivenUpError());
    signal?.addEventListener("abort", giveUp, { once: true });
    try {
      return fromWire(await Promise.race([work(), stopped]));
    } finally {
      late = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", giveUp);
      const open = browser as Browser | undefined;
      if (open) await shut(open);
    }
  };

  return (job, options) =>
    queue.run(() => run(job, options?.signal), options?.signal);
}
