// Run after building the CLI. Only dist/mulmo3d.mjs sees the scene.
// Each of two renders uses identical camera keys, including oblique views.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";

const usage = `node scripts/calibrate-impostor.mjs [prototype.shape] [-o oak.html]
    [--apply OUT.shape] [--views 9] [--resolution 96] [--budget 2] [--target-y Y]
Use a static model body centered on the Y axis without an impostor wrapper,
lights, camera or stage. Default is the oak from Grove.shape. The target
defaults to half the model height. Writes an HTML report and matching JSON.
Use --apply to save a new impostor block at the measured threshold.
A threshold of zero keeps the original geometry. Existing files are never overwritten.
Budget is the maximum RGB RMS in 8-bit levels after a 1 px Gaussian blur.`;
const cli = fileURLToPath(new URL("../dist/mulmo3d.mjs", import.meta.url));
const side = 288;
const diameters = [16, 24, 32, 48, 64, 80, 100, 128, 160, 200];
const azimuths = [0, 31, 107];
const oak = `tree {
 type oak
 height 5
 seed 37
 color .21 .38 .047
}`;

function run(...args) {
  return execFileSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}
const image = (bytes) => "data:image/png;base64," + bytes.toString("base64");

async function compare(mesh, proxy) {
  const pixels = (file, blur) => {
    const input = sharp(file).removeAlpha().toColourspace("srgb");
    return (blur ? input.blur(1) : input).raw().toBuffer();
  };
  const [a, b, x, y] = await Promise.all([
    pixels(mesh),
    pixels(proxy),
    pixels(mesh, true),
    pixels(proxy, true),
  ]);
  if ([a, b, x, y].some((p) => p.length !== side * side * 3))
    throw Error("Unexpected CLI image size");
  const diff = Buffer.alloc(a.length);
  let absolute = 0,
    squared = 0,
    changed = 0;
  for (let i = 0; i < a.length; i += 3) {
    let peak = 0;
    for (let j = i; j < i + 3; j++) {
      const d = Math.abs(a[j] - b[j]);
      peak = Math.max(peak, d);
      absolute += d;
      squared += (x[j] - y[j]) ** 2;
      diff[j] = Math.min(255, d * 4);
    }
    if (peak > 8) changed++;
  }
  return {
    metrics: {
      meanAbsolute: absolute / a.length,
      changedPixels: changed,
      blurredRms: Math.sqrt(squared / a.length),
    },
    pictures: [
      image(mesh),
      image(proxy),
      image(
        await sharp(diff, { raw: { width: side, height: side, channels: 3 } })
          .png()
          .toBuffer(),
      ),
    ],
  };
}

