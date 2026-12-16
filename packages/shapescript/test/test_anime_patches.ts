// The painted features of an `animeHead` (its picture's eyes and mouth, put
// back over the head as patches that the face hides and shows): what a viewer
// that culls the backs of triangles must still draw. A patch is a block of the
// head's own mesh (the same rows, the same angles, the same texture
// coordinates), lifted off it by the head's normals and wound as the head is,
// whatever the width, the chin and the profile; the eye is shown or hidden in
// steps and never squeezed into the head; the face is one flat brightness; a
// GLB keeps all of it. Every picture here is made by the test: nobody's art.

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { poseModel, samplePoseClip, seekPose } from "../src/shapescript/pose";
import { headAt, steppedKeys } from "../src/shapescript/anime";
import {
  resolveAnimeHead,
  sidePlace,
  type HeadImage,
} from "../src/shapescript/animeHead";
import { isFlatToon, toonOf, applyToon } from "../src/shapescript/toon";
import {
  setTextureAssets,
  type TextureAsset,
} from "../src/shapescript/textures";
import { disposeObject3D } from "../src/shapescript/dispose";
import { shapeScriptToGlb } from "../src/export/glb";

afterEach(() => setTextureAssets(null));

const picture = (
  width: number,
  height: number,
  colour: (x: number, y: number) => [number, number, number],
): TextureAsset => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colour((x + 0.5) / width, (y + 0.5) / height);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  return { width, height, data };
};

/** A synthetic front picture: skin, red eyes and a blue mouth where the QA
 *  script's landmarks say, in shares of the whole picture. */
const FRONT = picture(512, 512, (x, y) => {
  const near = (cx: number, cy: number, rx: number, ry: number) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
  if (near(0.339, 0.593, 0.045, 0.03) || near(0.658, 0.59, 0.045, 0.03))
    return [220, 20, 20];
  if (near(0.5, 0.801, 0.06, 0.02)) return [20, 20, 220];
  return [240, 200, 180];
});
/** A synthetic side picture: skin, a green mark at the eye and a yellow back
 *  of the head. `left` mirrors it. */
const sideOf = (left: boolean): TextureAsset =>
  picture(512, 512, (x0, y) => {
    const x = left ? 1 - x0 : x0;
    if (Math.hypot(x - 0.8, y - 0.35) < 0.05) return [20, 200, 20];
    if (x < 0.2) return [220, 220, 20];
    return [200, 170, 150];
  });
const ASSETS = { "front.png": FRONT, "side.png": sideOf(true) };

const PROFILE =
  "profile 0 0.29 0.05 0.323 0.12 0.315 0.16 0.32 0.207 0.355 0.267 0.4 0.35 0.33 0.49 0.367 0.67 0.39 0.81 0.31 0.95 0.16 1 0.03";
/** The QA's head, a line of `extra` taking the place of the one that says the
 *  same (its first word). */
const HEAD = (extra = "", facing = "left"): string => {
  const base = [
    "width 0.98",
    "depth 1",
    "chin -0.15",
    "eyes x 0.172 y 0.373 size 0.86 tilt 0.016",
    "nose y 0.273 size 0.45",
    "mouth y 0.151 width 1.05 lips 2.3 spread 0.5",
    PROFILE,
    "hair twintails",
    "teeth smile grin",
    "rest smile",
    'front "front.png" crop 0.174 0.38 0.826 0.855 eyes 0.339 0.593 0.658 0.59 mouth 0.5 0.801',
    `side "side.png" crop 0.16 0.027 0.945 0.737 facing ${facing}`,
    "seam 0.48",
    "blend 0.2",
  ];
  const own = extra.split("\n").filter((line) => line.trim() !== "");
  const said = new Set(own.map((line) => line.trim().split(/\s+/)[0]));
  return [
    ...base.filter((line) => !said.has(line.split(/\s+/)[0])),
    ...own,
  ].join("\n");
};
const FACE =
  "face {\nblink none\nkey 0 expression smile\nkey 4 expression calm\nkey 5 mouth a\n}";
const script = (head = HEAD(), face = FACE): string =>
  `rig anime {\nanimeHead {\n${head}\n}\n${face}\n}`;

const build = (
  text: string,
  assets: Record<string, TextureAsset> = ASSETS,
): THREE.Group =>
  astToThreeJS(parseShapeScript(text), {
    textures: assets,
    drawTextures: "mapped",
  });

