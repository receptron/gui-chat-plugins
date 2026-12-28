import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { UsageError } from "./args";
import { contract, evaluateContract, type ContractReport } from "./contract";
import type { CliDeps } from "./main";
import type { Inspection } from "./passData";

// The id pass assigns each pixel to its innermost named ancestor. Parents
// precede their children, so each child contributes exactly once.
export function subjectPixels(frame: Inspection, subject: string) {
  const members = new Set<number>();
  let count = 0;
  for (const obj of frame.objects) {
    if (
      obj.name === subject ||
      (obj.parent !== null && members.has(obj.parent))
    ) {
      members.add(obj.id);
      count += obj.pixels;
    }
  }
  return count;
}

const escapeText = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
type Sample = ContractReport["samples"][number] & { pixels?: number };
function page(
  report: ContractReport,
  frames: Map<number, string>,
  minimum: number,
) {
  const cards = [...frames]
    .map(([time, src]) => {
      const samples: Sample[] = report.samples.filter((s) => s.time === time);
      const failed = samples.some((s) => s.issues.length);
      const labels = samples
        .map(
          (
            s,
          ) => `<div><strong>${escapeText(s.subject)}</strong> · ${s.pixels?.toLocaleString("en-US")} px
      ${s.issues.map((issue) => `<p>${escapeText(issue)}</p>`).join("")}</div>`,
        )
        .join("");
      return `<article><img alt="Frame at ${time}s" src="data:image/png;base64,${src}"><section><b class="${failed ? "bad" : ""}">${failed ? "CHECK" : "PASS"}</b><time>${time} s</time>${labels}</section></article>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Mulmo3D · Shot review</title><style>
body{background:#101820;color:#f6f8fa;font:16px/1.5 system-ui;margin:4vw auto;width:min(92%,1340px)}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:20px}
article{background:#202d37;border-radius:12px;overflow:hidden}section{padding:16px}
img{width:100%;display:block}b{color:#77ecbf;letter-spacing:.08em;float:right}p,.bad{color:#ffb58e;margin:.3em 0}
time,footer,small{color:#b4c9d9;font-variant-numeric:tabular-nums}footer{overflow-wrap:anywhere;margin-top:24px}h1{margin:.2em 0}
</style><small>MULMO3D  /  ${report.width} × ${report.height}  /  ${frames.size} frames</small>
<h1>${report.ok ? "Shot checks passed" : "Shot needs review"}</h1>
${report.issues.map((i) => `<p>${escapeText(i)}</p>`).join("")}
${report.samples
  .filter((s) => !frames.has(s.time) && s.issues.length)
  .map(
    (s) =>
      `<p>${escapeText(s.subject)} @ ${s.time}s · ${escapeText(s.issues.join(", "))}</p>`,
  )
  .join("")}
<main>${cards}</main><footer>Visible pixels use the nearest surface in the object ID pass. ${minimum ? "Minimum per sample " + minimum + " px." : "No minimum specified."} Review transparency, focus and motion separately.<br>Source SHA-256 · ${report.sourceSha256}</footer></html>`;
}

export async function checkShot(
  argv: readonly string[],
  deps: Pick<CliDeps, "cwd" | "stdout" | "frames">,
) {
  if (!argv.includes("--html") && !argv.includes("--min-pixels")) {
    const result = await contract(argv, deps.cwd);
    deps.stdout(result.report + "\n");
    return result.ok ? 0 : 1;
  }
  try {
    return await renderEvidence(argv, deps);
  } catch (cause) {
    if (!argv.includes("--json")) throw cause;
    const error = cause instanceof Error ? cause.message : String(cause);
    deps.stdout(JSON.stringify({ ok: false, error }) + "\n");
    return 1;
  }
}

async function renderEvidence(
  argv: readonly string[],
  deps: Pick<CliDeps, "cwd" | "stdout" | "frames">,
) {
  const args = [...argv];
  function take(key: string) {
    const i = args.indexOf(key);
    if (i < 0) return;
    const value = args[i + 1];
    if (!value || value.startsWith("-") || args.lastIndexOf(key) !== i)
      throw new UsageError("Expected one value for " + key);
    args.splice(i, 2);
    return value;
  }
  const html = take("--html");
  const onlyFailures = args.includes("--only-failures");
  if (onlyFailures) {
    if (!html) throw new UsageError("--only-failures requires --html");
    args.splice(args.indexOf("--only-failures"), 1);
  }
  const value = take("--min-pixels");
  const minimum = Number(value ?? 0);
  if (value !== undefined && (!Number.isSafeInteger(minimum) || minimum < 1))
    throw new UsageError("--min-pixels expects a positive integer");
  const { report, script } = await evaluateContract(args, deps.cwd);
  const stats = await verifyPixels(
    report,
    script,
    deps,
    minimum,
    html,
    onlyFailures,
  );
  deps.stdout(
    JSON.stringify(
      { ...report, minPixels: minimum, ...stats },
      null,
      argv.includes("--json") ? 0 : 2,
    ) + "\n",
  );
  return report.ok ? 0 : 1;
}

export async function verifyPixels(
  report: ContractReport,
  script: string,
  deps: Pick<CliDeps, "frames" | "cwd">,
  minimum: number,
  html?: string,
  onlyFailures = false,
) {
  const { width, height } = report;
  const times = [
    ...new Set(
      report.samples
        .filter((s) => !onlyFailures || minimum > 0 || s.issues.length > 0)
        .map((s) => s.time)
        .filter((t) => t <= report.duration + 1e-6),
    ),
  ].sort((a, b) => a - b);
  if (
    Math.max(width, height) > 4096 ||
    width * height * times.length > 32_000_000
  )
    throw new UsageError(
      "Local previews allow 4096 per side and 32 million pixels total. Reduce dimensions or sample times.",
    );
  const frames = new Map<number, string>();
  if (times.length)
    await deps.frames({ script, width, height }, async (draw, views) => {
      if (!views) throw Error("The object ID pass is unavailable");
      for (const time of times) {
        const frame = await views.inspect(time);
        for (const sample of report.samples as Sample[]) {
          if (sample.time !== time) continue;
          sample.pixels = subjectPixels(frame, sample.subject);
          if (sample.pixels < minimum) {
            sample.issues.push("Visible pixels below " + minimum);
            report.ok = false;
          }
        }
        if (
          html &&
          (!onlyFailures ||
            report.samples.some((s) => s.time === time && s.issues.length))
        )
          frames.set(time, Buffer.from(await draw(time)).toString("base64"));
      }
    });
  if (html)
    await writeFile(resolve(deps.cwd, html), page(report, frames, minimum), {
      flag: "wx",
    });
  return { inspectedFrames: times.length, previewFrames: frames.size };
}
