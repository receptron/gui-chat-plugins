// A blind review: `mulmo3d review` and `mulmo3d verdict`. The author of a
// change is not its only judge: a reviewer who has seen neither script is
// given the two scenes as sheets A and B, in an order they cannot tell, and
// the brief, and answers which serves it better and why.
//
// Three files, and who reads each:
//   review.json   beside A.png and B.png: the brief and the question. The
//                 reviewer's. It says nothing of before and after.
//   the key       outside that directory: the seed, the order it gives and
//                 both file names. The author's, kept from the reviewer.
//   verdict.json  beside the sheets: the reviewer's pick and reason.
//
// The order is a function of the seed alone (`orderOf`), so a review is run
// again from its key and gives the same pair, and a key whose order is not
// its seed's is refused. A key is read only once there is a verdict. No model
// is called from here: the reviewer is the host's own agent, or a person.

import { createHash, randomInt } from "node:crypto";
import { lstat, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CliError, MOST_SEED, parseArgs, type CliOptions } from "./args";

export type Slot = "A" | "B";
export type Side = "before" | "after";
export type Order = Record<Slot, Side>;

export const SLOTS = ["A", "B"] as const;
/** The files of a review's directory. */
export const SHEET_FILES: Record<Slot, string> = { A: "A.png", B: "B.png" };
export const PACKET_FILE = "review.json";
export const VERDICT_FILE = "verdict.json";

export const QUESTION =
  "Which sheet serves the brief better, A or B, and why? Both show the same times of one scene, one before a change and one after it, in an order that is not told. Answer with one letter and your reason.";

interface ReviewRegion {
  crop?: CliOptions["crop"];
  frameWidth?: number;
  frameHeight?: number;
}

/** What the reviewer is given, beside the two sheets. */
export interface ReviewPacket extends ReviewRegion {
  mulmo3dReview: 1;
  brief: string;
  question: string;
  sheets: Record<Slot, string>;
  /** The size of one frame of a sheet, and the frames in a row. */
  width: number;
  height: number;
  columns: number;
  /** The times both sheets show, and the cuts of either scene. */
  times: number[];
  cuts: number[];
}

/** What unblinds a review, and runs it again. */
export interface ReviewKey extends ReviewRegion {
  mulmo3dReviewKey: 1;
  seed: number;
  /** Which scene each sheet is: `orderOf(seed)`. */
  order: Order;
  /** Both files, as they were written on the command line. */
  before: string;
  after: string;
  /** The SHA-256 of each script as it was read, and of each sheet. */
  scripts: Record<Side, string>;
  sheets: Record<Slot, string>;
  brief: string;
  width: number;
  height: number;
  columns: number;
  times: number[];
  /** How long each scene's motion is, in seconds. */
  durations: Record<Side, number>;
}

/** The reviewer's answer, and the sheets it is about. */
export interface Verdict {
  mulmo3dVerdict: 1;
  /** A detail may be visually identical to another area of the frame. */
  region?: string;
  pick: Slot;
  reason: string;
  /** The SHA-256 of each sheet as it was when the answer was recorded. */
  sheets: Record<Slot, string>;
}

/** A verdict with its key: which scene was picked. */
export interface Unblinded {
  pick: Slot;
  reason: string;
  picked: Side;
  /** The file of the scene that was picked, and of the other. */
  file: string;
  other: string;
  seed: number;
  order: Order;
}

export const sha256 = (bytes: Uint8Array | string): string =>
  createHash("sha256").update(bytes).digest("hex");

/** A seed nobody chose. */
export const newSeed = (): number => randomInt(0, MOST_SEED + 1);

/** Which scene is sheet A and which B: of the seed alone, and as likely one
 *  way as the other over the seeds (a bit of its hash, not of the seed, so
 *  that neighbouring seeds are not in turn). */
