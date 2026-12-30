// Estimate low-frequency reflectance corrections from a registered neutral
// render. Exclude eye and mouth interiors and reject dark or outlier samples.
// node yui-calibrate.mjs Yui.png uncalibrated.png > yui-tones.mjs
// To refine the current tones, render with them enabled, then run
// node yui-calibrate.mjs Yui.png calibrated.png 0.74 > candidate.mjs
// Inspect the result before replacing yui-tones.mjs.
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer";
const weight = Number(process.argv[4] ?? 0);
if (!Number.isFinite(weight) || weight < 0 || weight > 1)
  throw new Error("Expected a residual weight between 0 and 1");
const browser = await puppeteer.launch();
try {
  const gains = await (
    await browser.newPage()
  ).evaluate(
    async (urls) => {
      const [ref, current] = await Promise.all(
        urls.map(async (src, i) => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = 290;
          canvas.height = 319;
          const ctx = canvas.getContext("2d");
          ctx.imageSmoothingQuality = "high";
          if (i) ctx.drawImage(image, 0, 0, 290, 319);
          else ctx.drawImage(image, -940, 0);
          return ctx.getImageData(0, 0, 290, 319).data;
        }),
      );
      const rows = [];
      for (let y = 99; y <= 219; y += 4) {
        const row = [];
        for (let x = 93; x <= 205; x += 4) {
          const sums = [0, 0, 0];
          let total = 0;
          for (let j = y - 5; j <= y + 5; j++)
            for (let i = x - 5; i <= x + 5; i++) {
              const k = (j * 290 + i) * 4;
              if (
                Math.min(ref[k], current[k]) < 102 ||
                Math.abs(ref[k] - current[k]) > 58
              )
                continue;
              if (j >= 119 && j <= 133 && Math.abs(i - 148) > 12) continue;
              if (j >= 181 && j <= 197 && Math.abs(i - 149) < 22) continue;
              const weight = Math.exp(-((j - y) ** 2 + (i - x) ** 2) / 9);
              for (let c = 0; c < 3; c++)
                sums[c] +=
                  weight * Math.log((ref[k + c] + 18) / (current[k + c] + 18));
              total += weight;
            }
          for (const sum of sums)
            row.push(
              Math.round(
                128 +
                  Math.max(
                    -55,
                    Math.min(55, (235 * sum) / Math.max(12, total)),
                  ),
              ),
            );
        }
        rows.push(...row);
      }
      return rows;
    },
    process.argv
      .slice(2, 4)
      .map(
        (f) => "data:image/png;base64," + readFileSync(f).toString("base64"),
      ),
  );
  if (weight) {
    const { tones } = await import("./yui-tones.mjs");
    const previous = Buffer.from(tones, "base64");
    if (previous.length !== gains.length)
      throw new Error("Incompatible tone grid");
    // Saturate before encoding. Byte wrap produces isolated false colors.
    for (const [i, delta] of gains.entries())
      gains[i] = Math.max(
        28,
        Math.min(228, Math.round(previous[i] + weight * (delta - 128))),
      );
  }
  console.log(
    '// Log gains in the neutral head frame, sampled every four portrait units.\nexport const tones = "' +
      Buffer.from(gains).toString("base64") +
      '";',
  );
} finally {
  await browser.close();
}