async function calibrate(
  dir,
  { prototype, source, views, resolution, budget, targetY },
) {
  const specimen = join(dir, "body.shape");
  await writeFile(specimen, source);
  const { size, duration } = JSON.parse(run("check", specimen, "--json"));
  if (duration || !size || !Math.hypot(...size))
    throw Error("Use a static body with nonzero dimensions");
  const diameter = Math.hypot(...size);
  const y = targetY ?? size[1] / 2;
  const fov = 36;
  const focal = side / (2 * Math.tan((fov * Math.PI) / 360));
  const poses = diameters.flatMap((pixels) =>
    azimuths.map((azimuth) => {
      const distance = (diameter * focal) / pixels;
      const angle = (azimuth * Math.PI) / 180;
      const position = [
        distance * Math.sin(angle),
        y,
        distance * Math.cos(angle),
      ];
      return { pixels, distance, azimuth, position };
    }),
  );
  const stage = `background .42 .55 .64
light { color .84 .91 1 .58 }
light {
 position -10 15 9
 target 0 ${y} 0
 spread .46
 color 1 .87 .64 2.8
}
camera {
${poses.map(({ position }, i) => " key " + i + " position " + position.join(" ") + " target 0 " + y + " 0 fov " + fov / 180).join("\n")}
}`;
  function render(kind, pixels) {
    const file = join(dir, kind + ".shape");
    const out = join(dir, kind);
    // Camera keys follow the model clock. An identity track supplies it
    // without moving the mesh or introducing another visible object.
    const script = `${stage}
animate {
 key 0 position 0 0 0
 key ${poses.length} position 0 0 0
 impostor {
 pixels ${pixels}
 resolution ${resolution}
 views ${views}
 ${source}
 }
}`;
    return writeFile(file, script).then(() => {
      run(
        "render",
        file,
        "--times",
        poses.map((_, i) => i).join(","),
        "--width",
        String(side),
        "--height",
        String(side),
        "-o",
        out,
      );
      return (i) =>
        readFile(join(out, "frame-" + String(i + 1).padStart(4, "0") + ".png"));
    });
  }
  const original = await render("mesh", 0);
  const impostor = await render("proxy", 1000000);
  const samples = [],
    images = [];
  for (const [i, pose] of poses.entries()) {
    const { metrics, pictures } = await compare(
      await original(i),
      await impostor(i),
    );
    samples.push({ ...pose, ...metrics });
    images.push(pictures);
  }
  if (images[0][0] === images.at(-azimuths.length)[0])
    throw Error(
      "The camera sweep did not change the reference image. Check the prototype position.",
    );
  if (!samples.some((s) => s.meanAbsolute > 0))
    throw Error(
      "All pairs are identical. Check framing and proxy selection before calibrating.",
    );
  let suggestedPixels = 0;
  const sweep = diameters.map((pixels) => {
    const worstRms = Math.max(
      ...samples.filter((s) => s.pixels === pixels).map((s) => s.blurredRms),
    );
    return { pixels, worstRms, withinBudget: worstRms <= budget };
  });
  for (const row of sweep) {
    if (!row.withinBudget) break;
    suggestedPixels = row.pixels;
  }
  return {
    summary: {
      prototype,
      views,
      resolution,
      budget,
      suggestedPixels,
      diameter,
      size,
      side,
      fov,
      targetY: y,
      azimuths,
      sweep,
      samples,
    },
    images,
  };
}