const meshes = (root: THREE.Object3D): THREE.Mesh[] => {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
  });
  return list;
};
const headOf = (root: THREE.Object3D): THREE.Mesh =>
  meshes(root).find((m) => m.name === "anime head") as THREE.Mesh;
/** The patch meshes, by the name of the node they hang from. */
const patches = (root: THREE.Object3D): Map<string, THREE.Mesh> => {
  const found = new Map<string, THREE.Mesh>();
  root.traverse((o) => {
    if (o.name.startsWith("painted "))
      for (const m of meshes(o)) found.set(o.name, m);
  });
  return found;
};

interface Image {
  data: Uint8Array;
  width: number;
  height: number;
}

/** What a viewer that culls the backs of triangles shows of a model seen from
 *  the front (from +x, looking back, y up, +z to the right): a z-buffered
 *  picture, each pixel the colour of the texture it falls on, or none. */
function seenFromFront(
  root: THREE.Object3D,
  size = 360,
): { colour: (number[] | undefined)[]; z: number[]; width: number } {
  root.updateMatrixWorld(true);
  const head = new THREE.Box3().setFromObject(headOf(root));
  const span = head.max.y - head.min.y;
  const width = size;
  const height = size;
  const scale = size / (span * 1.2);
  const midZ = (head.min.z + head.max.z) / 2;
  const midY = (head.min.y + head.max.y) / 2;
  const depth = new Float64Array(width * height).fill(-Infinity);
  const colour: (number[] | undefined)[] = new Array(width * height);
  const z: number[] = new Array(width * height).fill(NaN);
  const to = (v: THREE.Vector3): [number, number] => [
    width / 2 + (v.z - midZ) * scale,
    height / 2 - (v.y - midY) * scale,
  ];
  for (const mesh of meshes(root)) {
    const material = mesh.material as THREE.MeshStandardMaterial;
    const image = material.map?.image as Image | undefined;
    if (!image) continue;
    const pos = mesh.geometry.getAttribute("position");
    const uv = mesh.geometry.getAttribute("uv");
    const index = mesh.geometry.getIndex() as THREE.BufferAttribute;
    const world = [0, 1, 2].map(() => new THREE.Vector3());
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      ids.forEach((k, j) =>
        (world[j] as THREE.Vector3)
          .fromBufferAttribute(pos, k)
          .applyMatrix4(mesh.matrixWorld),
      );
      const [a, b, c] = world as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const normal = b.clone().sub(a).cross(c.clone().sub(a));
      if (normal.x <= 1e-12) continue; // its back is to the viewer: culled
      const [pa, pb, pc] = [to(a), to(b), to(c)];
      const area =
        (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
      if (Math.abs(area) < 1e-9) continue;
      const [x0, x1] = [
        Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0]))),
        Math.min(width - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0]))),
      ];
      const [y0, y1] = [
        Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1]))),
        Math.min(height - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1]))),
      ];
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const [px, py] = [x + 0.5, y + 0.5];
          const w0 =
            ((pb[0] - px) * (pc[1] - py) - (pb[1] - py) * (pc[0] - px)) / area;
          const w1 =
            ((pc[0] - px) * (pa[1] - py) - (pc[1] - py) * (pa[0] - px)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const at = y * width + x;
          const forward = w0 * a.x + w1 * b.x + w2 * c.x;
          if (forward <= (depth[at] as number)) continue;
          depth[at] = forward;
          const u =
            w0 * uv.getX(ids[0] as number) +
            w1 * uv.getX(ids[1] as number) +
            w2 * uv.getX(ids[2] as number);
          const v =
            w0 * uv.getY(ids[0] as number) +
            w1 * uv.getY(ids[1] as number) +
            w2 * uv.getY(ids[2] as number);
          const col = Math.min(
            image.width - 1,
            Math.floor((u % 1) * image.width),
          );
          const row = Math.min(image.height - 1, Math.floor(v * image.height));
          const k = (row * image.width + col) * 4;
          colour[at] = [
            image.data[k] as number,
            image.data[k + 1] as number,
            image.data[k + 2] as number,
          ];
          z[at] = (x - width / 2) / scale + midZ;
        }
    }
  }
  return { colour, z, width };
}

const count = (
  seen: ReturnType<typeof seenFromFront>,
  test: (c: number[]) => boolean,
  side: -1 | 1 | 0 = 0,
  middle = 0,
): number => {
  let n = 0;
  seen.colour.forEach((c, i) => {
    if (!c || !test(c)) return;
    const z = seen.z[i] as number;
    if (side === 0 || (z - middle) * side > 0) n++;
  });
  return n;
};
const red = (c: number[]) => (c[0] as number) > 180 && (c[1] as number) < 80;
const blue = (c: number[]) => (c[2] as number) > 180 && (c[0] as number) < 80;

