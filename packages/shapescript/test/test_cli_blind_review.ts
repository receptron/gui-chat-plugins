// `mulmo3d review` and `mulmo3d verdict` (VISION-PLAN.md, stage 5): a blind
// pair for a reviewer who has seen neither script, and their answer. With a
// stand-in for the browser, as test_cli_review.ts has: what is tried here is
// what the pair carries (nothing that tells before from after: its PNG
// chunks, its names, its JSON and what is printed), that the order is its
// seed's and a review is run again from it, and that a verdict is unblinded
// by its own key only. Then the fixed set of 20 regressions, as scripts, and
// the script that draws and scores it (scripts/blind-review.ts).

import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { UsageError, parseArgs, type CliOptions } from "../src/cli/args";
import { orderOf, sha256, type ReviewKey } from "../src/cli/blind";
import { checkScript } from "../src/cli/check";
import { run, type CliDeps, type WithFrames } from "../src/cli/main";
import { crc32, encodeRgbaPng } from "../src/export/png";
import {
  describeScore,
  prepare,
  score,
  type Cli,
} from "../scripts/blind-review";
import {
  BLIND_CASES,
  BLIND_PASS,
  REGRESSIONS,
  type BlindCase,
} from "./fixtures/blindReview";

const BEFORE = `animate {
key 0 position 0 0 0
key 2 position 2 0 0
cube {
name "crate"
}
}`;
const AFTER = BEFORE.replace("2 0 0", "0 2 0");
const BRIEF = "A crate slides to the right and stays in view.";

/** Two seeds, one for each order. */
const seedOf = (first: "before" | "after"): number => {
  for (let seed = 0; seed < 64; seed++)
    if (orderOf(seed).A === first) return seed;
  throw new Error(`no seed of the first 64 puts ${first} first`);
};
const BEFORE_FIRST = seedOf("before");
const AFTER_FIRST = seedOf("after");

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "mulmo3d-blind-"));
  writeFileSync(path.join(dir, "before.shape"), BEFORE);
  writeFileSync(path.join(dir, "after.shape"), AFTER);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A page that draws a real PNG of the size asked for: a grey of the script
 *  it was given (and of nothing else of the run), lighter the later. */
const fakeFrames =
  (opened: string[] = []): WithFrames =>
  async (options, use) => {
    opened.push(options.script);
    const shade = parseInt(sha256(options.script).slice(0, 2), 16) % 128;
    await use(async (time) => {
      const grey = shade + Math.round(time * 40);
      const pixels = new Uint8Array(options.width * options.height * 4);
      for (let at = 0; at < pixels.length; at += 4)
        pixels.set([grey, grey, grey, 255], at);
      return encodeRgbaPng(pixels, options.width, options.height);
    });
  };

async function cli(
  argv: string[],
  deps: Partial<CliDeps> = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(argv, {
    cwd: dir,
    stdout: (said) => (out += said),
    stderr: (said) => (err += said),
    frames: fakeFrames(),
    spawn: () => {
      throw new Error("a process was started");
    },
    fetch: () => {
      throw new Error("the network was asked");
    },
    ...deps,
  });
  return { code, out, err };
}

const review = (
  seed: number,
  out = "pair",
  key = "kept/key.json",
  more: string[] = [],
) =>
  cli([
    "review",
    "before.shape",
    "after.shape",
    "--brief",
    BRIEF,
    "--seed",
    String(seed),
    "--frames",
    "3",
    "--key",
    key,
    "-o",
    out,
    ...more,
  ]);

const bytes = (...parts: string[]): Buffer =>
  readFileSync(path.join(dir, ...parts));
const json = <T>(...parts: string[]): T =>
  JSON.parse(bytes(...parts).toString("utf8")) as T;

