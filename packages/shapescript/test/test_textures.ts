// `texture "name"`: the pictures are the host's, in memory and by name, and
// a script reaches no other. What is checked: how a picture lies on a sphere
// (upstream's Earth example, with a generated pattern standing in for the
// photograph), what is reported and drawn in the plain colour instead (a name
// with no asset, an asset that is not pixels or is too large, a shape that
// is not a sphere), that the textures go when the model does, and that the
// exports carry none.

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import {
  astToThreeJS,
  sceneInfoOf,
  type ConversionOptions,
} from "../src/shapescript/toThreeJS";
import {
  MAX_TEXTURE_BYTES,
  MAX_TEXTURE_SIZE,
  TEST_PATTERN_TEXTURE,
  setTextureAssets,
  testPatternTexture,
  textureAssetFromJson,
  textureAssetJsonBytes,
  textureAssetToJson,
  textureAssets,
  type TextureAsset,
} from "../src/shapescript/textures";
import { disposeObject3D } from "../src/shapescript/dispose";
import { sceneToGlb, shapeScriptToGlb } from "../src/export/glb";
import { sceneToUsdz, shapeScriptToUsdz } from "../src/export/usdz";
import { shapeScriptToStl } from "../src/export/stl";
import { executePresentShapeScript } from "../src/core/index";
import { at } from "../src/shapescript/at";

const EARTH = readFileSync(
  join(import.meta.dirname, "fixtures", "upstream-examples", "Earth.shape"),
  "utf8",
);

const model = (script: string, options: ConversionOptions = {}): THREE.Group =>
  astToThreeJS(parseShapeScript(script), options);
const meshesOf = (group: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  group.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
  });
  return meshes;
};
const materialOf = (mesh: THREE.Mesh): THREE.MeshStandardMaterial =>
  (Array.isArray(mesh.material)
    ? at(mesh.material, 0)
    : mesh.material) as THREE.MeshStandardMaterial;
/** The one mesh of a script that builds one, and its material. */
const only = (
  script: string,
  options: ConversionOptions = {},
): {
  group: THREE.Group;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  warnings: string[];
} => {
  const group = model(script, options);
  const meshes = meshesOf(group);
  assert.equal(meshes.length, 1, "the script builds one mesh");
  const mesh = at(meshes, 0);
  return {
    group,
    mesh,
    material: materialOf(mesh),
    warnings: sceneInfoOf(group).warnings,
  };
};

/** A picture of one colour. */
const flat = (width: number, height: number, rgb = [10, 20, 30]) => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i);
  return { width, height, data } satisfies TextureAsset;
};
const pixel = (asset: TextureAsset, x: number, y: number): number[] => [
  ...asset.data.subarray(
    (y * asset.width + x) * 4,
    (y * asset.width + x) * 4 + 3,
  ),
];

/** The JSON of a GLB. */
const glbJson = (
  bytes: Uint8Array,
): {
  images?: unknown[];
  textures?: unknown[];
  materials?: {
    pbrMetallicRoughness?: {
      baseColorFactor?: number[];
      baseColorTexture?: unknown;
    };
  }[];
} => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
};

afterEach(() => setTextureAssets(null));

describe("the generated test pattern", () => {
  const pattern = testPatternTexture();

  it("is RGBA pixels, twice as wide as high, from the top row", () => {
    assert.equal(pattern.width, 256);
    assert.equal(pattern.height, 128);
    assert.equal(pattern.data.length, 256 * 128 * 4);
    assert.equal(testPatternTexture(64).width, 64);
    assert.equal(testPatternTexture(64).height, 32);
  });

  it("tells every column from the next, the top from the bottom, and left from right", () => {
    const cell = (column: number, row: number, inX = 0.6, inY = 0.6) =>
      pixel(
        pattern,
        Math.floor((column + inX) * 32),
        Math.floor((row + inY) * 32),
      );
    const light = (rgb: number[]) => rgb.reduce((sum, c) => sum + c, 0);
    const seen = new Set<string>();
    for (let column = 0; column < 8; column++) {
      seen.add(cell(column, 0).join(","));
      // Lighter at the top, row by row.
      for (let row = 1; row < 4; row++)
        assert.ok(light(cell(column, row)) < light(cell(column, row - 1)));
      // The white square is in a cell's top left corner and no other.
      assert.deepEqual(cell(column, 2, 0.15, 0.15), [255, 255, 255]);
      for (const [inX, inY] of [
        [0.85, 0.15],
        [0.15, 0.85],
        [0.85, 0.85],
      ] as const)
        assert.deepEqual(cell(column, 2, inX, inY), cell(column, 2));
    }
    assert.equal(seen.size, 8, "eight columns, eight colours");
    // Red at the left edge.
    const [r, g, b] = cell(0, 1);
    assert.ok(r !== undefined && g !== undefined && b !== undefined);
    assert.ok(r > g && r > b);
  });
});