function html(data) {
  const payload = JSON.stringify(data).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mulmo3D · Impostor calibration</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:1080px;padding:3vw;background:#111e22;color:#f0f4ed;font:16px/1.55 system-ui,sans-serif}
header,p{color:#b7c9c6;overflow-wrap:anywhere}h1{font-size:clamp(1.7rem,4vw,2.8rem);letter-spacing:-.04em;margin:.24em 0}
strong{color:#abedbe}nav,section{display:flex;gap:8px;flex-wrap:wrap}figure{overflow:hidden;margin:0;flex:1 1 220px}img{display:block;width:100%;border-radius:6px;background:#071011}
button,select{border:0;background:#24383e;color:inherit;font:inherit;padding:.48em;border-radius:5px;cursor:pointer}
button{flex:1 1 66px;font-weight:600}button small{display:block;font-weight:400;font-variant-numeric:tabular-nums;color:#a0ecc0}
button.over small{color:#ffaf83}button[aria-pressed=true]{outline:2px solid white}button:hover{background:#32515a}
label{display:inline-block;margin:16px 16px 16px 0}figcaption{margin-bottom:.4rem}footer{font-size:.88em}
</style>
<header id="description"></header>
<h1>Impostor calibration · <strong id="threshold"></strong></h1>
<p>Choose a projected diameter in pixels. Each button shows the worst blurred RGB error across three views.</p>
<nav aria-label="Projected diameter"></nav>
<label>Viewing angle <select id="angle"></select></label>
<label><input id="zoom" type="checkbox"> Magnify centre ×3</label>
<section>
<figure><figcaption>Original geometry</figcaption><img alt="Original geometry"></figure>
<figure><figcaption>Impostor</figcaption><img alt="Impostor"></figure>
<figure><figcaption>Absolute difference ×4</figcaption><img alt="Amplified RGB differences"></figure>
</section>
<p id="metrics" aria-live="polite"></p>
<footer>
<p id="method"></p>
<p>Changed pixels have at least one raw RGB channel differing by more than 8 of 255. The score covers the whole frame, so a smaller object contributes less. Check silhouettes at native scale and test the switch under the scene’s own light and camera angles. This sample excludes motion, shadows and overlap.</p>
</footer>
<script type="application/json" id="data">${payload}</script>
<script>
const el=id=>document.getElementById(id);
const {summary:s,images}=JSON.parse(el("data").textContent);
el("threshold").textContent=s.suggestedPixels ? "pixels "+s.suggestedPixels : "Keep geometry";
el("description").textContent=["MULMO3D",s.prototype,s.views+" × "+s.views+" views",s.resolution+" px cells"].join("   /   ");
el("method").textContent="The suggestion is the largest tested diameter for which every view at that size and all smaller sizes stays at or below "+s.budget+" RMS levels after a Gaussian blur (σ = 1 px). Each frame is "+s.side+" × "+s.side+". The diameter uses the bounding box diagonal. Zero keeps the original mesh.";
const angle=el("angle");
for (const a of s.azimuths)angle.add(new Option(a+"°",a));
let diameter=s.suggestedPixels||s.sweep[0].pixels;
const buttons=s.sweep.map(row=>{
 const b=document.createElement("button");
 b.textContent=row.pixels+" px";
 const value=document.createElement("small");
 value.textContent=row.worstRms.toFixed(2)+(row.withinBudget?" ✓":" ↑");
 if(!row.withinBudget)b.className="over";
 b.append(value);
 b.onclick=()=>{diameter=row.pixels;update()};
 document.querySelector("nav").append(b);
 return b;
});
function update(){
 const index=s.samples.findIndex(row=>row.pixels===diameter&&row.azimuth===Number(angle.value));
 const row=s.samples[index];
 document.querySelectorAll("img").forEach((img,i)=>{
   img.src=images[index][i];
   img.style.objectFit="cover";
   img.style.clipPath=el("zoom").checked?"inset(33.333%)":"none";
   img.style.transform=el("zoom").checked?"scale(3)":"none";
 });
 buttons.forEach((button,i)=>button.setAttribute("aria-pressed",s.sweep[i].pixels===diameter));
 el("metrics").textContent=["Distance "+row.distance.toFixed(2), "RMS "+row.blurredRms.toFixed(3),"Mean absolute error "+row.meanAbsolute.toFixed(3),row.changedPixels+" changed pixels"].join(" · ");
}
angle.onchange=el("zoom").onchange=update;update();
</script></html>`;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o", default: "oak.html" },
      apply: { type: "string" },
      views: { type: "string", default: "9" },
      resolution: { type: "string", default: "96" },
      budget: { type: "string", default: "2" },
      "target-y": { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(usage);
  const { output, apply } = values;
  const views = Number(values.views),
    resolution = Number(values.resolution),
    budget = Number(values.budget),
    targetY =
      values["target-y"] === undefined ? undefined : Number(values["target-y"]);
  if (
    positionals.length > 1 ||
    (apply !== undefined && !/[.]shape$/i.test(apply)) ||
    !/[.]html$/i.test(output) ||
    !(budget >= 0 && budget <= 255) ||
    !Number.isInteger(views) ||
    views < 2 ||
    views > 9 ||
    !Number.isInteger(resolution) ||
    resolution < 16 ||
    resolution > 256 ||
    resolution * views > 1024 ||
    (targetY !== undefined && !Number.isFinite(targetY))
  )
    throw Error(usage);
  const json = output.replace(/[.]html$/i, ".json");
  for (const file of [output, json, ...(apply ? [apply] : [])])
    if (existsSync(file)) throw Error(file + " already exists");
  const prototype = positionals[0] ?? "Grove oak";
  const source = positionals.length ? await readFile(prototype, "utf8") : oak;
  const dir = await mkdtemp(join(tmpdir(), "mulmo3d-impostor-"));
  try {
    const data = await calibrate(dir, {
      prototype,
      source,
      views,
      resolution,
      budget,
      targetY,
    });
    if (apply) {
      const recipe = `impostor {
 pixels ${data.summary.suggestedPixels}
 resolution ${resolution}
 views ${views}
 ${source}
}
`;
      const candidate = join(dir, "applied.shape");
      await writeFile(candidate, recipe);
      run("check", candidate, "--json");
      await writeFile(apply, recipe, { flag: "wx" });
    }
    await writeFile(output, html(data), { flag: "wx" });
    await writeFile(json, JSON.stringify(data.summary, null, 2) + "\n", {
      flag: "wx",
    });
    console.log(
      JSON.stringify({
        output,
        json,
        apply,
        suggestedPixels: data.summary.suggestedPixels,
      }),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
