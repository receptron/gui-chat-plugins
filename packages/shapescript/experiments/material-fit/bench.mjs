import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const [scores, out] = process.argv.slice(2);
if (!scores || !out)
  throw Error("Usage: node bench.mjs scores.json NEW_FILE [cpu]");
const {
  best: { mat },
} = JSON.parse(await readFile(scores, "utf8"));
const bundle = await build({
  entryPoints: [fileURLToPath(new URL("./bench-browser.mjs", import.meta.url))],
  bundle: true,
  write: false,
});
const browser = await puppeteer.launch({
  args: [
    ...(process.argv[4] === "cpu"
      ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
      : []),
    "--disable-background-networking",
  ],
});
try {
  const page = await browser.newPage();
  await page.setOfflineMode(true);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const runs = [];
  for (const side of process.argv[4] === "cpu" ? [1] : [1, 4]) {
    const run = await page.evaluate(
      ({ mat, side }) => window.measure(mat, side, 8),
      { mat, side },
    );
    console.log(run.gpu, run.tiles);
    console.table(run.results.map(({ times: _, ...rest }) => rest));
    runs.push(run);
  }
  await writeFile(out, JSON.stringify(runs, null, 2), { flag: "wx" });
} finally {
  await browser.close();
}
