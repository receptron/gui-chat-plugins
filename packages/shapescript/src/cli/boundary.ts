import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { encodeRgbaPng } from "../export/png";
import type { CliOptions } from "./args";
import type { FrameViews } from "./frames";
import { picture, type Picture } from "./materialImage";

export const tolerance = 8;
export function difference(a: Picture, b: Picture) {
  const { width, height } = a;
  if (width !== b.width || height !== b.height)
    throw Error("Image dimensions changed");
  const pixels = width * height;
  const rgba = new Uint8Array(pixels * 4);
  let sum = 0,
    peak = 0,
    changed = 0,
    left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let i = 0; i < pixels; i++) {
    let max = 0;
    for (let c = 0; c < 3; c++) {
      const k = 3 * i + c;
      const delta = Math.abs(Number(a.rgb[k]) - Number(b.rgb[k]));
      sum += delta;
      max = Math.max(max, delta);
      rgba[4 * i + c] = Math.min(255, delta * 8);
    }
    rgba[4 * i + 3] = 255;
    peak = Math.max(max, peak);
    if (max > tolerance) {
      changed++;
      const x = i % width,
        y = Math.floor(i / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return {
    rgba,
    peak,
    meanAbsolute: sum / (3 * pixels),
    changed,
    changedFraction: changed / pixels,
    bounds: changed ? { left, top, right, bottom } : null,
  };
}

// The central pair straddles the exact scripted pose. Equal steps on either
// side provide a reference for ordinary parallax. Return visits expose history.
export async function runBoundary(
  options: CliOptions,
  script: string,
  out: string,
  probe: NonNullable<FrameViews["probe"]>,
) {
  if (!options.boundary) throw Error("Missing boundary options");
  const { axis, step, threshold } = options.boundary;
  const { time = 0, width, height } = options;
  await mkdir(out);
  const save = (file: string, data: Uint8Array | string) =>
    writeFile(join(out, file), data, { flag: "wx" });
  const frames = [],
    comparisons: (Omit<ReturnType<typeof difference>, "rgba"> & {
      kind: string;
      before: string;
      after: string;
      diff: string;
      pass: boolean;
    })[] = [];
  for (const facing of ["forward", "back"]) {
    const shots = new Map<string, Picture>();
    const schedule = [-1.5, -0.5, 0.5, 1.5, 0.5, -0.5];
    for (const [index, factor] of schedule.entries()) {
      const offset = step * factor;
      const { png, ...pose } = await probe(
        time,
        axis,
        offset,
        facing === "back",
      );
      const file = facing + "-" + index + ".png";
      await save(file, png);
      frames.push({ file, offset, ...pose });
      const image = picture(Buffer.from(png));
      if (image.width !== width || image.height !== height)
        throw Error("Unexpected boundary frame size");
      const compare = async (from: number, kind: string) => {
        const before = facing + "-" + from + ".png";
        const { rgba, ...metrics } = difference(
          shots.get(before) as Picture,
          image,
        );
        const diff = facing + "-diff-" + from + "-" + index + ".png";
        await save(diff, await encodeRgbaPng(rgba, width, height));
        comparisons.push({
          kind,
          before,
          after: file,
          diff,
          ...metrics,
          pass: kind === "control" || metrics.changedFraction <= threshold,
        });
      };
      if (index === 1 || index === 3) await compare(index - 1, "control");
      if (index === 2 || index === 5) await compare(index - 1, "crossing");
      if (index === 4 || index === 5) await compare(6 - index, "repeat");
      shots.set(file, image);
      if (index === 1 || index === 4)
        shots.delete(facing + "-" + (index - 1) + ".png");
    }
  }
  const report = {
    pass: comparisons.every((c) => c.pass),
    scene: options.file,
    scriptSha256: createHash("sha256").update(script).digest("hex"),
    time,
    width,
    height,
    axis,
    step,
    threshold,
    tolerance,
    frames,
    comparisons,
  };
  await save("boundary.json", JSON.stringify(report, null, 2) + "\n");
  return report;
}
