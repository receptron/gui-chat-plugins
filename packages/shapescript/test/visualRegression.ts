// Visual regression over `examples/` (VISION-PLAN.md, stage 6): a reference
// storyboard for every example, kept in `test/regression/`, and what a run
// does with them. `scripts/visual-regression.ts` gives this a real browser;
// `test/test_visual_regression.ts` a stand-in.
//
// A reference is the sheet `mulmo3d storyboard` makes, small, and the
// numbers are `mulmo3d compare`'s: the reference's tiles are read back out
// of the sheet and set beside the frames drawn now, by the same `makeSheet`.
// That pair sheet is the diff sheet.
//
// The references are made on one browser with its software renderer
// (`pinned` in `baselines.json`: the browser's version, the renderer's name,
// the platform and the processor). Only there does a difference fail a run.
// Anywhere else it is reported, and where there is no browser nothing is
// drawn at all.
//
// NODE-ONLY.
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { sceneOf } from "../src/cli/check";
import { FramesUnavailableError, type DrawingBrowser } from "../src/cli/frames";
import { reviewTimes } from "../src/cli/reviewTimes";
import { makeSheet, sheetPlaces, type SheetChange } from "../src/cli/sheet";
import { readComparisonPicture } from "../src/export/compare";
import { encodeRgbaPng } from "../src/export/png";
import { stageCutTimes } from "../src/shapescript/stage";

/** How far a frame may be from its reference: both are `compare`'s numbers,
 *  0 to 1. */
export interface Tolerance {
  meanAbsoluteError: number;
  changedFraction: number;
}

/** The tolerance a new reference is given (the plan's starting numbers). */
export const TOLERANCE: Readonly<Tolerance> = {
  meanAbsoluteError: 0.01,
  changedFraction: 0.02,
};

/** A reference sheet's frames: small, so that all of them together stay a
 *  small part of the repository. */
export interface SheetShape {
  /** The size of a tile, in pixels. */
  width: number;
  height: number;
  /** How many tiles are in a row. */
  columns: number;
  /** How many times of a scene that moves are drawn. */
  frames: number;
}

export const SHEET: Readonly<SheetShape> = {
  width: 192,
  height: 108,
  columns: 4,
  frames: 4,
};

/** Where the references were made: a difference fails a run only here. */
export interface Pinned extends DrawingBrowser {
  /** `process.platform` and `process.arch`. */
  platform: string;
  arch: string;
}

/** What `baselines.json` says of one example's reference. */
export interface Reference {
  /** The times its tiles are of, in seconds. */
  times: number[];
  /** The SHA-256 of the sheet's bytes: a sheet put there by hand, and not by
   *  an update, does not match. */
  sha256: string;
  tolerance: Tolerance;
  /** How its last update changed it, where there was a reference before:
   *  the sheet it replaced, and the numbers of `<name>.diff.png`. */
  updated?: { from: string; changes: SheetChange[] };
}

export interface Baselines {
  pinned: Pinned;
  sheet: SheetShape;
  /** By name: an example's path under `examples/`, without `.shape`. */
  examples: Record<string, Reference>;
}

/** What draws: the frames of `script` at `times`, each `width` × `height`,
 *  as PNGs, and the browser that drew them. Throws `FramesUnavailableError`
 *  where there is no browser to draw with. */
export type Draw = (job: {
  script: string;
  width: number;
  height: number;
  times: readonly number[];
}) => Promise<{ frames: Uint8Array[]; browser: DrawingBrowser }>;

export interface RegressionOptions {
  /** The directory of the examples: every `.shape` under it is one. */
  examples: string;
  /** The directory of `baselines.json` and the sheets. */
  references: string;
  /** Where a run puts the diff sheet of an example that is over its
   *  tolerance. */
  out: string;
  /** Makes the references anew in place of comparing with them. Never
   *  implied: without it nothing under `references` is written. */
  update?: boolean;
  /** Only these examples, by name. */
  only?: readonly string[];
  draw: Draw;
  /** This machine: `process.platform` and `process.arch`. */
  host: { platform: string; arch: string };
  log: (line: string) => void;
  /** How long a run may take, in milliseconds. Where the references were
   *  made, a longer run fails; anywhere else it stops drawing. */
  limit?: number;
  /** The clock, in milliseconds. */
  now?: () => number;
  /** How many examples are drawn at once: 1 without it. */
  concurrency?: number;
  /** The times a script is drawn at, in place of `timesOf`. */
  times?: (script: string) => number[];
}

