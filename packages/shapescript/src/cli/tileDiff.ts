import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { UsageError } from "./args";

const states = [
  "outside-frustum",
  "distance-cutoff",
  "over-budget",
  "queued",
  "loading",
  "failed",
  "resident",
];
const valid = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const record = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
function check(ok: unknown): asserts ok {
  if (!ok)
    throw new UsageError(
      "Expected a valid v1 tile-shot or Snapshot report (up to 10000 unique tiles)",
    );
}
function entry(tile: unknown, width: number, height: number) {
  const area = width * height;
  check(record(tile));
  const {
    id,
    state,
    displayedLevel,
    targetLevel,
    reducedForBudget,
    pixels,
    visibility,
  } = tile;
  check(
    typeof id === "string" &&
      id.length > 0 &&
      id.length <= 512 &&
      typeof state === "string" &&
      states.includes(state) &&
      (displayedLevel === null || valid(displayedLevel)) &&
      (targetLevel === null || valid(targetLevel)) &&
      typeof reducedForBudget === "boolean",
  );
  const omitted = [
    "outside-frustum",
    "distance-cutoff",
    "over-budget",
  ].includes(state);
  check(
    omitted
      ? targetLevel === null && displayedLevel === null && !reducedForBudget
      : targetLevel !== null &&
          (state === "resident") === (displayedLevel === targetLevel),
  );
  check(
    (pixels === undefined && visibility === undefined) ||
      (displayedLevel !== null &&
        valid(pixels) &&
        pixels <= area &&
        (pixels > 0
          ? visibility === "visible"
          : visibility === "occluded" || visibility === "inconclusive")),
  );
  const sample = tile.occlusionSample;
  let frontId: string | undefined;
  if (sample !== undefined) {
    check(
      visibility === "occluded" &&
        record(sample) &&
        typeof sample.frontId === "string" &&
        sample.frontId.length > 0 &&
        sample.frontId.length <= 512 &&
        sample.frontId !== id &&
        valid(sample.x) &&
        valid(sample.y) &&
        sample.x < width &&
        sample.y < height,
    );
    frontId = sample.frontId;
  }
  const fallback = displayedLevel !== null && displayedLevel !== targetLevel;
  const reason =
    displayedLevel === null
      ? state
      : visibility === undefined
        ? "unmeasured"
        : String(visibility);
  return {
    id,
    state,
    displayedLevel,
    targetLevel,
    reducedForBudget,
    fallback,
    reason,
    ...(frontId !== undefined ? { frontId } : {}),
    pixels:
      typeof pixels === "number" ? pixels : displayedLevel === null ? 0 : null,
  };
}

async function read(file: string) {
  const handle = await open(file, "r");
  let data: unknown;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 32 * 1024 * 1024)
      throw new UsageError("Expected a local tile report up to 32 MiB");
    const bytes = Buffer.alloc(stat.size);
    let pos = 0;
    while (pos < bytes.length) {
      const { bytesRead } = await handle.read(
        bytes,
        pos,
        bytes.length - pos,
        pos,
      );
      check(bytesRead);
      pos += bytesRead;
    }
    data = JSON.parse(bytes.toString("utf8"));
  } finally {
    await handle.close();
  }
  const report =
    record(data) && Object.hasOwn(data, "report") ? data.report : data;
  check(record(report) && report.version === 1);
  const { width, height, complete, camera, tiles } = report;
  check(
    valid(width) &&
      width > 0 &&
      valid(height) &&
      height > 0 &&
      Number.isSafeInteger(width * height) &&
      typeof complete === "boolean" &&
      record(camera) &&
      Array.isArray(tiles) &&
      tiles.length <= 10000,
  );
  const matrices = ["world", "view", "projection"].flatMap((key) => {
    const m: unknown = camera[key];
    check(Array.isArray(m) && m.length === 16 && m.every(Number.isFinite));
    return m as number[];
  });
  const map = new Map<string, ReturnType<typeof entry>>();
  for (const raw of tiles) {
    const tile = entry(raw, width, height);
    check(!map.has(tile.id));
    map.set(tile.id, tile);
  }
  return { width, height, complete, matrices, map };
}

