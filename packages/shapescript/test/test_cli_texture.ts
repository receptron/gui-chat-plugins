import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "../src/cli/args";
import { run, type WithFrames } from "../src/cli/main";
import { encodeRgbaPng } from "../src/export/png";

it("accepts repeatable local texture assignments and rejects ambiguous names", () => {
  const flags = ["--texture", "a=a.png", "--texture=b=b=2.png"];
  for (const args of [
    ["check"],
    ["render", "-o", "a.png"],
    ["benchmark"],
    ["movie", "-o", "a.mp4"],
  ]) {
    const parsed = parseArgs([...args, "scene.shape", ...flags]);
    assert.notEqual(parsed, "help");
    assert.deepEqual(parsed !== "help" && parsed.textures, {
      a: "a.png",
      b: "b=2.png",
    });
  }
  for (const bad of ["a=again.png", "x=", "../x=f", "f"])
    assert.throws(
      () => parseArgs(["check", "scene.shape", ...flags, "--texture", bad]),
      /--texture/,
    );
});

it("checks and forwards named PNGs to the browser without exposing file paths", async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), "mulmo-local-png-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const png = await encodeRgbaPng(new Uint8Array([11, 22, 33, 255]), 1, 1);
  const url = "data:image/png;base64," + Buffer.from(png).toString("base64");
  await writeFile(path.join(cwd, "image.png"), png);
  await writeFile(path.join(cwd, "a.shape"), 'cube { texture "wall" }');
  let out = "",
    err = "";
  const pictures: Parameters<WithFrames>[0]["texture"][] = [];
  const cli = (...args: string[]) =>
    run(args, {
      cwd,
      stdout: (s) => (out += s),
      stderr: (s) => (err += s),
      frames: async (options, use) => {
        pictures.push(options.texture);
        await use(async () => new Uint8Array([1]));
      },
    });
  const args = ["a.shape", "--texture", "wall=image.png"];
  assert.equal(await cli("check", ...args, "--json"), 0, err);
  assert.doesNotMatch(out, /was not supplied/);
  assert.equal(await cli("render", ...args, "-o", "one.png"), 0, err);
  assert.equal(
    await cli(
      "render",
      ...args,
      "--texture",
      "sign=image.png",
      "-o",
      "two.png",
    ),
    0,
    err,
  );
  assert.deepEqual(pictures, [{ wall: url }, { wall: url, sign: url }]);
  assert.equal(await cli("check", "a.shape", "--texture", "wall=a.shape"), 1);
  assert.match(err, /not a PNG/);
});