export interface RegressionResult {
  /** `failed`: a run to stop a change for. `reported`: drawn and compared
   *  on a machine the references were not made on. `skipped`: no browser. */
  status: "passed" | "failed" | "reported" | "skipped" | "updated";
  /** Why it failed, a line each. */
  failures: string[];
  /** Differences over a tolerance on a machine where they do not fail. */
  reports: string[];
  /** The examples drawn. */
  drawn: string[];
  /** The examples whose reference an update wrote. */
  written: string[];
}

export const BASELINES_FILE = "baselines.json";
/** A run takes under five minutes. */
export const RUN_LIMIT_MS = 5 * 60_000;
const UPDATE_HINT = "`yarn regression:update`";

const sha256 = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/** A number as a report says it. */
const said = (value: number): string => value.toFixed(4);

export const referenceFile = (references: string, name: string): string =>
  path.join(references, ...`${name}.png`.split("/"));
export const diffFile = (references: string, name: string): string =>
  path.join(references, ...`${name}.diff.png`.split("/"));

/** The files under `directory` that end in `ending`, as paths from it with
 *  `/` between and the ending left off, in order. */
async function namesUnder(
  directory: string,
  ending: string,
): Promise<string[]> {
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(ending))
    .map((entry) =>
      path
        .relative(directory, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join("/")
        .slice(0, -ending.length),
    )
    .sort();
}

/** Every example under `directory`, by name. */
export const exampleNames = (directory: string): Promise<string[]> =>
  namesUnder(directory, ".shape");

/** The sheets kept under `references`: the references and the diff sheets,
 *  by the name of their example. */
export async function keptSheets(
  references: string,
): Promise<{ references: string[]; diffs: string[] }> {
  const sheets = await namesUnder(references, ".png");
  const diffs = sheets.filter((name) => name.endsWith(".diff"));
  return {
    references: sheets.filter((name) => !name.endsWith(".diff")),
    diffs: diffs.map((name) => name.slice(0, -".diff".length)),
  };
}

const isShare = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= 1;

/** `baselines.json`, read and checked; null where there is none yet. */
export async function readBaselines(
  references: string,
): Promise<Baselines | null> {
  let text: string;
  try {
    text = await readFile(path.join(references, BASELINES_FILE), "utf8");
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") return null;
    throw error;
  }
  const read = JSON.parse(text) as Partial<Baselines> | null;
  const { pinned, sheet, examples } = read ?? {};
  const named = [
    pinned?.version,
    pinned?.renderer,
    pinned?.platform,
    pinned?.arch,
  ];
  if (
    !pinned ||
    !sheet ||
    !examples ||
    !named.every((value) => typeof value === "string" && value !== "") ||
    ![sheet.width, sheet.height, sheet.columns, sheet.frames].every(
      (value) => Number.isInteger(value) && value > 0,
    )
  )
    throw new Error(`${BASELINES_FILE} is not what an update writes`);
  for (const [name, reference] of Object.entries(examples))
    if (
      !Array.isArray(reference.times) ||
      reference.times.length === 0 ||
      !reference.times.every((time) => Number.isFinite(time)) ||
      typeof reference.sha256 !== "string" ||
      !isShare(reference.tolerance?.meanAbsoluteError) ||
      !isShare(reference.tolerance?.changedFraction)
    )
      throw new Error(
        `${BASELINES_FILE}: ${name} needs its times, its sheet's sha256 and a tolerance (meanAbsoluteError and changedFraction, 0 to 1)`,
      );
  return { pinned, sheet, examples };
}

/** `baselines.json` as it is kept: its examples in order, and laid out as
 *  the repository's prettier lays JSON out. */
async function writeBaselines(
  references: string,
  baselines: Baselines,
): Promise<void> {
  const ordered: Baselines = {
    ...baselines,
    examples: Object.fromEntries(
      Object.entries(baselines.examples).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    ),
  };
  const { format } = await import("prettier");
  await mkdir(references, { recursive: true });
  await writeFile(
    path.join(references, BASELINES_FILE),
    await format(JSON.stringify(ordered), { parser: "json" }),
  );
}