describe("a texture on a sphere (upstream's Earth example)", () => {
  const pattern = testPatternTexture();

  it("draws the host's asset of that name, and reports no texture", () => {
    const { group, material, warnings } = only(EARTH, {
      textures: { "Earth.png": pattern },
    });
    try {
      assert.ok(material.map, "the sphere has the picture");
      assert.equal(material.map.name, "Earth.png");
      // Drawn as it is: not tinted by a colour.
      assert.deepEqual(material.color.toArray(), [1, 1, 1]);
      assert.equal(material.map.colorSpace, THREE.SRGBColorSpace);
      // Around the sphere the picture meets itself; at the poles it stops.
      assert.equal(material.map.wrapS, THREE.RepeatWrapping);
      assert.equal(material.map.wrapT, THREE.ClampToEdgeWrapping);
      assert.deepEqual(warnings, [
        'background image "Stars.jpg" is not supported — the scene keeps its default background',
      ]);
      assert.deepEqual(sceneInfoOf(group).textures, ["Earth.png"]);
      // Nothing of it is in what a GLB writes out as extras.
      assert.equal("texture" in material.userData, false);
      assert.equal("textures" in group.userData, false);
    } finally {
      disposeObject3D(group);
    }
  });

  it("lays the picture as a map of the Earth lies: north up, east to the right, its centre at +X", () => {
    const { group, mesh } = only(EARTH, { textures: { "Earth.png": pattern } });
    try {
      const position = mesh.geometry.getAttribute("position");
      const uv = mesh.geometry.getAttribute("uv");
      let checked = 0;
      for (let i = 0; i < position.count; i++) {
        const [x, y, z] = [
          position.getX(i),
          position.getY(i),
          position.getZ(i),
        ];
        // Latitude: v is 0 at the south pole (-Y) and 1 at the north (+Y).
        const v = 0.5 + Math.asin(Math.max(-1, Math.min(1, y / 0.5))) / Math.PI;
        assert.ok(Math.abs(uv.getY(i) - v) < 1e-5, `v of vertex ${i}`);
        // At a pole every longitude is the same point.
        if (Math.hypot(x, z) < 1e-6) continue;
        // Longitude, east of +X: seen from outside with north up, east is to
        // the right, which from +X is towards -Z. u is 0.5 at +X and grows
        // eastward, so the picture is not mirrored.
        const east = Math.atan2(-z, x) / (2 * Math.PI);
        const u = uv.getX(i);
        const apart = Math.abs(((u - 0.5 - east + 1.5) % 1) - 0.5);
        assert.ok(apart < 1e-5, `u of vertex ${i}: ${u}, ${east} east`);
        checked++;
      }
      assert.ok(checked > 900, "the sphere of `detail 64` was walked");
    } finally {
      disposeObject3D(group);
    }
  });

  it("reads the asset from its top row, which lies at the north pole", () => {
    const { group, material } = only(EARTH, {
      textures: { "Earth.png": pattern },
    });
    try {
      const drawn = material.map?.image as {
        data: Uint8Array;
        width: number;
        height: number;
      };
      assert.equal(drawn.width, pattern.width);
      assert.equal(drawn.height, pattern.height);
      // A data texture's first row is v = 0, the south: the asset's last.
      const row = (data: ArrayLike<number>, index: number) =>
        Array.from(data).slice(index * 256 * 4, (index + 1) * 256 * 4);
      assert.deepEqual(row(drawn.data, 127), row(pattern.data, 0));
      assert.deepEqual(row(drawn.data, 0), row(pattern.data, 127));
      // A copy: the host's pixels are as they were.
      assert.notEqual(drawn.data.buffer, pattern.data.buffer);
      assert.deepEqual(pattern, testPatternTexture());
    } finally {
      disposeObject3D(group);
    }
  });

  it("reports a name the host supplied no asset for, and draws the colour", () => {
    const { group, material, warnings } = only(EARTH);
    try {
      assert.equal(material.map, null);
      assert.deepEqual(
        material.color.toArray().map((c) => Math.round(c * 10) / 10),
        [0.8, 0.8, 0.8],
      );
      assert.equal(warnings.length, 2);
      assert.equal(
        warnings[1],
        'texture "Earth.png" was not supplied by the host (a texture is a named asset, not a file or an address a script can load) — the shape is drawn with its colour instead',
      );
      assert.equal(sceneInfoOf(group).textures, undefined);
    } finally {
      disposeObject3D(group);
    }
  });
});