const middleOf = (root: THREE.Object3D): number => {
  const box = new THREE.Box3().setFromObject(headOf(root));
  return (box.min.z + box.max.z) / 2;
};

describe("a painted feature's patch is the head's own mesh, wound as it is", () => {
  it("has every triangle facing out of the head, at the edge of a narrow, curved one too", () => {
    for (const says of [
      HEAD(),
      HEAD("width 0.6\nchin 0.8"),
      HEAD("width 1.6"),
    ]) {
      const group = build(script(says));
      group.updateMatrixWorld(true);
      const found = patches(group);
      assert.deepEqual([...found.keys()].sort(), [
        "painted eye left",
        "painted eye right",
        "painted mouth",
      ]);
      // The head's own triangles, each as its corners' coordinates in the
      // order the head winds them (turned to start at the least).
      const head = headOf(group);
      const hu = head.geometry.getAttribute("uv");
      const hi = head.geometry.getIndex() as THREE.BufferAttribute;
      const key = (u: number, v: number): string =>
        `${u.toFixed(6)},${v.toFixed(6)}`;
      const winding = (corners: string[]): string => {
        const first = corners.indexOf([...corners].sort()[0] as string);
        return [0, 1, 2].map((j) => corners[(first + j) % 3]).join(" ");
      };
      const wound = new Set<string>();
      for (let i = 0; i < hi.count; i += 3)
        wound.add(
          winding(
            [0, 1, 2].map((j) =>
              key(hu.getX(hi.getX(i + j)), hu.getY(hi.getX(i + j))),
            ),
          ),
        );
      for (const [name, mesh] of found) {
        const pos = mesh.geometry.getAttribute("position");
        const uv = mesh.geometry.getAttribute("uv");
        const index = mesh.geometry.getIndex() as THREE.BufferAttribute;
        assert.ok(index.count >= 3 * 2 * 8, `${name} has its triangles`);
        for (let i = 0; i < index.count; i += 3) {
          const ids = [0, 1, 2].map((j) => index.getX(i + j));
          for (const k of ids) assert.ok(k < pos.count, "an index of the mesh");
          assert.ok(
            wound.has(winding(ids.map((k) => key(uv.getX(k), uv.getY(k))))),
            `${name}: triangle ${i / 3} is wound as the head's own is`,
          );
        }
      }
      disposeObject3D(group);
    }
  });

  it("is a block of the head's own rows and angles, a hair's breadth above them", () => {
    const group = build(script());
    const head = headOf(group);
    const hp = head.geometry.getAttribute("position");
    const hu = head.geometry.getAttribute("uv");
    const where = new Map<string, number>();
    for (let k = 0; k < hp.count; k++)
      where.set(`${hu.getX(k).toFixed(6)} ${hu.getY(k).toFixed(6)}`, k);
    const height = new THREE.Box3().setFromObject(head);
    const unit = height.max.y - height.min.y;
    group.updateMatrixWorld(true);
    for (const [name, mesh] of patches(group)) {
      const pos = mesh.geometry.getAttribute("position");
      const uv = mesh.geometry.getAttribute("uv");
      const from = new THREE.Vector3();
      const on = new THREE.Vector3();
      let lifted = 0;
      for (let k = 0; k < pos.count; k++) {
        const key = `${uv.getX(k).toFixed(6)} ${uv.getY(k).toFixed(6)}`;
        const h = where.get(key);
        assert.notEqual(
          h,
          undefined,
          `${name}: a vertex with the head's own coordinates`,
        );
        from.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrixWorld);
        on.fromBufferAttribute(hp, h as number).applyMatrix4(head.matrixWorld);
        const gap = from.distanceTo(on) / unit;
        assert.ok(
          gap > 0 && gap < 0.01,
          `${name}: ${gap} of the head's height off it`,
        );
        lifted += gap;
      }
      assert.ok(lifted / pos.count < 0.005, `${name}: lifted only a little`);
    }
    disposeObject3D(group);
  });

  it("winds every cell [a, a + across, a + 1], [a + 1, a + across, a + across + 1]: up, across toward +z, out", () => {
    // (y up, z across, x forward: the cross product of the first two edges
    // is toward +x.) Not judged by any one triangle, so none at the curved
    // edge of a narrow head can be turned the wrong way.
    for (const says of [HEAD(), HEAD("width 0.6\nchin 0.8")]) {
      const group = build(script(says));
      for (const [name, mesh] of patches(group)) {
        const uv = mesh.geometry.getAttribute("uv");
        const index = mesh.geometry.getIndex() as THREE.BufferAttribute;
        let width = 1;
        while (uv.getY(width) === uv.getY(0)) width++;
        const rows = uv.count / width;
        assert.ok(Number.isInteger(rows) && rows > 2 && width > 2, name);
        const wanted: number[] = [];
        for (let r = 0; r < rows - 1; r++)
          for (let c = 0; c < width - 1; c++) {
            const a = r * width + c;
            wanted.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
          }
        assert.deepEqual(Array.from(index.array), wanted, name);
        // And the index is one number to a place, read with `getX` alone.
        assert.equal(index.itemSize, 1);
      }
      disposeObject3D(group);
    }
  });
});

