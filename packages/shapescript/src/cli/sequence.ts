// Each independent shot runs the same contract command in a bounded local
// process. The parent owns the budget, output order and continuity checks.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { UsageError } from "./args";
import { parseShapeScript } from "../shapescript/parser";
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
  const plan = record(raw, ["tokenBudget", "locks", "lessons", "shots"]);
  const locks = optional(plan.locks).map(label);
  for (const key of locks)
    if (!/^(light|background|sky|define\.[A-Za-z_]\w*)$/.test(key))
      throw new UsageError("Invalid continuity lock " + key);
  const lessons = optional(plan.lessons).map((v) => {
    const l = record(v, ["tag", "action", "reason"]);
    return {
      tag: label(l.tag),
      action: label(l.action),
      reason: label(l.reason),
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
  return { shots, locks, budget };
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

function inspect(
  root: string,
  scene: string,
  spec: string,
): Promise<ContractReport> {
  const entry = import.meta.url.endsWith(".ts")
    ? [
        "--import",
        import.meta.resolve("tsx"),
        fileURLToPath(new URL("./main.ts", import.meta.url)),
      ]
    : [fileURLToPath(import.meta.url)];
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [...entry, "contract", scene, "--spec", spec, "--json"],
      {
        cwd: root,
        timeout: 60000,
        killSignal: "SIGKILL",
        maxBuffer: 1024 * 1024,
      },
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

function digest(s: string) {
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

export async function reviewSequence(
  argv: readonly string[],
  cwd: string,
  checked: (file: string) => string,
) {
  const { values, positionals } = parseArgs({
    args: argv.slice(2),
    allowPositionals: true,
    options: { jobs: { type: "string" } },
  });
  const jobs = Number(values.jobs ?? 2);
  const [file] = positionals;
  if (
    !file ||
    positionals.length !== 1 ||
    !Number.isInteger(jobs) ||
    jobs < 1 ||
    jobs > 4
  )
    throw new UsageError("production review sequence.json [--jobs 1..4]");
  const root = await realpath(cwd);
  const plan = await input(root, checked(file), ".json");
  const { budget, locks, shots } = parse(
    JSON.parse(await readFile(plan, "utf8")),
  );
  if (budget.used + budget.reserved > budget.limit)
    return JSON.stringify({
      ok: false,
      budget,
      issues: ["Token budget exceeded"],
      shots: [],
    });
  const results = shots.map((s) => ({
    ...s,
    issues: [] as string[],
    report: null as ContractReport | null,
  }));
  const hashes = new Map<string, Map<string, string>>();
  let next = 0;
  async function worker() {
    while (next < results.length) {
      const row = results[next++];
      if (!row) break;
      try {
        const scene = await input(root, checked(row.scene), ".shape");
        const spec = await input(root, checked(row.spec), ".json");
        row.report = await inspect(root, scene, spec);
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
  const reference = new Map<string, string>();
  for (const row of results) {
    const map = hashes.get(row.id);
    if (!map) continue;
    for (const key of locks) {
      const hash = map.get(key);
      if (!hash) row.issues.push("Missing " + key);
      else if (!reference.has(key)) reference.set(key, hash);
      else if (reference.get(key) !== hash)
        row.issues.push("Continuity mismatch for " + key);
    }
  }
  return JSON.stringify({
    ok: results.every((row) => row.report?.ok && !row.issues.length),
    budget,
    jobs: parallel,
    shots: results,
  });
}
