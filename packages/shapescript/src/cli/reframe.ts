// A bounded local feedback loop. Propose a zoom and pan using the projected
// boxes, then rebuild and verify the actual perspective camera at every time.
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Vector3 } from "three";
import { parseShapeScript } from "../shapescript/parser";
import {
  evaluateContract,
  measureShot,
  type ContractReport,
  type specOf,
} from "./contract";
import type { CliDeps } from "./main";
import { verifyPixels } from "./shotEvidence";
import { UsageError } from "./args";

type Spec = ReturnType<typeof specOf>;
const clamp = (n: number, low: number, high: number) =>
  Math.max(low, Math.min(high, n));

export function cameraEdit(script: string) {
  const cameras = parseShapeScript(script).filter(
    (node) => node.type === "camera",
  );
  const camera = cameras[0];
  const refuse =
    "reframe requires one static camera with literal position, target and fov on separate lines";
  if (
    !camera?.line ||
    cameras.length !== 1 ||
    camera.unread ||
    camera.fields.length !== 3
  )
    throw Error(refuse);
  const lines = script.split("\n");
  const start = camera.line - 1;
  if (!/^\s*camera\s*\{\s*(?:\/\/.*)?$/.test(lines[start] ?? ""))
    throw Error(refuse);
  const fields = new Map<string, { line: number; values: number[] }>();
  for (let i = start + 1; i < lines.length; i++) {
    const text = (lines[i] ?? "").split("//")[0]?.trim();
    if (!text) continue;
    if (text === "}") break;
    const [name, ...tokens] = text.split(/\s+/);
    if (
      !name ||
      !["position", "target", "fov"].includes(name) ||
      tokens.length !== (name === "fov" ? 1 : 3) ||
      tokens.some(
        (t) =>
          !/^[-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t) ||
          !Number.isFinite(Number(t)),
      )
    )
      throw Error(refuse);
    fields.set(name, { line: i, values: tokens.map(Number) });
  }
  const pos = fields.get("position"),
    aim = fields.get("target"),
    angle = fields.get("fov");
  if (!pos || !aim || !angle) throw Error(refuse);
  const eye = new Vector3().fromArray(pos.values),
    target = new Vector3().fromArray(aim.values);
  const fov = angle.values[0] ?? 0;
  if (!(fov > 0 && fov < 1) || !eye.distanceTo(target)) throw Error(refuse);
  return {
    eye,
    target,
    fov,
    write(next: Vector3, zoom: number, position?: Vector3) {
      const out = [...lines];
      for (const [field, values] of [
        [pos, position?.toArray()],
        [aim, next.toArray()],
        [angle, [zoom]],
      ] as const) {
        if (!values) continue;
        const original = lines[field.line] ?? "";
        out[field.line] = original.replace(
          /^(\s*\w+\s+)[^/\r\n]*?([ \t]*(?:\/\/.*)?\r?)$/,
          (_, prefix: string, suffix: string) =>
            prefix +
            values.map((v) => Number(v.toPrecision(12))).join(" ") +
            suffix,
        );
      }
      return out.join("\n");
    },
  };
}

// At a fixed zoom each constraint gives an interval of allowed offsets.
// Intersect those intervals across all subjects and times, including shots
// already passing. Pick the smallest shift when the intersection is nonempty.
function propose(report: ContractReport, spec: Spec) {
  const shots = spec.shots.flatMap((s) => s.times.map(() => s));
  let best = { loss: Infinity, x: 0, y: 0, scale: 1 };
  // Include exact scale boundaries for narrow requested size intervals.
  const scales = new Set(
    Array.from({ length: 129 }, (_, i) => 2 ** ((i - 64) / 16)),
  );
  for (const [i, { bounds }] of report.samples.entries()) {
    const shot = shots[i];
    if (!bounds || !shot) return;
    for (const limit of [shot.minHeight, shot.maxHeight]) {
      const ratio = limit / (bounds[3] - bounds[1]);
      if (ratio >= 1 / 16 && ratio <= 16) scales.add(ratio);
    }
  }
  for (const scale of scales) {
    let left = -Infinity,
      right = Infinity,
      top = -Infinity,
      bottom = Infinity,
      loss = 0;
    for (const [j, sample] of report.samples.entries()) {
      const shot = shots[j];
      if (!sample.bounds || !shot) return;
      const [l, t, r, b] = sample.bounds;
      const h = (b - t) * scale;
      loss += Math.max(0, shot.minHeight - h, h - shot.maxHeight) ** 2;
      const x = (v: number) => 0.5 + scale * (v - 0.5);
      left = Math.max(
        left,
        shot.margin - x(l),
        shot.centerX[0] - x((l + r) / 2),
      );
      right = Math.min(
        right,
        1 - shot.margin - x(r),
        shot.centerX[1] - x((l + r) / 2),
      );
      top = Math.max(top, shot.margin - x(t), shot.centerY[0] - x((t + b) / 2));
      bottom = Math.min(
        bottom,
        1 - shot.margin - x(b),
        shot.centerY[1] - x((t + b) / 2),
      );
    }
    const shift = (a: number, b: number) =>
      a > b ? (a + b) / 2 : clamp(0, a, b);
    const x = shift(left, right),
      y = shift(top, bottom);
    loss +=
      Math.max(0, left - right) ** 2 +
      Math.max(0, top - bottom) ** 2 +
      1e-8 * (Math.log2(scale) ** 2 + x * x + y * y);
    if (loss < best.loss) best = { loss, x, y, scale };
  }
  return best;
}

export async function reframe(
  argv: readonly string[],
  deps: Pick<CliDeps, "cwd" | "stdout" | "frames">,
) {
  const start = Date.now();
  let minimum: number | undefined, maxFrames: number | undefined;
  const args = ["contract"];
  let output: string | undefined, attempts: number | undefined;
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "-o" && output === undefined) output = argv[++i];
    else if (arg === "--attempts" && attempts === undefined)
      attempts = Number(argv[++i]);
    else if (arg === "--min-pixels" && minimum === undefined)
      minimum = Number(argv[++i]);
    else if (arg === "--max-frames" && maxFrames === undefined)
      maxFrames = Number(argv[++i]);
    else args.push(arg);
  }
  const limit = attempts ?? 8;
  if (
    (minimum !== undefined &&
      (!Number.isSafeInteger(minimum) || minimum < 1)) ||
    (maxFrames !== undefined &&
      (!minimum || !Number.isSafeInteger(maxFrames) || maxFrames < 1)) ||
    !output ||
    output.startsWith("-") ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 16
  )
    throw new UsageError(
      "reframe scene.shape --spec shot.json -o fixed.shape [--attempts 1..16] [--min-pixels N [--max-frames N]]",
    );
  const original = await evaluateContract(args, deps.cwd);
  const { script, report, history } = fitShot(original, limit);
  let inspectedFrames = 0;
  if (report.ok && minimum) {
    const needed = new Set(report.samples.map((s) => s.time)).size;
    if (maxFrames !== undefined && needed > maxFrames) {
      report.ok = false;
      report.issues.push(
        "Frame budget exceeded: need " + needed + ", allowed " + maxFrames,
      );
    } else
      inspectedFrames = (await verifyPixels(report, script, deps, minimum))
        .inspectedFrames;
  }
  if (report.ok)
    await writeFile(resolve(deps.cwd, output), script, { flag: "wx" });
  deps.stdout(
    JSON.stringify({
      ok: report.ok,
      attempts: history.length - 1,
      elapsedMs: Date.now() - start,
      inspectedFrames,
      output: report.ok ? output : null,
      history,
    }) + "\n",
  );
  return report.ok ? 0 : 1;
}

export function fitShot(
  original: Awaited<ReturnType<typeof evaluateContract>>,
  limit: number,
) {
  let { report, script } = original;
  const history = [report];
  const seen = new Set([report.sourceSha256]);
  while (!report.ok && history.length <= limit && !report.issues.length) {
    const fit = propose(report, original.spec);
    if (!fit) break;
    const { eye, target, fov, write } = cameraEdit(script);
    const forward = target.clone().sub(eye);
    const right = forward
      .clone()
      .cross(new Vector3(0, 1, 0))
      .normalize();
    const up = right.clone().cross(forward).normalize();
    const tangent = Math.tan((fov * Math.PI) / 2) / fit.scale;
    const height = 2 * tangent * forward.length();
    target
      .addScaledVector(right, (-fit.x * height * report.width) / report.height)
      .addScaledVector(up, fit.y * height);
    const next = write(target, (2 * Math.atan(tangent)) / Math.PI);
    const checked = measureShot(next, original.spec);
    if (seen.has(checked.sourceSha256)) break;
    seen.add(checked.sourceSha256);
    history.push(checked);
    script = next;
    report = checked;
  }

  return { script, report, history };
}
