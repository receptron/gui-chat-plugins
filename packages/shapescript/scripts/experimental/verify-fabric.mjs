// Exercise the bundled CLI and standalone HTML with a deterministic cloth bake.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer";

const [entry, directory, ...extra] = process.argv.slice(2);
if (!entry || !directory || extra.length)
  throw Error("usage: node verify-fabric.mjs CLI.mjs NEW_DIRECTORY");
const root = resolve(directory);
mkdirSync(root);
const cli = resolve(entry);
function run(program, ...args) {
  const result = spawnSync(process.execPath, [program, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 120000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(args.join(" ") + "\n" + result.stderr);
  return result.stdout;
}
const fixture = join(import.meta.dirname, "../../demos/physics/fabric");
run(fixture + ".mjs", "silk.json");
run(cli, "vertex-pack", "silk.json", "-o", "silk.json.gz");
const scene = [
  fixture + ".shape",
  "--vertex-cache",
  "silk.json.gz",
  "--width",
  "384",
  "--height",
  "216",
];
// Include a fractional frame time and return to it from the last frame.
const times = [1.137, 4, 1.137];
const report = { times, runs: [] };
for (const backend of ["webgl", "webgpu"]) {
  run(
    cli,
    "render",
    ...scene,
    "--backend",
    backend,
    "--times",
    times.join(","),
    "-o",
    backend,
  );
  const [a, b, c] = [1, 2, 3].map((i) =>
    readFileSync(join(root, backend, "frame-000" + i + ".png")),
  );
  assert.ok(!a.equals(b), backend + " expected cloth motion");
  assert.ok(a.equals(c), backend + " rewind changed pixels");
  run(
    cli,
    "render",
    ...scene.map((arg) => (arg === "silk.json.gz" ? "silk.json" : arg)),
    "--backend",
    backend,
    "--time",
    String(times[0]),
    "-o",
    backend + ".png",
  );
  assert.ok(
    a.equals(readFileSync(join(root, backend + ".png"))),
    backend + " compression changed pixels",
  );
  report.runs.push(backend);
}
const inspection = JSON.parse(
  run(cli, "inspect", ...scene, "--time", String(times[0]), "--json"),
);
assert.equal(inspection.time, times[0]);
const subject = inspection.objects.find((o) => o.name === "Sirocco");
assert.ok(subject?.visible && subject.pixels > 0, "missing fabric");
report.subject = subject;
run(cli, "render", ...scene, "-o", "index.html");
const html = readFileSync(join(root, "index.html"), "utf8");
assert.ok(
  html.includes('"compressed":{"vertexCache":"'),
  "missing packed HTML payload",
);
assert.ok(
  !html.includes(
    readFileSync(join(root, "silk.json"), "utf8")
      .slice(0, 256)
      .replaceAll('"', '\\"'),
  ),
  "duplicate raw take",
);
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await page.setOfflineMode(true);
  await page.emulateMediaFeatures([
    { name: "prefers-reduced-motion", value: "reduce" },
  ]);
  await page.goto(pathToFileURL(join(root, "index.html")).href);
  await page.waitForSelector("nav input[type=range]", { timeout: 15000 });
  const canvas = await page.waitForSelector("canvas");
  const images = [];
  for (const t of times) {
    const result = await page.evaluate((value) => {
      const slider = document.querySelector("nav input");
      slider.value = value;
      slider.dispatchEvent(new Event("input"));
      return [Number(slider.max), Number(slider.value)];
    }, t);
    assert.deepEqual(result, [4, t]);
    images.push(Buffer.from(await canvas.screenshot()));
  }
  assert.ok(!images[0].equals(images[1]), "offline slider did not move cloth");
  assert.ok(images[0].equals(images[2]), "offline seek changed pixels");
  await page.click("nav button");
  await page.waitForFunction(
    (t) => Number(document.querySelector("nav input").value) > t,
    { timeout: 5000 },
    times[0],
  );
  await page.click("nav button");
  assert.equal(
    await page.$eval("nav button", (btn) => btn.textContent),
    "Play",
  );
  assert.deepEqual(errors, []);
  report.runs.push("offline");
} finally {
  await browser.close();
}
writeFileSync(
  join(root, "results.json"),
  JSON.stringify(report, null, 2) + "\n",
  { flag: "wx" },
);
console.log(join(root, "index.html"));
