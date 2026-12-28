// Run after building the CLI. Exercise the offline report and compare
// the final cumulative frame to a clean render in another process.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer";

const dir = mkdtempSync(join(tmpdir(), "breakdown-"));
const cli = process.argv[2] ?? "dist/mulmo3d.mjs";
const scene = join(dir, "pool.shape");
const html = join(dir, "comparison.html");
const png = join(dir, "frame.png");
try {
  const source = readFileSync("demos/interaction/Pool.shape", "utf8");
  // Give the GI stage something to draw.
  writeFileSync(
    scene,
    /\bao\s/.test(source)
      ? source
      : source.replace("postprocess {", "postprocess {\n ao .6"),
  );
  for (const [command, out] of [
    ["breakdown", html],
    ["render", png],
  ]) {
    execFileSync(process.execPath, [
      cli,
      command,
      scene,
      "--time",
      "2",
      "--width",
      "320",
      "--height",
      "180",
      "-o",
      out,
    ]);
  }
  const browser = await puppeteer.launch();
  try {
    const page = await browser.newPage();
    await page.setOfflineMode(true);
    await page.goto(pathToFileURL(html).href);
    const rows = await page.$eval(
      "#data",
      (node) => JSON.parse(node.textContent).rows,
    );
    assert.equal(rows.length, 10);
    assert.ok(
      rows.at(-1).image ===
        "data:image/png;base64," + readFileSync(png, "base64"),
      "Final layer differs from render",
    );
    for (const row of rows.slice(1)) {
      assert.ok(row.delta.changed > 0, row.name);
      assert.ok(row.drawCalls > 0 && row.milliseconds >= 0);
    }
    await page.click("nav button:nth-child(5)");
    await page.click("#wipe");
    assert.equal(
      await page.$eval("#before", (image) => image.src),
      rows[3].image,
    );
    await page.click("#delta");
    assert.equal(
      await page.$eval("#after", (image) => image.src),
      rows[4].diff,
    );
    // A uniform baked grid should change exactly the GI step after lighting,
    // even when the renderer reuses the first frame's cached shader.
    const grid = join(dir, "grid.html");
    writeFileSync(
      scene,
      `cube { color .2 .4 .3 }
irradiance {
  data "GI1:2,2,2,-2,-2,-2,4,4,4:${Buffer.alloc(144, 135).toString("base64")}"
}
`,
    );
    const metrics = execFileSync(process.execPath, [
      cli,
      "breakdown",
      "--json",
      scene,
      "--width",
      "128",
      "--height",
      "128",
      "-o",
      grid,
    ]);
    const summary = JSON.parse(metrics.toString());
    assert.equal(summary.rows[2].zeroContribution, true);
    assert.equal(summary.rows[3].zeroContribution, false);
    await page.goto(pathToFileURL(grid).href);
    await page.click("nav button:nth-child(3)");
    assert.equal(
      await page.$eval("#guidance", (node) => node.textContent),
      summary.rows[2].guidance,
    );
    const changed = await page.$eval("#data", (node) =>
      JSON.parse(node.textContent)
        .rows.filter((row) => row.delta?.changed)
        .map((row) => row.name),
    );
    assert.deepEqual(changed, ["Lighting", "Global illumination"]);
  } finally {
    await browser.close();
  }
} finally {
  rmSync(dir, { force: true, recursive: true });
}
