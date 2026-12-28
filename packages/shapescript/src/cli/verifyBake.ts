// Verify only the two static encodings produced here, before opening the
// destination. Neither reader needs a browser or resolves an external asset.
import * as T from "three";
import { strFromU8, unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { at } from "../shapescript/at";
import { picture } from "./materialImage";
import { loadGlb } from "../shapescript/glb";
import { disposeObject3D } from "../shapescript/dispose";

function check(value: unknown, part: string): asserts value {
  if (!value) throw Error("Baked texture verification failed: " + part);
}
function pixels(bytes: Uint8Array | undefined, map: T.DataTexture) {
  check(bytes, "missing PNG");
  const { data, width, height } = map.image;
  const png = picture(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length),
  );
  check(data && width === png.width && height === png.height, "PNG dimensions");
  for (let i = 0, j = 0; i < png.rgb.length; i += 3, j += 4)
    check(
      png.rgb[i] === data[j] &&
        png.rgb[i + 1] === data[j + 1] &&
        png.rgb[i + 2] === data[j + 2],
      "PNG pixels",
    );
}

type Baked = { geometry: T.BufferGeometry; map: T.DataTexture };
function checkUv(geometry: T.BufferGeometry, i: number, x: number, y: number) {
  const uv = geometry.getAttribute("uv");
  // USDZExporter writes seven significant digits.
  check(
    i < uv.count &&
      Math.abs(uv.getX(i) - x) < 1e-6 &&
      Math.abs(uv.getY(i) - y) < 1e-6,
    "UV coordinates",
  );
}

async function glb(bytes: Uint8Array, expected: (Baked | null)[]) {
  const model = await loadGlb(bytes, false);
  try {
    // loadGlb checks the scene and accessor ranges and omits image decoding.
    // Match its material names to the texture references in the original JSON.
    const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
    const end = 20 + data.readUInt32LE(12);
    const doc = JSON.parse(data.toString("utf8", 20, end));
    const materials = new Map<string, number>();
    for (const m of doc.materials) {
      const texture = m.pbrMetallicRoughness?.baseColorTexture;
      if (!texture) continue;
      check(
        !materials.has(m.name) && !texture.texCoord,
        "GLB material binding",
      );
      materials.set(m.name, texture.index);
    }
    let index = 0;
    model.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      const mesh = expected[index++];
      const id = materials.get(o.material.name);
      if (!mesh) {
        check(id === undefined, "unexpected GLB texture");
        return;
      }
      check(id !== undefined, "GLB texture binding");
      const image = doc.images?.[doc.textures?.[id]?.source];
      check(image?.mimeType === "image/png", "GLB image binding");
      const view = doc.bufferViews[image.bufferView];
      const offset = end + 8 + (view.byteOffset ?? 0);
      pixels(data.subarray(offset, offset + view.byteLength), mesh.map);
      const uv = o.geometry.getAttribute("uv");
      check(
        uv?.itemSize === 2 &&
          uv.count === mesh.geometry.getAttribute("uv").count,
        "GLB UV count",
      );
      for (let i = 0; i < uv.count; i++)
        checkUv(mesh.geometry, i, uv.getX(i), uv.getY(i));
    });
    check(index === expected.length, "GLB mesh count");
  } finally {
    disposeObject3D(model);
  }
}

function usdz(bytes: Uint8Array, expected: (Baked | null)[]) {
  const files = unzipSync(bytes);
  check(files["model.usda"], "USDZ model");
  const model = strFromU8(files["model.usda"]);
  const bindings = new Map<string, string>();
  for (const match of model.matchAll(
    /prepend references = @\.\/([^@]+)@<\/Geometry>[^{}]*\{[^{}]*?rel material:binding = <\/Materials\/(Material_\d+)>/g,
  ))
    bindings.set(at(match, 2), at(match, 1));
  const shaders = new Map<string, { name: string; block: string }>();
  for (const block of model.split('def Material "').slice(1)) {
    const file = /inputs:file = @([^@]+)@/.exec(block)?.[1];
    if (file)
      shaders.set(file, { name: block.slice(0, block.indexOf('"')), block });
  }
  for (const mesh of expected) {
    if (!mesh) continue;
    const file = "textures/Texture_" + mesh.map.id + ".png";
    const geometry = "geometries/Geometry_" + mesh.geometry.id + ".usda";
    const found = shaders.get(file);
    check(found, "USDZ texture binding");
    const { name, block } = found;
    const path = "/Materials/" + name;
    check(
      bindings.get(name) === geometry &&
        block.includes(
          "outputs:surface.connect = <" +
            path +
            "/PreviewSurface.outputs:surface>",
        ) &&
        block.includes('info:id = "UsdUVTexture"') &&
        block.includes('info:id = "UsdPrimvarReader_float2"') &&
        block.includes(
          "inputs:diffuseColor.connect = <" + path + "/Diffuse.outputs:rgb>",
        ) &&
        block.includes(
          "inputs:st.connect = <" + path + "/UV.outputs:result>",
        ) &&
        block.includes('inputs:varname = "st"') &&
        block.includes('inputs:sourceColorSpace = "sRGB"'),
      "USDZ material binding",
    );
    pixels(files[file], mesh.map);
    const layer = files[geometry];
    check(layer, "USDZ geometry");
    const coords = /primvars:st = \[([^\]]*)\]/.exec(strFromU8(layer))?.[1];
    check(coords, "USDZ UVs");
    let count = 0;
    for (const pair of coords.matchAll(/\(([^,]+), ([^)]+)\)/g))
      checkUv(mesh.geometry, count++, Number(pair[1]), 1 - Number(pair[2]));
    check(count === mesh.geometry.getAttribute("uv").count, "USDZ UV count");
  }
}

export async function verifyBake(
  root: T.Object3D,
  bytes: Uint8Array,
  usd: boolean,
) {
  const expected: (Baked | null)[] = [];
  root.traverseVisible((o) => {
    if (!(o instanceof T.Mesh)) return;
    const map = o.material.map;
    expected.push(map ? { map, geometry: o.geometry } : null);
  });
  if (usd) usdz(bytes, expected);
  else await glb(bytes, expected);
  return expected.filter(Boolean).length;
}