describe("where a texture comes from", () => {
  it("is the package-wide set, or the conversion's own in its place", () => {
    assert.deepEqual(textureAssets(), {});
    setTextureAssets({ "wood.png": flat(2, 2) });
    const wide = only('texture "wood.png"\nsphere');
    assert.ok(wide.material.map);
    disposeObject3D(wide.group);
    // A conversion given its own set does not see the package-wide one.
    const own = only('texture "wood.png"\nsphere', { textures: {} });
    assert.equal(own.material.map, null);
    assert.match(
      at(own.warnings, 0),
      /"wood.png" was not supplied by the host/,
    );
    disposeObject3D(own.group);
    setTextureAssets(null);
    assert.equal(only('texture "wood.png"\nsphere').material.map, null);
  });

  it("has the generated pattern under its name with no host at all, unless the host names its own", () => {
    const built = only(`texture "${TEST_PATTERN_TEXTURE}"\nsphere`);
    assert.deepEqual(built.warnings, []);
    const widthOf = (material: THREE.MeshStandardMaterial) =>
      (material.map?.image as { width: number } | undefined)?.width;
    assert.equal(widthOf(built.material), 256);
    disposeObject3D(built.group);
    const hosts = only(`texture "${TEST_PATTERN_TEXTURE}"\nsphere`, {
      textures: { [TEST_PATTERN_TEXTURE]: flat(4, 2) },
    });
    assert.equal(widthOf(hosts.material), 4);
    disposeObject3D(hosts.group);
  });

  it("draws the colour, not the generated pattern, where the host's own pattern cannot be drawn", () => {
    // The host's picture takes the name: one that is too large is reported
    // like any other, and the generated one does not come back under it.
    const large = {
      width: MAX_TEXTURE_SIZE + 1,
      height: 1,
      data: new Uint8Array((MAX_TEXTURE_SIZE + 1) * 4),
    };
    for (const options of [{}, { drawTextures: false }]) {
      const built = only(`texture "${TEST_PATTERN_TEXTURE}"\nsphere`, {
        textures: { [TEST_PATTERN_TEXTURE]: large },
        ...options,
      });
      assert.equal(built.material.map, null);
      assert.equal(built.warnings.length, 1);
      assert.match(
        at(built.warnings, 0),
        /^texture "test-pattern" cannot be drawn: it is 2049 × 1 pixels/,
      );
      assert.equal(sceneInfoOf(built.group).textures, undefined);
      disposeObject3D(built.group);
    }
  });

  it("is never a file, an address, or anything else a name could be mistaken for", () => {
    for (const name of [
      "/etc/passwd",
      "../secret.png",
      "file:///etc/passwd",
      "https://example.com/earth.png",
      "data:image/png;base64,AAAA",
      // An object has these without having been given them.
      "constructor",
      "__proto__",
      "toString",
    ]) {
      const { group, material, warnings } = only(`texture "${name}"\nsphere`);
      assert.equal(material.map, null, name);
      assert.equal(warnings.length, 1, name);
      assert.match(at(warnings, 0), /was not supplied by the host/, name);
      disposeObject3D(group);
    }
  });

  it("reports an asset that is not pixels, or is too large, and draws the colour", () => {
    const cases: [string, unknown, RegExp][] = [
      [
        "no size",
        { data: new Uint8Array(4) },
        /width and height are not whole numbers/,
      ],
      [
        "a fraction",
        { width: 1.5, height: 1, data: new Uint8Array(4) },
        /whole numbers/,
      ],
      [
        "empty",
        { width: 0, height: 0, data: new Uint8Array(0) },
        /whole numbers/,
      ],
      [
        "not bytes",
        { width: 1, height: 1, data: [0, 0, 0, 255] },
        /its pixels are not bytes/,
      ],
      [
        "floats",
        { width: 1, height: 1, data: new Float32Array(4) },
        /its pixels are not bytes/,
      ],
      [
        "short",
        { width: 2, height: 2, data: new Uint8Array(12) },
        /holds 12 bytes, not the 16 of 2 × 2 RGBA pixels/,
      ],
      [
        "too wide",
        { width: MAX_TEXTURE_SIZE + 1, height: 1, data: new Uint8Array(4) },
        /is 2049 × 1 pixels, and the most that is drawn is 2048 on a side/,
      ],
      ["a string", "earth.png", /whole numbers/],
      ["nothing", null, /whole numbers/],
    ];
    for (const [what, asset, expected] of cases) {
      const { group, material, warnings } = only('texture "t"\nsphere', {
        textures: { t: asset as TextureAsset },
      });
      assert.equal(material.map, null, what);
      assert.equal(warnings.length, 1, what);
      assert.match(at(warnings, 0), /^texture "t" cannot be drawn: /, what);
      assert.match(at(warnings, 0), expected, what);
      assert.match(at(warnings, 0), /drawn with its colour instead$/, what);
      disposeObject3D(group);
    }
    // The largest that is drawn, and a browser's own kind of bytes.
    const widest = only('texture "t"\nsphere', {
      textures: {
        t: {
          width: MAX_TEXTURE_SIZE,
          height: 1,
          data: new Uint8ClampedArray(MAX_TEXTURE_SIZE * 4),
        },
      },
    });
    assert.ok(widest.material.map);
    assert.deepEqual(widest.warnings, []);
    disposeObject3D(widest.group);
  });

  it("draws no more pixels than the budget of one script, and reports the texture past it", () => {
    const full = () => ({
      width: MAX_TEXTURE_SIZE,
      height: MAX_TEXTURE_SIZE,
      data: new Uint8Array(MAX_TEXTURE_SIZE * MAX_TEXTURE_SIZE * 4),
    });
    assert.equal(MAX_TEXTURE_BYTES, 2 * full().data.length);
    const group = model(
      'texture "a"\nsphere\ntexture "b"\nsphere\ntexture "c"\nsphere\ntexture "a"\nsphere',
      // (Not drawn: the count is the same, and nothing is copied.)
      { textures: { a: full(), b: full(), c: full() }, drawTextures: false },
    );
    const info = sceneInfoOf(group);
    assert.deepEqual(info.textures, ["a", "b"]);
    assert.deepEqual(info.warnings, [
      `texture "c" was not drawn: the script's textures hold more than ${MAX_TEXTURE_BYTES} bytes of pixels together — the shape is drawn with its colour instead`,
    ]);
    disposeObject3D(group);
  });
});

