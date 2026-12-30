// Compare the same registered front on the original Yui sheet and studio renders.
// node scripts/experimental/yui-match.mjs Yui.png Yui-front.png [before-front.png]
import { readFileSync } from "node:fs";
import puppeteer from "puppeteer";

const files = process.argv.slice(2);
if (files.length < 2)
  throw new Error("Expected the Yui sheet and at least one front PNG");
const images = files.map(
  (path) => "data:image/png;base64," + readFileSync(path).toString("base64"),
);
const browser = await puppeteer.launch();
try {
  const page = await browser.newPage();
  const [reference, ...renders] = await page.evaluate(async (sources) => {
    const canvas = document.createElement("canvas");
    canvas.width = 290;
    canvas.height = 319;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    const pixels = [];
    for (const [i, url] of sources.entries()) {
      const img = new Image();
      img.src = url;
      await img.decode();

      if (i === 0) ctx.drawImage(img, -940, 0);
      else ctx.drawImage(img, 0, 0, 290, 319);
      pixels.push(Array.from(ctx.getImageData(0, 0, 290, 319).data));
    }
    return pixels;
  }, images);
  // Fixed patches on the reference crop, x relative to the center.
  // Measure each axis separately. Repeated colors may have no unique fit.
  const groups = [
    [
      "L1",
      [-45, -42, -39, -36, -33, -30, -27, -24, -21, -18, -15],
      [127, 124, 121, 119, 119, 119, 120, 121, 123, 127, 131],
    ],
    [
      "L2",
      [-44, -41, -38, -35, -32, -29, -26, -23, -20, -17],
      [130, 132, 133, 134, 134, 133, 133, 132, 132, 132],
    ],
    [
      "R1",
      [19, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48],
      [129, 124, 120, 118, 117, 117, 117, 118, 119, 121, 124],
    ],
    [
      "R2",
      [20, 23, 26, 29, 32, 35, 38, 41, 44, 46],
      [130, 130, 131, 131, 131, 131, 131, 130, 128, 126],
    ],
    [
      "top",
      [-13, -10, -7, -4, -1, 2, 5, 8, 11, 14, 17, 20, 23],
      [185, 184, 183, 182, 182, 182, 182, 181, 181, 182, 182, 183, 183],
    ],
    [
      "seam",
      [-16, -13, -10, -7, -4, -1, 2, 5, 8, 11, 14, 17, 20, 23, 26],
      [
        187, 188, 188, 188, 188, 188, 188, 188, 187, 187, 186, 186, 186, 185,
        184,
      ],
    ],
    [
      "low",
      [-13, -10, -7, -4, -1, 2, 5, 8, 11, 14, 17, 20, 23],
      [190, 192, 194, 195, 196, 196, 196, 196, 195, 194, 192, 190, 188],
    ],
  ];
  function value(data, x, y, lip) {
    const i = 4 * (290 * y + x + 145);
    return lip
      ? 3 * (data[i] - data[i + 1])
      : 0.8 * data[i + 1] + 0.2 * data[i];
  }
  for (const [index, render] of renders.entries()) {
    const offsets = [],
      columns = [];
    for (const [name, xs, ys] of groups) {
      const lip = name === "low" || name === "top";
      const match = (horizontal) =>
        xs.map((x, i) => {
          let best = Infinity,
            offset = null;
          for (let shift = -4; shift <= 4; shift++) {
            let score = 0;
            for (let y = ys[i] - 2; y <= ys[i] + 2; y++)
              for (let col = x - 1; col <= x + 1; col++) {
                const d =
                  value(reference, col, y, lip) -
                  value(
                    render,
                    col + (horizontal ? shift : 0),
                    y + (horizontal ? 0 : shift),
                    lip,
                  );
                score += Math.min(Math.abs(d), 65) ** 2;
              }
            if (score < best) {
              best = score;
              offset = shift;
            } else if (score === best) offset = null;
          }
          return offset;
        });
      const rows = match(false);
      const horizontal = match(true);
      columns.push(...horizontal);
      console.log(name, rows.map((v) => v ?? "?").join(" "));
      console.log(name + " x", horizontal.map((v) => v ?? "?").join(" "));
      offsets.push(...rows);
    }
    function rgbDifference(x0, x1, y0, y1, signed = false) {
      let error = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++)
          for (let ch = 0; ch < 3; ch++) {
            const i = 4 * (y * 290 + x) + ch;
            const delta = render[i] - reference[i];
            error += signed ? delta : Math.abs(delta);
          }
      return error / ((x1 - x0) * (y1 - y0) * 3);
    }
    // Mean signed RGB differences in registered image patches. Positive is
    // brighter than the reference. A whole-eye mean can hide opposite errors.
    function eyeBias(x) {
      return {
        aboveLid: rgbDifference(x, x + 35, 112, 119, true),
        upperLid: rgbDifference(x, x + 35, 119, 124, true),
        center: rgbDifference(x + 10, x + 25, 124, 133, true),
        belowLid: rgbDifference(x, x + 35, 133, 139, true),
      };
    }
    console.log(files[index + 1], {
      sameRow: offsets.filter((v) => v === 0).length,
      sameColumn: columns.filter((v) => v === 0).length,
      ambiguousRows: offsets.filter((v) => v === null).length,
      ambiguousColumns: columns.filter((v) => v === null).length,
      total: offsets.length,
      maeRGB: rgbDifference(96, 199, 94, 201),
      // Left/right refer to the image, not anatomical sides.
      leftEye: rgbDifference(98, 133, 112, 139),
      rightEye: rgbDifference(161, 196, 112, 139),
      lips: rgbDifference(119, 175, 178, 202),
      leftEyeBias: eyeBias(98),
      rightEyeBias: eyeBias(161),
    });
  }
} finally {
  await browser.close();
}
