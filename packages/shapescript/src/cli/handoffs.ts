// Local work for the caller to route. No prompt, model, or executable command.
import type { ContractReport } from "./contract";

const actions = {
  producer: "Resolve the review input error and rerun the shot contract.",
  continuity:
    "Restore the locked declarations and check subject names against the contract.",
  animation:
    "Match the scene duration and sample times to the approved timeline.",
  lighting:
    "Match the locked lighting and sky declarations to the reference take.",
  camera:
    "Check subject visibility and depth, then adjust framing and retest every sample.",
  critic:
    "Check the cut at both endpoints, refresh the comparison and verify the RGB limit.",
};
type Role = keyof typeof actions;
type Task = {
  id: string;
  role: Role;
  shotIds: string[];
  evidence: object[];
  nextAction: string;
  dependsOn: string[];
};
type Shot = {
  id: string;
  report: ContractReport | null;
};
type Pair = { from: string; to: string; ok: boolean };
export type LockFailure = {
  key: string;
  issue: string;
  referenceShot?: string;
};

export function handoffs(
  shots: Shot[],
  inputErrors: Map<string, string>,
  locks: Map<string, LockFailure[]>,
  visualPairs: Pair[],
  renderPairs: Pair[],
) {
  const queue: Task[] = [];
  const tasks = new Map<string, string[]>();
  function add(
    role: Role,
    shotIds: string[],
    evidence: object[],
    dependsOn: string[],
  ) {
    const id = "task-" + (queue.length + 1);
    queue.push({
      id,
      role,
      shotIds,
      evidence,
      nextAction: actions[role],
      dependsOn,
    });
    return id;
  }
  for (const { id, report } of shots) {
    const groups = new Map<Role, object[]>();
    function note(role: Role, item: object) {
      const items = groups.get(role) ?? [];
      items.push(item);
      groups.set(role, items);
    }
    if (inputErrors.has(id)) note("producer", { error: inputErrors.get(id) });
    for (const failure of locks.get(id) ?? [])
      note(
        failure.key === "light" || failure.key === "sky"
          ? "lighting"
          : "continuity",
        failure,
      );
    if (report) {
      if (report.issues.length) note("animation", { issues: report.issues });
      for (const sample of report.samples) {
        if (!sample.issues.length) continue;
        const first = sample.issues[0] ?? "";
        const role = first.startsWith("Time exceeds duration")
          ? "animation"
          : first === "Unknown subject" || first === "Ambiguous subject"
            ? "continuity"
            : "camera";
        note(role, sample);
      }
    }
    // Resolve names and timing before framing. Lighting can proceed independently.
    const ids: string[] = [];
    tasks.set(id, ids);
    const assigned = new Map<Role, string>();
    for (const role of [
      "producer",
      "continuity",
      "animation",
      "lighting",
      "camera",
    ] as const) {
      const evidence = groups.get(role);
      if (!evidence) continue;
      const waitsFor: Role[] =
        role === "camera"
          ? ["producer", "continuity", "animation"]
          : ["producer"];
      const needs = waitsFor.flatMap((r) => assigned.get(r) ?? []);
      const task = add(role, [id], evidence, needs);
      ids.push(task);
      assigned.set(role, task);
    }
  }
  for (const [kind, pairs] of [
    ["visualPairs", visualPairs],
    ["renderPairs", renderPairs],
  ] as const)
    for (const [index, pair] of pairs.entries()) {
      if (pair.ok) continue;
      const endpoints = [pair.from, pair.to];
      add(
        "critic",
        endpoints,
        [{ kind, index, ...pair }],
        endpoints.flatMap((id) => tasks.get(id) ?? []),
      );
    }
  return queue;
}