export function orderOf(seed: number): Order {
  if (!Number.isInteger(seed) || seed < 0 || seed > MOST_SEED)
    throw new CliError(
      `a review's seed is a whole number from 0 to ${MOST_SEED}, not ${String(seed)}`,
    );
  const [byte = 0] = createHash("sha256")
    .update(`mulmo3d review ${seed}`)
    .digest();
  return byte & 1 ? { A: "after", B: "before" } : { A: "before", B: "after" };
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

type Json = Record<string, unknown>;

const isText = (value: unknown): value is string => typeof value === "string";
const isHash = (value: unknown): value is string =>
  isText(value) && /^[0-9a-f]{64}$/.test(value);
const isSlot = (value: unknown): value is Slot =>
  value === "A" || value === "B";
const isSide = (value: unknown): value is Side =>
  value === "before" || value === "after";

const hashesOf = (value: unknown): Record<Slot, string> | undefined => {
  const { A, B } = (value ?? {}) as Json;
  return isHash(A) && isHash(B) ? { A, B } : undefined;
};

async function readJson(file: string, shown: string, what: string) {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    throw new CliError(
      (error as { code?: unknown }).code === "ENOENT"
        ? `${shown} is not there: ${what}`
        : `cannot read ${shown}: ${messageOf(error)}`,
    );
  }
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "object" && value !== null && !Array.isArray(value))
      return value as Json;
  } catch {
    // Said below.
  }
  throw new CliError(`${shown} is not JSON of this command's`);
}

/** A review's key, read: everything `unblind` goes by is checked. */
export function keyOf(value: Json, shown: string): ReviewKey {
  const { seed, order, before, after } = value;
  const { A, B } = (order ?? {}) as Json;
  if (
    value.mulmo3dReviewKey !== 1 ||
    typeof seed !== "number" ||
    !isSide(A) ||
    !isSide(B) ||
    A === B ||
    !isText(before) ||
    !isText(after) ||
    !hashesOf(value.sheets)
  )
    throw new CliError(`${shown} is not the key of a review`);
  // The order is the seed's, or the key is not one this command wrote: an
  // order edited by hand would unblind a review the wrong way round.
  if (orderOf(seed).A !== A)
    throw new CliError(
      `${shown}: its order is not the order of its seed ${seed}`,
    );
  return value as unknown as ReviewKey;
}

function verdictOf(value: Json, shown: string): Verdict {
  const sheets = hashesOf(value.sheets);
  if (
    value.mulmo3dVerdict !== 1 ||
    (value.region !== undefined && !isHash(value.region)) ||
    !isSlot(value.pick) ||
    !isText(value.reason) ||
    !sheets
  )
    throw new CliError(`${shown} is not the verdict of a review`);
  return {
    mulmo3dVerdict: 1,
    pick: value.pick,
    reason: value.reason,
    sheets,
    ...(isHash(value.region) ? { region: value.region } : {}),
  };
}

const regionOf = (r: {
  crop?: unknown;
  frameWidth?: unknown;
  frameHeight?: unknown;
}) =>
  r.crop === undefined
    ? undefined
    : sha256(JSON.stringify([r.frameWidth, r.frameHeight, r.crop]));

/** Which scene a verdict picked. The key and the verdict are of the same
 *  two sheets, or nothing is said. */
export function unblind(key: ReviewKey, verdict: Verdict): Unblinded {
  for (const slot of SLOTS)
    if (key.sheets[slot] !== verdict.sheets[slot])
      throw new CliError(
        `the key is not of this review: its ${SHEET_FILES[slot]} is another picture`,
      );
  if (regionOf(key) !== verdict.region)
    throw new CliError("the key refers to another crop");
  const picked = key.order[verdict.pick];
  const other: Side = picked === "before" ? "after" : "before";
  return {
    pick: verdict.pick,
    reason: verdict.reason,
    picked,
    file: key[picked],
    other: key[other],
    seed: key.seed,
    order: key.order,
  };
}