describe("what a viewer that culls backs shows of the face", () => {
  const eyesAndMouth = (t: number, head = HEAD()) => {
    const group = build(script(head));
    poseModel(group, t);
    const seen = seenFromFront(group);
    const middle = middleOf(group);
    const result = {
      left: count(seen, red, -1, middle),
      right: count(seen, red, 1, middle),
      mouth: count(seen, blue),
    };
    disposeObject3D(group);
    return result;
  };

  it("has both painted eyes and the painted mouth at rest (smile at 0)", () => {
    const shown = eyesAndMouth(0);
    assert.ok(shown.left > 40, `left eye ${shown.left}`);
    assert.ok(shown.right > 40, `right eye ${shown.right}`);
    const ratio = shown.left / shown.right;
    assert.ok(ratio > 0.5 && ratio < 2, `the eyes alike (${ratio})`);
    assert.ok(shown.mouth > 30, `mouth ${shown.mouth}`);
  });

  it("keeps both eyes through calm (4) and a vowel (5), with the painted mouth gone", () => {
    for (const t of [4.2, 5.2]) {
      const shown = eyesAndMouth(t);
      assert.ok(shown.left > 40, `left eye at ${t}: ${shown.left}`);
      assert.ok(shown.right > 40, `right eye at ${t}: ${shown.right}`);
      assert.equal(shown.mouth, 0, `no painted mouth at ${t}`);
    }
  });

  it("does so for a narrow head, a wide one and a long chin, the side either way", () => {
    for (const head of [
      HEAD("width 0.7"),
      HEAD("width 1.5"),
      HEAD("chin 0.8"),
      HEAD("", "right"),
    ])
      for (const t of [0, 4.2, 5.2]) {
        const shown = eyesAndMouth(t, head);
        assert.ok(
          shown.left > 25 && shown.right > 25,
          `${shown.left} ${shown.right} at ${t}`,
        );
        if (t === 0) assert.ok(shown.mouth > 15, `mouth ${shown.mouth}`);
      }
  });

  it("loses neither eye of a profile of the QA's, whichever way it is laid", () => {
    const seen = (side: "left" | "right") => eyesAndMouth(0, HEAD("", side));
    assert.ok(seen("left").left > 40 && seen("left").right > 40);
    assert.ok(seen("right").left > 40 && seen("right").right > 40);
  });
});

describe("the eye is shown or hidden, in steps, and never squeezed", () => {
  it("makes keys of a size 1 or hidden and a step of a millisecond between", () => {
    const keys = steppedKeys((t) => t < 1 || t >= 2, [0.5, 1, 2], 3);
    for (const [, value] of keys) assert.ok(value === 1 || value === 0.001);
    for (let i = 1; i < keys.length; i++) {
      const [t0, v0] = keys[i - 1] as [number, number];
      const [t1, v1] = keys[i] as [number, number];
      if (v0 !== v1) assert.ok(t1 - t0 <= 0.0011, `a step at ${t1}`);
    }
    assert.deepEqual(
      keys.map(([, v]) => v),
      [1, 1, 0.001, 0.001, 1, 1],
    );
  });

  it("holds its whole size through a wink's closing, and is hidden while the lid is down", () => {
    const group = build(
      script(
        HEAD(),
        "face {\nblink none\nkey 0 expression smile\nkey 2 wink left\nkey 4 expression happy\n}",
      ),
    );
    const eye = (side: string) =>
      group.getObjectByName(`painted eye ${side}`) as THREE.Object3D;
    for (let t = 1.9; t < 2.6; t += 0.0071) {
      seekPose(group, t);
      const s = eye("left").scale;
      const fine = [1, 0.001].some(
        (k) => Math.abs(s.y - k) < 1e-6 && Math.abs(s.x - s.y) < 1e-6,
      );
      // (Only the step's own millisecond is between.)
      assert.ok(fine || Math.abs(t - 2) < 0.0012, `left eye ${s.y} at ${t}`);
      assert.equal(eye("right").scale.y, 1, "the other side keeps its own");
    }
    seekPose(group, 2.2);
    assert.equal(eye("left").scale.y, 0.001);
    seekPose(group, 3);
    assert.equal(eye("left").scale.y, 1);
    seekPose(group, 4.5);
    assert.equal(
      eye("left").scale.y,
      0.001,
      "a glad (happy) eye shows no open one",
    );
    group.updateMatrixWorld(true);
    disposeObject3D(group);
  });
});

