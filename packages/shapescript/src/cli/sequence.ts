// Each independent shot runs the same contract command in a bounded local
// process. The parent owns the budget, output order and continuity checks.
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  readFile,
  lstat,
  realpath,
  mkdir,
  mkdtemp,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, isDeepStrictEqual } from "node:util";
import { UsageError } from "./args";
import { parseShapeScript } from "../shapescript/parser";
import { picture, type Picture } from "./materialImage";
import { handoffs, type LockFailure } from "./handoffs";
import type { ContractReport } from "./contract";

function record(x: unknown, keys: string[]): Record<string, unknown> {
  if (!x || typeof x !== "object" || Array.isArray(x))
    throw new UsageError("Expected a sequence object");
  for (const key of Object.keys(x))
    if (!keys.includes(key))
      throw new UsageError("Unknown sequence field " + key);
  return x as Record<string, unknown>;
}
function label(x: unknown): string {
  if (typeof x !== "string" || !x.trim() || x.length > 512)
    throw new UsageError("Expected text of 1–512 characters");
  return x;
}
function tokens(x: unknown): number {
  if (typeof x !== "number" || !Number.isSafeInteger(x) || x < 0 || x > 1e9)
    throw new UsageError("Expected 0–1000000000 integer tokens");
  return x;
}
function items(x: unknown, max: number): unknown[] {
  if (!Array.isArray(x) || x.length > max)
    throw new UsageError("Expected a list of up to " + max + " entries");
  return x;
}
function optional(x: unknown) {
  return x === undefined ? [] : items(x, 32);
}
function parse(raw: unknown) {
  const plan = record(raw, [
    "tokenBudget",
    "locks",
    "lessons",
    "shots",
    "visualPairs",
    "renderPairs",
  ]);
  const locks = optional(plan.locks).map(label);
  for (const key of locks)
    if (!/^(light|background|sky|define\.[A-Za-z_]\w*)$/.test(key))
      throw new UsageError("Invalid continuity lock " + key);
  const lessons = optional(plan.lessons).map((v) => {
    const l = record(v, ["tag", "action", "reason", "repair"]);
    if (l.repair !== undefined && l.repair !== "reframe")
      throw new UsageError("Unknown lesson repair. Use reframe");
    return {
      tag: label(l.tag),
      action: label(l.action),
      reason: label(l.reason),
      repair: l.repair,
    };
  });
  const ids = new Set<string>();
  const shots = items(plan.shots, 64).map((v) => {
    const s = record(v, ["id", "scene", "spec", "roles", "tags"]);
    const id = label(s.id);
    if (ids.has(id)) throw new UsageError("Duplicate shot " + id);
    ids.add(id);
    const tags = optional(s.tags).map(label);
    const roles = optional(s.roles).map((r) => {
      const role = record(r, ["name", "used", "reserve"]);
      return {
        name: label(role.name),
        used: tokens(role.used === undefined ? 0 : role.used),
        reserve: tokens(role.reserve === undefined ? 0 : role.reserve),
      };
    });
    return {
      id,
      scene: label(s.scene),
      spec: label(s.spec),
      roles,
      advice: lessons.filter((l) => tags.includes(l.tag)),
    };
  });
  if (!shots.length) throw new UsageError("At least one shot required");
  const roles = shots.flatMap((s) => s.roles);
  const budget = {
    limit: tokens(plan.tokenBudget),
    used: roles.reduce((a, b) => a + b.used, 0),
    reserved: roles.reduce((a, b) => a + b.reserve, 0),
  };
  function endpoints(pair: Record<string, unknown>) {
    const from = label(pair.from),
      to = label(pair.to);
    if (from === to || !ids.has(from) || !ids.has(to))
      throw new UsageError("Use two distinct shot IDs for each visual pair");
    const limit = pair.maxMeanError;
    if (
      typeof limit !== "number" ||
      !Number.isFinite(limit) ||
      limit < 0 ||
      limit > 1
    )
      throw new UsageError("Expected maxMeanError between 0 and 1");
    return { from, to, maxMeanError: limit };
  }
  const keys = ["from", "to", "maxMeanError"];
  const visualPairs = optional(plan.visualPairs).map((v) => {
    const pair = record(v, [...keys, "reference", "candidate"]);
    return {
      ...endpoints(pair),
      reference: label(pair.reference),
      candidate: label(pair.candidate),
    };
  });
  function seconds(x: unknown) {
    if (typeof x !== "number" || !Number.isFinite(x) || x < 0)
      throw new UsageError("Expected non-negative render time in seconds");
    return x;
  }
  const renderPairs = items(
    plan.renderPairs === undefined ? [] : plan.renderPairs,
    8,
  ).map((v) => {
    const pair = record(v, [...keys, "fromTime", "toTime"]);
    return {
      ...endpoints(pair),
      fromTime: seconds(pair.fromTime),
      toTime: seconds(pair.toTime),
    };
  });
  return { shots, locks, budget, visualPairs, renderPairs };
}