/** The times a script's reference is drawn at, as `mulmo3d storyboard`
 *  chooses them: both ends of its motion, its cuts, and the rest between.
 *  A scene that stands is drawn once. */
export function timesOf(script: string, frames = SHEET.frames): number[] {
  const { info, duration } = sceneOf(script);
  const cuts = stageCutTimes(info.camera ? { camera: info.camera } : {});
  return reviewTimes(cuts, duration, frames).times;
}

/** The frames of a sheet, read back out of it: a PNG each, in order. `b`
 *  reads the second frame of each pair of a diff sheet. */
export async function sheetFrames(
  sheet: Uint8Array,
  shape: SheetShape,
  times: readonly number[],
  what: string,
  pair?: "a" | "b",
): Promise<Uint8Array[]> {
  const { width, height } = shape;
  const places = sheetPlaces(
    { times: [...times], width, height, columns: columnsOf(shape, pair) },
    pair !== undefined,
  );
  const picture = await readComparisonPicture(sheet, what, {
    maxSide: Math.max(places.width, places.height),
    maxPixels: places.width * places.height,
  });
  if (picture.width !== places.width || picture.height !== places.height)
    throw new Error(
      `${what} is ${picture.width} × ${picture.height}, and a sheet of ${times.length} frames of ${width} × ${height} is ${places.width} × ${places.height}`,
    );
  return Promise.all(
    places.tiles.map((tile) => {
      const [x, y] = (pair === "b" ? tile.b : tile.a) as [number, number];
      const pixels = new Uint8Array(width * height * 4);
      for (let row = 0; row < height; row++) {
        const from = ((y + row) * picture.width + x) * 4;
        pixels.set(
          picture.data.subarray(from, from + width * 4),
          row * width * 4,
        );
      }
      return encodeRgbaPng(pixels, width, height);
    }),
  );
}

/** A pair is two tiles wide: half as many in a row. */
const columnsOf = (shape: SheetShape, pair?: "a" | "b"): number =>
  pair === undefined ? shape.columns : Math.max(1, shape.columns >> 1);

/** The reference's frames beside those drawn now, as one sheet (A the
 *  reference, B now), and how far apart each pair is. */
export async function diffSheet(
  shape: SheetShape,
  times: readonly number[],
  reference: Uint8Array[],
  drawn: Uint8Array[],
): Promise<{ png: Uint8Array; changes: SheetChange[] }> {
  const { png, changes = [] } = await makeSheet({
    times: [...times],
    width: shape.width,
    height: shape.height,
    columns: columnsOf(shape, "a"),
    before: reference,
    after: drawn,
  });
  return { png, changes };
}

/** The times at which `changes` are over `tolerance`, each as a line that
 *  names the example, the time and both numbers. */
export function overTolerance(
  name: string,
  changes: readonly SheetChange[],
  tolerance: Tolerance,
): string[] {
  return changes
    .filter(
      (change) =>
        change.meanAbsoluteError > tolerance.meanAbsoluteError ||
        change.changedFraction > tolerance.changedFraction,
    )
    .map(
      (change) =>
        `${name} at ${change.time} s: meanAbsoluteError ${said(change.meanAbsoluteError)} (at most ${tolerance.meanAbsoluteError}), changedFraction ${said(change.changedFraction)} (at most ${tolerance.changedFraction})`,
    );
}

const worst = (changes: readonly SheetChange[]): string =>
  `meanAbsoluteError ${said(Math.max(0, ...changes.map((change) => change.meanAbsoluteError)))}, changedFraction ${said(Math.max(0, ...changes.map((change) => change.changedFraction)))}`;

const sameShape = (one: SheetShape, other: SheetShape): boolean =>
  one.width === other.width &&
  one.height === other.height &&
  one.columns === other.columns &&
  one.frames === other.frames;

const isSoftware = (browser: DrawingBrowser): boolean =>
  /swiftshader/i.test(browser.renderer);

const pinnedOf = (
  browser: DrawingBrowser,
  host: RegressionOptions["host"],
): Pinned => ({
  version: browser.version,
  renderer: browser.renderer,
  platform: host.platform,
  arch: host.arch,
});

const isPinned = (pinned: Pinned, here: Pinned): boolean =>
  pinned.version === here.version &&
  pinned.renderer === here.renderer &&
  pinned.platform === here.platform &&
  pinned.arch === here.arch;