export async function tileDiff(
  argv: readonly string[],
  cwd: string,
): Promise<string> {
  const usage = "mulmo3d tile-diff BEFORE.json AFTER.json [--json]";
  let args;
  try {
    args = parseArgs({
      args: argv.slice(1),
      allowPositionals: true,
      options: { json: { type: "boolean" } },
    });
  } catch {
    throw new UsageError(usage);
  }
  const [before, after] = args.positionals;
  if (!before || !after || args.positionals.length !== 2)
    throw new UsageError(usage);
  const a = await read(resolve(cwd, before)),
    b = await read(resolve(cwd, after));
  const warnings: string[] = [];
  const sameViewport = a.width === b.width && a.height === b.height;
  const sameCamera = a.matrices.every((v, i) => v === b.matrices[i]);
  if (!sameViewport)
    warnings.push(
      "Viewport changed (" +
        a.width +
        "×" +
        a.height +
        " → " +
        b.width +
        "×" +
        b.height +
        ")",
    );
  if (!sameCamera) warnings.push("Camera or projection changed");
  if (!a.complete) warnings.push("Before snapshot incomplete");
  if (!b.complete) warnings.push("After snapshot incomplete");
  const ids = [...new Set([...a.map.keys(), ...b.map.keys()])].sort();
  const summary = {
    compared: ids.length,
    changed: 0,
    gained: 0,
    lost: 0,
    added: 0,
    removed: 0,
    upgraded: 0,
    downgraded: 0,
    budgetReduced: 0,
    budgetRestored: 0,
    unmeasured: 0,
  };
  const changes = [];
  for (const id of ids) {
    const left = a.map.get(id),
      right = b.map.get(id);
    const changesForTile: string[] = [];
    type Key = Exclude<
      keyof typeof summary,
      "compared" | "changed" | "unmeasured"
    >;
    const note = (key: Key) => {
      summary[key]++;
      changesForTile.push(key);
    };
    if (!left) note("added");
    else if (!right) note("removed");
    else {
      if (left.pixels === null || right.pixels === null) summary.unmeasured++;
      else if (left.pixels > 0 && !right.pixels) note("lost");
      else if (right.pixels > 0 && !left.pixels) note("gained");
      if (
        left.displayedLevel !== null &&
        right.displayedLevel !== null &&
        left.displayedLevel !== right.displayedLevel
      )
        note(
          left.displayedLevel > right.displayedLevel
            ? "upgraded"
            : "downgraded",
        );
      if (
        left.targetLevel !== null &&
        right.targetLevel !== null &&
        left.reducedForBudget !== right.reducedForBudget
      )
        note(right.reducedForBudget ? "budgetReduced" : "budgetRestored");
      if (
        left.state !== right.state ||
        left.reason !== right.reason ||
        left.targetLevel !== right.targetLevel ||
        left.fallback !== right.fallback
      )
        changesForTile.push("selection-or-visibility");
      if (left.frontId && right.frontId && left.frontId !== right.frontId)
        changesForTile.push("front-sample");
      // Presence transitions are observations even from different viewpoints.
      // Do not compare absolute areas from incompatible pixel grids.
      if (
        sameViewport &&
        left.pixels !== null &&
        right.pixels !== null &&
        left.pixels !== right.pixels
      )
        changesForTile.push("coverage");
    }
    if (changesForTile.length)
      changes.push({
        id,
        changes: changesForTile,
        before: left ?? null,
        after: right ?? null,
      });
  }
  summary.changed = changes.length;
  if (args.values.json)
    return JSON.stringify(
      { version: 1, sameViewport, sameCamera, warnings, summary, changes },
      null,
      2,
    );
  const describe = (t: ReturnType<typeof entry> | null) =>
    !t
      ? "missing ID"
      : [
          t.state,
          t.fallback ? "fallback for LOD " + t.targetLevel : "",
          t.displayedLevel === null && t.targetLevel !== null
            ? "target LOD " + t.targetLevel
            : "",
          t.displayedLevel === null ? "" : "LOD " + t.displayedLevel,
          t.frontId ? "behind " + JSON.stringify(t.frontId) : "",
          t.reason === t.state ? "" : t.reason,
          t.reducedForBudget ? "budget reduced" : "",
          t.pixels === null ? "" : t.pixels + " px",
        ]
          .filter(Boolean)
          .join(" ");
  return [
    ...warnings.map((w) => "Warning: " + w),
    Object.entries(summary)
      .map(([key, n]) => key + " " + n)
      .join(", "),
    ...changes.map(
      (t) =>
        JSON.stringify(t.id) +
        " " +
        t.changes.join(", ") +
        " · " +
        describe(t.before) +
        " → " +
        describe(t.after),
    ),
  ].join("\n");
}
