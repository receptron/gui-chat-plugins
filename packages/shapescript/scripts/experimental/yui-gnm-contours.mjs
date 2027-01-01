import { readFileSync as read, writeFileSync } from "node:fs";

// Render both poses with the same 735 x 828 crop and yaw +45.
// The traced curves use the 1254 x 1254 right-laugh concept sheet.
const [reference, before, after, file] = process.argv.slice(2);
if (!file)
  throw new Error(
    "Usage: node yui-gnm-contours.mjs reference.png previous.png revised.png output.html",
  );
const uri = (n) => "data:image/png;base64," + read(n).toString("base64");
const paths = {
  "頬・顎":
    "M374 432 C368 469 339 511 354 568 C370 629 423 693 434 767 Q443 835 529 811 C600 801 728 730 782 667 L810 610",
  鼻: "M425 439 C408 478 374 492 374 516 Q375 540 401 551 M411 538 Q420 528 448 541",
  まぶた: "M368 428 Q392 405 422 435 M497 419 Q530 371 610 409",
  眉: "M474 333 Q530 288 638 357",
  上唇: "M396 599 C402 577 435 588 461 579 Q502 573 559 595 M405 607 Q510 586 563 598",
  上の歯: "M416 606 L417 626 Q430 633 468 624 Q520 616 561 614",
  下唇: "M407 607 C430 661 424 697 464 695 Q545 685 563 611 M428 674 Q432 725 468 719 Q523 711 557 644",
  舌: "M446 691 Q473 641 555 630",
  耳: "M786 460 C840 386 895 399 922 463 C954 533 856 597 833 613 Q794 626 787 599 M823 586 a1 1 0 0 0 1 1",
  髪留め: "M735 307 L855 277",
};

const ref =
  '<image x="-265" y="-75" width="1168.728" height="1168.728" href="' +
  uri(reference) +
  '"/>';
const layer = (n, id) =>
  '<image id="' + id + '" width="735" height="828" href="' + uri(n) + '"/>';
const frame = (name, content) =>
  `<section><h2>${name}</h2><svg viewBox="0 0 735 828">${content}<g class="lines" transform="translate(-265,-75)scale(.932)" fill="none" stroke="#00ffdf" stroke-width="1.7" opacity=".9">${Object.entries(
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