const describePinned = (pinned: Pinned): string =>
  `${pinned.version} on ${pinned.platform} ${pinned.arch}, ${pinned.renderer}`;

/** What is wrong with the references before anything is drawn: an example
 *  with none, a reference of no example, a sheet that is not the one its
 *  update wrote, a diff sheet that is missing or left over. */
export async function referenceProblems(
  examples: string,
  references: string,
): Promise<string[]> {
  const names = await exampleNames(examples);
  const baselines = await readBaselines(references);
  if (!baselines)
    return [
      `there is no ${BASELINES_FILE}: make the references with ${UPDATE_HINT}`,
    ];
  const problems: string[] = [];
  const kept = await keptSheets(references);
  for (const name of names)
    if (!baselines.examples[name])
      problems.push(
        `${name} has no reference: make it with ${UPDATE_HINT} ${name}`,
      );
  for (const [name, reference] of Object.entries(baselines.examples)) {
    if (!names.includes(name)) {
      problems.push(
        `${name} has a reference and is not an example: ${UPDATE_HINT} takes it away`,
      );
      continue;
    }
    const sheet = await readFile(referenceFile(references, name)).catch(
      () => null,
    );
    if (!sheet) problems.push(`${name}: its reference sheet is missing`);
    else if (sha256(sheet) !== reference.sha256)
      problems.push(
        `${name}: its reference sheet is not the one ${BASELINES_FILE} records: a reference is changed with ${UPDATE_HINT}, not by hand`,
      );
    if (reference.updated && !kept.diffs.includes(name))
      problems.push(
        `${name}: its reference was updated and ${name}.diff.png, the diff sheet of that update, is missing`,
      );
  }
  for (const name of kept.references)
    if (!baselines.examples[name])
      problems.push(`${name}.png is a sheet of no reference`);
  for (const name of kept.diffs)
    if (!baselines.examples[name]?.updated)
      problems.push(`${name}.diff.png is the diff sheet of no update`);
  return problems;
}

/** Whether a kept diff sheet is of its reference: its B frames are the
 *  reference's, and its numbers the recorded ones. A line for each that is
 *  not. Draws nothing. */
