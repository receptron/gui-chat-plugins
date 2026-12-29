import assert from "node:assert/strict";
import { test } from "node:test";
import * as T from "three";
import { strFromU8, unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { texturedUsdz } from "../src/export/texturedUsdz";
import { picture } from "../src/cli/materialImage";
import { defined } from "../src/shapescript/at";

test("USDZ bake keeps the PNG top row at v=0 and shares a baked map alongside a plain material", async () => {
  const map = new T.DataTexture(
    new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]),
    1,
    2,
  );
  map.colorSpace = T.SRGBColorSpace;
  const geometry = new T.PlaneGeometry();
  const material = new T.MeshStandardMaterial({ map });
  const plain = new T.MeshStandardMaterial({ color: 0x00ff00 });
  const root = new T.Group().add(
    new T.Mesh(geometry, material),
    new T.Mesh(geometry, material),
    new T.Mesh(geometry, plain),
  );
  const bytes = await texturedUsdz(root);
  assert.equal(material.map, map);
  const files = unzipSync(bytes);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  for (const name of Object.keys(files)) {
    assert.equal(view.getUint32(offset, true), 0x04034b50);
    assert.equal(view.getUint16(offset + 8, true), 0);
    const header =
      30 +
      view.getUint16(offset + 26, true) +
      view.getUint16(offset + 28, true);
    offset += header;
    assert.equal(offset % 64, 0, name);
    offset += defined(files[name], name).length;
  }
  assert.equal(Object.keys(files)[0], "model.usda");
  const model = strFromU8(defined(files["model.usda"], "model"));
  assert.match(model, /inputs:diffuseColor = \(0, 1, 0\)/);
  assert.match(
    model,
    /inputs:diffuseColor.connect = <\/Materials\/Material_\d+\/Diffuse.outputs:rgb>/,
  );
  assert.match(model, /inputs:sourceColorSpace = "sRGB"/);
  assert.match(model, /inputs:varname = "st"/);
  const file = defined(/inputs:file = @([^@]+)@/.exec(model)?.[1], "PNG path");
  assert.deepEqual(
    Object.keys(files).filter((name) => name.endsWith(".png")),
    [file],
  );
  const png = picture(Buffer.from(defined(files[file], "texture")));
  assert.deepEqual([...png.rgb], [255, 0, 0, 0, 0, 255]);
  const layer = defined(
    Object.keys(files).find((name) => name.startsWith("geometries/")),
    "geometry",
  );
  // PlaneGeometry's first vertex has v=1 and its third has v=0.
  const uv = defined(
    /primvars:st = \[([^\]]+)\]/.exec(
      strFromU8(defined(files[layer], layer)),
    )?.[1],
    "st",
  );
  assert.deepEqual(
    JSON.parse("[" + uv.replaceAll("(", "[").replaceAll(")", "]") + "]"),
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ],
  );
});
