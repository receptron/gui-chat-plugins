// Assets arrive from the same validated local files and linked parts as WebGL.
// The sidecar has its own Three and Survey constructors.
import { readTexturePicture } from "../../src/export/compare";
import { DataTexture } from "three";
import { loadGlb } from "../../src/shapescript/glb";
import { Survey } from "../../src/shapescript/survey";
import {
  MAX_TEXTURE_SIZE,
  MAX_TEXTURE_BYTES,
  textureProjectionOf,
} from "../../src/shapescript/textures";
import {
  modelScale,
  positionLocal,
  normalLocal,
  vec2,
  texture,
  step,
} from "three/tsl";

export async function conversionOptions({
  glb,
  terrain,
  fonts,
  texture: input,
}) {
  const options = {};
  if (terrain)
    options.models = new Map([
      ["terrain.zip", new Survey(terrain.heights, terrain.mask, terrain.grid)],
    ]);
  if (glb) {
    const model = await loadGlb(glb.bytes, true, async (bytes, mime) => {
      if (mime !== "image/png")
        throw Error("Native WebGPU needs embedded PNG textures in --model");
      const { width, height, data } = await readTexturePicture(
        bytes,
        glb.name,
        { maxSide: 4096, maxPixels: 16777216, maxBytes: 12000000 },
      );
      const map = new DataTexture(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        width,
        height,
      );
      map.generateMipmaps = true;

      return map;
    });
    options.models ??= new Map();
    options.models.set(glb.name, model);
  }
  if (fonts) options.fonts = fonts;
  if (input) {
    const pictures =
      typeof input === "string" ? { "texture.png": input } : input;
    const textures = Object.create(null);
    let remaining = MAX_TEXTURE_BYTES / 4;
    for (const [name, url] of Object.entries(pictures)) {
      const head = "data:image/png;base64,";
      if (!url.startsWith(head)) throw Error(name + " is not PNG data");
      const image = await readTexturePicture(
        Buffer.from(url.slice(head.length), "base64"),
        name,
        {
          maxSide: MAX_TEXTURE_SIZE,
          maxPixels: Math.min(remaining, 3000000),
          maxBytes: 13000000,
        },
      );
      remaining -= image.width * image.height;
      textures[name] = image;
    }
    options.textures = textures;
  }
  return options;
}

// Mirror the WebGL projection in textures.ts. Native UV maps need no patch.
export function projectTexture(material) {
  if (textureProjectionOf(material) !== "triplanar") return false;
  if (material.colorNode) return true;
  const scale = modelScale.max(1e-6);
  const p = positionLocal.mul(scale);
  const n = normalLocal.div(scale).normalize();
  const face = step(0, n).mul(2).sub(1);
  const w = n.abs().pow(4);
  const sample = (u, v) => texture(material.map, vec2(u, v).add(0.5));
  material.colorNode = sample(p.z.negate().mul(face.x), p.y)
    .mul(w.x)
    .add(sample(p.x, p.z.negate().mul(face.y)).mul(w.y))
    .add(sample(p.x.mul(face.z), p.y).mul(w.z))
    .div(w.x.add(w.y).add(w.z));
  return true;
}

// Stage output is opaque sRGB on paper. Average each 2x2 tile in place.
export function halfSize(pixels, width, height) {
  let out = 0;
  const row = width * 4;
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2)
      for (let c = 0; c < 4; c++) {
        const i = y * row + x * 4 + c;
        pixels[out++] =
          (pixels[i] +
            pixels[i + 4] +
            pixels[i + row] +
            pixels[i + row + 4] +
            2) >>
          2;
      }
  return pixels.subarray(0, out);
}
