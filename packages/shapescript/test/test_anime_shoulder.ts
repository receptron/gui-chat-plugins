// Two things of an illustrated `animeHead`. The fill under a moving mouth or a
// blinking eye is made of skin, whatever tone it is, and not of the dark hair
// or outline that reaches the rim of it. And `hair shoulder` is one smooth lob
// to just past the shoulders, clear of the face, in the picture's hair colour,
// in place of the bob's stubby locks and the temple locks.

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import {
  bakeHeadAtlases,
  featureRegions,
  frontPlace,
  resolveAnimeHead,
  type HeadLine,
} from "../src/shapescript/animeHead";
import { illustratedHead, toLinear } from "../src/shapescript/animeIllustrated";
import { SHOULDER_END, shoulderHair } from "../src/shapescript/animeShoulder";
import {
  setTextureAssets,
  type TextureAsset,
} from "../src/shapescript/textures";
import { sceneToGlb } from "../src/export/glb";

afterEach(() => setTextureAssets(null));

type Colour = [number, number, number];

const SIZE = 256;
const HAIR: Colour = [28, 18, 34];

const picture = (colour: (x: number, y: number) => Colour): TextureAsset => {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const c = colour((x + 0.5) / SIZE, (y + 0.5) / SIZE);
      data.set([...c, 255], (y * SIZE + x) * 4);
    }
  return { width: SIZE, height: SIZE, data };
};

const headOf = (front: TextureAsset, illustrated: boolean) => {
  const lines: HeadLine[] = [
    {
      line: 1,
      name: "front",
      tokens: [
        { value: "front.png" },
        { word: "eyes" },
        ...[0.38, 0.4, 0.62, 0.4].map((value) => ({ value })),
        { word: "mouth" },
        ...[0.5, 0.7].map((value) => ({ value })),
      ],
    },
    ...(illustrated ? [{ line: 2, name: "illustrated", tokens: [] }] : []),
  ];
  return resolveAnimeHead(
    lines,
    () => front,
    () => {},
  );
};

/** Skin that darkens toward the chin, with dark hair over the outer parts of
 *  the mouth's and the eyes' rims, and a dark jaw line under the mouth. */
const hairNear = (skin: Colour): TextureAsset => {
  const spec = headOf(
    picture(() => skin),
    true,
  );
  assert.ok(spec.front);
  const place = frontPlace(spec, spec.front);
  const region = featureRegions(spec).find((r) => r.name === "mouth");
  assert.ok(region);
  const [, jawRow] = place(0, region.y - region.ry * 1.05);
  const [hairColumn] = place(-region.rz * 0.85, region.y);
  const reach = Math.abs(hairColumn - 0.5);
  return picture((x, y) => {
    if (Math.abs(x - 0.5) > reach) return HAIR;
    if (Math.abs(y - jawRow) < 0.008) return HAIR;
    const shade = 1.04 - 0.14 * y;
    return skin.map((c) => Math.min(255, Math.round(c * shade))) as Colour;
  });
};

/** The pixels of the clean picture well inside a region. */
const inside = (
  spec: ReturnType<typeof headOf>,
  name: "eye" | "mouth",
): { y: number; c: Colour }[] => {
  const head = illustratedHead(spec);
  const { clean, regions } = bakeHeadAtlases(spec, head, [1, 0.84, 0.76], SIZE);
  const out: { y: number; c: Colour }[] = [];
  for (const region of regions.filter((r) => r.name === name))
    for (let row = 0; row < SIZE; row++)
      for (let column = SIZE / 4; column < (SIZE * 3) / 4; column++) {
        const y = 1 - (row + 0.5) / SIZE;
        const angle = Math.PI + ((column + 0.5) / SIZE) * Math.PI * 2;
        const z = head.at(y, angle)[2];
        if (
          Math.hypot((z - region.z) / region.rz, (y - region.y) / region.ry) >=
          0.8
        )
          continue;
        const at = (row * SIZE + column) * 4;
        out.push({
          y,
          c: [...clean.data.slice(at, at + 3)] as Colour,
        });
      }
  return out;
};

