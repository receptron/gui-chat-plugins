import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import {
  writeFile,
  copyFile,
  mkdtemp,
  readFile,
  rm,
  stat,
} from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { UsageError } from "./args";
import { browserBundle, resolveRuntime, withBrowser } from "./frames";
import { encodeMovie } from "./movie";

export function tileMovieArgs(argv: readonly string[]) {
  const shot = argv[0] === "tile-shot";
  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" },
      width: { type: "string", default: "1280" },
      height: { type: "string", default: "720" },
      fps: { type: "string" },
      time: { type: "string" },
    },
  });
  const [file] = positionals;
  if (
    !file ||
    positionals.length !== 1 ||
    !values.output?.toLowerCase().endsWith(shot ? ".png" : ".mp4") ||
    (shot ? values.fps !== undefined : values.time !== undefined)
  )
    throw new UsageError(
      shot
        ? "mulmo3d tile-shot standalone.html -o frame.png [--time S --width W --height H]"
        : "mulmo3d tile-movie standalone.html -o movie.mp4 [--fps 24 --width 1280 --height 720]",
    );
  const width = Number(values.width),
    height = Number(values.height),
    fps = Number(values.fps ?? 24);
  if (!(fps >= 1 && fps <= 60)) throw new UsageError("--fps is from 1 to 60");
  if (![width, height].every((n) => n >= 16 && n <= 4096 && n % 2 === 0))
    throw new UsageError("Expected even dimensions from 16 to 4096");
  const time = Number(values.time ?? 0);
  if (!Number.isFinite(time) || time < 0 || values.time?.trim() === "")
    throw new UsageError("Expected non-negative --time in seconds");
  return {
    file,
    out: values.output,
    width,
    height,
    fps,
    ...(shot ? { time } : {}),
  };
}

// The input is data only. Never open the caller's page or run its scripts.
// Rebuild an inert DOM around escaped JSON and use this CLI's bundled player.
export function movieData(html: string) {
  const marker = '<script type="application/json" id="mulmo-tiles">';
  const start = html.indexOf(marker),
    end = html.indexOf("</script>", start + marker.length);
  if (start < 0 || end < 0)
    throw new UsageError("Expected a Mulmo3D standalone tile page");
  const raw = html.slice(start + marker.length, end);
  const data = JSON.parse(raw);
  if (
    !data?.assets ||
    typeof data.assets !== "object" ||
    Array.isArray(data.assets) ||
    !Array.isArray(data.tiles) ||
    !data.tiles.length ||
    !data.camera ||
    typeof data.camera !== "string" ||
    !Number.isFinite(data.duration) ||
    data.duration <= 0 ||
    data.duration > 300
  )
    throw new UsageError(
      "Need a --standalone tile page with a camera and duration up to 300 seconds",
    );
  return {
    duration: data.duration as number,
    manifest: raw.replaceAll("<", "\\u003c"),
  };
}

export async function tileMovie(
  argv: readonly string[],
  cwd: string,
): Promise<string> {
  const options = tileMovieArgs(argv);
  const { width, height, fps } = options;
  const file = resolve(cwd, options.file),
    out = resolve(cwd, options.out);
  if (await stat(out).catch(() => null))
    throw new UsageError("Output already exists");
  const input = await stat(file);
  if (!input.isFile() || input.size > 192 * 1024 * 1024)
    throw new UsageError("Tile movie needs a local HTML file up to 192 MiB");
  const { duration, manifest } = movieData(await readFile(file, "utf8"));
  const time = options.time;
  const metadata = out.slice(0, -4) + ".json";
  if (time !== undefined) {
    if (time > duration)
      throw new UsageError("--time exceeds tile camera duration");
    if (await stat(metadata).catch(() => null))
      throw new UsageError("Snapshot JSON already exists");
  }
  const origin = "https://tile-movie.invalid/";
  const html = `<!doctype html><meta charset="utf-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data: blob:">
 <body><header><h1></h1><output></output><small></small></header><aside></aside><nav></nav><footer></footer>
 <script type="application/json" id="mulmo-tiles">${manifest}</script><script src="/page.js"></script>`;
  const capture = async (write?: (frame: Uint8Array) => Promise<void>) =>
    withBrowser(await resolveRuntime({ cwd }), async (browser) => {
      const page = await browser.newPage();
      await page.setViewport({ width, height, deviceScaleFactor: 1 });
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        const url = req.url();
        const answered =
          url === origin
            ? req.respond({
                contentType: "text/html; charset=utf-8",
                body: html,
              })
            : url === origin + "page.js"
              ? req.respond({
                  contentType: "text/javascript; charset=utf-8",
                  body: "window.mulmoTileFilm=true;\n" + browserBundle(),
                })
              : req.abort();
        void answered.catch(() => undefined);
      });
      await page.goto(origin, { timeout: 60000 });
      const problem = await page.evaluate(() =>
        typeof window.mulmoTileFrame === "function"
          ? null
          : document.querySelector("aside")?.textContent ||
            "Tile camera unavailable",
      );
      if (problem) {
        if (/webgl/i.test(problem)) return null;
        throw Error(problem);
      }
      if (time !== undefined) {
        const snapshot = await page.evaluate(async (t) => {
          if (!window.mulmoTileFrame || !window.mulmoTileSnapshot)
            throw Error("Missing snapshot player");
          await window.mulmoTileFrame(t, true);
          return window.mulmoTileSnapshot();
        }, time);
        const png = Buffer.from(snapshot.png.slice(22), "base64");
        const report = {
          ...snapshot.report,
          image: basename(out),
          pngSha256: createHash("sha256").update(png).digest("hex"),
        };
        await writeFile(out, png, { flag: "wx" });
        await writeFile(metadata, JSON.stringify(report, null, 2) + "\n", {
          flag: "wx",
        });
        return report.complete ? "complete" : "incomplete";
      }
      if (!write) throw Error("Missing encoder");
      for (let i = 0; i < Math.ceil(duration * fps); i++) {
        const encoded = await page.evaluate(async (time) => {
          if (!window.mulmoTileFrame) throw Error("Missing tile movie player");
          await window.mulmoTileFrame(time);
          const canvas = document.querySelector("canvas");
          if (!canvas) throw Error("Missing tile canvas");
          return canvas.toDataURL("image/png").slice(22);
        }, i / fps);
        await write(Buffer.from(encoded, "base64"));
      }
      return "complete";
    });
  if (time !== undefined) {
    const status = await capture();
    return [out, metadata, status].join("\n");
  }
  const scratch = await mkdtemp(join(tmpdir(), "mulmo-tile-"));
  const made = join(scratch, "out.mp4");
  try {
    await encodeMovie({
      spawn,
      out: made,
      fps,
      frames: async (write) => {
        await capture(write);
      },
    });
    await copyFile(made, out, constants.COPYFILE_EXCL);
    return out;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