describe("what a texture is drawn on", () => {
  const textures = { t: flat(2, 2), u: flat(2, 2) };
  const TOLD = /^texture "t" is drawn on a `sphere` only so far/;

  it("is a sphere wherever the script writes one: in a group, a loop, a custom shape", () => {
    const group = model(
      `texture "t"
group {
  sphere
}
for i in 1 to 2 {
  sphere { position i }
}
define ball {
  sphere { size 2 1 1 }
}
ball { position 0 3 }`,
      { textures },
    );
    const meshes = meshesOf(group);
    assert.equal(meshes.length, 4);
    for (const mesh of meshes) assert.ok(materialOf(mesh).map);
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    disposeObject3D(group);
  });

  it("is not any other shape, nor one made from a sphere: each keeps its colour and is reported", () => {
    for (const script of [
      'texture "t"\ncube',
      'texture "t"\ncylinder',
      'texture "t"\nicosphere',
      'cube { texture "t" }',
      'texture "t"\ndifference {\n sphere\n cube { position 0.5 }\n}',
      'texture "t"\ndefine ball sphere\nball',
      'texture "t"\nmirror {\n axis x\n sphere { position 1 }\n}',
      'texture "t"\ntwist {\n angle 0.25\n sphere\n}',
    ]) {
      const group = model(script, { textures });
      for (const mesh of meshesOf(group)) {
        for (const material of [mesh.material].flat()) {
          assert.equal(
            (material as THREE.MeshStandardMaterial).map,
            null,
            script,
          );
          assert.equal("texture" in material.userData, false, script);
        }
      }
      const { warnings, textures: used } = sceneInfoOf(group);
      assert.equal(warnings.length, 1, script);
      assert.match(at(warnings, 0), TOLD, script);
      assert.equal(used, undefined, script);
      disposeObject3D(group);
    }
  });

  it("takes the place of the colour, which a later colour takes back", () => {
    const red = [1, 0, 0];
    // A texture after a colour: the picture, untinted.
    const over = only('color 1 0 0\ntexture "t"\nsphere', { textures });
    assert.ok(over.material.map);
    assert.deepEqual(over.material.color.toArray(), [1, 1, 1]);
    // A colour after a texture: the colour.
    const under = only('texture "t"\ncolor 1 0 0\nsphere', { textures });
    assert.equal(under.material.map, null);
    assert.deepEqual(under.material.color.toArray(), red);
    assert.deepEqual(under.warnings, []);
    // A shape's own colour, likewise; its own texture, over a colour in force.
    const own = only('texture "t"\nsphere { color 1 0 0 }', { textures });
    assert.equal(own.material.map, null);
    const ownTexture = only('color 1 0 0\nsphere { texture "u" }', {
      textures,
    });
    assert.equal(ownTexture.material.map?.name, "u");
    // `texture ""` ends it.
    const ended = only('texture "t"\ntexture ""\nsphere', { textures });
    assert.equal(ended.material.map, null);
    assert.deepEqual(ended.warnings, []);
    // A block's texture ends with the block.
    const scoped = model('group {\n texture "t"\n sphere\n}\nsphere', {
      textures,
    });
    assert.deepEqual(
      meshesOf(scoped).map((mesh) => materialOf(mesh).map !== null),
      [true, false],
    );
    // In a `material` value, as written there.
    const valued = only(
      'define skin material {\n color 1 0 0\n texture "t"\n roughness 0.3\n}\nsphere { material skin }',
      { textures },
    );
    assert.ok(valued.material.map);
    assert.equal(valued.material.roughness, 0.3);
    for (const built of [over, under, own, ownTexture, ended, valued])
      disposeObject3D(built.group);
    disposeObject3D(scoped);
  });

  it("builds the same shapes with or without it", () => {
    const plain = only("sphere { size 2 }");
    const drawn = only('sphere { size 2\n texture "t" }', { textures });
    assert.deepEqual(
      drawn.mesh.geometry.getAttribute("position").array,
      plain.mesh.geometry.getAttribute("position").array,
    );
    disposeObject3D(plain.group);
    disposeObject3D(drawn.group);
  });
});

