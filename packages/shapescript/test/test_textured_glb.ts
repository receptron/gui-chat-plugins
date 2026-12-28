import { it } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import * as THREE from "three";
import { sceneToTexturedGlb } from "../src/export/glb";

it("writes a shared baked PNG in UV row order, retaining lighting and sampler settings", async () => {
  const pixels = new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]);
  const map = new THREE.DataTexture(pixels, 1, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  const material = new THREE.MeshStandardMaterial({
    map,
    color: new THREE.Color(0.25, 0.5, 1),
    roughness: 0.75,
    metalness: 0.375,
  });
  const geometry = new THREE.PlaneGeometry();
  const mesh = new THREE.Mesh(geometry, material);
  const other = material.clone();
  other.roughness = 0.125;
  const root = new THREE.Group().add(mesh, new THREE.Mesh(geometry, other));
  const bytes = Buffer.from(await sceneToTexturedGlb(root));
  assert.equal(mesh.material, material);
  assert.equal(material.map, map);

  const end = 20 + bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString("utf8", 20, end));
  const bin = bytes.subarray(end + 8);
  assert.equal(json.images.length, 1);
  assert.deepEqual(json.textures, [{ sampler: 0, source: 0 }]);
  assert.deepEqual(json.samplers, [
    { magFilter: 9729, minFilter: 9729, wrapS: 33071, wrapT: 33071 },
  ]);
  assert.equal(json.materials.length, 2);
  for (const [i, def] of json.materials.entries()) {
    assert.ok(!def.extensions?.KHR_materials_unlit);
    const pbr = def.pbrMetallicRoughness;
    assert.deepEqual(pbr.baseColorTexture, { index: 0 });
    assert.deepEqual(pbr.baseColorFactor, [0.25, 0.5, 1, 1]);
    assert.equal(pbr.metallicFactor, 0.375);
    assert.equal(pbr.roughnessFactor, i ? 0.125 : 0.75);
  }
  const image = json.bufferViews[json.images[0].bufferView];
  const png = bin.subarray(
    image.byteOffset,
    image.byteOffset + image.byteLength,
  );
  // Our PNG writer emits IHDR followed by a single IDAT with unfiltered rows.
  assert.equal(png.toString("ascii", 37, 41), "IDAT");
  assert.deepEqual(
    [...inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)))],
    [0, 255, 0, 0, 255, 0, 0, 0, 255, 255],
  );
  const uv = json.accessors[json.meshes[0].primitives[0].attributes.TEXCOORD_0];
  const start =
    json.bufferViews[uv.bufferView].byteOffset + (uv.byteOffset ?? 0);
  assert.deepEqual(
    Array.from(geometry.getAttribute("uv").array),
    Array.from({ length: uv.count * 2 }, (_, i) =>
      bin.readFloatLE(start + 4 * i),
    ),
  );
});

it("rejects a bake whose first row would need flipping", async () => {
  const map = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = true;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(),
    new THREE.MeshStandardMaterial({ map }),
  );
  await assert.rejects(sceneToTexturedGlb(mesh), /flipY=false/);
  assert.equal(mesh.material.map, map);
});