/** The chunks of a PNG, each with its CRC checked, and nothing after IEND. */
function chunksOf(png: Uint8Array): { type: string; data: Uint8Array }[] {
  assert.deepEqual(
    [...png.subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
    "a PNG signature",
  );
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: { type: string; data: Uint8Array }[] = [];
  let at = 8;
  while (at < png.length) {
    const length = view.getUint32(at);
    const type = Buffer.from(png.subarray(at + 4, at + 8)).toString("latin1");
    const data = png.subarray(at + 8, at + 8 + length);
    assert.equal(
      view.getUint32(at + 8 + length),
      crc32(png.subarray(at + 4, at + 8 + length)),
      `${type}: its CRC`,
    );
    chunks.push({ type, data });
    at += 12 + length;
  }
  assert.equal(at, png.length, "nothing after the last chunk");
  return chunks;
}

const parsed = (argv: string[]): CliOptions => {
  const options = parseArgs(argv);
  assert.notEqual(options, "help");
  return options as CliOptions;
};

describe("mulmo3d review, verdict: the command line", () => {
  it("reads a review and a verdict", () => {
    const made = parsed(
      "review a.shape b.shape --brief Brief --key k.json -o pair --seed 7".split(
        " ",
      ),
    );
    assert.deepEqual(
      [made.file, made.after, made.brief, made.key, made.out, made.seed],
      ["a.shape", "b.shape", "Brief", "k.json", "pair", 7],
    );
    // A sheet for each scene, laid out as a storyboard is.
    assert.deepEqual(
      [made.frames, made.width, made.height, made.columns],
      [8, 384, 216, 3],
    );
    const unseeded = parsed(
      "review a.shape b.shape --brief Brief --key k.json -o pair".split(" "),
    );
    assert.equal(unseeded.seed, undefined);

    const answer = parsed(["verdict", "pair", "--pick", "B", "--reason", "x"]);
    assert.deepEqual(
      [answer.file, answer.pick, answer.reason, answer.key],
      ["pair", "B", "x", undefined],
    );
    const opened = parsed("verdict pair --key k.json --json".split(" "));
    assert.deepEqual(
      [opened.pick, opened.key, opened.json],
      [undefined, "k.json", true],
    );
  });

  it("refuses what it cannot run, before anything is read", () => {
    const base = "review a.shape b.shape --brief Brief --key k.json -o pair";
    const refused: [string[], RegExp][] = [
      [["review", "a.shape"], /review needs two \.shape files/],
      [
        "review a.shape b.shape --key k.json -o pair".split(" "),
        /review needs --brief/,
      ],
      [
        "review a.shape b.shape --brief Brief -o pair".split(" "),
        /review needs --key <file\.json>/,
      ],
      [
        "review a.shape b.shape --brief Brief --key k.json".split(" "),
        /review needs -o <path>/,
      ],
      [
        "review a.shape b.shape --brief Brief --key k.txt -o pair".split(" "),
        /--key is a \.json file/,
      ],
      [`${base} --seed 1.5`.split(" "), /--seed is a whole number from 0 to/],
      [`${base} --seed -1`.split(" "), /--seed is a whole number from 0 to/],
      [`${base} --seed 4294967296`.split(" "), /--seed is a whole number/],
      [`${base} --frames 1`.split(" "), /--frames is a whole number from 2/],
      [`${base} --pick A`.split(" "), /review takes no --pick/],
      [`${base} --subject crate`.split(" "), /review takes no --subject/],
      [
        [
          "review",
          "a.shape",
          "b.shape",
          "--brief",
          "  ",
          "--key",
          "k.json",
          "-o",
          "pair",
        ],
        /--brief needs words/,
      ],
      [["verdict"], /verdict needs the directory of a review/],
      [["verdict", "pair"], /verdict needs --pick A or --pick B/],
      [["verdict", "pair", "--pick", "G", "--reason", "x"], /--pick is A or B/],
      [["verdict", "pair", "--pick", "a", "--reason", "x"], /--pick is A or B/],
      [["verdict", "pair", "--pick", "A"], /--pick needs --reason/],
      [["verdict", "pair", "--reason", "x"], /--reason goes with --pick/],
      [
        ["verdict", "pair", "other", "--pick", "A", "--reason", "x"],
        /verdict takes one directory/,
      ],
      [
        "verdict pair --key k.json --seed 1".split(" "),
        /verdict takes no --seed/,
      ],
      ["verdict pair --key k.json --fonts f".split(" "), /takes no --fonts/],
      ["storyboard a.shape -o s.png --brief x".split(" "), /takes no --brief/],
      ["compare a.shape b.shape -o s.png --seed 1".split(" "), /no --seed/],
    ];
    for (const [argv, message] of refused)
      assert.throws(
        () => parseArgs(argv),
        (error) => error instanceof UsageError && message.test(error.message),
        argv.join(" "),
      );
  });
});

describe("mulmo3d review: the blind pair", () => {
  it("writes two sheets and the brief, and the key somewhere else", async () => {
    const opened: string[] = [];
    const { code, out, err } = await cli(
      [
        "review",
        "before.shape",
        "after.shape",
        "--brief",
        BRIEF,
        "--seed",
        String(BEFORE_FIRST),
        "--frames",
        "3",
        "--key",
        "kept/key.json",
        "-o",
        "pair",
      ],
      { frames: fakeFrames(opened) },
    );
    assert.equal(code, 0, err);
    // One page a script, and nothing else is drawn.
    assert.deepEqual(opened, [BEFORE, AFTER]);
    assert.deepEqual(readdirSync(path.join(dir, "pair")).sort(), [
      "A.png",
      "B.png",
      "review.json",
    ]);
    assert.deepEqual(json("pair", "review.json"), {
      mulmo3dReview: 1,
      brief: BRIEF,
      question: json<{ question: string }>("pair", "review.json").question,
      sheets: { A: "A.png", B: "B.png" },
      width: 384,
      height: 216,
      columns: 3,
      times: [0, 1, 2],
      cuts: [],
    });
    const key = json<ReviewKey>("kept", "key.json");
    assert.equal(key.seed, BEFORE_FIRST);
    assert.deepEqual(key.order, { A: "before", B: "after" });
    assert.deepEqual([key.before, key.after], ["before.shape", "after.shape"]);
    assert.deepEqual(key.scripts, {
      before: sha256(BEFORE),
      after: sha256(AFTER),
    });
    assert.deepEqual(key.sheets, {
      A: sha256(bytes("pair", "A.png")),
      B: sha256(bytes("pair", "B.png")),
    });
    assert.notEqual(key.sheets.A, key.sheets.B);
    assert.match(out, /key: kept\/key\.json|key: kept\\key\.json/);
  });

  it("has nothing in its PNGs but the picture", async () => {
    assert.equal((await review(AFTER_FIRST)).code, 0);
    for (const name of ["A.png", "B.png"]) {
      const chunks = chunksOf(bytes("pair", name));
      // No tEXt, iTXt, zTXt, tIME, eXIf or any other chunk a name, a date or
      // an order could be in: the header, the pixels and the end.
      assert.deepEqual(
        chunks.map((chunk) => chunk.type),
        ["IHDR", "IDAT", "IEND"],
        name,
      );
      const [header, , end] = chunks;
      assert.equal(header?.data.length, 13);
      assert.equal(end?.data.length, 0);
    }
    // Both are the same size, with the same header: one layout for both.
    assert.deepEqual(
      chunksOf(bytes("pair", "A.png"))[0]?.data,
      chunksOf(bytes("pair", "B.png"))[0]?.data,
    );
  });

  it("gives the same files whichever scene is A, but for their names", async () => {
    // The same two scripts, in each order: what a reviewer is given.
    mkdirSync(path.join(dir, "one"));
    mkdirSync(path.join(dir, "other"));
    const one = await review(BEFORE_FIRST, "one/pair", "one-key.json");
    const other = await review(AFTER_FIRST, "other/pair", "other-key.json");
    assert.equal(one.code, 0, one.err);
    assert.equal(other.code, 0, other.err);
    // A scene's sheet is the same bytes under either name: nothing in a
    // sheet is of its place.
    assert.ok(
      bytes("one", "pair", "A.png").equals(bytes("other", "pair", "B.png")),
    );
    assert.ok(
      bytes("one", "pair", "B.png").equals(bytes("other", "pair", "A.png")),
    );
    assert.ok(
      !bytes("one", "pair", "A.png").equals(bytes("one", "pair", "B.png")),
    );
    // The brief beside them is the same file, byte for byte, and so is what
    // was printed (but for the directory's own name).
    assert.ok(
      bytes("one", "pair", "review.json").equals(
        bytes("other", "pair", "review.json"),
      ),
    );
    assert.equal(
      one.out.replaceAll("one", "other"),
      other.out,
      "what is printed says nothing of the order",
    );
    assert.deepEqual(
      readdirSync(path.join(dir, "one", "pair")).sort(),
      readdirSync(path.join(dir, "other", "pair")).sort(),
    );
    // Neither file name, neither role and no seed is in what the reviewer
    // reads; the only "before" and "after" are the question's own words.
    const packet = bytes("one", "pair", "review.json").toString("utf8");
    const { question } = JSON.parse(packet) as { question: string };
    const rest = packet.replace(JSON.stringify(question), "");
    for (const word of ["before", "after", ".shape", "seed", "order", "key"])
      assert.ok(!rest.includes(word), `review.json says "${word}"`);
    for (const said of [one.out, one.err])
      assert.doesNotMatch(said, /seed|before|after|\.shape/);
    // The keys say which was which, and differ.
    assert.equal(json<ReviewKey>("one-key.json").order.A, "before");
    assert.equal(json<ReviewKey>("other-key.json").order.A, "after");
  });

  it("makes the order of the seed, and the same pair of the same seed", async () => {
    // A function of the seed alone, each way about as often.
    const orders = Array.from({ length: 200 }, (_, seed) => orderOf(seed).A);
    assert.deepEqual(
      orders,
      Array.from({ length: 200 }, (_, seed) => orderOf(seed).A),
    );
    const beforeFirst = orders.filter((first) => first === "before").length;
    assert.ok(beforeFirst > 70 && beforeFirst < 130, String(beforeFirst));
    for (const seed of [0, 1, 4294967295]) {
      const { A, B } = orderOf(seed);
      assert.deepEqual([A, B].sort(), ["after", "before"]);
    }
    assert.throws(() => orderOf(1.5), /whole number/);
    assert.throws(() => orderOf(-1), /whole number/);

    // Run again from the seed its key recorded: the same files.
    mkdirSync(path.join(dir, "again"));
    assert.equal((await review(AFTER_FIRST)).code, 0);
    const { seed } = json<ReviewKey>("kept", "key.json");
    assert.equal((await review(seed, "again/pair", "again/key.json")).code, 0);
    for (const name of ["A.png", "B.png", "review.json"])
      assert.ok(bytes("pair", name).equals(bytes("again", "pair", name)), name);
    assert.ok(bytes("kept", "key.json").equals(bytes("again", "key.json")));
  });

  it("draws a seed where none is given, and records it", async () => {
    const seeds = new Set<number>();
    for (const name of ["p1", "p2", "p3", "p4"]) {
      const { code, err } = await cli([
        "review",
        "before.shape",
        "after.shape",
        "--brief",
        BRIEF,
        "--key",
        `${name}.json`,
        "-o",
        name,
      ]);
      assert.equal(code, 0, err);
      const key = json<ReviewKey>(`${name}.json`);
      assert.ok(Number.isInteger(key.seed) && key.seed >= 0);
      assert.deepEqual(key.order, orderOf(key.seed));
      assert.equal(
        key.sheets.A,
        sha256(bytes(name, "A.png")),
        "the key is of the pair that was written",
      );
      seeds.add(key.seed);
    }
    assert.ok(seeds.size > 1, "each review draws its own seed");
  });

  it("answers as JSON without the seed or the order", async () => {
    const { code, out } = await review(BEFORE_FIRST, "pair", "kept/key.json", [
      "--json",
    ]);
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(out), {
      out: "pair",
      files: ["A.png", "B.png", "review.json"],
      key: "kept/key.json",
      width: 384,
      height: 216,
      columns: 3,
      times: [0, 1, 2],
      cuts: [],
    });
  });

  it("keeps the key out of the pair, and overwrites nothing", async () => {
    for (const key of [
      "pair/key.json",
      "pair/deep/key.json",
      "./pair/k.json",
      // A name that begins with two dots is a name, not the way out.
      "pair/..hidden.json",
      "pair/..deep/key.json",
      "pair/sub/../..hidden.json",
    ]) {
      const inside = await review(1, "pair", key);
      assert.equal(inside.code, 1);
      assert.match(inside.err, /is inside pair, which the reviewer is given/);
    }
    assert.ok(!existsSync(path.join(dir, "pair")), "nothing was drawn");

    assert.equal((await review(1)).code, 0);
    const first = bytes("pair", "A.png");
    const again = await review(2);
    assert.equal(again.code, 1);
    assert.match(again.err, /A\.png already exists: it is not overwritten/);
    const elsewhere = await review(2, "pair2");
    assert.equal(elsewhere.code, 1);
    assert.match(elsewhere.err, /key\.json already exists/);
    assert.ok(!existsSync(path.join(dir, "pair2")), "nothing was drawn");
    assert.ok(first.equals(bytes("pair", "A.png")));

    writeFileSync(path.join(dir, "file"), "");
    const onFile = await review(1, "file", "k2.json");
    assert.equal(onFile.code, 1);
    assert.match(onFile.err, /file is not a directory/);
  });

  it("takes a key beside the pair, whatever its name begins with", async () => {
    for (const [out, key] of [
      ["pair", "..hidden.json"],
      ["pair2", "..keys/key.json"],
      ["pair3", "pair3.json"],
      ["in/pair", "in/..key.json"],
    ] as const) {
      const { code, err } = await review(1, out, key);
      assert.equal(code, 0, `${key}: ${err}`);
      assert.deepEqual(readdirSync(path.join(dir, out)).sort(), [
        "A.png",
        "B.png",
        "review.json",
      ]);
      assert.equal(json<ReviewKey>(key).seed, 1);
    }
  });

  it("keeps the key out of the pair by another name of it", async () => {
    /** A link to a directory: a junction on Windows, which needs no right. */
    const link = (target: string, name: string): void =>
      symlinkSync(path.join(dir, target), path.join(dir, name), "junction");
    const refused = async (out: string, key: string): Promise<void> => {
      const { code, err } = await review(1, out, key);
      assert.equal(code, 1, `${out}, ${key}`);
      assert.match(err, /is inside .*, which the reviewer is given/);
    };
    // The pair's directory is there, under a second name.
    mkdirSync(path.join(dir, "pair"));
    link("pair", "alias");
    await refused("pair", "alias/key.json");
    await refused("pair", "alias/deep/key.json");
    await refused("alias", "pair/key.json");
    // A directory in it, under a name outside it.
    mkdirSync(path.join(dir, "pair", "sub"));
    link("pair/sub", "aside");
    await refused("pair", "aside/key.json");
    assert.deepEqual(readdirSync(path.join(dir, "pair", "sub")), []);
    assert.deepEqual(readdirSync(path.join(dir, "pair")), ["sub"]);

    // A pair that is not there yet, under a directory with two names.
    mkdirSync(path.join(dir, "real"));
    link("real", "other");
    await refused("real/pair", "other/pair/key.json");
    await refused("other/pair", "real/pair/key.json");
    assert.deepEqual(readdirSync(path.join(dir, "real")), []);
    // Beside the pair is beside it by either name.
    const beside = await review(1, "other/pair", "real/key.json");
    assert.equal(beside.code, 0, beside.err);
    assert.deepEqual(readdirSync(path.join(dir, "real")).sort(), [
      "key.json",
      "pair",
    ]);
  });

  it("gives the reviewer a directory with nothing else in it", async () => {
    // An answer left from another review would be taken for this pair's.
    mkdirSync(path.join(dir, "stale"));
    writeFileSync(path.join(dir, "stale", "verdict.json"), "{}");
    const stale = await review(1, "stale", "stale.json");
    assert.equal(stale.code, 1);
    assert.match(stale.err, /stale already has verdict\.json in it/);
    mkdirSync(path.join(dir, "used", "notes"), { recursive: true });
    const used = await review(1, "used", "used.json");
    assert.equal(used.code, 1);
    assert.match(used.err, /used already has notes in it/);
    for (const name of ["stale", "used"]) {
      assert.equal(readdirSync(path.join(dir, name)).length, 1, name);
      assert.ok(!existsSync(path.join(dir, `${name}.json`)), "no key");
    }
    // A review's own file is named first, beside whatever else is there.
    assert.equal((await review(1, "pair", "k1.json")).code, 0);
    writeFileSync(path.join(dir, "pair", "verdict.json"), "{}");
    const again = await review(2, "pair", "k2.json");
    assert.equal(again.code, 1);
    assert.match(again.err, /A\.png already exists: it is not overwritten/);
    // An empty directory is one of its own.
    mkdirSync(path.join(dir, "empty"));
    assert.equal((await review(1, "empty", "empty.json")).code, 0);
  });

  it("names the script that does not build", async () => {
    writeFileSync(path.join(dir, "after.shape"), "cube {\n size\n");
    const { code, err } = await review(1);
    assert.equal(code, 1);
    assert.match(err, /after\.shape/);
    assert.ok(!existsSync(path.join(dir, "pair")));
    assert.ok(!existsSync(path.join(dir, "kept")));
  });
});