describe("a model built without its pictures (`drawTextures: false`)", () => {
  it("says the same and draws the colour", () => {
    const textures = { t: flat(2, 2) };
    const script =
      'color 1 0 0\ntexture "t"\nsphere\ncube\ntexture "none"\nsphere';
    const drawn = model(script, { textures });
    const undrawn = model(script, { textures, drawTextures: false });
    assert.deepEqual(sceneInfoOf(undrawn), sceneInfoOf(drawn));
    assert.deepEqual(sceneInfoOf(undrawn).textures, ["t"]);
    assert.equal(sceneInfoOf(undrawn).warnings.length, 2);
    assert.deepEqual(
      meshesOf(drawn).map((mesh) => materialOf(mesh).map !== null),
      [true, false, true],
    );
    for (const mesh of meshesOf(undrawn)) {
      assert.equal(materialOf(mesh).map, null);
      assert.deepEqual(materialOf(mesh).color.toArray(), [1, 0, 0]);
    }
    disposeObject3D(drawn);
    disposeObject3D(undrawn);
  });
});

describe("a texture's life", () => {
  it("is one texture a name, released with the model and not before", () => {
    const group = model(
      'texture "t"\nsphere\nsphere { position 2 }\ntexture "u"\nsphere',
      {
        textures: { t: flat(2, 2), u: flat(2, 2) },
      },
    );
    const maps = meshesOf(group).map((mesh) => materialOf(mesh).map);
    assert.ok(maps[0] && maps[2]);
    assert.equal(maps[0], maps[1], "two spheres, one texture");
    assert.notEqual(maps[0], maps[2]);
    const released: string[] = [];
    for (const map of new Set(maps))
      map?.addEventListener("dispose", () => released.push(map.name));
    assert.deepEqual(released, []);
    disposeObject3D(group);
    assert.deepEqual(released.sort(), ["t", "u"]);
  });

  it("makes none for a script that fails, or that is built without them", () => {
    // Counted by reads of the host's pixels, which a texture is a copy of.
    let reads = 0;
    const pixels = new Uint8Array(16);
    const asset = {
      width: 2,
      height: 2,
      get data() {
        reads++;
        return pixels;
      },
    };
    const copied = (script: string, options: ConversionOptions = {}) => {
      const before = pixels.subarray;
      let copies = 0;
      pixels.subarray = (...range) => {
        copies++;
        return before.apply(pixels, range);
      };
      try {
        disposeObject3D(model(script, { textures: { t: asset }, ...options }));
      } catch {
        // The script that fails.
      } finally {
        pixels.subarray = before;
      }
      return copies;
    };
    assert.equal(copied('texture "t"\nsphere'), 2, "two rows, copied");
    assert.equal(copied('texture "t"\nsphere\ncube { size 0 }'), 0);
    assert.equal(copied('texture "t"\nsphere', { drawTextures: false }), 0);
    assert.ok(reads > 0);
  });
});

