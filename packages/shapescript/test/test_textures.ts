// `texture "name"`: the pictures are the host's, in memory and by name, and
// a script reaches no other. What is checked: how a picture lies on a sphere
// (upstream's Earth example, with a generated pattern standing in for the
// photograph), that every other shape has the picture projected on it along
// three axes by its material alone (no geometry differs for it; how it then
// looks is `scripts/verify-textures.ts`, in a browser), what is reported and
// drawn in the plain colour instead (a name with no asset, an asset that is
// not pixels or is too large), that the textures go when the model does, and
// that the exports carry none.

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { linkParts, parseShapeScript } from "../src/shapescript/parser";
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
  textureProjectionOf,
  type TextureAsset,
} from "../src/shapescript/textures";
import { loadManifold } from "../src/shapescript/manifoldModule";
import { disposeObject3D } from "../src/shapescript/dispose";
import { sceneToGlb, shapeScriptToGlb } from "../src/export/glb";
import { sceneToUsdz, shapeScriptToUsdz } from "../src/export/usdz";
import { shapeScriptToStl } from "../src/export/stl";
import { executePresentShapeScript, samples } from "../src/core/index";
import { at } from "../src/shapescript/at";
import { withoutElapsed } from "./sceneInfoParity";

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
    // Eight names charge eight images. Share backing storage for this
    // dimensions-only test to keep the CI memory footprint small.
    const full = flat(MAX_TEXTURE_SIZE, MAX_TEXTURE_SIZE);
    assert.equal(MAX_TEXTURE_BYTES, 128 * 1024 * 1024);
    const names = Array.from({ length: 8 }, (_, i) => "photo" + i);
    const group = model(
      [...names, "c", "photo0"]
        .map((key) => `texture "${key}"\nsphere`)
        .join("\n"),
      {
        textures: {
          ...Object.fromEntries(names.map((key) => [key, full])),
          c: flat(1, 1),
        },
        drawTextures: false,
      },
    );
    const info = sceneInfoOf(group);
    assert.deepEqual(info.textures, names);
    assert.deepEqual(info.warnings, [
      `texture "c" was not drawn: the script's textures hold more than ${MAX_TEXTURE_BYTES} bytes of pixels together — the shape is drawn with its colour instead`,
    ]);
    disposeObject3D(group);
  });
});

