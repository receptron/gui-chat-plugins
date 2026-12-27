// Run with node examples/forest/materials.mjs from the package directory.
// Only the generated .shape definitions travel with a published part.
import { writeFileSync } from "node:fs";
import { cedar } from "./cedar.mjs";
import { bamboo } from "./bamboo.mjs";

function save(name, side, params, prototype) {
  const scene = `// 1 unit = 1 m. params X Y Z W
// X candidates per m², Y minimum gap in m, Z scale variation ± fraction, W seed
export define ${name} material {
 color .1 .2 .05
 params ${params}
 scatter {
  density params.x
  minSpacing params.y
  seed params.w
  size 1 - params.z 1 + params.z
  turn 1
${prototype.trim()}
 }
}

background .58 .69 .66
camera {
 position 0 1.65 ${side / 2 + 1.2}
 target 0 ${side > 20 ? 6.2 : 4.6} 0
 fov .32
}
light { color .8 .88 1 .34 }
light {
 position -16 24 12
 target 0 4 0
 spread .25
 color 1 .883 .65 .78
 shadow { size 2048 }
}
postprocess {
 fog ${side > 20 ? ".002" : ".004"}
 fogColor .62 .72 .65
}
cube {
 position 0 -.01 0
 size ${side} .02 ${side}
 material ${name}
}
`;
  if (Buffer.byteLength(scene) >= 190000)
    throw Error("Source too large for example");
  writeFileSync(name + ".shape", scene);
  console.log(name, Buffer.byteLength(scene), "bytes");
}

save("CedarForest", 30, ".08 2 .2 42", cedar(42, true, 8));
save("BambooGrove", 15, ".4 .85 .2 42", bamboo(42, true));
