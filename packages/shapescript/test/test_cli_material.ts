import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeRgbaPng } from "../src/export/png";
import { material } from "../src/cli/material";
import { picture } from "../src/cli/materialImage";

it("fits periodic RGB swatches, bakes aligned maps and validates disk reuse", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mulmo-fit-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const run = (...args: string[]) => material(["material", ...args], dir);
  const pixels = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < 4096; i++)
    pixels.set(
      [
        120 +
          70 * Math.sin((2 * Math.PI * ((i % 64) + Math.floor(i / 64))) / 64),
        100,
        60,
        255,
      ],
      i * 4,
    );
  await writeFile(join(dir, "test.png"), await encodeRgbaPng(pixels, 64, 64));
  await run("fit", "test.png", "--name", "Copper", "-o", "preset.shape");
  await assert.rejects(run("fit", "test.png", "-o", "preset.shape"), /EEXIST/);
  const bake = () => run("bake", "preset.shape", "-o", "maps", "--size", "64");
  assert.equal(JSON.parse(await bake()).cached, false);
  assert.equal(JSON.parse(await bake()).cached, true);
  const result = JSON.parse(
    await run("compare", "test.png", "maps/albedo.png"),
  );
  assert.ok(result.rmse < 2, String(result.rmse));
  assert.deepEqual(
    [
      ...picture(await readFile(join(dir, "maps", "normal.png"))).rgb.slice(
        0,
        3,
      ),
    ],
    [128, 128, 255],
  );
  await assert.rejects(
    run("bake", "preset.shape", "-o", "maps", "--time", "2"),
    /different bake/,
  );
  await writeFile(join(dir, "maps", "normal.png"), "tampered");
  await assert.rejects(bake(), /Cached map changed/);
});

it("samples stock, time and signed height on the same plane", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mulmo-stock-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  await writeFile(
    join(dir, "stock.shape"),
    `export define Board shader {
 stock 1 0 0 .25
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, vec4 stock){
 return Surface(stock.xyz,p.x,vec3(0.0),stock.w,time,1.0);
 }"
}`,
  );
  const run = (...args: string[]) =>
    material(
      [
        "material",
        "bake",
        "stock.shape",
        "--size",
        "2",
        "--span",
        "2",
        "--time",
        ".5",
        "-o",
        "maps",
        ...args,
      ],
      dir,
    );
  await run();
  const map = async (name: string) =>
    picture(await readFile(join(dir, "maps", name + ".png"))).rgb;
  assert.deepEqual(Array.from((await map("albedo")).slice(0, 3)), [255, 0, 0]);
  assert.deepEqual(
    Array.from((await map("packed")).slice(0, 6)),
    [0, 64, 128, 255, 64, 128],
  );
  const manifest = JSON.parse(
    await readFile(join(dir, "maps", "manifest.json"), "utf8"),
  );
  assert.equal(manifest.min, -0.5);
  assert.equal(manifest.max, 0.5);
  await assert.rejects(run("--size", "3"));
  assert.throws(() => picture(Buffer.alloc(20)), /PNG/);
});

it("tunes only selected parameters and keeps an exact original when no improvement is possible", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mulmo-tune-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const run = (...args: string[]) => material(["material", ...args], dir);
  const script = `export define Sample shader {
 params .25 0 1 .7 // preserve this
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
 return vec3(params.x,params.y,params.z);
 }"
}`;
  await writeFile(join(dir, "start.shape"), script);
  await writeFile(join(dir, "goal.shape"), script.replace(".25 0", "1 .5"));
  await run("bake", "goal.shape", "--size", "16", "-o", "ref");
  const fit = (input: string, output: string, range = "x:0:1,y:-1:1") =>
    run(
      "fit",
      "ref/albedo.png",
      "--template",
      input,
      "--range",
      range,
      "-o",
      output,
    );
  const result = JSON.parse(await fit("start.shape", "tuned.shape"));
  assert.ok(result.before > 0);
  assert.equal(result.after, 0);
  assert.equal(
    await readFile(join(dir, "tuned.shape"), "utf8"),
    script.replace(".25 0", "1 0.5"),
  );
  await fit("goal.shape", "same.shape");
  assert.equal(
    await readFile(join(dir, "same.shape"), "utf8"),
    script.replace(".25 0", "1 .5"),
  );
  await assert.rejects(fit("start.shape", "bad.shape", "x:2:1"), /limits/);
});

it("fits several exposures and keeps validation isolated from the search", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mulmo-exposure-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const run = (...args: string[]) => material(["material", ...args], dir);
  const shade = (freq: number, level: number) => `export define Weave shader {
 params ${freq} ${level} 0 0
 glsl "vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
 return vec3(params.y*(.5+.25*cos(6.2831853*params.x*p.x)));
 }"
}`;
  await writeFile(join(dir, "start.shape"), shade(1, 0.5));
  for (const [i, gain] of [1, 0.5, 2, 1.5, 0.8].entries()) {
    await writeFile(
      join(dir, i + ".shape"),
      shade(i === 4 ? 1 : 3, gain * 0.5),
    );
    await run("bake", i + ".shape", "--size", "32", "-o", "m" + i);
  }
  const fit = async (output: string, validation: number) =>
    JSON.parse(
      await run(
        "fit",
        "m0/albedo.png",
        "--template",
        "start.shape",
        "--range",
        "x:1:5",
        "--reference",
        "m1/albedo.png",
        "--reference",
        "m2/albedo.png",
        "--validate",
        `m${validation}/albedo.png`,
        "-o",
        output,
      ),
    );
  const result = await fit("good.shape", 3);
  assert.equal(result.params[0], 3);
  assert.equal(result.training.length, 3);
  assert.ok(result.after < result.before);
  assert.ok(Math.abs(result.training[2].after.gain - 2) < 0.03);
  assert.ok(result.validation.after.rmse < 2);
  assert.ok(result.validation.after.score < result.validation.before.score);
  const different = await fit("alternate.shape", 4);
  assert.deepEqual(different.params, result.params);
  assert.ok(
    different.validation.after.score > different.validation.before.score,
  );
  await assert.rejects(fit("bad.shape", 1), /distinct RGB/);
  await assert.rejects(
    run(
      "fit",
      "m0/albedo.png",
      "--reference",
      "m1/albedo.png",
      "-o",
      "x.shape",
    ),
    /template/,
  );
});
