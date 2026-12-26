import { it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { run } from "../src/cli/main";
import { auditionOrder } from "../src/cli/blind";
import { encodeRgbaPng } from "../src/export/png";

it("auditions anonymous synchronized shots and identifies only a recorded choice", async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), "mulmo-audition-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const times: number[] = [];
  const cli = async (...argv: string[]) => {
    let out = "",
      err = "";
    const code = await run(argv, {
      cwd,
      stdout: (s) => (out += s),
      stderr: (s) => (err += s),
      frames: async (opts, use) => {
        await use(async (time) => {
          times.push(time);
          return encodeRgbaPng(
            new Uint8Array(opts.width * opts.height * 4).fill(
              Number(opts.script.match(/key 0 position (\d)/)?.[1]) + time,
            ),
            opts.width,
            opts.height,
          );
        });
      },
    });
    return { out, code, err };
  };
  const files = ["red", "blue", "green", "cyan", "magenta", "gold"].map(
    (x) => x + ".shape",
  );
  for (const [i, f] of files.entries())
    await writeFile(
      path.join(cwd, f),
      `animate {
 key 0 position ${i} 0 0
 key 2 position 2 0 0
 cube
}`,
    );
  const args = [
    "--brief",
    "A moving cube",
    "--key",
    "order.json",
    "-o",
    "takes",
    "--seed",
    "5142",
    "--width",
    "128",
    "--height",
    "96",
    "--json",
  ];
  const reveal = () => cli("verdict", "takes", "--key", "order.json", "--json");
  const vote = (pick: string) =>
    cli("verdict", "takes", "--pick", pick, "--reason", "Clear framing.");
  const shots = files.slice(0, 3);
  for (const invalid of [
    [...files, "extra.shape"],
    files.slice(0, 1),
    [...shots, "--times", "0,3"],
  ]) {
    assert.notEqual((await cli("audition", ...invalid, ...args)).code, 0);
  }
  const oversized = await cli(
    "audition",
    ...files,
    ...args.map((s) => (s === "128" ? "1024" : s)),
    "--frames",
    "32",
  );
  assert.match(oversized.err, /pixels/);
  assert.match(
    (
      await cli(
        "audition",
        ...shots,
        ...args.map((s) => (s === "order.json" ? "takes/order.json" : s)),
      )
    ).err,
    /inside/,
  );
  await writeFile(path.join(cwd, "still.shape"), "cube");
  assert.match(
    (await cli("audition", ...shots, "still.shape", ...args)).err,
    /equal duration/,
  );
  assert.deepEqual(times, []);
  const result = await cli("audition", ...shots, ...args, "--times", "0,1,2");
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(times, [0, 1, 2, 0, 1, 2, 0, 1, 2]);
  const dir = path.join(cwd, "takes");
  assert.deepEqual((await readdir(dir)).sort(), [
    "A.png",
    "B.png",
    "C.png",
    "review.json",
  ]);
  const packet = await readFile(path.join(dir, "review.json"), "utf8");
  assert.doesNotMatch(packet + result.out, /\.shape|5142|seed|scripts/);
  assert.equal((await reveal()).code, 1);
  assert.equal((await vote("F")).code, 1);
  assert.equal((await vote("C")).code, 0);
  assert.equal((await vote("A")).code, 1);
  const found = await reveal();
  assert.equal(found.code, 0, found.err);
  const order = auditionOrder(5142, 3);
  assert.equal(JSON.parse(found.out).file, shots[order[2] as number]);
  await writeFile(path.join(dir, "C.png"), "modified");
  assert.equal((await reveal()).code, 1);
  const six = await cli(
    "audition",
    ...files,
    ...args.map((x) =>
      x === "takes" ? "six" : x === "order.json" ? "six.json" : x,
    ),
    "--times",
    "1",
  );
  assert.equal(six.code, 0, six.err);
  assert.equal(
    (await cli("verdict", "six", "--pick", "F", "--reason", "Last")).code,
    0,
  );
  assert.equal((await cli("verdict", "six", "--key", "order.json")).code, 1);
  assert.equal((await cli("verdict", "six", "--key", "six.json")).code, 0);
});
