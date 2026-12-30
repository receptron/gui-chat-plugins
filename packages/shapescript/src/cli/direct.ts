// A deterministic search over a small set of cameras, followed by one
// lighting pass informed by the best camera's measured subject luminance.
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { Vector3 } from "three";
import { UsageError } from "./args";
import { evaluateContract, measureShot, type ContractReport } from "./contract";
import type { CliDeps } from "./main";
import type { Inspection } from "./passData";
import { cameraEdit, fitShot } from "./reframe";

function subjectReading(frame: Inspection, name: string) {
  const members = new Set<number>();
  let pixels = 0,
    light = 0;
  for (const o of frame.objects) {
    if (o.name !== name && (o.parent === null || !members.has(o.parent)))
      continue;
    members.add(o.id);
    if (!o.pixels) continue;
    if (o.meanLuminance === undefined || !Number.isFinite(o.meanLuminance))
      throw Error("direct requires WebGPU luminance evidence");
    pixels += o.pixels;
    light += o.meanLuminance * o.pixels;
  }
  return { pixels, luma: pixels ? light / pixels : null };
}

type Reading = ReturnType<typeof subjectReading> & {
  time: number;
  subject: string;
  png: string;
  fill: number;
  issues: string[];
};
type Take = {
  label: string;
  file: string;
  sha256: string;
  eligible: boolean;
  score: number;
  samples: Reading[];
  warnings: string[];
};

function gallery(takes: Take[], winner?: Take) {
  const text = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const images = takes
    .map(
      (t) =>
        `<article class="${t === winner ? "best" : ""}"><header><b>${t.label}</b> <em>${t === winner ? "Selected" : t.eligible ? "Eligible" : "Rejected"}</em> · ${t.score.toFixed(1)}</header><section>${[
          ...new Set(t.samples.map((s) => s.png)),
        ]
          .map(
            (path) =>
              `<figure><img src="${path}" alt="Rendered sample"/>${t.samples
                .filter((s) => s.png === path)
                .map(
                  (s) =>
                    `<p>${s.time}s · ${text(s.subject)} · ${s.pixels} px · Y ${s.luma?.toFixed(3) ?? "—"}<br>${s.issues.map(text).join(" · ")}</p>`,
                )
                .join("")}</figure>`,
          )
          .join("")}</section></article>`,
    )
    .join("");
  return `<!doctype html><meta charset="utf-8"><meta name=viewport content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file: data:"><title>Mulmo3D • Camera study</title>
<style>body{background:#111921;color:#e1edfa;font:16px system-ui;width:min(94%,1200px);margin:4vh auto}article{border:1px solid #475363;padding:1em;margin:1em 0;border-radius:12px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:1em}figure{margin:1em 0 0}img{width:100%;border-radius:6px}p{color:#abbbcd;font-size:14px}.best{border-color:#6ce0bb}.best em{color:#6ce0bb}em{padding-left:8px}</style>
<h1>Camera study</h1><p>${winner ? "Selected · " + winner.label : "No candidate met every constraint"} / WebGPU · Y is mean subject luminance. Check the composition before using the result.</p>${images}`;
}