async function input(root: string, file: string, ext: string) {
  if (
    !file.endsWith(ext) ||
    file.startsWith("-") ||
    file.includes(":") ||
    file.includes("\\") ||
    file.split("/").some((x) => !x || x === "." || x === "..")
  )
    throw new UsageError("Use a relative " + ext + " file under the project");
  const path = join(root, file);
  const info = await lstat(path);
  if (
    !info.isFile() ||
    info.size > (ext === ".json" ? 1 : 8) * 1024 * 1024 ||
    (await realpath(path)) !== path
  )
    throw new UsageError("Invalid or oversized sequence input " + file);
  return path;
}

// Account for the decoded size before inflating. Compare sequentially so
// only one pair of decoded images is needed at a time.
async function compareStills(
  root: string,
  pairs: ReturnType<typeof parse>["visualPairs"],
  stillHashes?: string[],
) {
  let remaining = 32 * 1024 * 1024;
  async function load(file: string) {
    const bytes = await readFile(await input(root, file, ".png"));
    stillHashes?.push(digest(bytes));
    if (bytes.length < 24) throw Error("Truncated PNG");
    const pixels = bytes.readUInt32BE(16) * bytes.readUInt32BE(20);
    if (pixels > 4 * 1024 * 1024 || pixels > remaining)
      throw Error("Still pixel budget exceeded");
    remaining -= pixels;
    return picture(bytes);
  }
  return comparePairs(pairs, async (pair) => [
    await load(pair.reference),
    await load(pair.candidate),
  ]);
}

async function comparePairs<T extends { maxMeanError: number }>(
  pairs: T[],
  load: (pair: T) => Promise<[Picture, Picture]>,
) {
  const results = [];
  for (const pair of pairs) {
    try {
      const [a, b] = await load(pair);
      if (a.width !== b.width || a.height !== b.height)
        throw Error("Use stills with matching dimensions");
      let sum = 0;
      for (let i = 0; i < a.rgb.length; i++)
        sum += Math.abs(Number(a.rgb[i]) - Number(b.rgb[i]));
      const meanError = sum / (255 * a.rgb.length);
      results.push({
        ...pair,
        ok: meanError <= pair.maxMeanError,
        meanError,
        width: a.width,
        height: a.height,
      });
    } catch (e) {
      results.push({
        ...pair,
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return results;
}

function childArgs(args: string[]) {
  const entry = import.meta.url.endsWith(".ts")
    ? [
        "--import",
        import.meta.resolve("tsx"),
        fileURLToPath(new URL("./main.ts", import.meta.url)),
      ]
    : [fileURLToPath(import.meta.url)];
  return [...entry, ...args];
}
function limits(cwd: string) {
  return {
    cwd,
    timeout: 60000,
    killSignal: "SIGKILL" as const,
    maxBuffer: 1024 * 1024,
  };
}
function runChild<T>(root: string, args: string[]): Promise<T> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      childArgs(args),
      limits(root),
      (error, stdout) => {
        try {
          if (error && error.code !== 1) throw error;
          const report = JSON.parse(stdout);
          if (report.error) throw Error(report.error);
          resolve(report);
        } catch (e) {
          reject(e);
        }
      },
    );
  });
}

