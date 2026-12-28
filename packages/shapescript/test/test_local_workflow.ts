import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run, type WithFrames } from "../src/cli/main";

const scene = `camera {
 position 0 0 6
 target 0 0 0
 fov .25
}
cube {
    name "Hero"
    size 1
}`;
const spec = JSON.stringify({
  width: 320,
  height: 180,
  shots: [{ subject: "Hero", times: [0] }],
});

it("keeps production, framing checks and compaction local, including browser evidence and cold imports", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "local-shot-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  let requests = 0,
    browsers = 0;
  const deny = async () => {
    requests++;
    throw Error("unexpected network request");
  };
  t.mock.method(globalThis, "fetch", deny);
  const frames: WithFrames = async (options, use) => {
    browsers++;
    assert.equal(options.script.trim(), scene);
    const item = {
      drawables: 1,
      visible: true,
      color: "#fff",
      coverage: 0.1,
      bbox: null,
    };
    await use(async () => new Uint8Array([1, 2, 3]), {
      pass: async () => {
        throw Error("unexpected pass");
      },
      inspect: async (time) => ({
        time,
        width: 320,
        height: 180,
        background: 57550,
        objects: [
          { ...item, id: 1, name: "Hero", parent: null, pixels: 8 },
          { ...item, id: 2, name: "Child", parent: 1, pixels: 12 },
          { ...item, id: 3, name: "Wall", parent: null, pixels: 30 },
        ],
      }),
    });
  };
  async function cli(code: number, ...argv: string[]) {
    let out = "",
      err = "";
    const actual = await run(argv, {
      cwd,
      fetch: deny,
      frames,
      stdout: (s) => (out += s),
      stderr: (s) => (err += s),
    });
    assert.equal(actual, code, argv.join(" ") + err + out);
    return out;
  }
  await writeFile(join(cwd, "take.shape"), scene);
  await writeFile(join(cwd, "shot.json"), spec);
  await cli(0, "production", "init", "take.shape", "shot.json");
  await cli(0, "contract", "take.shape", "--spec", "shot.json", "--json");
  await cli(0, "optimize", "take.shape", "-o", "small.shape");
  await cli(0, "production", "checkpoint", "small.shape");
  await cli(0, "production", "status");
  await cli(0, "production", "resume", "--out", "copy");
  assert.equal(await readFile(join(cwd, "copy", "shot.json"), "utf8"), spec);
  assert.equal(browsers, 0);
  const args = ["contract", "take.shape", "--spec", "shot.json", "--json"];
  const report = JSON.parse(
    await cli(1, ...args, "--html", "check.html", "--min-pixels", "21"),
  );
  assert.equal(report.samples[0].pixels, 20);
  assert.equal(report.ok, false);
  const html = await readFile(join(cwd, "check.html"), "utf8");
  assert.match(html, /20 px/);
  assert.match(html, /default-src 'none'/);
  assert.ok(html.includes(report.sourceSha256));
  await cli(0, ...args, "--min-pixels", "20");
  assert.equal(browsers, 2);
  await writeFile(
    join(cwd, "take.shape"),
    'import "demo/missing@1.0" as Missing\nMissing',
  );
  await cli(1, ...args);
  assert.ok(JSON.parse(await cli(1, ...args, "--min-pixels", "1")).error);
  await writeFile(join(cwd, "take.shape"), scene);
  await writeFile(join(cwd, "shot.json"), spec.replace("[0]", "[1]"));
  await cli(1, ...args, "--html", "late.html");
  assert.match(
    await readFile(join(cwd, "late.html"), "utf8"),
    /Time exceeds duration/,
  );
  assert.equal(browsers, 2);
  await writeFile(join(cwd, "shot.json"), spec);
  const focused = async (file: string, ...flags: string[]) =>
    JSON.parse(
      await cli(
        flags.includes("21") ? 1 : 0,
        ...args,
        "--html",
        file,
        "--only-failures",
        ...flags,
      ),
    );
  const passing = await focused("clean.html");
  assert.equal(passing.inspectedFrames, 0);
  assert.equal(browsers, 2);
  const checked = await focused("checked.html", "--min-pixels", "20");
  assert.equal(checked.inspectedFrames, 1);
  assert.equal(checked.previewFrames, 0);
  const failed = await focused("failed.html", "--min-pixels", "21");
  assert.equal(failed.previewFrames, 1);
  assert.match(
    await readFile(join(cwd, "failed.html"), "utf8"),
    /Visible pixels below 21/,
  );
  assert.equal(requests, 0);
});