describe("a textured model's exports", () => {
  const textures = { t: flat(2, 2) };
  const script = 'color 1 0 0\ntexture "t"\nsphere';

  it("writes a GLB with no picture and the shape in its colour", async () => {
    const json = glbJson(await shapeScriptToGlb(script, { textures }));
    assert.equal(json.images, undefined);
    assert.equal(json.textures, undefined);
    const material = at(json.materials ?? [], 0).pbrMetallicRoughness;
    assert.equal(material?.baseColorTexture, undefined);
    assert.deepEqual(material?.baseColorFactor, [1, 0, 0, 1]);
    // The same bytes as the script without the texture.
    assert.deepEqual(
      await shapeScriptToGlb(script, { textures }),
      await shapeScriptToGlb("color 1 0 0\nsphere"),
    );
  });

  it("writes a model that is on screen the same way, and leaves its picture on it", async () => {
    const { group, material } = only(script, { textures });
    const map = material.map;
    assert.ok(map);
    const json = glbJson(await sceneToGlb(group));
    assert.equal(json.images, undefined);
    assert.deepEqual(
      at(json.materials ?? [], 0).pbrMetallicRoughness?.baseColorFactor,
      [1, 0, 0, 1],
    );
    assert.equal(material.map, map);
    assert.deepEqual(material.color.toArray(), [1, 1, 1]);
    disposeObject3D(group);
  });

  it("never takes the picture off a model on screen, not even while the write is awaited", async () => {
    // A frame may be drawn at any await of an export: the material is
    // watched for the whole of each, not only looked at before and after.
    for (const write of [sceneToGlb, sceneToUsdz]) {
      const { group, mesh, material } = only(script, { textures });
      const map = material.map;
      assert.ok(map);
      const changes: string[] = [];
      let held: THREE.Texture | null = map;
      Object.defineProperty(material, "map", {
        configurable: true,
        get: () => held,
        set: (next: THREE.Texture | null) => {
          changes.push(next ? "put on" : "taken off");
          held = next;
        },
      });
      const colour = material.color;
      const copy = colour.copy.bind(colour);
      colour.copy = (from) => {
        changes.push("recoloured");
        return copy(from);
      };
      const writing = write(group);
      // Between the call and its answer: as it was.
      assert.equal(mesh.material, material);
      assert.equal(material.map, map);
      assert.deepEqual(colour.toArray(), [1, 1, 1]);
      await writing;
      assert.deepEqual(changes, []);
      assert.equal(mesh.material, material);
      assert.equal(material.map, map);
      Reflect.deleteProperty(material, "map");
      material.map = map;
      disposeObject3D(group);
    }
  });

  it("writes two exports of one model at once, each without the picture", async () => {
    const { group, material } = only(script, { textures });
    const map = material.map;
    const [one, other] = await Promise.all([
      sceneToGlb(group),
      sceneToGlb(group),
    ]);
    assert.deepEqual(one, other);
    assert.equal(glbJson(one).images, undefined);
    assert.equal(material.map, map);
    disposeObject3D(group);
  });

  it("writes a USDZ and an STL as the script without the texture does", async () => {
    // (A USDZ is an archive of stored text: read as it stands. Its files are
    // named by object ids, so two exports are never the same bytes.)
    const usdz = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);
    const textured = usdz(await shapeScriptToUsdz(script, { textures }));
    const plain = usdz(await shapeScriptToUsdz("color 1 0 0\nsphere"));
    assert.equal(textured.length, plain.length);
    for (const archive of [textured, plain]) {
      assert.match(archive, /color3f inputs:diffuseColor = \(1, 0, 0\)/);
      assert.doesNotMatch(archive, /\.png|inputs:diffuseColor\.connect/);
    }
    assert.deepEqual(
      await shapeScriptToStl(script, { textures }),
      await shapeScriptToStl("sphere"),
    );
  });
});

