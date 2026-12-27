import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const out = process.argv[2];
if (!out) throw Error("Usage: node catalog.mjs NEW_DIRECTORY [cpu]");
const cpu = process.argv[3] === "cpu";
const bundle = await build({
  entryPoints: [fileURLToPath(new URL("./bench-browser.mjs", import.meta.url))],
  bundle: true,
  write: false,
});
await mkdir(out);
const browser = await puppeteer.launch({
  args: cpu ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [],
});
const results = [];
try {
  for (const name of ["FullGrainLeather", "IgusaTatami"]) {
    const text = await readFile(
      new URL("Smooth" + name + ".shape", import.meta.url),
      "utf8",
    );
    const mat = {
      filtered: true,
      tatami: name === "IgusaTatami",
      source: text.match(/glsl "([^"]+)"/)[1],
      color: text
        .match(/color (.*)/)[1]
        .split(" ")
        .map(Number),
      roughness: +text.match(/roughness (.*)/)[1],
      coat: +(text.match(/clearcoat (.*)/)?.[1] ?? 0),
      coatRoughness: +(text.match(/coatRoughness (.*)/)?.[1] ?? 0),
    };
    const page = await browser.newPage();
    await page.setOfflineMode(true);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const frames = cpu
      ? []
      : await page.evaluate(
          (m) => window.profile(m, [0, 45, 70, 80, 85, 88, 90], 8),
          mat,
        );
    if (!cpu) {
      const original = await readFile(
        new URL(name + ".shape", import.meta.url),
        "utf8",
      );
      const old = await page.evaluate(
        (m) => window.profile(m, [0, 45, 70, 80, 85, 88, 90], 8),
        {
          ...mat,
          filtered: false,
          source: original.match(/glsl "([^"]+)"/)[1],
        },
      );
      for (const [i, f] of old.entries())
        await writeFile(
          join(out, name + "-before-" + (i % 4) + "-" + f.angle + ".png"),
          Buffer.from(f.image, "base64"),
        );
    }
    const stats = frames.map(({ angle, span, top }, i) => {
      const reference = frames[i - (i % 4) + 3].top;
      return {
        angle,
        mode: ["bump", "lite", "coarse", "dense"][i % 4],
        span,
        edgeError: +(
          top.reduce((s, y, j) => s + Math.abs(y - reference[j]), 0) /
          top.length
        ).toFixed(3),
      };
    });
    if (!cpu && (stats.at(-4).span !== 0 || !stats.at(-1).span))
      throw Error("Unexpected edge profile");
    for (const [i, f] of frames.entries())
      await writeFile(
        join(out, name + "-" + stats[i].mode + "-" + f.angle + ".png"),
        Buffer.from(f.image, "base64"),
      );
    const timings = await page.evaluate((m) => window.measure(m, 1, 8), mat);
    console.log(
      name,
      timings.gpu,
      timings.results.map((r) => r.median),
      stats.slice(-4),
    );
    results.push({ name, stats, timings });
    await page.close();
  }
  await writeFile(join(out, "results.json"), JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