describe("mulmo3d verdict", () => {
  const record = (pick: string, reason = "It stays in view.") =>
    cli(["verdict", "pair", "--pick", pick, "--reason", reason]);

  it("records the answer beside the sheets, once", async () => {
    assert.equal((await review(AFTER_FIRST)).code, 0);
    const { code, out, err } = await record("A");
    assert.equal(code, 0, err);
    assert.match(out, /^pair[/\\]verdict\.json\tA\n$/);
    assert.deepEqual(json("pair", "verdict.json"), {
      mulmo3dVerdict: 1,
      pick: "A",
      reason: "It stays in view.",
      sheets: {
        A: sha256(bytes("pair", "A.png")),
        B: sha256(bytes("pair", "B.png")),
      },
    });
    // Recording it took no key, and told nothing.
    assert.doesNotMatch(out, /before|after|seed/);
    const again = await record("B", "On second thoughts.");
    assert.equal(again.code, 1);
    assert.match(again.err, /already exists: an answer is recorded once/);
    assert.equal(json<{ pick: string }>("pair", "verdict.json").pick, "A");
  });

  it("says which scene was picked, with the key", async () => {
    for (const [seed, pick, picked] of [
      [BEFORE_FIRST, "A", "before"],
      [BEFORE_FIRST, "B", "after"],
      [AFTER_FIRST, "A", "after"],
      [AFTER_FIRST, "B", "before"],
    ] as const) {
      const name = `pair-${seed}-${pick}`;
      const key = `keys/${name}.json`;
      assert.equal((await review(seed, name, key)).code, 0);
      const recorded = await cli([
        "verdict",
        name,
        "--pick",
        pick,
        "--reason",
        "Because.",
      ]);
      assert.equal(recorded.code, 0, recorded.err);
      const { code, out, err } = await cli([
        "verdict",
        name,
        "--key",
        key,
        "--json",
      ]);
      assert.equal(code, 0, err);
      const other = picked === "before" ? "after" : "before";
      assert.deepEqual(JSON.parse(out), {
        out: path.join(name, "verdict.json"),
        pick,
        reason: "Because.",
        picked,
        file: `${picked}.shape`,
        other: `${other}.shape`,
        seed,
        order: orderOf(seed),
      });
      const words = await cli(["verdict", name, "--key", key]);
      assert.match(
        words.out,
        new RegExp(`picked: ${picked} \\(${picked}\\.shape\\)`),
      );
    }
  });

  it("records and unblinds in one run", async () => {
    assert.equal((await review(AFTER_FIRST)).code, 0);
    const { code, out } = await cli([
      "verdict",
      "pair",
      "--pick",
      "B",
      "--reason",
      "Because.",
      "--key",
      "kept/key.json",
    ]);
    assert.equal(code, 0);
    assert.match(out, /picked: before \(before\.shape\)/);
    assert.ok(existsSync(path.join(dir, "pair", "verdict.json")));
  });

  it("unblinds nothing before there is an answer", async () => {
    assert.equal((await review(AFTER_FIRST)).code, 0);
    const { code, out, err } = await cli([
      "verdict",
      "pair",
      "--key",
      "kept/key.json",
    ]);
    assert.equal(code, 1);
    assert.equal(out, "");
    assert.match(err, /verdict\.json is not there: there is no answer/);
    assert.doesNotMatch(err, /picked|before\.shape|after\.shape/);
  });

  it("refuses a key or a sheet that is not this review's", async () => {
    assert.equal((await review(AFTER_FIRST)).code, 0);
    assert.equal((await review(AFTER_FIRST, "same", "same.json")).code, 0);
    assert.equal((await review(BEFORE_FIRST, "swap", "swap.json")).code, 0);
    assert.equal((await record("A")).code, 0);
    const unblind = (key: string) => cli(["verdict", "pair", "--key", key]);
    assert.equal((await unblind("kept/key.json")).code, 0);
    // The key of the same two scripts in the other order: other sheets.
    const swapped = await unblind("swap.json");
    assert.equal(swapped.code, 1);
    assert.match(swapped.err, /the key is not of this review/);
    assert.equal(swapped.out, "");

    // An order written by hand is not its seed's.
    const key = json<ReviewKey>("kept", "key.json");
    writeFileSync(
      path.join(dir, "edited.json"),
      JSON.stringify({ ...key, order: { A: "before", B: "after" } }),
    );
    const edited = await unblind("edited.json");
    assert.equal(edited.code, 1);
    assert.match(edited.err, /its order is not the order of its seed/);

    for (const [name, text] of [
      ["empty.json", "{}"],
      ["broken.json", "{"],
      ["list.json", "[]"],
      ["verdictish.json", JSON.stringify(json("pair", "verdict.json"))],
    ] as const) {
      writeFileSync(path.join(dir, name), text);
      const refused = await unblind(name);
      assert.equal(refused.code, 1, name);
      assert.match(refused.err, /is not (the key of a review|JSON)/, name);
    }
    const missing = await unblind("nowhere.json");
    assert.equal(missing.code, 1);
    assert.match(missing.err, /nowhere\.json is not there/);

    // A sheet changed after the answer: the answer is of another picture.
    writeFileSync(path.join(dir, "pair", "B.png"), bytes("pair", "A.png"));
    const changed = await unblind("kept/key.json");
    assert.equal(changed.code, 1);
    assert.match(changed.err, /B\.png has changed since/);
  });

  it("needs the directory of a review", async () => {
    const nowhere = await record("A");
    assert.equal(nowhere.code, 1);
    assert.match(nowhere.err, /pair is not the directory of a review/);
    mkdirSync(path.join(dir, "pair"));
    const empty = await record("A");
    assert.equal(empty.code, 1);
    assert.match(empty.err, /A\.png is not there/);
    assert.ok(!existsSync(path.join(dir, "pair", "verdict.json")));
  });
});