describe("the fill under an illustrated face's moving features", () => {
  for (const [tone, skin] of [
    ["pale", [240, 204, 184]],
    ["brown", [166, 112, 82]],
    ["deep", [104, 68, 52]],
  ] as [string, Colour][])
    it(`stays ${tone} skin beside dark hair, and keeps its shading`, () => {
      const spec = headOf(hairNear(skin), true);
      for (const name of ["mouth", "eye"] as const) {
        const pixels = inside(spec, name);
        assert.ok(pixels.length > 100, `${pixels.length} pixels`);
        for (const { c } of pixels)
          c.forEach((value, i) =>
            assert.ok(
              value > (skin[i] as number) * 0.86 &&
                value < (skin[i] as number) * 1.1,
              `${name} of ${tone}: ${c} against ${skin}`,
            ),
          );
      }
      // Still darker toward the chin, as the picture is.
      const pixels = inside(spec, "mouth");
      const ys = pixels.map((p) => p.y);
      const mean = (list: typeof pixels): number =>
        list.reduce((s, p) => s + p.c[0], 0) / list.length;
      const [low, high] = [Math.min(...ys), Math.max(...ys)];
      assert.ok(
        mean(pixels.filter((p) => p.y > high - 0.03)) >
          mean(pixels.filter((p) => p.y < low + 0.03)) + 1,
      );
    });

  it("is only an illustrated head's: another is filled from its rim", () => {
    const spec = headOf(hairNear([240, 204, 184]), false);
    assert.ok(inside(spec, "mouth").some(({ c }) => c[0] < 150));
  });
});

const GOLD = picture((_x, y) => (y < 0.22 ? [200, 160, 40] : [240, 200, 180]));
const build = (lines: string, extra = ""): THREE.Group =>
  astToThreeJS(
    parseShapeScript(`rig anime {\n${extra}\nanimeHead {\n${lines}\n}\n}`),
    { textures: { "front.png": GOLD } },
  );
const FRONT_LINE = 'front "front.png" eyes 0.38 0.4 0.62 0.4 mouth 0.5 0.7';
const meshes = (root: THREE.Object3D): THREE.Mesh[] => {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
  });
  return list;
};
const named = (root: THREE.Object3D, name: string): THREE.Mesh[] =>
  meshes(root).filter((mesh) => mesh.name === name);

const scalp = (y: number, angle: number, lift: number) => {
  const p = illustratedHead(headOf(GOLD, true)).at(y, angle);
  return [p[0] * (1 + lift), p[1], p[2] * (1 + lift)] as Colour;
};
const cut = (length: number) =>
  shoulderHair(scalp, { length, width: 1, depth: 1, lift: 0.048 });
const points = (geometry: THREE.BufferGeometry): THREE.Vector3[] => {
  const position = geometry.getAttribute("position");
  return Array.from({ length: position.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i),
  );
};