function renderChild(root: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, childArgs(args), limits(root), (error) => {
      if (error) reject(Error(error.message.slice(0, 1024)));
      else resolve();
    });
  });
}

async function compareRenders(
  root: string,
  pairs: ReturnType<typeof parse>["renderPairs"],
  shots: { id: string; scene: string; report: ContractReport | null }[],
  render: typeof renderChild,
) {
  function endpoint(id: string, time: number) {
    const row = shots.find((s) => s.id === id);
    if (!row?.report) throw Error("No reviewed scene for " + id);
    if (time > row.report.duration + 1e-6)
      throw Error("Render time exceeds duration for " + id);
    return { scene: row.scene, sha256: row.report.sourceSha256, time };
  }
  return comparePairs(pairs, async (pair) => {
    const from = endpoint(pair.from, pair.fromTime),
      to = endpoint(pair.to, pair.toTime);
    const dir = await mkdtemp(join(tmpdir(), "mulmo3d-cut-"));
    async function frame(point: ReturnType<typeof endpoint>, name: string) {
      // Give render exactly the bytes reviewed by contract, even if an editor
      // saves another take while the browser starts.
      const script = await readFile(
        await input(root, point.scene, ".shape"),
        "utf8",
      );
      if (digest(script) !== point.sha256)
        throw Error("Scene changed during review");
      const scene = join(dir, name + ".shape"),
        png = name + ".png";
      await writeFile(scene, script, { flag: "wx" });
      await render(root, [
        "render",
        scene,
        "--time",
        String(point.time),
        "--width",
        "640",
        "--height",
        "360",
        "-o",
        join(dir, png),
      ]);
      const bytes = await readFile(
        await input(await realpath(dir), png, ".png"),
      );
      if (
        bytes.length < 24 ||
        bytes.readUInt32BE(16) !== 640 ||
        bytes.readUInt32BE(20) !== 360
      )
        throw Error("Expected a 640×360 render");
      return picture(bytes);
    }
    try {
      return [await frame(from, "from"), await frame(to, "to")];
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}

function digest(s: string | Uint8Array) {
  return createHash("sha256").update(s).digest("hex");
}
function signatures(script: string, locks: string[]) {
  const nodes = parseShapeScript(script);
  const found = new Map<string, string>();
  for (const lock of locks) {
    const selected = nodes.filter((n) =>
      n.type === "define" ? lock === "define." + n.name : n.type === lock,
    );
    if (selected.length)
      found.set(
        lock,
        digest(
          JSON.stringify(selected, (k, v) =>
            k === "line" && typeof v === "number" ? undefined : v,
          ),
        ),
      );
  }
  return found;
}

type Decision = {
  status: "skipped" | "adopted" | "rejected";
  reason: string;
  attempts?: number;
  output?: string;
  originalSha256?: string;
};

// Task IDs restart on each review. Bind the completion log to the reviewed
// inputs and evidence before replaying it in dependency order.
function coordinate(
  queue: ReturnType<typeof handoffs>,
  snapshot: object,
  log: unknown,
) {
  const reviewSha256 = digest(JSON.stringify({ snapshot, queue }));
  const completed = new Set<string>();
  if (log !== undefined) {
    const data = record(log, ["reviewSha256", "completed"]);
    if (data.reviewSha256 !== reviewSha256)
      throw new UsageError(
        "Stale handoff results. Rerun with --handoffs alone",
      );
    const tasks = new Map(queue.map((task) => [task.id, task]));
    for (const value of items(data.completed, queue.length)) {
      const id = label(value);
      const task = tasks.get(id);
      if (!task || completed.has(id))
        throw new UsageError("Unknown or duplicate completed task " + id);
      if (task.dependsOn.some((dep) => !completed.has(dep)))
        throw new UsageError("Unmet dependencies for completed task " + id);
      completed.add(id);
    }
  }
  const ready: string[] = [];
  const blocked = [];
  for (const task of queue) {
    if (completed.has(task.id)) continue;
    const waitingFor = task.dependsOn.filter((id) => !completed.has(id));
    if (waitingFor.length) blocked.push({ id: task.id, waitingFor });
    else ready.push(task.id);
  }
  return {
    handoffs: queue,
    coordination: { reviewSha256, completed: [...completed], ready, blocked },
  };
}

export async function reviewSequence(
  argv: readonly string[],
  cwd: string,
  checked: (file: string) => string,
  render = renderChild,
) {
  const { values, positionals } = parseArgs({
    args: argv.slice(2),
    allowPositionals: true,
    options: {
      handoffs: { type: "boolean" },
      completed: { type: "string" },
      jobs: { type: "string" },
      "repair-out": { type: "string" },
    },
  });
  const jobs = Number(values.jobs ?? 2);
  const [file] = positionals;
  if (
    (values.completed !== undefined &&
      (!values.handoffs || values["repair-out"] !== undefined)) ||
    !file ||
    positionals.length !== 1 ||
    !Number.isInteger(jobs) ||
    jobs < 1 ||
    jobs > 4
  )
    throw new UsageError(
      "production review sequence.json [--jobs 1..4] [--repair-out NEW_DIR] [--handoffs [--completed log.json]]",
    );
  const root = await realpath(cwd);
  const plan = await input(root, checked(file), ".json");
  const raw = JSON.parse(await readFile(plan, "utf8"));
  const { budget, locks, shots, visualPairs, renderPairs } = parse(raw);
  const log: unknown =
    values.completed === undefined
      ? undefined
      : JSON.parse(
          await readFile(
            await input(root, checked(values.completed), ".json"),
            "utf8",
          ),
        );
  if (budget.used + budget.reserved > budget.limit)
    return JSON.stringify({
      ok: false,
      budget,
      issues: ["Token budget exceeded"],
      shots: [],
      ...(values.handoffs
        ? coordinate(
            [
              {
                id: "task-1",
                role: "producer",
                shotIds: shots
                  .filter((s) => s.roles.some((r) => r.used || r.reserve))
                  .map((s) => s.id),
                evidence: [budget],
                nextAction:
                  "Reconcile token usage and reservations with the approved budget before reviewing shots.",
                dependsOn: [],
              },
            ],
            { plan: raw },
            log,
          )
        : {}),
    });
  const out = values["repair-out"];
  if (out !== undefined) {
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/.test(out) || out.endsWith("."))
      throw new UsageError("Use a new directory name under the project");
    await mkdir(join(root, out), { mode: 0o700 });
  }
  const results = shots.map((s) => ({
    ...s,
    issues: [] as string[],
    report: null as ContractReport | null,
    decision: undefined as Decision | undefined,
  }));
  const hashes = new Map<string, Map<string, string>>();
  const shotHashes = new Map<string, string[]>();
  let next = 0;
  async function worker() {
    while (next < results.length) {
      const row = results[next++];
      if (!row) break;
      try {
        const scene = await input(root, checked(row.scene), ".shape");
        const inputs: string[] = [];
        if (values.handoffs) {
          shotHashes.set(row.id, inputs);
          inputs.push(digest(await readFile(scene)));
        }
        const spec = await input(root, checked(row.spec), ".json");
        if (values.handoffs) inputs.push(digest(await readFile(spec)));
        row.report = await runChild<ContractReport>(root, [
          "contract",
          scene,
          "--spec",
          spec,
          "--json",
        ]);
        if (locks.length) {
          const script = await readFile(scene, "utf8");
          if (digest(script) !== row.report.sourceSha256)
            throw Error("Scene changed during review");
          hashes.set(row.id, signatures(script, locks));
        }
      } catch (e) {
        row.issues.push(e instanceof Error ? e.message : String(e));
      }
    }
  }
  const parallel = Math.min(jobs, shots.length);
  await Promise.all(Array.from({ length: parallel }, worker));
  const inputErrors = new Map<string, string>();
  const failures = new Map<string, LockFailure[]>();
  const reference = new Map<string, { hash: string; id: string }>();
  for (const row of results) {
    if (row.issues[0] !== undefined) inputErrors.set(row.id, row.issues[0]);
    const map = hashes.get(row.id);
    if (!map) continue;
    for (const key of locks) {
      const hash = map.get(key);
      const ref = reference.get(key);
      if (hash && !ref) reference.set(key, { hash, id: row.id });
      else if (!hash || hash !== ref?.hash) {
        const issue = (hash ? "Continuity mismatch for " : "Missing ") + key;
        row.issues.push(issue);
        const list = failures.get(row.id) ?? [];
        list.push({ key, issue, ...(ref && { referenceShot: ref.id }) });
        failures.set(row.id, list);
      }
    }
  }
  const stillHashes = values.handoffs ? ([] as string[]) : undefined;
  const comparisons = await compareStills(root, visualPairs, stillHashes);
  const renders = await compareRenders(root, renderPairs, results, render);
  for (const [kind, pairs] of [
    ["Visual", comparisons],
    ["Rendered", renders],
  ] as const) {
    for (const [index, pair] of pairs.entries()) {
      if (pair.ok) continue;
      for (const row of results) {
        if (row.id === pair.from || row.id === pair.to)
          row.issues.push(kind + " continuity failed for pair " + (index + 1));
      }
    }
  }
  // Resolve continuity against the original sequence first. A camera edit
  // cannot fix a missing or mismatched lock.
  if (out) {
    for (const [index, row] of results.entries()) {
      const before = row.report;
      if (
        !before ||
        row.issues.length ||
        before.ok ||
        !row.advice.some((l) => l.repair)
      ) {
        row.decision = {
          status: "skipped",
          reason:
            row.issues.length || !before
              ? "Review issues"
              : before.ok
                ? "Already passes"
                : "No matching repair",
        };
        continue;
      }
      if (renderPairs.some((p) => p.from === row.id || p.to === row.id)) {
        row.decision = {
          status: "skipped",
          reason: "Camera changes require a new rendered comparison",
        };
        continue;
      }
      const output = out + "/" + (index + 1) + ".shape";
      const file = join(root, out, randomUUID() + ".shape");
      const decision: Decision = {
        status: "rejected",
        reason: "Contract still fails",
        originalSha256: before.sourceSha256,
      };
      row.decision = decision;
      try {
        const scene = await input(root, row.scene, ".shape");
        const spec = await input(root, row.spec, ".json");
        const result = await runChild<{
          ok: boolean;
          attempts: number;
          history: ContractReport[];
        }>(root, [
          "reframe",
          scene,
          "--spec",
          spec,
          "--attempts",
          "8",
          "-o",
          file,
        ]);
        decision.attempts = result.attempts;
        if (!isDeepStrictEqual(result.history[0], before))
          throw Error("Original review changed during repair");
        const after = result.history.at(-1);
        if (!result.ok || !after?.ok) continue;
        const script = await readFile(file, "utf8");
        if (
          digest(script) !== after.sourceSha256 ||
          (locks.length &&
            !isDeepStrictEqual(signatures(script, locks), hashes.get(row.id)))
        )
          throw Error("Repair changed reviewed source or continuity locks");
        await writeFile(join(root, output), script, {
          flag: "wx",
          mode: 0o600,
        });
        row.report = after;
        decision.status = "adopted";
        decision.reason = "All framing checks and continuity locks pass";
        decision.output = output;
      } catch (e) {
        decision.reason = e instanceof Error ? e.message : String(e);
      } finally {
        await rm(file, { force: true });
      }
    }
  }
  const json = JSON.stringify({
    ok: results.every((row) => row.report?.ok && !row.issues.length),
    budget,
    jobs: parallel,
    shots: results,
    ...(values.handoffs
      ? coordinate(
          handoffs(results, inputErrors, failures, comparisons, renders),
          {
            plan: raw,
            shots: results.map((row) => [
              shotHashes.get(row.id),
              row.report,
              row.issues,
            ]),
            stillHashes,
            comparisons,
            renders,
          },
          log,
        )
      : {}),
    renderPairs: renders.length ? renders : undefined,
    visualPairs: comparisons.length ? comparisons : undefined,
  });
  if (out)
    await writeFile(join(root, out, "review.json"), json, {
      flag: "wx",
      mode: 0o600,
    });
  return json;
}
