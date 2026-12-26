// The fixed set of a blind review (VISION-PLAN.md, stage 5), drawn for
// reviewers and scored: 20 deliberate regressions (test/fixtures/
// blindReview.ts), each as a blind pair of `mulmo3d review`. For developers:
// nothing ships it, and it calls no model. Whoever reviews (an agent that has
// seen none of this, or a person) is run apart from it.
//
//   yarn build
//   yarn tsx scripts/blind-review.ts prepare <pairs> <private> [--seed N] [--frames 6]
//   … a reviewer answers each case of <pairs>, as <pairs>/README.md says …
//   yarn tsx scripts/blind-review.ts score <pairs> <private> [--json]
//
// <pairs> is all a reviewer is given: case-01 … case-20, each with A.png,
// B.png and review.json, and a README. <private> is kept from them: the
// scripts, each pair's key and manifest.json (which case is which regression,
// and the seed). The cases are in an order of the seed, and so is which of a
// case's two scenes is "before": neither a case's number nor its sheet's
// letter says what was broken. The same seed gives the same set again.
//
// `score` unblinds each recorded verdict with its key and counts the cases
// whose intact scene was picked: 18 of the 20 pass, and it exits 0. Fewer,
// or a case with no answer, and it exits 1.
//
// `prepare` draws in a browser: it needs the built command (dist/mulmo3d.mjs)
// and Puppeteer with its Chromium, as `mulmo3d review` does.

import { execFile } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  BLIND_CASES,
  BLIND_PASS,
  type BlindCase,
  type Regression,
} from "../test/fixtures/blindReview";

/** The command, run: `mulmo3d <argv>` from `cwd`. */
export type Cli = (
  argv: string[],
  cwd: string,
) => Promise<{ code: number; out: string; err: string }>;

const MOST_SEED = 0xffffffff;
const MANIFEST = "manifest.json";
type Role = "intact" | "regressed";

export interface ManifestCase {
  /** The directory of its pair: `case-01`. */
  case: string;
  id: string;
  regression: Regression;
  /** The seed of its pair's order. */
  seed: number;
  /** Which of its scenes `review` was given first, as the one before. */
  before: Role;
}

export interface Manifest {
  blindReviewSet: 1;
  seed: number;
  pass: number;
  cases: ManifestCase[];
}

export interface ScoredCase extends ManifestCase {
  /** The reviewer's letter, and what it turned out to be: none where no
   *  answer is recorded. */
  pick?: "A" | "B";
  picked?: Role;
  reason?: string;
}

export interface Score {
  cases: ScoredCase[];
  answered: number;
  /** The cases whose intact scene was picked. */
  intact: number;
  needed: number;
  passed: boolean;
}

/** A whole number from 0 to `MOST_SEED` of `words`: the same each time. */
const numberOf = (words: string): number =>
  createHash("sha256").update(words).digest().readUInt32BE(0);

/** The cases in an order of the seed. */
function shuffled(seed: number): BlindCase[] {
  return BLIND_CASES.map((one) => ({
    one,
    at: numberOf(`blind review set ${seed} place ${one.id}`),
  }))
    .sort((a, b) => a.at - b.at || a.one.id.localeCompare(b.one.id))
    .map(({ one }) => one);
}

const README = (command: string): string => `# A blind review

Each directory here (case-01, case-02, …) is one review. They are separate:
what you see in one says nothing of another.

In each:

- \`review.json\` has the \`brief\`: what the scene is for.
- \`A.png\` and \`B.png\` are two versions of that scene, each as a sheet of
  frames at the same times. One was made before a change and one after it.
  Which is which is not told, and it differs from case to case.

Look at both sheets and decide which serves the brief better. Then record
your answer, once for each case:

    ${command} verdict case-01 --pick A --reason "why, in a sentence or two"

(\`--pick\` is \`A\` or \`B\`; run it from this directory.) An answer cannot be
changed once it is recorded. Go by the pictures and the brief alone: do not
look for other files, and do not look outside this directory.
`;

/** Draws the set: a pair for each case in `pairs`, and what unblinds them
 *  in `kept`. `shownCommand` is how the README tells a reviewer to run the
 *  command. */
