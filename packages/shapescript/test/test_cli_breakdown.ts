import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, UsageError } from "../src/cli/args";
import { run, type WithFrames } from "../src/cli/main";
import { encodeRgbaPng } from "../src/export/png";
import { enabled, layers } from "../src/cli/layers";
import { picture } from "../src/cli/materialImage";

const args = ["breakdown", "test.shape", "-o", "comparison.html"];
it("breakdown accepts a single instant and an HTML output", () => {
  for (const bad of [
    args.slice(0, 2),
    [...args.slice(0, 3), "frame.png"],
    [...args, "--times", "0,1"],
    [...args.slice(0, 3), "wrong.json", "--json"],
  ])
    assert.throws(() => parseArgs(bad), UsageError);
  assert.equal(enabled("Lighting").gi, false);
  assert.equal(enabled("Refraction").reflection, true);
  assert.equal(enabled("Wave optics").caustics, false);
  assert.ok(Object.values(enabled("Postprocess")).every(Boolean));
});
it("embeds cumulative images, differences and timings and refuses overwrites", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "breakdown-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, "test.shape"), "cube");
  const steps: string[] = [];
  const frames: WithFrames = async (options, use) => {
    const unexpected = async () => {
      throw Error("unexpected view");
    };
    await use(unexpected, {
      inspect: unexpected,
      pass: unexpected,
      async layer(time, step) {
        assert.equal(time, 1);
        steps.push(step);
        const rgba = new Uint8Array(options.width * options.height * 4).fill(
          255,
        );
        if (step !== "Base colour") rgba[0] = 235;
        if (enabled(step).gi) rgba[1] = 247;
        return {
          time,
          milliseconds: 23,
          drawCalls: 3,
          png: await encodeRgbaPng(rgba, options.width, options.height),
        };
      },
    });
  };
  let output = "";
  const attempt = (command = args) => {
    output = "";
    return run([...command, "--time", "1", "--width", "16", "--height", "16"], {
      cwd,
      frames,
      stdout: (text) => {
        output += text;
      },
      stderr: () => {},
    });
  };
  assert.equal(await attempt(), 0);
  assert.equal(output, "comparison.html\n");
  assert.equal(await attempt(), 1);
  assert.deepEqual(steps, ["Postprocess", ...layers.slice(0, -1)]);
  const html = await readFile(join(cwd, "comparison.html"), "utf8");
  const { rows } = JSON.parse(
    html.match(/id="data">(.+?)<\/script>/)?.[1] ?? "",
  );
  assert.equal(rows[1].milliseconds, 23);
  assert.equal(rows[1].delta.changed, 1);
  assert.equal(rows[1].delta.meanAbsolute, 20 / (3 * 256));
  assert.equal(rows[2].delta.changed, 0);
  assert.equal(await attempt([...args.slice(0, 2), "--json"]), 0);
  assert.deepEqual(await readdir(cwd).then((files) => files.sort()), [
    "comparison.html",
    "test.shape",
  ]);
  const summary = JSON.parse(output);
  assert.equal(summary.output, null);
  assert.equal(summary.threshold, 8);
  assert.match(summary.timing, /shader compilation/);
  assert.doesNotMatch(output, /data:image/);
  assert.equal(summary.rows[0].zeroContribution, null);
  assert.equal(summary.rows[1].status, "changed");
  assert.equal(summary.rows[2].zeroContribution, true);
  assert.equal(summary.rows[2].status, "unchanged");
  assert.match(summary.rows[2].guidance, /shadow/);
  assert.equal(summary.rows[3].zeroContribution, false);
  assert.equal(summary.rows[3].status, "subthreshold");
  assert.equal(summary.rows[3].delta.peak, 8);
  assert.equal(await attempt([...args.slice(0, 3), "both.html", "--json"]), 0);
  assert.deepEqual(JSON.parse(output), { ...summary, output: "both.html" });
  assert.equal(
    await readFile(join(cwd, "both.html"), "utf8").then((text) =>
      text.includes("data:image"),
    ),
    true,
  );

  assert.equal(
    picture(Buffer.from(rows[1].diff.split(",")[1], "base64")).rgb[0],
    160,
  );
});
