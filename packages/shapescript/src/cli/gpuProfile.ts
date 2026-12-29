export interface GpuSample {
  time: number;
  cpuMs: Record<
    "pose" | "submit" | "readback" | "composite" | "png" | "query",
    number
  >;
  gpuMs: Record<"render" | "compute", number | null>;
  computeBlocks: number;
}

export function gpuReport(
  file: string,
  width: number,
  height: number,
  rows: GpuSample[],
) {
  const name = file
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const phases = [
    "pose",
    "submit",
    "readback",
    "composite",
    "png",
    "query",
  ] as const;
  const ms = (v: number | null) => (v === null ? "—" : v.toFixed(3));
  const table = rows
    .map((row, i) => {
      const values = phases.map((key) => row.cpuMs[key]);
      return `<tr><th>${i === 0 ? "First · " : ""}${row.time} s</th>${values.map((v) => `<td${v === Math.max(...values) ? ' class="peak"' : ""}>${ms(v)}</td>`).join("")}<td>${ms(row.gpuMs.render)}</td><td>${ms(row.gpuMs.compute)}</td></tr>`;
    })
    .join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>WebGPU · ${name}</title>
 <style>body{background:#101923;color:#eee;font:16px system-ui;margin:5vw}b,.peak{color:#81e0d4}section{overflow:auto}table{border-collapse:collapse;font-variant-numeric:tabular-nums;width:100%;text-align:right}th,td{padding:12px;border-bottom:1px solid #344758;white-space:nowrap}th:first-child{text-align:left}tbody tr:first-child{background:#223149}p{max-width:72ch;line-height:1.6}</style>
 <b>Mulmo3D · WebGPU · ${width} × ${height}</b><h1>${name}</h1>
 <p>Times in milliseconds, in request order. The first draw includes warmup. The largest CPU phase per row is highlighted. Readback includes waiting for the GPU. GPU times overlap CPU phases and must not be added to them.</p>
 <section><table><thead><tr><th>Time</th><th>Pose</th><th>Submit</th><th>Readback</th><th>Composite</th><th>PNG</th><th>Query</th><th>GPU render</th><th>GPU compute</th></tr></thead><tbody>${table}</tbody></table></section>
 <p>Particle blocks using compute · ${rows[0]?.computeBlocks ?? 0}. A dash means no measurement, including unused passes and times below timer resolution.</p></html>`;
}