describe("the head and its patches are one brightness", () => {
  it("are flat toons of one colour, with no shade", () => {
    const group = build(script());
    const head = headOf(group);
    const toons = [head, ...patches(group).values()].map((m) =>
      toonOf(m.material as THREE.Material),
    );
    for (const toon of toons) {
      assert.ok(toon && isFlatToon(toon), "flat");
      assert.deepEqual(toon?.shade, [1, 1, 1]);
    }
    const colours = [head, ...patches(group).values()].map((m) =>
      (m.material as THREE.MeshStandardMaterial).color.getHex(),
    );
    assert.equal(new Set(colours).size, 1, "the same base colour (white)");
    disposeObject3D(group);
  });

  it("is lit by no light in the shader, the same for each (no hard shadow)", () => {
    const group = build(script());
    const compiled = [headOf(group), ...patches(group).values()].map((mesh) => {
      const material = mesh.material as THREE.MeshStandardMaterial;
      applyToon(material);
      const shader = {
        uniforms: {} as Record<string, { value: unknown }>,
        fragmentShader:
          "#include <lights_physical_pars_fragment>\n#include <emissivemap_fragment>\n",
        vertexShader: "",
      };
      (material.onBeforeCompile as (s: unknown, r: unknown) => void)(
        shader,
        null,
      );
      return shader;
    });
    for (const shader of compiled) {
      assert.equal(shader.uniforms.toonFlat?.value, 1);
      assert.match(shader.fragmentShader, /toonFlat > 0\.5 \) return;/);
      assert.match(
        shader.fragmentShader,
        /totalEmissiveRadiance \+= diffuseColor\.rgb/,
      );
    }
    // A toon with a shade is as it always was.
    const hair = meshes(group).find((m) => {
      const toon = toonOf(m.material as THREE.Material);
      return toon && !isFlatToon(toon);
    });
    assert.ok(hair, "the hair keeps its cel shading");
    disposeObject3D(group);
  });
});

describe("the side picture, mirrored", () => {
  it("lays a left-facing picture as its mirror facing right", () => {
    const text = (facing: string, file: string) =>
      script(HEAD("", facing).replace('"side.png"', `"${file}"`));
    const crop = "crop 0.16 0.027 0.945 0.737";
    const mirror = "crop 0.055 0.027 0.84 0.737";
    const render = (
      facing: string,
      file: string,
      side: TextureAsset,
      replace: string,
    ) => {
      const group = build(text(facing, file).replace(crop, replace), {
        "front.png": FRONT,
        [file]: side,
      });
      const seen = seenFromFront(group);
      const result = {
        green: count(
          seen,
          (c) => (c[1] as number) > 150 && (c[0] as number) < 80,
        ),
        seen,
      };
      disposeObject3D(group);
      return result;
    };
    const left = render("left", "side.png", sideOf(true), crop);
    const right = render("right", "side2.png", sideOf(false), mirror);
    // The side picture's own marks are seen in profile, not from the front,
    // and the face's front is the same either way.
    assert.equal(left.seen.colour.length, right.seen.colour.length);
    let differ = 0;
    left.seen.colour.forEach((c, i) => {
      const o = right.seen.colour[i];
      if (
        !!c !== !!o ||
        (c && o && Math.abs((c[0] as number) - (o[0] as number)) > 60)
      )
        differ++;
    });
    assert.ok(differ < left.seen.colour.length * 0.06, `differ ${differ}`);
  });

  it("maps a left-facing crop as the mirror of its mirrored crop facing right", () => {
    const parse = (facing: "left" | "right", crop: number[]) =>
      resolveAnimeHead(
        [
          { line: 1, name: "front", tokens: [{ value: "front.png" }] },
          {
            line: 1,
            name: "side",
            tokens: [
              { value: "side.png" },
              { word: "crop" },
              ...crop.map((value) => ({ value })),
              { word: "facing" },
              { word: facing },
            ],
          },
        ],
        () => sideOf(false),
        () => undefined,
      );
    const surface = { at: (y: number, a: number) => headAt(y, a) };
    const left = parse("left", [0.16, 0.027, 0.945, 0.737]);
    const right = parse("right", [0.055, 0.027, 0.84, 0.737]);
    assert.ok(left.side && right.side);
    const a = sidePlace(left, left.side as HeadImage, surface);
    const b = sidePlace(right, right.side as HeadImage, surface);
    for (const [x, y] of [
      [0.1, 0.2],
      [0.3, 0.5],
      [0.6, 0.9],
    ] as const) {
      const [u0, v0] = a(x, y);
      const [u1, v1] = b(x, y);
      assert.ok(Math.abs(u0 - (1 - u1)) < 1e-9, `mirrored across at ${x}`);
      assert.ok(Math.abs(v0 - v1) < 1e-9);
    }
  });
});