describe("an asset as JSON, for a viewer in another realm", () => {
  it("comes back the same, and a value that is no asset comes back as none", () => {
    const pattern = testPatternTexture(64);
    const json = JSON.parse(JSON.stringify(textureAssetToJson(pattern)));
    assert.deepEqual(textureAssetFromJson(json), pattern);
    for (const bad of [
      null,
      "x",
      {},
      { width: 1, height: 1, rgba: "not base64!" },
      { width: 2, height: 2, rgba: json.rgba },
      { ...json, width: MAX_TEXTURE_SIZE + 1 },
    ])
      assert.equal(textureAssetFromJson(bad), null);
  });

  it("is not decoded until its size is one that is drawn and its text is that long", () => {
    // Counted by what reaches the decoder.
    const decode = globalThis.atob;
    let decoded = 0;
    globalThis.atob = (text) => {
      decoded++;
      return decode(text);
    };
    try {
      const json = textureAssetToJson(flat(2, 2));
      const long = "A".repeat(4_000_000);
      for (const bad of [
        // A size no picture is drawn at, whatever comes with it.
        { width: MAX_TEXTURE_SIZE + 1, height: 1, rgba: long },
        { width: 1e9, height: 1e9, rgba: long },
        { width: 0, height: 2, rgba: json.rgba },
        { width: 2.5, height: 2, rgba: json.rgba },
        { width: "2", height: 2, rgba: json.rgba },
        { width: NaN, height: 2, rgba: json.rgba },
        // More text, or less, than the pixels it says.
        { width: 2, height: 2, rgba: long },
        { width: 2, height: 2, rgba: json.rgba + "AAAA" },
        { width: 2, height: 2, rgba: json.rgba.slice(4) },
        { width: 2, height: 2, rgba: 7 },
      ])
        assert.equal(
          textureAssetFromJson(bad),
          null,
          JSON.stringify(bad.width),
        );
      // Past what the reader has room for: its size says so.
      assert.equal(textureAssetFromJson(json, 15), null);
      assert.equal(textureAssetJsonBytes(json), 16);
      assert.equal(textureAssetJsonBytes({ width: 4096, height: 1 }), null);
      assert.equal(decoded, 0);
      assert.deepEqual(textureAssetFromJson(json, 16), flat(2, 2));
      assert.equal(decoded, 1);
      // The right length, and not the right bytes (padding where data goes).
      assert.equal(
        textureAssetFromJson({
          width: 2,
          height: 2,
          rgba: "=".repeat(json.rgba.length),
        }),
        null,
      );
    } finally {
      globalThis.atob = decode;
    }
  });

  it("is looked up by names that are an object's own, whatever they spell", () => {
    for (const name of ["__proto__", "constructor", "toString"]) {
      const none = only(`texture "${name}"\nsphere`);
      assert.equal(none.material.map, null, name);
      assert.match(at(none.warnings, 0), /was not supplied by the host/);
      disposeObject3D(none.group);
      const assets = Object.create(null) as Record<string, TextureAsset>;
      assets[name] = flat(2, 2);
      const has = only(`texture "${name}"\nsphere`, { textures: assets });
      assert.ok(has.material.map, name);
      assert.deepEqual(has.warnings, []);
      disposeObject3D(has.group);
    }
  });
});

describe("presentShapeScript and a texture", () => {
  const run = async (script: string) =>
    (await executePresentShapeScript({} as never, { title: "T", script }))
      .message;

  it("tells the agent of a texture the host has no asset for, and nothing of one it has", async () => {
    assert.match(
      await run(EARTH),
      /texture "Earth.png" was not supplied by the host/,
    );
    setTextureAssets({ "Earth.png": testPatternTexture(32) });
    assert.doesNotMatch(await run(EARTH), /texture/);
    assert.doesNotMatch(
      await run(`texture "${TEST_PATTERN_TEXTURE}"\nsphere`),
      /texture/,
    );
    assert.match(
      await run('texture "Earth.png"\ncube'),
      /drawn on a `sphere` only so far/,
    );
  });
});