/** The sheets of a review's directory as they are now, by their hashes. */
async function sheetsIn(
  directory: string,
  shown: string,
): Promise<Record<Slot, string>> {
  const hash = async (slot: Slot): Promise<string> => {
    const name = path.join(shown, SHEET_FILES[slot]);
    try {
      return sha256(await readFile(path.join(directory, SHEET_FILES[slot])));
    } catch (error) {
      throw new CliError(
        (error as { code?: unknown }).code === "ENOENT"
          ? `${name} is not there: ${shown} is not the directory of a review`
          : `cannot read ${name}: ${messageOf(error)}`,
      );
    }
  };
  return { A: await hash("A"), B: await hash("B") };
}

interface VerdictDeps {
  cwd: string;
  stdout: (text: string) => void;
  /** An internal consumer instead of printing an unblinded answer. */
  winner?: (
    packet: Json,
    key: Json,
    choice: {
      pick: string;
      reason: string;
      file: string;
      script: unknown;
      sheet: unknown;
      duration: unknown;
    },
  ) => void;
}

/** `mulmo3d verdict`: records the pick and the reason in the review's
 *  directory, and with the key says which scene the recorded pick was. */
export async function runVerdict(
  options: CliOptions,
  deps: VerdictDeps,
): Promise<number> {
  const shown = options.file;
  const directory = path.resolve(deps.cwd, shown);
  const isDirectory = await lstat(directory).then(
    (found) => found.isDirectory(),
    () => false,
  );
  if (!isDirectory)
    throw new CliError(`${shown} is not the directory of a review`);
  const sheets = await sheetsIn(directory, shown);
  const packet = await readJson(
    path.join(directory, PACKET_FILE),
    path.join(shown, PACKET_FILE),
    "give the directory of a review",
  );
  if (packet.mulmo3dAudition === 1)
    return auditionVerdict(options, deps, packet, sheets);
  const said = path.join(shown, VERDICT_FILE);
  const file = path.join(directory, VERDICT_FILE);

  const region = regionOf(packet);
  let verdict: Verdict;
  const { pick, reason } = options;
  if (pick !== undefined && reason !== undefined) {
    if (!isSlot(pick)) throw new CliError("a pair allows --pick A or B");
    verdict = {
      mulmo3dVerdict: 1,
      pick,
      reason,
      sheets,
      ...(region ? { region } : {}),
    };
    try {
      await writeFile(file, `${JSON.stringify(verdict, null, 2)}\n`, {
        flag: "wx",
      });
    } catch (error) {
      throw new CliError(
        (error as { code?: unknown }).code === "EEXIST"
          ? `${said} already exists: an answer is recorded once, and is not overwritten`
          : `cannot write ${said}: ${messageOf(error)}`,
      );
    }
  } else {
    verdict = verdictOf(
      await readJson(
        file,
        said,
        "there is no answer to unblind yet. Record one with --pick and --reason",
      ),
      said,
    );
    if (verdict.region !== region)
      throw new CliError("the crop has changed since the verdict was recorded");
    // The answer is about the sheets that are there, or it is about nothing.
    for (const slot of SLOTS)
      if (verdict.sheets[slot] !== sheets[slot])
        throw new CliError(
          `${path.join(shown, SHEET_FILES[slot])} has changed since ${said} was recorded`,
        );
  }

  if (options.key === undefined) {
    deps.stdout(
      options.json
        ? `${JSON.stringify({ out: said, pick: verdict.pick, reason: verdict.reason }, null, 2)}\n`
        : `${said}\t${verdict.pick}\n`,
    );
    return 0;
  }
  const privateKey = await readJson(
    path.resolve(deps.cwd, options.key),
    options.key,
    "give the --key file that review wrote",
  );
  const key = keyOf(privateKey, options.key);
  const result = unblind(key, verdict);
  if (deps.winner) {
    if (
      packet.mulmo3dReview !== 1 ||
      packet.question !== QUESTION ||
      JSON.stringify(packet.sheets) !== JSON.stringify(SHEET_FILES)
    )
      throw new CliError("invalid review packet");
    deps.winner(packet, privateKey, {
      pick: result.pick,
      reason: result.reason,
      file: result.file,
      script: key.scripts?.[result.picked],
      sheet: sheets[result.pick],
      duration: key.durations?.[result.picked],
    });
    return 0;
  }
  deps.stdout(
    options.json
      ? `${JSON.stringify({ out: said, ...result }, null, 2)}\n`
      : `${[
          `${said}\t${result.pick}`,
          `picked: ${result.picked} (${result.file})`,
          `over: ${result.picked === "before" ? "after" : "before"} (${result.other})`,
          `seed: ${result.seed}`,
          `reason: ${result.reason}`,
        ].join("\n")}\n`,
  );
  return 0;
}

