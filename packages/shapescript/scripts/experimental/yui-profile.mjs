// Compare the same registered profile on the original Yui sheet and studio renders.
// node scripts/experimental/yui-profile.mjs Yui.png Yui-side.png [before-side.png]
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer";

const files = process.argv.slice(2);
if (files.length < 2)
  throw new Error("Expected the Yui sheet and at least one profile PNG");
const images = files.map(
  (path) => "data:image/png;base64," + readFileSync(path).toString("base64"),
);
const browser = await puppeteer.launch();
try {
  const page = await browser.newPage();
  const rows = await page.evaluate(async (sources) => {
    const canvas = document.createElement("canvas");
    canvas.width = 290;
    canvas.height = 319;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    const contours = [];
    for (const [i, url] of sources.entries()) {
      const img = new Image();
      img.src = url;
      await img.decode();
      ctx.clearRect(0, 0, 290, 319);
      if (i === 0) {
        if (img.width < 1525 || img.height < 319)
          throw new Error("Expected original Yui reference sheet");
        ctx.drawImage(img, -1235, 0);
      } else ctx.drawImage(img, 0, 0, 290, 319);
      const pixels = ctx.getImageData(0, 0, 290, 319).data;
      // Separate warm skin from the neutral backdrop below the fringe.
      const edge = (y) => {
        for (let x = 20; x < 115; x++) {
          const k = 4 * (y * 290 + x);
          if (pixels[k] - pixels[k + 1] > 31) return x;
        }
        throw new Error("Missing profile on row " + y + " of input " + i);
      };
      contours.push(Array.from({ length: 26 }, (_, k) => edge(116 + k * 4)));
    }
    return contours;
  }, images);
  for (let i = 1; i < rows.length; i++) {
    const delta = rows[i].map((x, k) => Math.abs(x - rows[0][k]));
    console.log(
      JSON.stringify({
        file: files[i],
        meanPx: delta.reduce((a, b) => a + b, 0) / delta.length,
        maxPx: Math.max(...delta),
        delta,
      }),
    );
  }
} finally {
  await browser.close();
}
