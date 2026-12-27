import { it } from "node:test";
import assert from "node:assert/strict";
import type * as THREE from "three";
import {
  namespacePartTexture,
  partDirectives,
  linkParts,
  parseShapeScript,
} from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import {
  textureProjectionOf,
  type TextureAsset,
} from "../src/shapescript/textures";
import { disposeObject3D } from "../src/shapescript/dispose";

it("remaps only literal texture slots and finish fields", () => {
  const block = String.raw`{
 // texture "texture.png"
 /* texture "texture.png" */
 name "texture.png"
 text "texture \"texture.png\""
 option normalMap "texture.png"
 cube {
 texture /* picture */ "texture.png"
 decal { texture "texture.png" }
 finish {
 normalMap "texture.png"
 displacementMap "texture.png"
 metalnessMap "texture.png"
 roughnessMap "texture.png"
 }
 }
 texture "other.png"
}`;
  const expected =
    block.slice(0, block.indexOf("cube")) +
    block.slice(block.indexOf("cube")).replaceAll("texture.png", "slot-1.png");
  assert.equal(namespacePartTexture(block, "slot-1.png"), expected);
  assert.equal(namespacePartTexture(expected, "slot-2.png"), expected);
  for (const bad of [
    "",
    "../file.png",
    "a/b.png",
    'a"b',
    "a\nb",
    "a".repeat(65),
  ])
    assert.throws(
      () => namespacePartTexture(block, bad),
      /Invalid part texture/,
    );
});

it("links 12 pinned towers over 200 kB and assigns each cube its own triplanar picture", () => {
  const blocks = new Map<string, string>(),
    textures: Record<string, TextureAsset> = {};
  const calls = Array.from({ length: 12 }, (_, i) => {
    const ref = `demo/tower-${i}@1.0`,
      name = `slot-${i}.png`;
    textures[name] = {
      width: 1,
      height: 1,
      data: new Uint8Array([i, 0, 0, 255]),
    };
    blocks.set(
      ref,
      namespacePartTexture(
        `{
 // ${"x".repeat(17000)}
 cube {
 position ${2 * i} ${(i + 1) / 2} 0
 size 1 ${i + 1} 1
 texture "texture.png"
 }
}`,
        name,
      ),
    );
    return `import "${ref}" as Tower${i}\nTower${i} {}`;
  });
  const script = linkParts(calls.join("\n"), blocks);
  assert.ok(script.length > 200000);
  const group = astToThreeJS(parseShapeScript(script), { textures });
  try {
    const info = sceneInfoOf(group);
    assert.deepEqual(info.warnings, []);
    assert.deepEqual(new Set(info.textures), new Set(Object.keys(textures)));
    const maps = new Set<THREE.Texture>();
    group.updateMatrixWorld();
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      assert.equal(textureProjectionOf(mat), "triplanar");
      const slot = mesh.matrixWorld.elements[12] / 2;
      const map = mat.map as THREE.DataTexture;
      assert.equal(map.name, `slot-${slot}.png`);
      assert.equal(map.image.data?.[0], slot);
      maps.add(map);
    });
    assert.equal(maps.size, 12);
  } finally {
    disposeObject3D(group);
  }
});

it("permits only the explicitly supplied literal slots when exporting a shape", () => {
  const block = 'cube { texture "front.png" }';
  assert.equal(partDirectives(block).sceneOnly, true);
  assert.equal(
    partDirectives(block, undefined, new Set(["front.png"])).sceneOnly,
    false,
  );
  assert.equal(
    partDirectives(block, undefined, new Set(["other.png"])).sceneOnly,
    true,
  );
  assert.equal(
    partDirectives("cube { texture value }", undefined, new Set(["value"]))
      .sceneOnly,
    true,
  );
});