describe("`hair shoulder`", () => {
  it("falls to just past the shoulders, widest about the ears", () => {
    const all = points(cut(1));
    const low = Math.min(...all.map((p) => p.y));
    assert.ok(low < SHOULDER_END + 0.03 && low > SHOULDER_END - 0.07, `${low}`);
    const widest = all.reduce((a, p) =>
      Math.abs(p.z) > Math.abs(a.z) ? p : a,
    );
    assert.ok(widest.y > 0.2 && widest.y < 0.6, `widest at ${widest.y}`);
    assert.ok(Math.max(...all.map((p) => p.y)) < 1, "from under the cap");
  });

  it("follows `hairLength`, and leaves no spike at the nape", () => {
    const lowest = (length: number) =>
      Math.min(...points(cut(length)).map((p) => p.y));
    assert.ok(lowest(0.5) > lowest(1) + 0.2);
    assert.ok(lowest(1.4) < lowest(1) - 0.15);
    const back = points(cut(1)).filter((p) => p.x < -0.3);
    const middle = Math.min(
      ...back.filter((p) => Math.abs(p.z) < 0.05).map((p) => p.y),
    );
    const beside = Math.min(
      ...back.filter((p) => Math.abs(p.z) > 0.15).map((p) => p.y),
    );
    assert.ok(middle > beside - 0.03, `${middle} against ${beside}`);
  });

  it("leaves the eyes and mouth clear", () => {
    for (const length of [0.5, 1, 1.4])
      for (const p of points(cut(length)))
        // (From the brows down: above them the locks come in under the cap.)
        if (p.x > 0.08 && p.y < 0.55)
          assert.ok(
            Math.abs(p.z) > (p.y > 0.08 ? 0.28 : 0.15),
            `${p.toArray()}`,
          );
  });

  it("frames each cheek with a lock in front of the ear", () => {
    const all = points(cut(1));
    for (const side of [-1, 1])
      // No gap at the temple, from brow to jaw: hair ahead of the ear.
      for (const y of [0.55, 0.45, 0.3, 0.15])
        assert.ok(
          all.some(
            (p) =>
              Math.abs(p.y - y) < 0.03 &&
              p.x > 0.17 &&
              p.z * side > 0.33 &&
              p.z * side < 0.46,
          ),
          `side ${side} at ${y}`,
        );
    const tip = (length: number) =>
      Math.min(
        ...points(cut(length)).flatMap((p) => (p.x > 0.15 ? [p.y] : [])),
      );
    assert.ok(Math.abs(tip(1) + 0.1) < 0.03, `${tip(1)}`);
    assert.ok(tip(0.5) > tip(1) + 0.08 && tip(1.4) < tip(1) - 0.06);
  });

  it("starts the face locks under the cap", () => {
    for (const p of points(cut(1)))
      if (p.x > 0.02 && p.y > 0.8) {
        const skin = scalp(p.y, Math.atan2(p.z, p.x), 0.02);
        assert.ok(
          Math.hypot(p.x, p.z) < Math.hypot(skin[0], skin[2]),
          `${p.toArray()}`,
        );
      }
  });

  it("has no bulge at the back of the head", () => {
    const back = points(cut(1)).filter((p) => Math.abs(p.z) < 0.03 && p.x < 0);
    const reach = [0.75, 0.65, 0.55, 0.45, 0.35, 0.25, 0.15].map((y) =>
      Math.max(
        ...back.filter((p) => Math.abs(p.y - y) < 0.025).map((p) => -p.x),
      ),
    );
    for (let i = 1; i < reach.length; i++)
      assert.ok(
        Math.abs((reach[i] as number) - (reach[i - 1] as number)) < 0.06,
        `${reach}`,
      );
    assert.ok(Math.max(...reach) < 0.5, `${reach}`);
  });

  it("sweeps the sheet's front corners up into points", () => {
    const corner = Math.min(
      ...points(cut(1))
        .filter((p) => p.x < 0.12 && p.x > 0.05 && Math.abs(p.z) > 0.3)
        .map((p) => p.y),
    );
    assert.ok(corner > SHOULDER_END + 0.05, `${corner}`);
  });

  it("is shaded along its length, plain where it meets the cap", () => {
    const geometry = cut(1);
    const colour = geometry.getAttribute("color");
    const all = points(geometry);
    let [darkest, lightest] = [1, 1];
    all.forEach((p, i) => {
      const red = colour.getX(i);
      if (p.y > 0.65) assert.ok(Math.abs(red - 1) < 1e-6, `${red} at ${p.y}`);
      darkest = Math.min(darkest, red);
      lightest = Math.max(lightest, red);
    });
    assert.ok(darkest < 0.85 && lightest > 1.1, `${darkest} ${lightest}`);
  });

  it("comes out from under the cap low down, and only then takes tone", () => {
    const geometry = cut(1);
    const colour = geometry.getAttribute("color");
    points(geometry).forEach((p, i) => {
      // (Behind the face locks: the sheet and the upper locks.)
      if (p.x > -0.02) return;
      if (p.y > 0.65) {
        const cap = scalp(p.y, Math.atan2(p.z, p.x), 0.03);
        assert.ok(
          Math.hypot(p.x, p.z) < Math.hypot(cap[0], cap[2]),
          `${p.toArray()}`,
        );
      }
      // Hardly any tone yet where it leaves the cap.
      if (p.y > 0.5) {
        const red = colour.getX(i);
        assert.ok(Math.abs(red - 1) < 0.05, `${red} at ${p.y}`);
      }
    });
  });

  it("replaces the temple locks and the bob of an illustrated head", () => {
    const group = build(`${FRONT_LINE}\nillustrated\nhair shoulder`);
    assert.equal(named(group, "shoulder hair").length, 1);
    assert.equal(named(group, "temple lock").length, 0);
    assert.equal(named(group, "illustrated hair").length, 1);
    const hair = named(group, "shoulder hair")[0] as THREE.Mesh;
    const material = hair.material as THREE.MeshStandardMaterial;
    const want = toLinear([200 / 255, 160 / 255, 40 / 255]);
    assert.ok(material.vertexColors);
    // Unshaded where it meets the cap: the picture's hair, made linear once.
    const colour = hair.geometry.getAttribute("color");
    const all = points(hair.geometry);
    const highest = Math.max(...all.map((p) => p.y));
    const top = all.findIndex((p) => p.y === highest);
    [colour.getX(top), colour.getY(top), colour.getZ(top)].forEach((c, i) =>
      assert.ok(
        Math.abs(c - (want[i] as number)) < 0.01,
        `${c} against ${want[i]}`,
      ),
    );
  });

  it("is opt in: the other styles have none of it", () => {
    for (const style of ["", "hair bob", "hair long", "hair twintails"]) {
      const group = build(`${FRONT_LINE}\nillustrated\n${style}`);
      assert.equal(named(group, "shoulder hair").length, 0, style);
      assert.equal(named(group, "temple lock").length, 2, style);
    }
  });

  it("is worn without `illustrated` too, and is written to a GLB", async () => {
    const group = build(`${FRONT_LINE}\nhair shoulder`);
    assert.equal(named(group, "shoulder hair").length, 1);
    assert.ok((await sceneToGlb(group)).byteLength > 0);
  });

  it("is named by the rule that names the styles", () => {
    assert.throws(() => build("hair eyes"), /shoulder/);
  });
});