describe("the fixed set of 20 regressions", () => {
  const linesOf = (script: string): string[] => script.split("\n");
  /** The lines of each script the other has not. */
  const changed = (one: BlindCase): [string[], string[]] => {
    const intact = linesOf(one.intact);
    const regressed = linesOf(one.regressed);
    return [
      intact.filter((line) => !regressed.includes(line)),
      regressed.filter((line) => !intact.includes(line)),
    ];
  };

  it("is 20 cases: five scenes, each broken four ways", () => {
    assert.equal(BLIND_CASES.length, 20);
    assert.equal(BLIND_PASS, 18);
    assert.equal(new Set(BLIND_CASES.map((one) => one.id)).size, 20);
    assert.deepEqual(REGRESSIONS, [
      "lost-shadow",
      "subject-out-of-frame",
      "flat-lighting",
      "clipped-highlight",
    ]);
    const scenes = [...new Set(BLIND_CASES.map((one) => one.scene))];
    assert.equal(scenes.length, 5);
    for (const scene of scenes) {
      const cases = BLIND_CASES.filter((one) => one.scene === scene);
      assert.deepEqual(
        cases.map((one) => one.regression),
        [...REGRESSIONS],
      );
      // One brief and one intact script a scene: the brief cannot say which
      // regression a case is.
      assert.equal(new Set(cases.map((one) => one.brief)).size, 1);
      assert.equal(new Set(cases.map((one) => one.intact)).size, 1);
      assert.equal(new Set(cases.map((one) => one.regressed)).size, 4);
    }
    for (const { brief, id } of BLIND_CASES)
      assert.doesNotMatch(
        brief,
        /\b(shadow\w*|clip\w*|flat\w*|regress\w*|intact|before|after)\b/i,
        id,
      );
  });

  it("builds, every script of it, with a motion and no warning", () => {
    for (const one of BLIND_CASES)
      for (const script of [one.intact, one.regressed]) {
        const result = checkScript(script);
        assert.ok(result.ok, `${one.id}: ${JSON.stringify(result)}`);
        assert.ok(result.duration >= 2, `${one.id}: it moves`);
        assert.deepEqual(result.warnings, [], one.id);
      }
  });

  it("breaks one thing in each case, and that thing only", () => {
    const keyOf = (lines: string[]): number => {
      const [line, extra] = lines;
      assert.equal(extra, undefined);
      const found = /^ {2}color 1 \.95 \.85 ([\d.]+)$/.exec(line ?? "");
      assert.ok(found, line);
      return Number(found[1]);
    };
    for (const one of BLIND_CASES) {
      const [gone, added] = changed(one);
      assert.notEqual(one.intact, one.regressed, one.id);
      assert.match(one.intact, /\n {2}shadow true\n/, one.id);
      switch (one.regression) {
        case "lost-shadow":
          // The light is as it was, and casts nothing.
          assert.deepEqual(gone, ["  shadow true"], one.id);
          assert.deepEqual(added, [], one.id);
          assert.doesNotMatch(one.regressed, /shadow/, one.id);
          break;
        case "subject-out-of-frame":
          // Where the camera looks, or where the subject goes: no light.
          assert.equal(gone.length, 1, one.id);
          assert.equal(added.length, 1, one.id);
          assert.match(gone[0] ?? "", /target|position/, one.id);
          assert.match(added[0] ?? "", /target|position/, one.id);
          assert.match(one.regressed, /\n {2}shadow true\n/, one.id);
          break;
        case "flat-lighting":
          // One light with no direction, in place of the three.
          assert.equal(one.intact.match(/^light /gm)?.length, 3, one.id);
          assert.deepEqual(
            one.regressed.match(/^light .*$/gm),
            added.filter((line) => line.startsWith("light")),
            one.id,
          );
          assert.match(added.join("\n"), /^light \{ color [\d.]+ \}$/, one.id);
          assert.doesNotMatch(one.regressed, /orientation 0 \.2 \.2/, one.id);
          break;
        case "clipped-highlight":
          // The same light, several times as strong.
          assert.ok(keyOf(added) >= keyOf(gone) * 3, one.id);
          break;
      }
    }
  });
});