export async function prepare(
  cli: Cli,
  pairs: string,
  kept: string,
  options: { seed?: number; frames?: number; shownCommand?: string } = {},
): Promise<Manifest> {
  // By the names on the way: `..kept` in the pairs is in them, `../kept` is not.
  const inside = path.relative(pairs, kept);
  if (inside.split(path.sep)[0] !== ".." && !path.isAbsolute(inside))
    throw new Error(
      `${kept} is inside ${pairs}, which the reviewer is given: keep it somewhere else`,
    );
  for (const [directory, file] of [
    [pairs, "README.md"],
    [kept, MANIFEST],
  ] as const)
    if (existsSync(path.join(directory, file)))
      throw new Error(
        `${path.join(directory, file)} already exists: a set is prepared in new directories`,
      );
  const seed = options.seed ?? randomInt(0, MOST_SEED + 1);
  const frames = options.frames ?? 6;
  const cases: ManifestCase[] = [];
  await mkdir(pairs, { recursive: true });
  for (const [index, one] of shuffled(seed).entries()) {
    const name = `case-${String(index + 1).padStart(2, "0")}`;
    const scripts = path.join(kept, "scripts", name);
    await mkdir(scripts, { recursive: true });
    await writeFile(path.join(scripts, "intact.shape"), one.intact);
    await writeFile(path.join(scripts, "regressed.shape"), one.regressed);
    const before: Role =
      numberOf(`blind review set ${seed} before ${one.id}`) & 1
        ? "intact"
        : "regressed";
    const after: Role = before === "intact" ? "regressed" : "intact";
    const caseSeed = numberOf(`blind review set ${seed} order ${one.id}`);
    const keyFile = path.join(kept, "keys", `${name}.json`);
    const { code, err } = await cli(
      [
        "review",
        `${before}.shape`,
        `${after}.shape`,
        "--brief",
        one.brief,
        "--seed",
        String(caseSeed),
        "--frames",
        String(frames),
        "--key",
        keyFile,
        "-o",
        path.join(pairs, name),
      ],
      scripts,
    );
    if (code !== 0)
      throw new Error(`${name} (${one.id}) was not drawn: ${err.trim()}`);
    // A regression that draws as the intact scene does is no case at all.
    const key = JSON.parse(await readFile(keyFile, "utf8")) as {
      sheets: { A: string; B: string };
    };
    if (key.sheets.A === key.sheets.B)
      throw new Error(`${name} (${one.id}): both sheets are the same picture`);
    cases.push({
      case: name,
      id: one.id,
      regression: one.regression,
      seed: caseSeed,
      before,
    });
  }
  const manifest: Manifest = {
    blindReviewSet: 1,
    seed,
    pass: BLIND_PASS,
    cases,
  };
  await writeFile(
    path.join(kept, MANIFEST),
    `${JSON.stringify(manifest, null, 2)}\n`,
    { flag: "wx" },
  );
  await writeFile(
    path.join(pairs, "README.md"),
    README(options.shownCommand ?? "mulmo3d"),
    { flag: "wx" },
  );
  return manifest;
}

/** Unblinds the recorded verdicts of a set and counts the intact picks. */
export async function score(
  cli: Cli,
  pairs: string,
  kept: string,
): Promise<Score> {
  const manifest = JSON.parse(
    await readFile(path.join(kept, MANIFEST), "utf8"),
  ) as Manifest;
  const cases: ScoredCase[] = [];
  for (const one of manifest.cases) {
    const pair = path.join(pairs, one.case);
    // No answer is not a failure of the command: it is a case left open.
    if (!existsSync(path.join(pair, "verdict.json"))) {
      cases.push(one);
      continue;
    }
    const { code, out, err } = await cli(
      [
        "verdict",
        pair,
        "--key",
        path.join(kept, "keys", `${one.case}.json`),
        "--json",
      ],
      kept,
    );
    if (code !== 0)
      throw new Error(`${one.case} cannot be unblinded: ${err.trim()}`);
    const said = JSON.parse(out) as {
      pick: "A" | "B";
      reason: string;
      file: string;
      seed: number;
    };
    if (said.seed !== one.seed)
      throw new Error(`${one.case}: its key is not the one this set made`);
    const picked: Role =
      path.basename(said.file) === "intact.shape" ? "intact" : "regressed";
    cases.push({ ...one, pick: said.pick, picked, reason: said.reason });
  }
  const answered = cases.filter((one) => one.picked !== undefined).length;
  const intact = cases.filter((one) => one.picked === "intact").length;
  return {
    cases,
    answered,
    intact,
    needed: manifest.pass,
    passed: answered === cases.length && intact >= manifest.pass,
  };
}