/** Candidate indices in anonymous display order, independent of the scripts. */
export function auditionOrder(seed: number, count: number): number[] {
  if (
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > MOST_SEED ||
    !Number.isInteger(count) ||
    count < 2 ||
    count > 6
  )
    throw new CliError("invalid audition seed or candidate count");
  return Array.from({ length: count }, (_, i) => i).sort((a, b) => {
    const rank = (i: number) => sha256(`mulmo3d audition ${seed} ${i}`);
    return rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : a - b;
  });
}

async function auditionVerdict(
  options: CliOptions,
  deps: VerdictDeps,
  packet: Json,
  sheets: Record<string, string>,
) {
  const shown = options.file;
  const directory = path.resolve(deps.cwd, shown);
  const count = packet.count;
  if (
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < 2 ||
    count > 6
  )
    throw new CliError("invalid audition packet");
  const slots = "ABCDEF".slice(0, count).split("");
  for (const slot of slots.slice(2))
    sheets[slot] = sha256(await readFile(path.join(directory, slot + ".png")));
  // Bind the vote to the question, sample times and every displayed sheet.
  const proof = sha256(JSON.stringify([packet, sheets]));
  const said = path.join(shown, VERDICT_FILE);
  const file = path.join(directory, VERDICT_FILE);
  let pick: string;
  let reason: string;
  if (options.pick && options.reason) {
    if (options.key)
      throw new CliError("record the audition verdict before using --key");
    pick = options.pick;
    reason = options.reason;
    if (!slots.includes(pick))
      throw new CliError("choose a sheet from " + slots.join(", "));
    try {
      await writeFile(
        file,
        JSON.stringify(
          { mulmo3dAuditionVerdict: 1, pick, reason, proof },
          null,
          2,
        ) + "\n",
        { flag: "wx" },
      );
    } catch (error) {
      throw new CliError(
        `cannot record another verdict in ${said}: ${messageOf(error)}`,
      );
    }
  } else {
    const v = await readJson(file, said, "there is no answer to unblind yet");
    if (
      v.mulmo3dAuditionVerdict !== 1 ||
      !isText(v.pick) ||
      !slots.includes(v.pick) ||
      !isText(v.reason) ||
      !v.reason ||
      v.proof !== proof
    )
      throw new CliError("invalid verdict or changed audition sheets or brief");
    pick = v.pick;
    reason = v.reason;
  }
  if (options.key === undefined) {
    deps.stdout(
      options.json
        ? JSON.stringify({ out: said, pick, reason }, null, 2) + "\n"
        : `${said}\t${pick}\n`,
    );
    return 0;
  }
  const key = await readJson(
    path.resolve(deps.cwd, options.key),
    options.key,
    "give the key that audition wrote",
  );
  const { seed, files } = key;
  if (
    key.mulmo3dAuditionKey !== 1 ||
    key.proof !== proof ||
    typeof seed !== "number" ||
    !Array.isArray(files) ||
    files.length !== count ||
    !files.every(isText)
  )
    throw new CliError("wrong key for this audition");
  const order = auditionOrder(seed, count);
  if (JSON.stringify(key.order) !== JSON.stringify(order))
    throw new CliError("audition key order does not match its seed");
  const index = order[slots.indexOf(pick)] as number;
  if (deps.winner) {
    deps.winner(packet, key, {
      pick,
      reason,
      file: files[index] ?? "",
      script: Array.isArray(key.scripts) ? key.scripts[index] : undefined,
      sheet: sheets[pick],
      duration: key.duration,
    });
    return 0;
  }
  const result = { out: said, pick, reason, file: files[index], seed, order };
  deps.stdout(
    options.json
      ? JSON.stringify(result, null, 2) + "\n"
      : `${said}\t${pick}\npicked: ${result.file}\nseed: ${seed}\nreason: ${reason}\n`,
  );
  return 0;
}