describe("scripts/blind-review.ts: the set, drawn and scored", () => {
  /** The command, with the stand-in browser, from a directory. */
  const standIn: Cli = async (argv, cwd) => {
    let out = "";
    let err = "";
    const code = await run(argv, {
      cwd,
      stdout: (said) => (out += said),
      stderr: (said) => (err += said),
      frames: fakeFrames(),
    });
    return { code, out, err };
  };
  const pairsOf = (name = "pairs") => path.join(dir, name);
  const keptOf = (name = "kept") => path.join(dir, name);

  /** A reviewer of the stand-in's greys, who cannot see a regression: one
   *  that goes by what `choose` makes of the two sheets' hashes. */
  async function answer(
    pairs: string,
    choose: (name: string, a: string, b: string) => "A" | "B" | undefined,
  ): Promise<void> {
    for (const name of readdirSync(pairs).filter((one) => /^case-/.test(one))) {
      const pick = choose(
        name,
        sha256(readFileSync(path.join(pairs, name, "A.png"))),
        sha256(readFileSync(path.join(pairs, name, "B.png"))),
      );
      if (pick === undefined) continue;
      const { code, err } = await standIn(
        ["verdict", name, "--pick", pick, "--reason", "Seen."],
        pairs,
      );
      assert.equal(code, 0, err);
    }
  }

  it("gives a reviewer 20 pairs and nothing that tells them apart", async () => {
    const manifest = await prepare(standIn, pairsOf(), keptOf(), {
      seed: 5,
      frames: 2,
    });
    assert.equal(manifest.seed, 5);
    assert.deepEqual(
      manifest.cases.map((one) => one.id).sort(),
      BLIND_CASES.map((one) => one.id).sort(),
    );
    // Not in the order they are written in: a number is not a regression.
    assert.notDeepEqual(
      manifest.cases.map((one) => one.id),
      BLIND_CASES.map((one) => one.id),
    );
    const names = Array.from(
      { length: 20 },
      (_, index) => `case-${String(index + 1).padStart(2, "0")}`,
    );
    assert.deepEqual(readdirSync(pairsOf()).sort(), ["README.md", ...names]);
    // Both roles are "before" somewhere, and both orders are drawn.
    assert.deepEqual(
      [...new Set(manifest.cases.map((one) => one.before))].sort(),
      ["intact", "regressed"],
    );
    const intactAt = new Set<string>();
    for (const one of manifest.cases) {
      assert.deepEqual(readdirSync(path.join(pairsOf(), one.case)).sort(), [
        "A.png",
        "B.png",
        "review.json",
      ]);
      const packet = readFileSync(
        path.join(pairsOf(), one.case, "review.json"),
        "utf8",
      );
      // Nothing of the case's own in what the reviewer reads but the brief.
      for (const word of [one.id, one.regression, "intact", "regressed"])
        assert.ok(!packet.includes(word), `${one.case} says "${word}"`);
      const key = JSON.parse(
        readFileSync(path.join(keptOf(), "keys", `${one.case}.json`), "utf8"),
      ) as ReviewKey;
      assert.equal(key.seed, one.seed);
      assert.equal(key.before, `${one.before}.shape`);
      intactAt.add(key.order.A === "before" ? one.before : key.after);
    }
    assert.ok(
      intactAt.size > 1,
      "the intact scene is A in some and B in others",
    );
    assert.doesNotMatch(
      readFileSync(path.join(pairsOf(), "README.md"), "utf8"),
      /intact|regress|shadow|seed|kept/,
    );

    // The same seed, the same set; another seed, another.
    const again = await prepare(standIn, pairsOf("p2"), keptOf("k2"), {
      seed: 5,
      frames: 2,
    });
    assert.deepEqual(again, manifest);
    for (const name of names)
      for (const file of ["A.png", "B.png", "review.json"])
        assert.ok(
          readFileSync(path.join(pairsOf(), name, file)).equals(
            readFileSync(path.join(pairsOf("p2"), name, file)),
          ),
          `${name}/${file}`,
        );
    const other = await prepare(standIn, pairsOf("p3"), keptOf("k3"), {
      seed: 6,
      frames: 2,
    });
    assert.notDeepEqual(
      other.cases.map((one) => one.id),
      manifest.cases.map((one) => one.id),
    );

    await assert.rejects(
      prepare(standIn, pairsOf(), keptOf("k4"), { seed: 5 }),
      /README\.md already exists/,
    );
    await assert.rejects(
      prepare(standIn, pairsOf("p5"), path.join(pairsOf("p5"), "kept")),
      /is inside .*which the reviewer is given/,
    );
  });

  it("keeps what unblinds out of the pairs, whatever its name begins with", async () => {
    // `..kept` in the pairs is in them: only `..` itself is the way out.
    for (const name of ["..kept", "...", path.join("..kept", "deeper")]) {
      await assert.rejects(
        prepare(standIn, pairsOf(), path.join(pairsOf(), name), { frames: 2 }),
        /is inside .*which the reviewer is given/,
        name,
      );
      assert.ok(!existsSync(pairsOf()), `${name}: nothing is drawn`);
    }
    await assert.rejects(
      prepare(standIn, pairsOf(), pairsOf(), { frames: 2 }),
      /is inside .*which the reviewer is given/,
    );
    // Beside the pairs it is out of them, under the same name.
    const manifest = await prepare(standIn, pairsOf(), keptOf("..kept"), {
      seed: 5,
      frames: 2,
    });
    assert.equal(manifest.cases.length, 20);
    assert.ok(!readdirSync(pairsOf()).includes("..kept"));
  });

  it("scores the answers: 18 of 20 pass", async () => {
    const manifest = await prepare(standIn, pairsOf(), keptOf(), {
      seed: 9,
      frames: 2,
    });
    // What each case's intact scene draws as, known to this test only.
    const intactSheet = new Map<string, "A" | "B">();
    for (const one of manifest.cases) {
      const key = JSON.parse(
        readFileSync(path.join(keptOf(), "keys", `${one.case}.json`), "utf8"),
      ) as ReviewKey;
      const role = one.before === "intact" ? "before" : "after";
      intactSheet.set(one.case, key.order.A === role ? "A" : "B");
    }
    const none = await score(standIn, pairsOf(), keptOf());
    assert.deepEqual(
      [none.answered, none.intact, none.needed, none.passed],
      [0, 0, 18, false],
    );
    assert.match(
      describeScore(none),
      /0 of 20 .*20 with no answer: not passed/,
    );

    // 18 right, one wrong and one left open: not passed, for the open one.
    const [wrong, open] = ["case-03", "case-11"];
    const flip = (pick: "A" | "B"): "A" | "B" => (pick === "A" ? "B" : "A");
    await answer(pairsOf(), (name) => {
      const right = intactSheet.get(name) as "A" | "B";
      return name === open ? undefined : name === wrong ? flip(right) : right;
    });
    const partial = await score(standIn, pairsOf(), keptOf());
    assert.deepEqual(
      [partial.answered, partial.intact, partial.passed],
      [19, 18, false],
    );
    assert.equal(
      partial.cases.find((one) => one.case === wrong)?.picked,
      "regressed",
    );
    assert.equal(
      partial.cases.find((one) => one.case === open)?.picked,
      undefined,
    );
    // The open one answered wrongly too: 18 of 20, which passes.
    await answer(pairsOf(), (name) =>
      name === open ? flip(intactSheet.get(name) as "A" | "B") : undefined,
    ).catch(() => undefined);
    const full = await score(standIn, pairsOf(), keptOf());
    assert.deepEqual([full.answered, full.intact, full.passed], [20, 18, true]);
    assert.match(describeScore(full), /18 of 20 .*: passed$/);
  });

  it("fails a reviewer who cannot tell: always A", async () => {
    await prepare(standIn, pairsOf(), keptOf(), { seed: 3, frames: 2 });
    await answer(pairsOf(), () => "A");
    const result = await score(standIn, pairsOf(), keptOf());
    assert.equal(result.answered, 20);
    assert.ok(result.intact < 18, String(result.intact));
    assert.equal(result.passed, false);
    // 17 of 20 is not enough either.
    assert.match(describeScore(result), /not passed$/);
  });
});
