import { it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { parseArgs } from "../src/cli/args";
import { run } from "../src/cli/main";
import { makeSheet } from "../src/cli/sheet";
import { encodeRgbaPng } from "../src/export/png";

const base = [
  "a.shape",
  "b.shape",
  "--brief",
  "Inspect the rim",
  "--key",
  "k.json",
  "-o",
  "pair",
];
it("checks crop bounds, tile layout and the full render budget before opening a browser", () => {
  for (const crop of [
    "-1,0,128,72",
    "1.5,0,128,72",
    "0,0,,72",
    "1,1,128",
    "0,0,128,72,0",
    "0,0,127,72",
    "0,0,128,71",
    "257,0,128,72",
    "0,145,128,72",
  ]) {
    assert.throws(
      () => parseArgs(["audition", ...base, "--crop", crop]),
      /crop/,
    );
  }
  const full = ["--width", "1024", "--height", "768", "--crop", "0,0,128,72"];
  assert.throws(() => parseArgs(["review", ...base, ...full]), /pixels/);
  assert.throws(
    () => parseArgs(["audition", ...base, "c.shape", ...full, "--frames", "6"]),
    /pixels/,
  );
  // Ten full-width columns would exceed the sheet limit. The cropped sheet fits.
  assert.doesNotThrow(() =>
    parseArgs([
      "review",
      ...base,
      "--width",
      "1024",
      "--height",
      "128",
      "--crop",
      "896,56,128,72",
      "--frames",
      "10",
      "--columns",
      "10",
    ]),
  );
  assert.throws(
    () =>
      parseArgs(["render", "a.shape", "--crop", "0,0,128,72", "-o", "a.png"]),
    /crop/,
  );
});

for (const command of ["review", "audition"])
  it(
    command +
      " renders full frames, preserves original pixels and labels, and records the inspected region",
    async (t) => {
      const cwd = await mkdtemp(path.join(tmpdir(), "detail-"));
      t.after(() => rm(cwd, { recursive: true, force: true }));
      for (const file of ["a.shape", "b.shape", "c.shape"])
        await writeFile(
          path.join(cwd, file),
          "animate {\n key 0 position 0 0 0\n key 1 position 1 0 0\n cube\n}",
        );
      const png = async (
        x: number,
        y: number,
        w: number,
        h: number,
        time: number,
      ) => {
        const rgba = new Uint8Array(w * h * 4);
        for (let row = 0; row < h; row++)
          for (let col = 0; col < w; col++)
            rgba.set([x + col, y + row, time * 255, 255], (row * w + col) * 4);
        return encodeRgbaPng(rgba, w, h);
      };
      const args = [
        command,
        ...base,
        ...(command === "review" ? [] : ["c.shape"]),
        "--times",
        "0,1",
        "--width",
        "160",
        "--height",
        "100",
        "--crop",
        "32,28,128,72",
        "--json",
      ];
      let out = "",
        err = "";
      const code = await run(args, {
        cwd,
        stdout: (s) => (out += s),
        stderr: (s) => (err += s),
        frames: async (opts, use) => {
          assert.deepEqual([opts.width, opts.height], [160, 100]);
          await use((time) => png(0, 0, 160, 100, time));
        },
      });
      assert.equal(code, 0, err);
      for (const text of [
        out,
        await readFile(path.join(cwd, "k.json"), "utf8"),
        await readFile(path.join(cwd, "pair", "review.json"), "utf8"),
      ]) {
        const packet = JSON.parse(text);
        assert.deepEqual(packet.crop, { x: 32, y: 28, width: 128, height: 72 });
        assert.deepEqual(
          [packet.frameWidth, packet.frameHeight, packet.width, packet.height],
          [160, 100, 128, 72],
        );
      }
      const expected = await makeSheet({
        width: 128,
        height: 72,
        columns: 3,
        times: [0, 1],
        before: [await png(32, 28, 128, 72, 0), await png(32, 28, 128, 72, 1)],
      });
      for (const f of command === "review" ? ["A", "B"] : ["A", "B", "C"]) {
        const sheet = await readFile(path.join(cwd, "pair", f + ".png"));
        assert.ok(sheet.equals(expected.png));
      }
      const verdict = async (...args: string[]) =>
        run(["verdict", "pair", ...args], {
          cwd,
          stdout: () => {},
          stderr: () => {},
        });
      assert.equal(await verdict("--pick", "B", "--reason", "Clear edge"), 0);
      assert.equal(await verdict("--key", "k.json"), 0);
      const file = path.join(cwd, "pair", "review.json");
      const changed = JSON.parse(await readFile(file, "utf8"));
      changed.crop.x = 0;
      await writeFile(file, JSON.stringify(changed));
      assert.equal(await verdict("--key", "k.json"), 1);
    },
  );
