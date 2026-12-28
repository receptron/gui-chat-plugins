// Three's USDZ exporter needs a browser canvas to write a texture. Let it
// write the static geometry and plain materials, then connect each baked
// colour map to its own PreviewSurface in the model layer.
import * as T from "three";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";
import {
  strFromU8,
  strToU8,
  unzipSync,
} from "three/examples/jsm/libs/fflate.module.js";
import { encodeRgbaPng } from "../export/png";
import { packed } from "../export/usdzSkin";
import { defined } from "../shapescript/at";

function connect(model: string, maps: Map<string, string>) {
  const result = model.replace(
    /def Material "(Material_\d+)"\s*\{[^{}]*def Shader "PreviewSurface"\s*\{[^{}]*\}/g,
    (block, name: string) => {
      const file = maps.get(name);
      if (!file) return block;
      const path = `/Materials/${name}`;
      const surface = block.replace(
        /color3f inputs:diffuseColor = \([^)]*\)/,
        `color3f inputs:diffuseColor.connect = <${path}/Diffuse.outputs:rgb>`,
      );
      if (surface === block) throw Error(`Missing diffuse colour in ${name}`);
      maps.delete(name);
      return `${surface}
    def Shader "UV"
    {
      uniform token info:id = "UsdPrimvarReader_float2"
      string inputs:varname = "st"
      float2 outputs:result
    }
    def Shader "Diffuse"
    {
      uniform token info:id = "UsdUVTexture"
      asset inputs:file = @${file}@
      token inputs:sourceColorSpace = "sRGB"
      token inputs:wrapS = "clamp"
      token inputs:wrapT = "clamp"
      float2 inputs:st.connect = <${path}/UV.outputs:result>
      float3 outputs:rgb
    }`;
    },
  );
  if (maps.size) throw Error("USDZ export lost a baked material");
  return result;
}

export async function texturedUsdz(
  root: T.Object3D,
): Promise<Uint8Array<ArrayBuffer>> {
  const copy = root.clone();
  const plain = new Map<T.MeshStandardMaterial, T.MeshStandardMaterial>();
  const images = new Map<T.DataTexture, string>();
  const maps = new Map<string, string>();
  try {
    copy.updateMatrixWorld(true);
    copy.traverseVisible((mesh) => {
      if (!(mesh instanceof T.Mesh)) return;
      const material = mesh.material;
      if (!(material instanceof T.MeshStandardMaterial))
        throw Error("Expected a standard material in USDZ bake");
      const map = material.map;
      if (!map) return;
      if (
        !(map instanceof T.DataTexture) ||
        map.flipY ||
        map.colorSpace !== T.SRGBColorSpace ||
        !mesh.geometry.hasAttribute("uv")
      )
        throw Error("Expected a baked sRGB map and UVs");
      let replacement = plain.get(material);
      if (!replacement) {
        replacement = material.clone();
        replacement.map = null;
        plain.set(material, replacement);
        const file = `textures/Texture_${map.id}.png`;
        images.set(map, file);
        maps.set(`Material_${replacement.id}`, file);
      }
      mesh.material = replacement;
    });
    const files = unzipSync(
      await new USDZExporter().parseAsync(copy, {
        quickLookCompatible: true,
      }),
    );
    const model = strFromU8(defined(files["model.usda"], "USDZ model"));
    files["model.usda"] = strToU8(connect(model, maps));
    for (const [map, file] of images) {
      const { data, width, height } = map.image;
      if (!(data instanceof Uint8Array) || data.length !== width * height * 4)
        throw Error("Expected RGBA bytes in USDZ bake");
      // Three writes primvars:st as (u, 1-v), so row zero stays at the top.
      files[file] = await encodeRgbaPng(data, width, height);
    }
    return packed(files);
  } finally {
    for (const material of plain.values()) material.dispose();
  }
}