export async function direct(
  argv: readonly string[],
  deps: Pick<CliDeps, "cwd" | "stdout" | "frames">,
) {
  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    options: {
      spec: { type: "string" },
      output: { type: "string", short: "o" },
      "max-frames": { type: "string", default: "24" },
      "min-pixels": { type: "string", default: "16" },
      "target-luma": { type: "string", default: "0.18" },
    },
  });
  const [file] = positionals;
  const budget = Number(values["max-frames"]),
    min = Number(values["min-pixels"]),
    goal = Number(values["target-luma"]);
  if (
    !values.output ||
    !values.spec ||
    !file ||
    positionals.length !== 1 ||
    !Number.isSafeInteger(budget) ||
    budget < 1 ||
    budget > 96 ||
    !Number.isSafeInteger(min) ||
    min < 1 ||
    !(goal > 0 && goal <= 1)
  )
    throw new UsageError(
      "direct scene.shape --spec shots.json -o NEW_DIR [--max-frames 1..96] [--min-pixels N] [--target-luma 0..1]",
    );
  const original = await evaluateContract(
    ["contract", file, "--spec", values.spec],
    deps.cwd,
  );
  const { script, spec, report } = original;
  const { width, height } = report;
  const times = [...new Set(report.samples.map((s) => s.time))];
  if (report.issues.length) throw new UsageError(report.issues.join(", "));
  if (width * height > 2073600 || min > width * height)
    throw new UsageError(
      "direct supports up to 2073600 pixels per frame and min-pixels within that area",
    );
  if (times.length * 2 > budget)
    throw new UsageError(
      "direct needs a frame budget for at least two complete takes",
    );
  for (const s of report.samples) {
    if (
      s.time > report.duration + 1e-6 ||
      s.issues.some((issue) => /^(Ambiguous|Unknown) subject/.test(issue))
    )
      throw new UsageError(s.subject + " · " + s.issues.join(", "));
  }
  const camera = cameraEdit(script);
  const out = resolve(deps.cwd, values.output);
  await mkdir(out);
  let frames = 0;
  const seen = new Set<string>();
  const takes: Take[] = [];
  const sources = new Map<Take, string>();
  const test = async (
    label: string,
    source: string,
    geometry: ContractReport,
  ) => {
    if (frames + times.length > budget || seen.has(geometry.sourceSha256))
      return;
    seen.add(geometry.sourceSha256);
    const prefix = "take-" + (takes.length + 1);
    const samples: Reading[] = [];
    const warnings = new Set<string>();
    await deps.frames(
      { script: source, width, height, evidence: true },
      async (draw, views) => {
        if (!views) throw Error("direct requires object ID support");
        for (const [i, time] of times.entries()) {
          const png = prefix + "-" + (i + 1) + ".png";
          const bytes = await draw(time);
          const frame = await views.inspect(time);
          if (frame.backend !== "webgpu" || Math.abs(time - frame.time) > 1e-5)
            throw Error("Expected WebGPU at " + time + " seconds");
          frames++;
          await writeFile(resolve(out, png), bytes, { flag: "wx" });
          for (const msg of frame.warnings ?? []) warnings.add(msg);
          for (const s of geometry.samples) {
            if (s.time !== time) continue;
            const { pixels, luma } = subjectReading(frame, s.subject);
            const issues = [...s.issues];
            if (pixels < min) issues.push("Visible pixels below " + min);
            const b = s.bounds;
            const area = b ? (b[2] - b[0]) * (b[3] - b[1]) * width * height : 0;
            samples.push({
              subject: s.subject,
              time,
              png,
              pixels,
              luma,
              issues,
              fill: area > 0 ? Math.min(1, pixels / area) : 0,
            });
          }
        }
      },
    );
    const value = samples.map((s) =>
      s.luma === null
        ? 0
        : 100 *
          (0.65 * s.fill +
            0.35 *
              Math.pow(
                2,
                -Math.abs(Math.log2(Math.max(0.0001, s.luma) / goal)),
              )),
    );
    const score =
      0.5 * Math.min(...value) +
      (0.5 * value.reduce((a, b) => a + b, 0)) / value.length;
    const take = {
      label,
      file: prefix + ".shape",
      sha256: geometry.sourceSha256,
      eligible: geometry.ok && samples.every((s) => !s.issues.length),
      score,
      samples,
      warnings: [...warnings],
    };
    await writeFile(resolve(out, take.file), source, { flag: "wx" });
    takes.push(take);
    sources.set(take, source);
  };
  await test("Original", script, report);
  for (const angle of [0, -32, 32, -58, 58]) {
    if (frames + times.length > budget) break;
    const eye = camera.eye
      .clone()
      .sub(camera.target)
      .applyAxisAngle(new Vector3(0, 1, 0), (angle * Math.PI) / 180)
      .add(camera.target);
    const base = angle ? camera.write(camera.target, camera.fov, eye) : script;
    const fit = fitShot(
      { script: base, spec, report: angle ? measureShot(base, spec) : report },
      6,
    );
    await test(
      angle ? "Orbit " + angle + "°" : "Framing",
      fit.script,
      fit.report,
    );
  }
  const best = () =>
    takes.filter((t) => t.eligible).sort((a, b) => b.score - a.score)[0];
  const start = best();
  if (start) {
    const base = sources.get(start) as string;
    const y =
      start.samples.reduce((sum, s) => sum + (s.luma ?? 0), 0) /
      start.samples.length;
    if (y < goal) {
      for (const strength of [0.32, 1.2]) {
        if (frames + times.length > budget) break;
        const next = base + "\nlight { color 1 .94 .86 " + strength + " }\n";
        await test(
          start.label + " + fill " + strength,
          next,
          measureShot(next, spec),
        );
      }
    } else if (y > goal * 1.25 && !/\bpostprocess\b/i.test(base)) {
      const gain = Number(Math.max(0.25, goal / y).toFixed(4));
      const next = base + "\npostprocess { exposure " + gain + " }\n";
      if (frames + times.length <= budget)
        await test(
          start.label + " + exposure " + gain,
          next,
          measureShot(next, spec),
        );
    }
  }
  const winner = best();
  if (winner)
    await writeFile(
      resolve(out, "selected.shape"),
      sources.get(winner) as string,
      { flag: "wx" },
    );
  const result = {
    ok: !!winner,
    backend: "webgpu",
    frames,
    minPixels: min,
    targetLuma: goal,
    selected: winner?.file ?? null,
    takes,
  };
  const json = JSON.stringify(result, null, 2) + "\n";
  await writeFile(resolve(out, "report.json"), json, { flag: "wx" });
  await writeFile(resolve(out, "index.html"), gallery(takes, winner), {
    flag: "wx",
  });
  deps.stdout(json);
  return winner ? 0 : 1;
}