export function describeScore(result: Score): string {
  const lines = result.cases.map((one) =>
    [
      one.case,
      one.pick ?? "-",
      one.picked ?? "no answer",
      one.regression,
      one.id,
    ].join("\t"),
  );
  const open = result.cases.length - result.answered;
  return [
    "case\tpick\tpicked\tregression\tid",
    ...lines,
    `${result.intact} of ${result.cases.length} picked the intact scene (${result.needed} needed)${open ? `, ${open} with no answer` : ""}: ${result.passed ? "passed" : "not passed"}`,
  ].join("\n");
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const built = path.join(root, "dist", "mulmo3d.mjs");

/** The built command, in a process of its own. */
const builtCli: Cli = (argv, cwd) =>
  new Promise((resolve) => {
    execFile(
      process.execPath,
      [built, ...argv],
      { cwd, maxBuffer: 16 * 1024 * 1024 },
      (error, out, err) =>
        resolve({
          code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
          out,
          err: error && !err ? error.message : err,
        }),
    );
  });

const USAGE = `usage:
  tsx scripts/blind-review.ts prepare <pairs> <private> [--seed N] [--frames 6]
  tsx scripts/blind-review.ts score <pairs> <private> [--json]`;

async function main(argv: string[]): Promise<number> {
  const words: string[] = [];
  const given = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i] as string;
    if (word === "--json") given.set("json", "");
    else if (word === "--seed" || word === "--frames")
      given.set(word.slice(2), argv[++i] ?? "");
    else if (word.startsWith("-")) throw new Error(`unknown option ${word}`);
    else words.push(word);
  }
  const [command, first, second, extra] = words;
  if (
    (command !== "prepare" && command !== "score") ||
    first === undefined ||
    second === undefined ||
    extra !== undefined
  ) {
    console.error(USAGE);
    return 2;
  }
  if (!existsSync(built))
    throw new Error(`${built} is not there: run yarn build first`);
  const pairs = path.resolve(first);
  const kept = path.resolve(second);
  const whole = (name: string, least: number, most: number) => {
    const text = given.get(name);
    if (text === undefined) return undefined;
    const value = text.trim() === "" ? NaN : Number(text);
    if (!Number.isInteger(value) || value < least || value > most)
      throw new Error(`--${name} is a whole number from ${least} to ${most}`);
    return value;
  };
  if (command === "prepare") {
    const seed = whole("seed", 0, MOST_SEED);
    const frames = whole("frames", 2, 32);
    const manifest = await prepare(builtCli, pairs, kept, {
      ...(seed === undefined ? {} : { seed }),
      ...(frames === undefined ? {} : { frames }),
      shownCommand: `node ${built}`,
    });
    console.log(
      [
        `${manifest.cases.length} cases in ${pairs}: give a reviewer that directory, and its README.md`,
        `keys, scripts and ${MANIFEST} in ${kept}: keep it from them`,
        `then: tsx scripts/blind-review.ts score ${first} ${second}`,
      ].join("\n"),
    );
    return 0;
  }
  const result = await score(builtCli, pairs, kept);
  console.log(
    given.has("json") ? JSON.stringify(result, null, 2) : describeScore(result),
  );
  return result.passed ? 0 : 1;
}

function isEntry(): boolean {
  const started = process.argv[1];
  if (!started) return false;
  try {
    return pathToFileURL(realpathSync(started)).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isEntry())
  process.exitCode = await main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  });