/** Only the new private key may describe the prior choice. */
export interface PreviousChoice {
  directory: string;
  pick: string;
  reason: string;
  script: string;
  sheet: string;
  duration: number;
}

/** Reuse verdict's validation before trusting any input path in an old key.
 * Pass the dimensions and times through the ordinary review limits again. */
export async function refinement(options: CliOptions, cwd: string) {
  let prepared: { options: CliOptions; previous: PreviousChoice } | undefined;
  const from = options.fromKey;
  if (!from) throw new CliError("missing previous key");
  await runVerdict(
    { ...options, key: from },
    {
      cwd,
      stdout: () => {},
      winner(packet, key, choice) {
        const {
          brief,
          times,
          width,
          height,
          columns,
          crop,
          frameWidth,
          frameHeight,
        } = packet;
        for (const prop of [
          "brief",
          "times",
          "width",
          "height",
          "columns",
          "crop",
          "frameWidth",
          "frameHeight",
        ])
          if (JSON.stringify(packet[prop]) !== JSON.stringify(key[prop]))
            throw new CliError(
              `the previous review and key disagree on ${prop}`,
            );
        const { script, sheet, file, pick, reason, duration } = choice;
        if (
          !file ||
          !reason.trim() ||
          !isHash(script) ||
          !isHash(sheet) ||
          typeof duration !== "number" ||
          !Number.isFinite(duration) ||
          duration < 0 ||
          !isText(brief) ||
          !Array.isArray(times) ||
          !times.length ||
          !times.every(Number.isFinite) ||
          ![width, height, columns].every(Number.isInteger)
        )
          throw new CliError(
            "incomplete winner or review settings in previous key",
          );
        const region: string[] = [];
        if (crop !== undefined) {
          const r = (crop ?? {}) as Json;
          if (
            ![r.x, r.y, frameWidth, frameHeight].every(Number.isInteger) ||
            width !== r.width ||
            height !== r.height
          )
            throw new CliError("invalid previous crop");
          region.push("--crop", [r.x, r.y, width, height].join(","));
        }
        // Only replay data. Path and option names come from this invocation.
        const checked = parseArgs([
          "review",
          "a",
          "b",
          "-o",
          "pair",
          "--key",
          "k.json",
          "--brief=" + brief,
          "--times",
          times.join(","),
          "--width",
          String(crop ? frameWidth : width),
          "--height",
          String(crop ? frameHeight : height),
          "--columns",
          String(columns),
          ...region,
        ]);
        if (
          checked === "help" ||
          !checked.times ||
          !checked.columns ||
          !checked.brief
        )
          throw new CliError("invalid previous review");
        prepared = {
          options: {
            ...options,
            file,
            brief: checked.brief,
            times: checked.times,
            columns: checked.columns,
            width: checked.width,
            height: checked.height,
            ...(checked.crop ? { crop: checked.crop } : {}),
          },
          previous: {
            directory: options.file,
            pick,
            reason,
            script,
            sheet,
            duration,
          },
        };
      },
    },
  );
  if (!prepared) throw new CliError("cannot identify the previous winner");
  return prepared;
}
