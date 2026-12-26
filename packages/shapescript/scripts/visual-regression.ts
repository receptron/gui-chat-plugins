// Visual regression over `examples/` (VISION-PLAN.md, stage 6), in a real
// browser: every example is drawn with the software renderer of the
// Chromium Puppeteer brings and set against its reference storyboard in
// `test/regression/`.
//
//   yarn regression [name…]          compare (the last step of `yarn test`)
//   yarn regression:update [name…]   make the references anew
//
// A name is an example's path under `examples/` without `.shape`
// (`cloth/scarf`). A frame over its tolerance fails the run only on the
// browser and the machine the references were made on (`pinned` in
// `test/regression/baselines.json`); anywhere else it is reported, and
// where there is no browser the run is skipped. The diff sheet of a failing
// example (A the reference, B now) is written under MULMO3D_REGRESSION_OUT,
// or a directory of the system's temporary one. MULMO3D_REGRESSION=off
// skips the run.
//
// The page is bundled here from `src/cli/page.ts`, as `scripts/build-cli.mjs`
// does for the command, so the run is of the source and needs no build.
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import {
  runRegression,
  type Draw,
  type RegressionOptions,
} from "../test/visualRegression";

const root = path.join(import.meta.dirname, "..");
const argv = process.argv.slice(2);
const update = argv.includes("--update");
const only = argv.filter((arg) => !arg.startsWith("--"));
const unknown = argv.filter(
  (arg) => arg.startsWith("--") && arg !== "--update",
);
if (unknown.length) {
  process.stderr.write(
    `usage: visual-regression [--update] [name…] (not ${unknown.join(" ")})\n`,
  );
  process.exit(2);
}
if (!update && process.env.MULMO3D_REGRESSION === "off") {
  process.stdout.write("visual regression: skipped (MULMO3D_REGRESSION=off)\n");
  process.exit(0);
}

const started = Date.now();
const bundled = await build({
  absWorkingDir: root,
  entryPoints: ["src/cli/page.ts"],
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: "es2022",
  mainFields: ["module", "main"],
  external: ["manifold-3d"],
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
});
const [page] = bundled.outputFiles;
if (!page) throw new Error("the page was not bundled");
// What `src/cli/frames.ts` answers the browser's request for its script with.
(globalThis as { __MULMO_PAGE__?: string }).__MULMO_PAGE__ = page.text;
const { withFrames } = await import("../src/cli/frames");

const draw: Draw = async ({ script, width, height, times }) => {
  const frames: Uint8Array[] = [];
  let browser: Awaited<ReturnType<Draw>>["browser"] | undefined;
  await withFrames(
    {
      script,
      width,
      height,
      software: true,
      onBrowser: (found) => (browser = found),
      // (An example may name a font or a picture the run does not give it:
      // its reference is drawn without, the same way.)
      onWarning: () => undefined,
    },
    async (frame) => {
      for (const time of times) frames.push(await frame(time));
    },
  );
  if (!browser) throw new Error("the browser did not say what it is");
  return { frames, browser };
};

const options: RegressionOptions = {
  examples: path.join(root, "examples"),
  references: path.join(root, "test", "regression"),
  out:
    process.env.MULMO3D_REGRESSION_OUT ||
    path.join(tmpdir(), "mulmo3d-regression"),
  update,
  ...(only.length ? { only } : {}),
  draw,
  // Each browser's software renderer is on several threads already.
  concurrency: Math.min(3, Math.max(1, availableParallelism() - 1)),
  host: { platform: process.platform, arch: process.arch },
  log: (line) => void process.stdout.write(`${line}\n`),
};
const result = await runRegression(options);
const seconds = ((Date.now() - started) / 1000).toFixed(1);
process.stdout.write(
  `visual regression: ${result.status}, ${result.drawn.length} drawn` +
    (update ? `, ${result.written.length} written` : "") +
    (result.reports.length ? `, ${result.reports.length} reported` : "") +
    (result.failures.length ? `, ${result.failures.length} failed` : "") +
    ` in ${seconds} s\n`,
);
process.exit(result.status === "failed" ? 1 : 0);
