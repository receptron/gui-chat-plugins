// Run from packages/shapescript with node scripts/verify-volumes.mjs.
// Exercise the actual HDR pipeline, including the depth resolve with MSAA.
import assert from "node:assert/strict";
import { build } from "esbuild";
import puppeteer from "puppeteer";

const result = await build({
  write: false,
  bundle: true,
  external: ["node:*"],
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import * as T from "three";
import {parseShapeScript} from "./src/shapescript/parser";
import {astToThreeJS,sceneInfoOf} from "./src/shapescript/toThreeJS";
import {createPostprocess} from "./src/display/postprocess";

const r=new T.WebGLRenderer({preserveDrawingBuffer:true});
r.setSize(129,81);
// Exercise the compact path even on GPUs with more than 16 units.
r.capabilities.maxTextures=16;
const scene=new T.Scene();
scene.background=new T.Color(1,1,1);
const plane=new T.Mesh(new T.PlaneGeometry(30,30),new T.MeshBasicMaterial());
scene.add(plane);
const camera=new T.PerspectiveCamera(50,129/81,.01,50);
const gl=r.getContext();
window.probe=(source)=>{
 const model=astToThreeJS(parseShapeScript(source));
 const info=sceneInfoOf(model);
 const fx=createPostprocess(r,info.postprocess,info.volumes);
 const draw=(z,eye,t,previous)=>{
  plane.position.z=z;camera.position.z=eye;camera.updateMatrixWorld();
  fx.render(scene,camera,t,undefined,previous);
  const bytes=new Uint8Array(4);
  gl.readPixels(64,40,1,1,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
  if(gl.getError()!==0) throw Error("WebGL error");
  return bytes[0];
 };
 try{
 const front=draw(3,5,0),middle=draw(0,5,0),back=draw(-4,5,0),inside=draw(-4,0,0);
 draw(-4,1,.03,0);
 const moved=draw(-4,5,1);
 return {front,middle,back,inside,moved,seek:draw(-4,5,0)};
 }finally{fx.dispose();}
}
`,
  },
});
const browser = await puppeteer.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.addScriptTag({ content: result.outputFiles[0].text });
  const probe = async (s) => {
    const pixels = await page.evaluate(
      (source) => window.probe(source),
      s + "\npostprocess { samples 4\n tone linear\n exposure 1\n bloom 0 }",
    );
    assert.deepEqual(errors, []);
    assert.equal(
      pixels.back,
      pixels.seek,
      "a repeated seek must ignore history",
    );
    return pixels;
  };
  const slab = `volume {
 position 0 0 0
 size 10 10 4
 quality high
 density .7
 scattering 0
 glsl "float densityAt(vec3 p, vec4 params, float time) { return 1.0 + time; }"
}`;
  const { front, middle, back, inside, moved } = await probe(slab);
  console.log({ front, middle, back, inside, moved });
  assert.equal(front, 255);
  assert.ok(front > middle && middle > back && back > moved);
  assert.ok(Math.abs(middle - inside) < 5);
  assert.ok((await probe(slab + "\n" + slab)).back < back);
  // More than a full batch overlaps the same pixel. Dropping any batch
  // would let significantly more of the background through.
  for (const count of [7, 13, 100]) {
    const thin = slab.replace("density .7", "density " + 0.7 / count);
    const many = await probe((thin + "\n").repeat(count));
    console.log({ count, many });
    assert.ok(Math.abs(many.back - back) <= 4);
    assert.equal(many.front, front);
  }
  const custom = `volume {
 type cumulus
 position 0 0 0
 size 6 5 4
 wind 0 0 0
 density .36
 quality low
 seed 21
 scattering .27
 glsl "float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed) {
 vec3 q = uvw + curlNoise(p / size) * .1 + seed;
 return .3 + time + .2 * (noise3D(q) + fbm(q) + worley3D(q) + ridgeNoise(q) + turbulence(q));
 }"
}`;
  const lit = await probe(custom);
  console.log({ lit });
  assert.ok(lit.back > lit.moved);
  assert.ok(
    lit.back >
      (await probe(custom.replace("scattering .27", "scattering 0"))).back,
  );
  // Twelve coincident clouds must integrate color independently of insertion order.
  const cloud = `volume { type cumulus
 position 0 0 0
 size 6 5 4
 quality low
 density .03
 scattering .24
 color RED 0 0
 }\n`;
  const red = cloud.replace("RED", "1").repeat(6);
  const dark = cloud.replace("RED", "0").repeat(6);
  const forward = await probe(red + dark);
  const reverse = await probe(dark + red);
  assert.ok(Math.abs(forward.back - reverse.back) <= 1);
  assert.ok(forward.back > (await probe(dark + dark)).back);
  const far = slab.replace("position 0", "position 1000");
  assert.equal((await probe((far + "\n").repeat(100) + slab)).back, back);
  for (const type of [
    "fog",
    "smoke",
    "steam",
    "cumulus",
    "cumulonimbus",
    "cirrus",
    "lenticular",
    "mammatus",
    "stratocumulus",
    "supercell",
    "sea",
  ]) {
    const s = `volume { type ${type}
 position 0 0 0
 size 6 5 4
 quality low
 scattering 0
 }`;
    const check = await probe(s);
    console.log(type, check);
    if (type === "smoke" || type === "steam") assert.ok(check.back < 245);
  }
  await probe("volume { type smoke }\nvolume { type steam }\n" + slab);
} finally {
  await browser.close();
}
