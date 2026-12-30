// Offline calibration tool for the 1196 x 1315 Yui normal study.
// node scripts/experimental/yui-sample.mjs /path/to/Normals.png
import { readFileSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer";
const png = readFileSync(process.argv[2]).toString("base64");
const browser = await puppeteer.launch();
try {
  const page = await browser.newPage();
  const samples = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    if (img.width !== 1196 || img.height !== 1315)
      throw new Error("Expected the calibrated 1196 x 1315 Yui normal study");
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, img.width, img.height);
    // Eye line (600,505). Locally correct for eye spacing and mouth width,
    // nose tip and jaw height before averaging paired 5x5 neighborhoods.
    const out = [];
    for (let y = 36; y >= -93; y--)
      for (let x = 0; x <= 59; x++) {
        const w = Math.exp(-((y / 22) ** 2)),
          m = Math.exp(-(((y + 60) / 14) ** 2));
        const dx =
          4.55 * x +
          w * (0.62 * x - 10 * Math.sin(Math.PI * Math.min(1, x / 29))) +
          0.2 * m * x;
        const cy =
          505 -
          4.35 * y +
          4 * Math.exp(-(((y + 40) / 8) ** 2)) -
          18 * Math.exp(-(((y + 90) / 15) ** 2));
        let v = [0, 0, 0];
        for (let sign of [-1, 1])
          for (let j = -2; j <= 2; j++)
            for (let i = -2; i <= 2; i++) {
              const k =
                4 *
                (Math.round(cy + j) * img.width +
                  Math.round(600 + dx * sign + i));
              for (let c = 0; c < 3; c++)
                v[c] += ((data[k + c] - 127.5) * (c === 0 ? sign : 1)) / 50;
            }
        for (let i of [0, 1])
          out.push(
            Math.max(
              0,
              Math.min(255, 128 + Math.round((64 * v[i]) / Math.max(48, v[2]))),
            ),
          );
      }

    return out;
  }, "data:image/png;base64," + png);
  writeFileSync(
    new URL("./yui-slopes.mjs", import.meta.url),
    '// Symmetric slope samples from the registered Yui normal study, nose to temple.\nexport const slopes = "' +
      Buffer.from(samples).toString("base64") +
      '";\n',
  );
} finally {
  await browser.close();
}
