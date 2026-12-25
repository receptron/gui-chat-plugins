// The page a deployment's browser opens to look at a model while it moves
// (`dist/animation.html`): the view's own stage, camera, lights, textures and
// avatar loader, told a job as data and answering with data. It speaks to no
// host and fetches nothing but the files of the avatars and motions.
import { diagnosticOf } from "@gui-chat-plugin/shapescript";
import { loadVrmLibrary } from "@gui-chat-plugin/shapescript/vrm";
import {
  frameOverlays,
  rejectionIn,
  type AnimationJob,
  type WireResult,
} from "../animation";
import { loadModelAsset } from "../modelAsset";
import { texturesIn } from "../textures";
import { aniFilesOf, createAniLoader } from "./ani";
import { createReviewer, reviewTimes } from "./review";
import { makeStage, refusedByEngine } from "./stage";

const LABEL = 20;

function frameMetrics({ data, width, height }: ImageData) {
  const luma = (i: number) =>
    ((data[i] ?? 0) * 54 + (data[i + 1] ?? 0) * 183 + (data[i + 2] ?? 0) * 19) /
    256;
  let black = 0,
    white = 0,
    gradient = 0,
    border = 0,
    n = 0,
    edges = 0;
  for (let y = 1; y < height; y += 2)
    for (let x = 1; x < width; x += 2) {
      const i = 4 * (width * y + x),
        v = luma(i);
      if (v <= 5) black++;
      if (v >= 250) white++;
      const diff = Math.max(
        Math.abs(v - luma(i - 4)),
        Math.abs(v - luma(i - width * 4)),
      );
      gradient += diff;
      if (x < 4 || y < 4 || x >= width - 4 || y >= height - 4) {
        border++;
        if (diff > 32) edges++;
      }
      n++;
    }
  const pct = (a: number, b = n) =>
    ((100 * a) / Math.max(1, b)).toFixed(1) + "%";
  return (
    "near-black " +
    pct(black) +
    ", near-white " +
    pct(white) +
    ", mean edge " +
    (gradient / Math.max(1, n)).toFixed(2) +
    "/255, strong border edges " +
    pct(edges, border)
  );
}

async function run(job: AnimationJob): Promise<WireResult> {
  const holder = document.createElement("div");
  holder.style.width = `${job.width}px`;
  holder.style.height = `${job.height}px`;
  document.body.replaceChildren(holder);
  const files = aniFilesOf(job.script);
  const ani = createAniLoader((bytes) => loadVrmLibrary(bytes));
  const library = files.size ? await ani.load(files) : undefined;
  const stage = makeStage(holder);
  try {
    stage.supply(
      texturesIn(job.textures),
      job.glb
        ? await loadModelAsset(
            Uint8Array.from(atob(job.glb), (c) => c.charCodeAt(0)),
          )
        : undefined,
    );
    stage.fonts(job.fonts);
    let drawn: ReturnType<typeof stage.draw>;
    try {
      drawn = stage.draw(job.script, undefined, 0, library);
    } catch (cause) {
      // A script the engine refuses is answered as data, with where and why:
      // it is the asker's own script. Any other failure is thrown as before.
      const diagnostic = refusedByEngine(cause)
        ? rejectionIn(diagnosticOf(cause, "EVALUATION_ERROR", job.script))
        : undefined;
      if (!diagnostic) throw cause;
      return { kind: "rejected", diagnostic };
    }
    const duration = drawn.playback?.duration ?? 0;
    if (job.kind === "review") {
      const { model, camera } = stage.at(0, false);
      const reviewer = createReviewer(model, camera);
      for (const time of reviewTimes(duration)) {
        stage.at(time, false);
        reviewer.sample(time);
      }
      return {
        kind: "review",
        review: reviewer.result({
          duration,
          width: job.width,
          height: job.height,
        }),
      };
    }
    const count = job.times.length;
    const columns = count === 4 ? 2 : Math.min(count, 3);
    const sheet = document.createElement("canvas");
    sheet.width = columns * job.width;
    sheet.height = Math.ceil(count / columns) * (job.height + LABEL);
    const draw = sheet.getContext("2d") as CanvasRenderingContext2D;
    draw.fillStyle = "#ffffff";
    draw.fillRect(0, 0, sheet.width, sheet.height);
    draw.font = "14px sans-serif";
    draw.textBaseline = "middle";
    const frames = job.times.map((requested, index) => {
      const x = (index % columns) * job.width;
      const y = Math.floor(index / columns) * (job.height + LABEL);
      const { canvas, time } = stage.at(requested);
      // (Copied in the same task as it was rendered, before it is cleared.)
      draw.drawImage(canvas, x, y + LABEL, job.width, job.height);
      const metrics = frameMetrics(
        draw.getImageData(x, y + LABEL, job.width, job.height),
      );
      draw.fillStyle = "#1c2027";
      draw.fillRect(x, y, job.width, LABEL);
      draw.fillStyle = "#ffffff";
      draw.fillText(`${index + 1}: t = ${time.toFixed(2)} s`, x + 6, y + 10);
      draw.strokeStyle = "#1c2027";
      draw.strokeRect(x + 0.5, y + 0.5, job.width - 1, job.height + LABEL - 1);
      // The overlays of the frame just drawn: its time, its camera, its shape.
      const overlays = stage.overlays();
      return {
        requested,
        time,
        metrics,
        ...(overlays ? { overlays: frameOverlays(overlays) } : {}),
      };
    });
    return {
      kind: "frames",
      png: sheet.toDataURL("image/png").replace(/^data:image\/png;base64,/, ""),
      frames,
      duration,
    };
  } finally {
    stage.dispose();
    ani.dispose();
  }
}

Object.assign(window, { shapescriptAnimation: run });
