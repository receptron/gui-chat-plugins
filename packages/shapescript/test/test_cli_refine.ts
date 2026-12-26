import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "../src/cli/args";
import { run } from "../src/cli/main";
import { encodeRgbaPng } from "../src/export/png";

const repair = [
  "refine",
  "original",
  "revised.shape",
  "--from-key",
  "first.json",
  "--key",
  "next.json",
  "-o",
  "second",
  "--json",
];

it("requires separate input and output keys and inherits the shooting constraints", () => {
  for (const bad of [
    repair.slice(0, 3),
    repair.filter((x) => x !== "--from-key" && x !== "first.json"),
    repair.filter((x) => x !== "--key" && x !== "next.json"),
    ...[
      "--width",
      "--height",
      "--brief",
      "--times",
      "--columns",
      "--crop",
      "--frames",
    ].map((flag) => [...repair, flag, "100"]),
  ]) {
    assert.throws(() => parseArgs(bad));
  }
});

for (const command of ["audition", "review"])
  it(
    "repairs only the verified " +
      command +
      " winner and repeats without leaking earlier choices",
    async (t) => {
      const cwd = await mkdtemp(path.join(tmpdir(), "refine-"));
      t.after(() => rm(cwd, { recursive: true, force: true }));
      const input = [
        "a.shape",
        "b.shape",
        ...(command === "audition" ? ["c.shape"] : []),
      ];
      const script = (i: number) => `animate {
 key 0 position ${i} 0 0
 key 2 position 0 0 0
 cube
}`;
      for (const [i, f] of [...input, "revised.shape", "final.shape"].entries())
        await writeFile(path.join(cwd, f), script(i));
      let drift = 0;
      const rendered: number[] = [];
      const cli = async (...args: string[]) => {
        let out = "",
          err = "";
        const code = await run(args, {
          cwd,
          stdout: (v) => (out += v),
          stderr: (v) => (err += v),
          frames: async (opts, use) => {
            const value = Number(opts.script.match(/position (\d)/)?.[1]);
            rendered.push(value);
            await use((time) =>
              encodeRgbaPng(
                new Uint8Array(opts.width * opts.height * 4).fill(
                  100 + time * 10 + value * 10 + drift,
                ),
                opts.width,
                opts.height,
              ),
            );
          },
        });
        return { code, out, err };
      };
      const ok = async (...args: string[]) => {
        const r = await cli(...args);
        assert.equal(r.code, 0, r.err);
        return r.out;
      };
      const read = (file: string) => readFile(path.join(cwd, file), "utf8");
      const original = [
        "--seed",
        "415",
        "--width",
        "160",
        "--height",
        "112",
        "--crop",
        "12,16,128,72",
        "--times",
        "0,0.5,2",
        "--columns",
        "2",
        "--brief",
        "Show a moving cube",
        "--key",
        "first.json",
        "-o",
        "original",
      ];
      await ok(command, ...input, ...original);
      rendered.length = 0;
      assert.equal((await cli(...repair)).code, 1);
      const pick = command === "audition" ? "C" : "B";
      await ok(
        "verdict",
        "original",
        "--pick",
        pick,
        "--reason",
        "Secret feedback",
      );
      const winner = JSON.parse(
        await ok("verdict", "original", "--key", "first.json", "--json"),
      ).file;
      const idx = input.indexOf(winner);
      const file = path.join(cwd, winner);
      await writeFile(file, script(idx) + "\n");
      assert.match((await cli(...repair)).err, /winning script has changed/);
      await writeFile(file, script(idx));
      const png = path.join(cwd, "original", pick + ".png");
      const bytes = await readFile(png);
      await writeFile(png, "tampered");
      assert.equal((await cli(...repair)).code, 1);
      await writeFile(png, bytes);
      const packetFile = "original/review.json";
      const packet = JSON.parse(await read(packetFile));
      await writeFile(
        path.join(cwd, packetFile),
        JSON.stringify({ ...packet, times: [0] }),
      );
      assert.equal((await cli(...repair)).code, 1);
      await writeFile(path.join(cwd, packetFile), JSON.stringify(packet));
      const key = JSON.parse(await read("first.json"));
      await writeFile(
        path.join(cwd, "bad.json"),
        JSON.stringify({ ...key, order: {} }),
      );
      assert.equal(
        (await cli(...repair.map((x) => (x === "first.json" ? "bad.json" : x))))
          .code,
        1,
      );
      await writeFile(path.join(cwd, "still.shape"), "cube");
      assert.match(
        (
          await cli(
            ...repair.map((x) => (x === "revised.shape" ? "still.shape" : x)),
          )
        ).err,
        /duration/,
      );
      assert.deepEqual(rendered, []);
      drift = 30;
      assert.match((await cli(...repair)).err, /no longer renders identically/);
      drift = 0;
      assert.deepEqual(rendered, [idx]);
      rendered.length = 0;
      const output = await ok(...repair);
      assert.deepEqual(rendered, [idx, input.length]);
      const fresh = JSON.parse(await read("second/review.json"));
      for (const prop of [
        "times",
        "brief",
        "width",
        "height",
        "crop",
        "frameWidth",
        "frameHeight",
        "columns",
      ])
        assert.deepEqual(fresh[prop], packet[prop]);
      assert.deepEqual((await readdir(path.join(cwd, "second"))).sort(), [
        "A.png",
        "B.png",
        "review.json",
      ]);
      assert.doesNotMatch(
        output + JSON.stringify(fresh),
        /\.shape|Secret feedback|original|previous|415/,
      );
      const next = JSON.parse(await read("next.json"));
      assert.equal(next.before, winner);
      assert.equal(next.previous.pick, pick);
      assert.equal(next.previous.reason, "Secret feedback");
      assert.equal(next.previous.script, next.scripts.before);
      assert.equal(next.after, "revised.shape");
      const keep = next.order.A === "after" ? "A" : "B";
      await ok("verdict", "second", "--pick", keep, "--reason", "Improved");
      await ok(
        "refine",
        "second",
        "final.shape",
        "--from-key",
        "next.json",
        "--key",
        "last.json",
        "-o",
        "last",
      );
      assert.equal(JSON.parse(await read("last.json")).before, "revised.shape");
    },
  );