describe("what a GLB keeps of the face", () => {
  const parse = (glb: Uint8Array) => {
    const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    const length = view.getUint32(12, true);
    return JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + length)),
    ) as {
      extensionsUsed?: string[];
      images?: unknown[];
      textures?: unknown[];
      materials: {
        doubleSided?: boolean;
        extensions?: Record<string, unknown>;
        pbrMetallicRoughness: { baseColorTexture?: { index: number } };
      }[];
      nodes: { name?: string; matrix?: number[]; mesh?: number }[];
      meshes: { primitives: { material?: number }[] }[];
    };
  };

  it("draws its textures with no back showing, unlit, in an expressive pose", async () => {
    for (const t of [0, 4.2, 5.2]) {
      const json = parse(
        await shapeScriptToGlb(script(), { time: t, textures: ASSETS }),
      );
      const textured = json.materials.filter(
        (m) => m.pbrMetallicRoughness.baseColorTexture,
      );
      assert.ok(textured.length >= 2, "the head's and the patches'");
      for (const m of textured) {
        assert.notEqual(m.doubleSided, true, "backs culled: it must face out");
        assert.ok(
          m.extensions && "KHR_materials_unlit" in m.extensions,
          "unlit",
        );
      }
      assert.ok(json.extensionsUsed?.includes("KHR_materials_unlit"));
      assert.equal(
        json.images?.length,
        2,
        "the head's picture and the patches'",
      );
      const eye = json.nodes.filter((n) => n.name === "painted eye left");
      assert.equal(eye.length, 1);
      // (A node's size is its matrix's: 1 whole, or 0.001 for none.)
      assert.equal(eye[0]?.matrix?.[5] ?? 1, 1, `an open eye at ${t}`);
      const mouth = json.nodes.find((n) => n.name === "painted mouth");
      const shown = (mouth?.matrix?.[5] ?? 1) > 0.5;
      assert.equal(shown, t === 0, `the painted mouth at ${t}`);
    }
  });

  it("writes the eyes' and the mouth's motion as steps of a whole size or none", () => {
    const group = build(
      script(
        HEAD(),
        "face {\nblink none\nkey 0 expression smile\nkey 2 wink left\nkey 4 expression calm\nkey 5 mouth a\n}",
      ),
    );
    const clip = samplePoseClip(group);
    assert.ok(clip);
    const tracks = (clip?.tracks ?? []).filter((t) =>
      t.target.name.startsWith("painted "),
    );
    // (The right eye never moves, so it has no track.)
    assert.deepEqual(tracks.map((t) => t.target.name).sort(), [
      "painted eye left",
      "painted mouth",
    ]);
    for (const track of tracks)
      for (let i = 0; i < track.times.length; i++)
        for (const k of [0, 1, 2]) {
          const s = track.scale?.[i * 3 + k] as number;
          assert.ok(
            Math.abs(s - 1) < 1e-6 || Math.abs(s - 0.001) < 1e-6,
            `${track.target.name} is ${s} at ${track.times[i]}`,
          );
        }
    disposeObject3D(group);
  });
});