describe("what a texture is drawn on", () => {
  const textures = { t: flat(2, 2), u: flat(2, 2) };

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

    for (const mesh of meshesOf(group)) {
      const { map } = materialOf(mesh);
      assert.equal(textureProjectionOf(materialOf(mesh)), "uv");
      // Around the sphere and no further: not up past a pole.
      assert.equal(map?.wrapS, THREE.RepeatWrapping);
      assert.equal(map?.wrapT, THREE.ClampToEdgeWrapping);
      assert.equal(
        materialOf(mesh).customProgramCacheKey(),
        new THREE.MeshStandardMaterial().customProgramCacheKey(),
        "a sphere's material is a plain one's program",
      );
    }
    disposeObject3D(group);
  });

  it("is any other shape, and one made from a sphere, by projection: nothing is reported", () => {
    for (const script of [
      'texture "t"\ncube',
      'texture "t"\ncylinder',
      'texture "t"\nicosphere',
      'cube { texture "t" }',
      'texture "t"\nextrude {\n size 2 2 0.5\n square\n}',
      'texture "t"\nextrude {\n circle\n along square\n}',
      'texture "t"\nlathe {\n path {\n  point 0 0\n  point 1 0\n  point 0 1\n }\n}',
      'texture "t"\nbevel {\n radius 0.1\n cube\n}',
      'texture "t"\nbevel {\n radius 0.1\n extrude {\n  square\n }\n}',
      'texture "t"\ndifference {\n sphere\n cube { position 0.5 }\n}',
      'texture "t"\nunion {\n cube\n cylinder { size 0.5 2 }\n}',
      'texture "t"\ndefine ball sphere\nball',
      'texture "t"\nmirror {\n axis x\n sphere { position 1 }\n}',
      'texture "t"\ntwist {\n angle 0.25\n sphere\n}',
    ]) {
      const group = model(script, { textures });
      const meshes = meshesOf(group);
      assert.ok(meshes.length > 0, script);
      for (const mesh of meshes) {
        for (const material of [mesh.material].flat()) {
          const { map } = material as THREE.MeshStandardMaterial;
          assert.equal(textureProjectionOf(material), "triplanar", script);
          // The picture tiles both ways.
          assert.equal(map?.wrapS, THREE.RepeatWrapping, script);
          assert.equal(map?.wrapT, THREE.RepeatWrapping, script);
          assert.equal("texture" in material.userData, false, script);
        }
      }
      const { warnings, textures: used } = sceneInfoOf(group);
      assert.deepEqual(warnings, [], script);
      assert.deepEqual(used, ["t"], script);
      disposeObject3D(group);
    }
  });

  it("is, in a boolean of two materials, the faces of the shape that has it", async () => {
    await loadManifold();
    for (const csgEngine of ["three-bvh-csg", "manifold"] as const) {
      const { mesh, warnings } = only(
        'difference {\n cube {\n  size 2\n  texture "t"\n }\n cube {\n  position 1\n  color 1 0 0\n }\n}',
        { textures, csgEngine },
      );
      const materials = [mesh.material].flat() as THREE.MeshStandardMaterial[];
      assert.deepEqual(materials.map(textureProjectionOf), [
        "triplanar",
        undefined,
      ]);
      assert.deepEqual(at(materials, 1).color.toArray(), [1, 0, 0]);
      assert.deepEqual(warnings, []);
      disposeObject3D(mesh);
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

  it("builds the same shapes with or without it: a projection changes no geometry", () => {
    for (const shape of [
      "sphere { size 2 }",
      "cube { size 2 1 1 }",
      "extrude {\n size 2 2 0.5\n square\n}",
      "bevel {\n radius 0.1\n cube\n}",
      "difference {\n cube\n cylinder { size 0.5 2 }\n}",
    ]) {
      const plain = only(shape);
      const drawn = only(`texture "t"\n${shape}`, { textures });
      assert.ok(materialOf(drawn.mesh).map, shape);
      const [was, is] = [plain.mesh.geometry, drawn.mesh.geometry];
      assert.deepEqual(
        Object.keys(is.attributes),
        Object.keys(was.attributes),
        shape,
      );
      for (const name of Object.keys(was.attributes))
        assert.deepEqual(
          is.getAttribute(name).array,
          was.getAttribute(name).array,
          `${shape}: ${name}`,
        );
      assert.deepEqual(is.index?.array, was.index?.array, shape);
      assert.deepEqual(is.groups, was.groups, shape);
      assert.deepEqual(drawn.mesh.matrix, plain.mesh.matrix, shape);
      disposeObject3D(plain.group);
      disposeObject3D(drawn.group);
    }
  });
});

describe("a projected texture", () => {
  const textures = { t: flat(2, 2) };
  /** A material's program as three.js would compile it: the standard
   *  material's shaders, through the material's own hook. */
  const programOf = (material: THREE.Material) => {
    const shader = {
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    material.onBeforeCompile(
      shader as THREE.WebGLProgramParametersWithUniforms,
      undefined as never,
    );
    return shader;
  };

  it("is drawn by a program of its own, which reads the picture along the three axes and not by texture coordinates", () => {
    const { group, material } = only('texture "t"\ncube', { textures });
    const standard = THREE.ShaderLib.standard;
    const { vertexShader, fragmentShader } = programOf(material);
    // (What the hook hangs on is still in three.js's shaders: an upgrade
    // that renames one would leave the picture laid by the cube's own
    // coordinates, and this says so.)
    assert.match(standard.vertexShader, /#include <begin_vertex>/);
    assert.match(standard.fragmentShader, /#include <map_fragment>/);
    assert.match(vertexShader, /vTriplanarPosition = position \* /);
    assert.match(vertexShader, /vTriplanarNormal = normal \/ /);
    assert.doesNotMatch(fragmentShader, /#include <map_fragment>/);
    assert.equal(fragmentShader.match(/texture2D\(map, /g)?.length, 3);
    // And is not taken for a plain material's program, nor a sphere's.
    const sphere = only('texture "t"\nsphere', { textures });
    const key = material.customProgramCacheKey();
    assert.notEqual(
      key,
      new THREE.MeshStandardMaterial().customProgramCacheKey(),
    );
    assert.notEqual(key, sphere.material.customProgramCacheKey());
    assert.deepEqual(programOf(sphere.material), {
      vertexShader: standard.vertexShader,
      fragmentShader: standard.fragmentShader,
    });
    disposeObject3D(group);
    disposeObject3D(sphere.group);
  });

  it("shares one copy of the pixels with a sphere of the same name, each laid its own way, both released with the model", () => {
    for (const script of [
      'texture "t"\nsphere\ncube { position 2 }\ncube { position 4 }',
      'texture "t"\ncube { position 2 }\nsphere\ncube { position 4 }',
    ]) {
      const group = model(script, { textures });
      const maps = new Map(
        meshesOf(group).map((mesh) => [
          materialOf(mesh).map as THREE.Texture,
          textureProjectionOf(materialOf(mesh)),
        ]),
      );
      assert.deepEqual([...maps.values()].sort(), ["triplanar", "uv"], script);
      const [one, other] = [...maps.keys()];
      assert.equal(one?.source, other?.source, "one copy of the pixels");
      for (const [map, projection] of maps)
        assert.equal(
          map.wrapT,
          projection === "uv"
            ? THREE.ClampToEdgeWrapping
            : THREE.RepeatWrapping,
          script,
        );
      assert.deepEqual(sceneInfoOf(group).textures, ["t"]);
      let released = 0;
      for (const map of maps.keys())
        map.addEventListener("dispose", () => released++);
      disposeObject3D(group);
      assert.equal(released, 2, script);
    }
  });

  it("is what the sample shows: a box, a bevel, an extrusion cut by a plain shape, a rolled box", () => {
    const sample = samples.find(({ name }) => name === "Projected Texture");
    const group = model(String(sample?.args.script));
    const laid = meshesOf(group).map((mesh) =>
      [mesh.material].flat().map(textureProjectionOf),
    );
    assert.deepEqual(laid, [
      ["triplanar"],
      ["triplanar"],
      ["triplanar", undefined],
      ["triplanar"],
    ]);
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    disposeObject3D(group);
  });

  it("counts a name's pixels once against the budget, however it is laid", () => {
    // Two pictures fill the budget: each on a sphere and on a cube.
    const side = MAX_TEXTURE_SIZE;
    const group = model(
      'texture "a"\nsphere\ncube\ntexture "b"\nsphere\ncube',
      { textures: { a: flat(side, side), b: flat(side, side) } },
    );
    assert.deepEqual(sceneInfoOf(group).warnings, []);
    assert.deepEqual(sceneInfoOf(group).textures, ["a", "b"]);
    disposeObject3D(group);
  });

  it("is written by no export: a GLB and a USDZ have the shape in its colour, and the model on screen keeps its projection", async () => {
    const script = 'color 1 0 0\ntexture "t"\ncube';
    assert.deepEqual(
      await shapeScriptToGlb(script, { textures }),
      await shapeScriptToGlb("color 1 0 0\ncube"),
    );
    assert.deepEqual(
      await shapeScriptToStl(script, { textures }),
      await shapeScriptToStl("cube"),
    );
    const { group, material } = only(script, { textures });
    const key = material.customProgramCacheKey();
    const json = glbJson(await sceneToGlb(group));
    assert.equal(json.images, undefined);
    assert.deepEqual(
      at(json.materials ?? [], 0).pbrMetallicRoughness?.baseColorFactor,
      [1, 0, 0, 1],
    );
    const usdz = new TextDecoder("latin1").decode(await sceneToUsdz(group));
    assert.match(usdz, /color3f inputs:diffuseColor = \(1, 0, 0\)/);
    assert.doesNotMatch(usdz, /\.png|inputs:diffuseColor\.connect/);
    assert.equal(textureProjectionOf(material), "triplanar");
    assert.equal(material.customProgramCacheKey(), key);
    assert.deepEqual(material.color.toArray(), [1, 1, 1]);
    disposeObject3D(group);
  });
});

describe("a model built without its pictures (`drawTextures: false`)", () => {
  it("says the same and draws the colour", () => {
    const textures = { t: flat(2, 2) };
    const script =
      'color 1 0 0\ntexture "t"\nsphere\ncube\ntexture "none"\nsphere';
    const drawn = model(script, { textures });
    const undrawn = model(script, { textures, drawTextures: false });
    // (All of it but the time each build took: ./sceneInfoParity.)
    assert.deepEqual(
      withoutElapsed(sceneInfoOf(undrawn)),
      withoutElapsed(sceneInfoOf(drawn)),
    );
    assert.ok(sceneInfoOf(undrawn).usage);
    assert.deepEqual(sceneInfoOf(undrawn).textures, ["t"]);
    assert.equal(sceneInfoOf(undrawn).warnings.length, 1);
    assert.deepEqual(
      meshesOf(drawn).map((mesh) => textureProjectionOf(materialOf(mesh))),
      // (The name with no asset changes nothing: "t" is still in force.)
      ["uv", "triplanar", "uv"],
    );
    const plain = new THREE.MeshStandardMaterial();
    for (const mesh of meshesOf(undrawn)) {
      const material = materialOf(mesh);
      assert.equal(material.map, null);
      assert.deepEqual(material.color.toArray(), [1, 0, 0]);
      // Nor is anything projected: the material is a plain one's program.
      assert.equal(textureProjectionOf(material), undefined);
      assert.equal(
        material.customProgramCacheKey(),
        plain.customProgramCacheKey(),
      );
      assert.equal("texture" in material.userData, false);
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
    // On a cube too: projected, with nothing to tell.
    assert.doesNotMatch(await run('texture "Earth.png"\ncube'), /texture/);
  });
});

it("shares linear packed finish channels, keeping the physical finish", () => {
  const { group, material } = only(
    `define glaze material {
 metallicity 1
 finish {
 clearcoat .8
 translucency .4
 anisotropy .5
 roughnessMap "texture.png"
 metalnessMap "texture.png"
 displacementMap "texture.png"
 relief .04
 }
}
sphere { material glaze }`,
    { textures: { "texture.png": flat(2, 2) } },
  );
  assert.ok(material instanceof THREE.MeshPhysicalMaterial);
  assert.match(material.customProgramCacheKey(), /thin-light/);
  assert.equal(material.clearcoat, 0.8);
  assert.equal(material.anisotropy, 0.5);
  assert.equal(material.displacementScale, 0.04);
  assert.equal(material.roughnessMap?.colorSpace, THREE.NoColorSpace);
  assert.equal(material.roughnessMap, material.metalnessMap);
  assert.equal(material.roughnessMap, material.displacementMap);
  assert.deepEqual(sceneInfoOf(group).textures, ["texture.png"]);
  assert.throws(
    () => model('sphere { finish { normalMap "missing.png" } }'),
    /missing.png/,
  );
  assert.throws(() => model("sphere { finish { clearcoat 2 } }"), /clearcoat/);
  disposeObject3D(group);
});

describe("caller-supplied decals", () => {
  const decal =
    'decal {\n texture "texture.png"\n position 0 0 1\n size 0.65 0.25\n}';
  const opts = { textures: { "texture.png": testPatternTexture(64) } };
  it("isolates each part instance and keeps its finish", () => {
    const group = model(
      linkParts(
        `import "alice/ball@1.0" as GolfBall
    GolfBall
    GolfBall {
      position 2 0 0
      size 3
      ${decal}
      ${decal.replace("0 0 1", "0 0 -1")}
      ${decal.replace("0 0 1", "1 0 0").replace("}", "crop 0 0.5 1 0.5\n}")}
    }`,
        new Map([
          [
            "alice/ball@1.0",
            `{
      option shellRoughness 0.22
      sphere { roughness shellRoughness }
    }`,
          ],
        ]),
      ),
      opts,
    );
    try {
      const [plain, printed] = meshesOf(group).map(materialOf);
      assert.ok(plain && printed);
      assert.equal("decalMap" in plain, false);
      assert.equal(printed.roughness, 0.22);
      assert.deepEqual(sceneInfoOf(group).textures, ["texture.png"]);
      const shader = {
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
        uniforms: {} as Record<string, THREE.IUniform>,
      };
      printed.onBeforeCompile(
        shader as Parameters<typeof printed.onBeforeCompile>[0],
        {} as THREE.WebGLRenderer,
      );
      assert.ok(shader.uniforms.decalFrame?.value.equals(new THREE.Matrix4()));
      assert.equal(
        shader.uniforms.decalImage?.value,
        shader.uniforms.decalImage2?.value,
      );
      assert.deepEqual(
        shader.uniforms.decalCrop2?.value.toArray(),
        [0, 0, 1, 0.5],
      );
      assert.equal(
        new THREE.Vector3(0, 0, -1).applyMatrix4(
          shader.uniforms.decalFrame1?.value,
        ).z,
        1,
      );
      assert.match(shader.fragmentShader, /ink.rgb,ink.a/);
    } finally {
      disposeObject3D(group);
    }
  });
  it("rejects incomplete or invalid decals", () => {
    assert.throws(
      () =>
        model(
          "sphere { " + decal.replace("}", "crop 0 0.8 1 0.5\n}") + " }",
          opts,
        ),
      /crop/,
    );
    assert.throws(() => model("sphere { decal { size 1 } }"), /decal needs/);
    assert.throws(
      () => model("sphere { " + decal + " }"),
      /Missing or invalid decal/,
    );
    assert.throws(
      () => model("sphere { " + decal.replace("0 0 1", "0 0 0") + " }", opts),
      /nonzero/,
    );
  });
});
