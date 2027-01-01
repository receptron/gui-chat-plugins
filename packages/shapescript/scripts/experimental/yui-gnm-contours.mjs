import { readFileSync as read, writeFileSync } from "node:fs";

// Render both poses with the same 735 x 828 crop and yaw +45.
// The traced curves use the aligned 735 x 828 crop of the right-laugh study.
const [reference, before, after, file] = process.argv.slice(2);
if (!file)
  throw new Error(
    "Usage: node yui-gnm-contours.mjs reference.png previous.png revised.png output.html",
  );
const uri = (n) => "data:image/png;base64," + read(n).toString("base64");
const paths = {
  "頬・顎":
    "M81 331 C85 365 61 377 61 427 C61 470 100 508 123 568 C143 616 127 684 185 686 C245 687 362 627 431 569 Q465 535 478 490",
  鼻: "M132 330 C113 371 80 382 84 411 Q87 431 111 441 M118 428 Q125 417 151 429",
  まぶた: "M81 324 Q99 303 129 330 M197 318 C214 275 263 290 306 305",
  眉: "M178 232 Q232 196 331 252",
  上唇: "M104 483 C110 459 139 469 160 464 Q215 465 257 482 M114 490 Q197 473 257 482",
  上の歯: "M121 490 L123 509 Q154 506 183 502 Q219 498 257 498",
  下唇: "M117 491 C140 538 133 572 162 572 Q236 567 259 507 Q263 493 257 482 M134 558 Q134 605 169 597 Q223 590 254 522",
  舌: "M152 567 Q165 522 255 513",
  耳: "M470 361 C520 363 527 272 585 321 C629 369 568 445 521 490 Q491 514 476 483 M493 475 a10 10 0 1 0 20 0 a10 10 0 1 0 -20 0",
  髪留め: "M421 205 L531 181",
  生え際: "M285 92 Q320 245 404 326 Q456 382 493 354 M96 270 Q139 277 203 135",
};

const ref =
  '<image x="-265" y="-75" width="1168.728" height="1168.728" href="' +
  uri(reference) +
  '"/>';
const layer = (n, id) =>
  '<image id="' + id + '" width="735" height="828" href="' + uri(n) + '"/>';
const frame = (name, content) =>
  `<section><h2>${name}</h2><svg viewBox="0 0 735 828">${content}<g class="lines" fill="none" stroke="#00ffdf" stroke-width="1.7" opacity=".9">${Object.entries(
    paths,
  )
    .map(([k, d], i) => '<path class="c' + i + '" d="' + d + '"/>')
    .join("")}</g></svg></section>`;

writeFileSync(
  file,
  `<!doctype html><html lang="ja"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yui  /  右45°</title>
<style>body{background:#211c1a;color:#feeada;max-width:1320px;margin:2vh auto;padding:0 2vw;font:15px system-ui}header,main,aside{display:flex;gap:16px;align-items:center;flex-wrap:wrap}section{flex:1;min-width:280px}svg{width:100%;border-radius:8px}h1{font:italic 32px Georgia;margin:8px auto 8px 0}h2{font:500 16px system-ui}label{cursor:pointer}input{accent-color:#ecad82;vertical-align:middle}aside{margin:12px 0;gap:10px;font-size:14px;color:#eac7b3}a{color:inherit}.off .lines,#old{display:none}p{color:#cbafa1;font-size:13px}</style>
<header><h1>Yui  /  45°</h1><label><input id="toggle" type=checkbox checked> 参考画の輪郭</label><label><input id="before" type=checkbox> 修正前に戻す</label><label>3D <input type=range id="mix" value=0> 参考画</label><a href="YuiIII.html#right45">3Dを開く ↗</a></header>
<aside>${Object.keys(paths)
    .map(
      (k, i) =>
        "<label><input type=checkbox checked onchange=\"document.querySelectorAll('.c" +
        i +
        "').forEach(p=>p.style.display=this.checked?'':'none')\">" +
        k +
        "</label>",
    )
    .join("")}</aside>
<main>${frame("参考画", ref)}${frame('<span id="titleText">3Dモデル</span>', layer(after, "now") + layer(before, "old") + '<g id="blend" opacity="0">' + ref + "</g>")}</main>
<p>水色は参考画から手で取った輪郭の近似線です。参考画には等倍比の拡縮と平行移動を適用し、修正前後で共通の位置に固定しています。3D画像は同一カメラで描画しました。</p>
<script>toggle.onchange=()=>document.body.classList.toggle('off',!toggle.checked);before.onchange=()=>{old.style.display=before.checked?'inline':'none';titleText.textContent=before.checked?'3Dモデル　修正前':'3Dモデル'};mix.oninput=()=>blend.setAttribute('opacity',mix.value/100)</script></html>`,
);
