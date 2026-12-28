import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, UsageError } from "../src/cli/args";
import { run, type WithFrames } from "../src/cli/main";
import { encodeRgbaPng } from "../src/export/png";
import { picture } from "../src/cli/materialImage";

const args = ["boundary", "test.shape", "-o", "evidence"];
it("rejects unknown axes, bad steps and invalid pixel fractions", () => {
  for (const option of [
    "--axis=q",
    "--step=NaN",
    "--step=0",
    "--step=1e-300",
    "--threshold=-.1",
    "--threshold=2",
  ])
    assert.throws(() => parseArgs([...args, option]), UsageError);
});

for (const flicker of [false, true])
  it(
    "records both directions and isolates reverse-only camera flicker = " +
      flicker,
    async (t) => {
      const cwd = await mkdtemp(join(tmpdir(), "boundary-"));
      t.after(() => rm(cwd, { recursive: true, force: true }));
      await writeFile(join(cwd, "test.shape"), "cube");
      const frames: WithFrames = async (options, use) => {
        assert.equal(options.freezeEffects, true);
        await use(
          async () => {
            throw Error("unexpected draw");
          },
          {
            async inspect() {
              throw Error("unexpected inspect");
            },
            async pass() {
              throw Error("unexpected pass");
            },
            async probe(time, axis, offset, back) {
              assert.equal(time, 3);
              assert.equal(axis, "z");
              const rgba = new Uint8Array(16 * 16 * 4).fill(255);
              if (flicker && back && offset > 0) rgba[0] = 235;
              return {
                time,
                position: [0, 0, offset],
                direction: [0, 0, back ? 1 : -1],
                fov: 60,
                png: await encodeRgbaPng(rgba, 16, 16),
              };
            },
          },
        );
      };
      const status = await run(
        [
          ...args,
          "--width",
          "16",
          "--height",
          "16",
          "--time",
          "3",
          "--axis",
          "z",
        ],
        { cwd, frames, stdout: () => {} },
      );
      assert.equal(status, flicker ? 1 : 0);
      const out = join(cwd, "evidence");
      assert.equal((await readdir(out)).length, 25);
      const report = JSON.parse(
        await readFile(join(out, "boundary.json"), "utf8"),
      );
      assert.equal(report.pass, !flicker);
      assert.equal(
        report.frames[2].position[2] - report.frames[1].position[2],
        1e-5,
      );
      assert.equal(
        report.comparisons.filter((c: { pass: boolean }) => !c.pass).length,
        flicker ? 2 : 0,
      );
      assert.equal(
        picture(await readFile(join(out, "back-diff-1-2.png"))).rgb[0],
        flicker ? 160 : 0,
      );
    },
  );
