// Write a single file with no imports so the demo also works from disk.
import { readFileSync, statSync } from "node:fs";
import { plumeOptions } from "./fluid.mjs";
import { gzipSync } from "node:zlib";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const [, , mode, file, settings] = process.argv;
if (mode && !(mode === "--plume" && !file) && !(mode === "--cache" && file))
  throw Error("Use --plume or --cache FILE.plm");
const { sphere } = plumeOptions(JSON.parse(settings ?? "{}"));
const html = read(mode ? "plume.html" : "index.html");
function cached(path) {
  if (statSync(path).size > 16 + 300 * 64 ** 3)
    throw Error("Oversized PLM1 file");
  const data = readFileSync(path);
  if (data.length < 16 || data.toString("latin1", 0, 4) !== "PLM1")
    throw Error("Invalid PLM1 header");
  const n = data.readUInt32LE(4),
    fps = data.readUInt32LE(8),
    count = data.readUInt32LE(12);
  if (
    ![32, 48, 64].includes(n) ||
    fps !== 30 ||
    count < 1 ||
    count > 300 ||
    data.length !== 16 + n ** 3 * count
  )
    throw Error("Invalid PLM1 dimensions, rate or length");
  const payload = gzipSync(data.subarray(16)).toString("base64");
  return `const hz=${fps},duration=${count}/hz;
 async function createPlume(device){
 const raw=Uint8Array.from(atob("${payload}"), c=>c.charCodeAt(0));
 const stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"));
 const frames=await new Response(stream).arrayBuffer();
 const size=${n ** 3};
 const state=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
 let current=-1;
 return {width:${n},state,packed:true,sphere:${JSON.stringify(sphere)},seek(step){
 if(current===step)return;
 device.queue.writeBuffer(state,0,frames,step*size,size);
 current=step;
 }};
 }`;
}
const combined = html.replace(
  /import\s*\{[^}]+\}\s*from\s*"\.\/fluid.mjs";/,
  () => (mode === "--cache" ? cached(file) : read("fluid.mjs")),
);
if (combined === html) throw Error("Missing module import");
process.stdout.write(combined);
