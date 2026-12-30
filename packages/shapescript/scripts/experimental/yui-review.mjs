// node scripts/experimental/yui-review.mjs /path/to/Yui.html [samples] [eyes|expressions|matrix|profile]
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer";

const url = pathToFileURL(process.argv[2]);
const samples = Number(process.argv[3] ?? 24);
if (!Number.isInteger(samples) || samples < 1 || samples > 96)
  throw new RangeError("Expected 1–96 samples");
const eyes = process.argv[4] === "eyes";
const expressions = process.argv[4] === "expressions";
const profile = process.argv[4] === "profile";
const matrix = profile || process.argv[4] === "matrix";
// Account for the neutral rig's 0.05-radian yaw when framing true side views.
const yawOffset = (0.05 * 180) / Math.PI;
const angles = profile
  ? [32, 60, 90 + yawOffset, -90 + yawOffset]
  : [0, 42, -42, -76];
const prefix = matrix
  ? profile
    ? "profile"
    : "matrix"
  : expressions
    ? "expression"
    : eyes
      ? "optics"
      : "pose";
const poses = matrix
  ? [
      ["自然", "neutral"],
      ["笑顔", "joy"],
      ["ウインク", "wink"],
      ["驚き", "curious"],
    ].flatMap(([label, key]) =>
      angles.map((yaw) => [
        label + " " + Math.round(yaw) + "°",
        yaw + "&locked&study=" + key,
      ]),
    )
  : expressions
    ? [
        ["自然", "0"],
        ["柔らかな笑み", "0&study=warm"],
        ["驚き", "0&study=curious"],
        ["微笑み", "0&study=sly"],
        ["笑顔", "0&study=joy"],
        ["ウインク", "0&study=wink"],
      ]
    : eyes
      ? [
          ["従来版", "0&classic"],
          ["生成素材を使用", "0"],
          ["左を見る", "0&gaze=-1"],
          ["右を見る", "0&gaze=1"],
          ["上を見る", "0&elevation=1"],
          ["下を見る", "0&elevation=-1"],
          ["斜めから", "32"],
          ["逆側から", "-32"],
          ["閉眼", "0&closed"],
          ["笑顔", "24&smiling"],
        ]
      : [
          ["顎を上げる", "32&pitch=-25"],
          ["上から", "0&pitch=25"],
          ["閉眼", "0&closed"],
          ["笑顔", "32&smiling"],
          ["顎の下面", "0&pitch=-25&clay"],
          ["頬と眼窩", "32&pitch=25&clay"],
          ["逆側から", "-42"],
          ["後頭部", "135"],
        ];
const browser = await puppeteer.launch({ args: ["--enable-unsafe-webgpu"] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  for (const [i, [label, query]] of poses.entries()) {
    await page.goto(
      url.href +
        "?" +
        (eyes ? "eyes&still=" : "still=") +
        query +
        "&samples=" +
        samples,
    );
    await page.waitForFunction("document.body.dataset.ready");
    if (errors.length) throw new Error(errors.join("\n"));
    const png = await page.evaluate(() =>
      document.querySelector("canvas").toDataURL(),
    );
    writeFileSync(
      new URL(prefix + i + ".png", url),
      Buffer.from(png.split(",")[1], "base64"),
    );
    console.log(label);
  }
  const cards = poses
    .map(
      ([label], i) =>
        `<figure><a href="${prefix}${i}.png"><img alt="${label}" src="${prefix}${i}.png"></a>${label}</figure>`,
    )
    .join("");
  writeFileSync(
    new URL(
      matrix
        ? profile
          ? "Profiles.html"
          : "Matrix.html"
        : expressions
          ? "Expressions.html"
          : eyes
            ? "Optics.html"
            : "Angles.html",
      url,
    ),
    `<!doctype html><html lang=ja><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Yui ｜ 立体の確認</title>
<style>body{margin:2vw auto;padding:0 3vw;max-width:1420px;background:#292320;color:#f7ebda;font:15px system-ui}h1{font:italic 30px Georgia}main{display:grid;grid-template-columns:repeat(${expressions ? 3 : eyes ? 2 : 4},1fr);gap:1vw}img{display:block;width:100%;border-radius:6px;margin-bottom:.4em}a{color:#f7dcac}figure{margin:0}@media(max-width:750px){main{grid-template-columns:1fr 1fr}}</style>
<h1>Yui / ${profile ? "Profile" : matrix ? "Angle × expression" : expressions ? "Expression" : eyes ? "Eye" : "Form"} study</h1><p><a href="${url.pathname.split("/").pop()}${matrix ? "?locked" : eyes ? "?eyes" : ""}">3Dで見る</a>  画像を選ぶと原寸で開きます。</p><main>${cards}</main></html>`,
  );
} finally {
  await browser.close();
}
