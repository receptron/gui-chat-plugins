// An `AnimationHost` for a machine with a Chrome: puppeteer opens
// dist/animation.html, hands it the job as data and reads back the answer.
// For `yarn dev` and the smoke script (puppeteer is a dev dependency): not
// part of the published package.
//
// The page reaches no network. Its requests are answered here, and only two
// kinds are: the page itself, and the bundled avatar's files at the pinned
// commit. A job runs in a browser of its own, one at a time, for so long at
// most, and the browser is closed whatever comes of it.
import puppeteer, { type Browser, type HTTPRequest } from "puppeteer";
import {
  fromWire,
  type AnimationHost,
  type WireResult,
} from "../src/animation";
import { ANI_BASE, ANI_FILES } from "../src/ani";

const PAGE = "https://renderer.invalid/";
const MOST_FILE_BYTES = 64 * 1024 * 1024;

const fetchPinned = async (name: string): Promise<Uint8Array> => {
  const answered = await fetch(`${ANI_BASE}${name}`, {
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
  mostWaiting = 4,
}: {
  /** dist/animation.html. */
  page: () => Promise<string>;
  /** One of the avatar's files, by name. */
  file?: (name: string) => Promise<Uint8Array>;
  timeoutMs?: number;
  mostWaiting?: number;
}): AnimationHost {
  const kept = new Map<string, Uint8Array>();
  let waiting = 0;
  let turn: Promise<unknown> = Promise.resolve();

  const answer = async (request: HTTPRequest, body: string): Promise<void> => {
    const address = request.url();
    if (address === PAGE)
      return request.respond({ contentType: "text/html", body });
    if (/^(data|blob):/.test(address)) return request.continue();
    const name = ANI_FILES.find((one) => address === `${ANI_BASE}${one}`);
    if (!name) return request.abort();
    let bytes = kept.get(name);
    if (!bytes) kept.set(name, (bytes = await file(name)));
    await request.respond({
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/octet-stream",
      body: bytes,
    });
  };

  const run: AnimationHost = async (job) => {
    const body = await html();
    let browser: Browser | undefined;
    let timer: NodeJS.Timeout | undefined;
    let late = false;
    const work = async (): Promise<WireResult> => {
      browser = await puppeteer.launch({
        headless: true,
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
      });
      if (late) {
        await browser.close();
        throw new Error("timed out");
      }
      const page = await browser.newPage();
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
    try {
      return fromWire(
        await Promise.race([
          work(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              late = true;
              reject(new Error(`took more than ${timeoutMs / 1000} s`));
            }, timeoutMs);
          }),
        ]),
      );
    } finally {
      clearTimeout(timer);
      const open = browser as Browser | undefined;
      if (open) {
        // (A page busy in a loop may not let go: the process is ended.)
        const kill = setTimeout(() => open.process()?.kill("SIGKILL"), 5_000);
        await open.close().catch(() => {});
        clearTimeout(kill);
      }
    }
  };

  return async (job) => {
    if (waiting >= mostWaiting)
      throw new Error("the renderer is busy: try again");
    waiting++;
    const mine = turn.then(() => run(job));
    turn = mine.catch(() => undefined);
    try {
      return await mine;
    } finally {
      waiting--;
    }
  };
}