export async function diffSheetProblems(references: string): Promise<string[]> {
  const baselines = await readBaselines(references);
  if (!baselines) return [];
  const problems: string[] = [];
  for (const [name, reference] of Object.entries(baselines.examples)) {
    if (!reference.updated) continue;
    const { times } = reference;
    try {
      const [sheet, diff] = await Promise.all([
        readFile(referenceFile(references, name)),
        readFile(diffFile(references, name)),
      ]);
      const now = await sheetFrames(sheet, baselines.sheet, times, name);
      const [a, b] = await Promise.all(
        (["a", "b"] as const).map((side) =>
          sheetFrames(diff, baselines.sheet, times, `${name}.diff`, side),
        ),
      );
      const same = await diffSheet(
        baselines.sheet,
        times,
        now,
        b as Uint8Array[],
      );
      const again = await diffSheet(
        baselines.sheet,
        times,
        a as Uint8Array[],
        b as Uint8Array[],
      );
      if (same.changes.some((change) => change.changedFraction > 0))
        problems.push(
          `${name}.diff.png does not show ${name}.png as its B: it is the diff sheet of another update`,
        );
      else if (
        JSON.stringify(again.changes) !==
        JSON.stringify(reference.updated.changes)
      )
        problems.push(
          `${name}.diff.png does not give the numbers ${BASELINES_FILE} records for its update`,
        );
    } catch (error) {
      problems.push(
        `${name}.diff.png: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return problems;
}

/**
 * One run over the examples. Without `update`, each is drawn at its
 * reference's times and set against it: a frame over its tolerance is named
 * with its time and both numbers, and its diff sheet is written under `out`.
 * That fails the run where the references were made and is reported
 * anywhere else. With `update`, the references are made from what is drawn,
 * and each that changes leaves the diff sheet of its change beside it.
 */
export async function runRegression(
  options: RegressionOptions,
): Promise<RegressionResult> {
  const { examples, references, out, draw, host, log } = options;
  const update = options.update === true;
  const now = options.now ?? Date.now;
  const limit = options.limit ?? RUN_LIMIT_MS;
  const started = now();
  const result: RegressionResult = {
    status: "passed",
    failures: [],
    reports: [],
    drawn: [],
    written: [],
  };
  const fail = (line: string): void => {
    result.failures.push(line);
    result.status = "failed";
    log(`FAIL ${line}`);
  };

  const all = await exampleNames(examples);
  const unknown = (options.only ?? []).filter((name) => !all.includes(name));
  if (unknown.length) {
    fail(
      `${unknown.join(", ")}: no such example (one is named as in ${BASELINES_FILE}: cloth/scarf)`,
    );
    return result;
  }
  const names = options.only?.length
    ? all.filter((name) => options.only?.includes(name))
    : all;
  const whole = names.length === all.length;
  const kept = await readBaselines(references);

  if (!update) {
    const problems = (await referenceProblems(examples, references)).filter(
      (problem) =>
        whole ||
        !kept ||
        names.some(
          (name) =>
            problem.startsWith(name) &&
            [" ", ":", "."].includes(problem.charAt(name.length)),
        ),
    );
    problems.forEach(fail);
    if (!kept) return result;
  }

  const shape = update ? SHEET : (kept as Baselines).sheet;
  const next: Baselines = {
    pinned: kept?.pinned as Pinned,
    sheet: { ...shape },
    examples: { ...kept?.examples },
  };
  let here: Pinned | undefined;
  let pinned = false;
  /** What an update writes, once every example is drawn. */
  const writes: (() => Promise<void>)[] = [];

  // The examples are drawn a few at a time, each in a browser of its own,
  // and looked at in order.
  type Drawn = { times: number[]; drawn: Awaited<ReturnType<Draw>> } | null;
  let stopped = false;
  const drawOne = async (name: string): Promise<Drawn> => {
    const before = kept?.examples[name];
    if (stopped || (!update && !before)) return null;
    if (!update && !pinned && here && now() - started > limit) return null;
    const script = await readFile(
      path.join(examples, ...`${name}.shape`.split("/")),
      "utf8",
    );
    const times = update
      ? (options.times ?? timesOf)(script)
      : (before as Reference).times;
    return {
      times,
      drawn: await draw({
        script,
        width: shape.width,
        height: shape.height,
        times,
      }),
    };
  };
  const waiting = new Map<string, Promise<Drawn>>();
  const queue = names.map((name) => {
    let settle!: (made: Promise<Drawn>) => void;
    const made = new Promise<Drawn>((resolve) => (settle = resolve));
    // (Looked at below, in order: one that fails early is not unhandled.)
    made.catch(() => undefined);
    waiting.set(name, made);
    return (): Promise<void> => {
      const one = drawOne(name);
      settle(one);
      return one.then(
        () => undefined,
        (error: unknown) => {
          // With no browser there is nothing to start the others in.
          if (error instanceof FramesUnavailableError) stopped = true;
        },
      );
    };
  });
  const lane = async (): Promise<void> => {
    for (let one = queue.shift(); one; one = queue.shift()) await one();
  };
  // The first is drawn alone: it says whether there is a browser at all.
  void (queue.shift() ?? (async () => undefined))().then(() =>
    Promise.all(
      Array.from(
        { length: Math.max(1, Math.floor(options.concurrency ?? 1)) },
        lane,
      ),
    ),
  );

  for (const name of names) {
    const before = kept?.examples[name];
    if (!update && !before) continue; // (already said: it has no reference)
    let times: number[];
    let drawn: Awaited<ReturnType<Draw>>;
    try {
      const made = await (waiting.get(name) as Promise<Drawn>);
      if (!made) {
        log(`     ${name}: not drawn, the run is out of time`);
        continue;
      }
      ({ times, drawn } = made);
    } catch (error) {
      if (error instanceof FramesUnavailableError) {
        stopped = true;
        log(`skipped: there is no browser to draw with (${error.message})`);
        // What is wrong with the references themselves still fails.
        if (result.status !== "failed") result.status = "skipped";
        return result;
      }
      fail(
        `${name}: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }
    result.drawn.push(name);

    if (!here) {
      here = pinnedOf(drawn.browser, host);
      pinned = kept !== null && isPinned(kept.pinned, here);
      if (update) {
        if (!isSoftware(here)) {
          fail(
            `references are made with the software renderer, and this browser draws with ${here.renderer}`,
          );
          stopped = true;
          return result;
        }
        if (!whole && !pinned) {
          fail(
            `the references were made on ${kept ? describePinned(kept.pinned) : "no browser yet"}, and this is ${describePinned(here)}: every reference is made on one browser, so update them all`,
          );
          stopped = true;
          return result;
        }
        next.pinned = here;
      } else if (!pinned)
        log(
          `this is ${describePinned(here)}; the references were made on ${describePinned((kept as Baselines).pinned)}: differences are reported and do not fail`,
        );
    } else if (!isPinned(here, pinnedOf(drawn.browser, host))) {
      fail(
        `${name} was drawn by ${describePinned(pinnedOf(drawn.browser, host))} and the examples before it by ${describePinned(here)}: a run is one browser`,
      );
      stopped = true;
      return result;
    }

    // The reference's own frames, where they can be set beside these.
    const comparable =
      before !== undefined &&
      kept !== null &&
      sameShape(kept.sheet, shape) &&
      before.times.length === times.length &&
      before.times.every((time, index) => time === times[index]);
    let old: Uint8Array | null = null;
    let diff: Awaited<ReturnType<typeof diffSheet>> | undefined;
    try {
      old =
        before === undefined
          ? null
          : await readFile(referenceFile(references, name)).catch(() => null);
      if (comparable && old)
        diff = await diffSheet(
          shape,
          times,
          await sheetFrames(old, shape, times, `the reference of ${name}`),
          drawn.frames,
        );
    } catch (error) {
      if (!update) {
        fail(
          `${name}: ${error instanceof Error ? error.message : String(error)}`,
        );
        continue;
      }
    }

    if (!update) {
      if (!diff) continue; // (already said: its sheet is missing)
      const tolerance = (before as Reference).tolerance;
      const over = overTolerance(name, diff.changes, tolerance);
      if (over.length === 0) {
        log(`ok   ${name}: ${worst(diff.changes)}`);
        continue;
      }
      const sheet = path.join(out, ...`${name}.diff.png`.split("/"));
      await mkdir(path.dirname(sheet), { recursive: true });
      await writeFile(sheet, diff.png);
      if (pinned) over.forEach(fail);
      else
        for (const line of over) {
          result.reports.push(line);
          log(`DIFF ${line}`);
        }
      log(`     its diff sheet (A the reference, B now): ${sheet}`);
      continue;
    }

    if (
      diff &&
      diff.changes.every(
        (change) =>
          change.changedFraction === 0 && change.meanAbsoluteError === 0,
      )
    ) {
      log(`same ${name}`);
      continue;
    }
    const { png } = await makeSheet({
      times,
      width: shape.width,
      height: shape.height,
      columns: shape.columns,
      before: drawn.frames,
    });
    const pair = diff?.png;
    writes.push(async () => {
      const file = referenceFile(references, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, png);
      await rm(diffFile(references, name), { force: true });
      if (pair) await writeFile(diffFile(references, name), pair);
    });
    next.examples[name] = {
      times,
      sha256: sha256(png),
      tolerance: before?.tolerance ?? { ...TOLERANCE },
      ...(diff && old
        ? { updated: { from: sha256(old), changes: diff.changes } }
        : {}),
    };
    result.written.push(name);
    log(
      diff
        ? `new  ${name}: ${worst(diff.changes)} from the reference before; review ${name}.diff.png`
        : `new  ${name}${before ? ": drawn at other times or another size than before, so with no diff sheet" : ""}`,
    );
  }

  if (update) {
    // Nothing is written of an update that failed part of the way.
    if (result.status === "failed") {
      result.written = [];
      return result;
    }
    for (const write of writes) await write();
    if (whole)
      for (const name of Object.keys(next.examples))
        if (!all.includes(name)) {
          await rm(referenceFile(references, name), { force: true });
          await rm(diffFile(references, name), { force: true });
          log(`gone ${name}: not an example any more`);
        }
    if (whole)
      next.examples = Object.fromEntries(
        Object.entries(next.examples).filter(([name]) => all.includes(name)),
      );
    if (here) await writeBaselines(references, next);
    result.status = "updated";
    return result;
  }

  const took = now() - started;
  if (pinned && took > limit)
    fail(
      `the run took ${Math.round(took / 1000)} s, and it is to take under ${Math.round(limit / 1000)} s`,
    );
  if (result.status === "passed" && !pinned && here) result.status = "reported";
  return result;
}
