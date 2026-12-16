// The cheeks and jaw of an `illustrated` head. What must hold: the outline of
// the front picture is measured in head units and becomes the mesh's own
// width, so two pictures with the same landmarks and other cheeks give other
// heads; a covered side, a mouth, a nose, grain and a dark skin do not upset
// it; a picture with nothing to measure leaves the default head exactly;
// `contour` says it by hand; the profile moves the cheeks without a ridge and
// the middle still follows it; the shape stays where the picture is not drawn,
// and in a GLB read back.

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import {
  frontPlace,
  resolveAnimeHead,
  type AnimeHeadSpec,
  type HeadLine,
} from "../src/shapescript/animeHead";
import { scanContour } from "../src/shapescript/animeFit";
import {
  DEPTH_SHIFT,
  depthShiftOf,
  halfWidthOf,
  illustratedHead,
  sectionHalf,
} from "../src/shapescript/animeIllustrated";
import { curve } from "../src/shapescript/animeMesh";
import { at, defined } from "../src/shapescript/at";
import {
  setTextureAssets,
  type TextureAsset,
} from "../src/shapescript/textures";
import { sceneToGlb } from "../src/export/glb";

afterEach(() => setTextureAssets(null));

type Colour = [number, number, number];

const lines = (text: string): HeadLine[] =>
  text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line, at) => {
      const tokens = line.trim().split(/\s+/);
      const name = tokens.shift() as string;
      return {
        line: at + 1,
        name,
        tokens: tokens.map((token) =>
          /^-?[\d.]+$/.test(token)
            ? { value: Number(token) }
            : token.startsWith('"')
              ? { value: token.slice(1, -1) }
              : { word: token },
        ),
      };
    });

const FRONT_LINE = 'front "front.png" eyes 0.38 0.4 0.62 0.4 mouth 0.5 0.62';
const BLANK: TextureAsset = {
  width: 1,
  height: 1,
  data: new Uint8Array([0, 0, 0, 255]),
};
const resolve = (text: string, asset: TextureAsset = BLANK) => {
  const warnings: string[] = [];
  const spec = resolveAnimeHead(
    lines(text),
    () => asset,
    (words) => warnings.push(words),
  );
  return { spec, warnings };
};

interface Face {
  /** The half width of the drawn outline at a height, in head units. */
  half: (y: number) => number;
  skin?: Colour;
  /** Hair drawn over one cheek, this far in from the outline. */
  covered?: number;
  grain?: number;
  size?: number;
}

/** A front picture with the face's outline where `half` says, laid by the
 *  same landmarks: a dark line round skin on a blue ground, with eyes, a nose
 *  and a mouth. */
function drawn({
  half,
  skin = [240, 204, 184],
  covered = 0,
  grain = 0,
  size = 384,
}: Face): TextureAsset {
  const spec = resolve(FRONT_LINE).spec;
  const place = frontPlace(spec, spec.front as NonNullable<typeof spec.front>);
  const [ox, oy] = place(0, 0);
  const scaleX = place(1, 0)[0] - ox;
  const scaleY = place(0, 1)[1] - oy;
  const data = new Uint8Array(size * size * 4);
  let seed = 11;
  const noise = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647 - 0.5) * 2 * grain;
  };
  for (let row = 0; row < size; row++)
    for (let column = 0; column < size; column++) {
      const z = ((column + 0.5) / size - ox) / scaleX;
      const y = ((row + 0.5) / size - oy) / scaleY;
      const edge = y >= 0 && y <= 0.8 ? half(y) : 0;
      let c: Colour = [50, 70, 120];
      if (Math.abs(z) < edge) c = skin;
      else if (Math.abs(z) < edge + 0.012 && edge > 0) c = [40, 20, 24];
      const eye = Math.hypot((Math.abs(z) - 0.155) / 0.06, (y - 0.43) / 0.04);
      if (eye < 1) c = [30, 40, 60];
      if (Math.abs(z) < 0.085 && Math.abs(y - 0.158) < 0.008) c = [90, 30, 40];
      if (Math.abs(z) < 0.012 && Math.abs(y - 0.285) < 0.01) c = [150, 90, 80];
      if (covered > 0 && z > edge - covered && z < edge + 0.05 && y < 0.5)
        c = [60, 30, 90];
      data.set(
        [...c.map((v) => Math.max(0, Math.min(255, v + noise()))), 255],
        (row * size + column) * 4,
      );
    }
  return { width: size, height: size, data };
}

/** Outlines that are the default head's, times a factor. */
const outline =
  (factor: number) =>
  (y: number): number =>
    sectionHalf(y) * factor;
const NARROW = drawn({ half: outline(0.84) });
const ROUND = drawn({ half: outline(1.2) });

const scan = (asset: TextureAsset) =>
  scanContour(resolve(`${FRONT_LINE}\nillustrated`, asset).spec);

/** The fitted half width against the drawn one, over the rows measured. */
const worstError = (
  asset: TextureAsset,
  half: (y: number) => number,
): number => {
  const fit = scan(asset);
  assert.equal(fit.source, "inferred", fit.reason);
  return Math.max(
    ...fit.points
      .filter(([y]) => y >= 0.07)
      .map(([y, w]) => Math.abs(w - half(y))),
  );
};

describe("the outline read from a front picture", () => {
  it("is the drawn one, narrow or round, with the same landmarks", () => {
    for (const [asset, factor] of [
      [NARROW, 0.84],
      [ROUND, 1.2],
    ] as const) {
      const worst = worstError(asset, outline(factor));
      assert.ok(worst < 0.015, `factor ${factor}: ${worst}`);
    }
    const narrow = curve(scan(NARROW).points)(0.25);
    const round = curve(scan(ROUND).points)(0.25);
    assert.ok(round - narrow > 0.08, `${narrow} against ${round}`);
  });

  it("comes through hair over a cheek, grain and a dark skin", () => {
    for (const face of [
      { covered: 0.06 },
      { grain: 9 },
      { skin: [112, 76, 56] as Colour },
    ]) {
      const worst = worstError(
        drawn({ half: outline(1.1), ...face }),
        outline(1.1),
      );
      assert.ok(worst < 0.025, `${JSON.stringify(face)}: ${worst}`);
    }
  });

  it("is a fallback where there is nothing to go by", () => {
    const flat = (colour: () => Colour): TextureAsset => {
      const data = new Uint8Array(128 * 128 * 4);
      for (let i = 0; i < 128 * 128; i++) data.set([...colour(), 255], i * 4);
      return { width: 128, height: 128, data };
    };
    let seed = 5;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed % 256;
    };
    for (const asset of [
      flat(() => [240, 204, 184]),
      flat(() => [random(), random(), random()]),
    ]) {
      const fit = scan(asset);
      assert.equal(fit.source, "fallback");
      assert.deepEqual(fit.points, []);
      assert.ok(fit.reason);
      const spec = resolve(`${FRONT_LINE}\nillustrated`, asset).spec;
      const before = illustratedHead(spec);
      const after = illustratedHead({ ...spec, fit });
      for (const y of before.rows)
        for (const angle of [0, 0.7, 1.57, 3])
          assert.deepEqual(after.at(y, angle), before.at(y, angle));
    }
  });
});

const fitted = (spec: AnimeHeadSpec): AnimeHeadSpec => ({
  ...spec,
  fit: scanContour(spec),
});

describe("a fitted head", () => {
  const spec = resolve(`${FRONT_LINE}\nillustrated`, ROUND).spec;

  it("is as wide as its drawing, and rounds off over the crown", () => {
    const head = illustratedHead(fitted(spec));
    for (const y of [0.1, 0.2, 0.3])
      assert.ok(
        Math.abs(head.at(y, Math.PI / 2)[2] - outline(1.2)(y)) < 0.015,
        `at ${y}`,
      );
    const side = (y: number): number => head.at(y, Math.PI / 2)[2];
    assert.ok(side(0.866) < side(0.68) && side(0.95) < side(0.866));
  });

  it("does not multiply `width` into a measured outline again", () => {
    // A wider `width` lays the same picture wider: the head follows it once.
    const wide = resolve(`${FRONT_LINE}\nwidth 1.2\nillustrated`, NARROW).spec;
    const unit = resolve(`${FRONT_LINE}\nillustrated`, NARROW).spec;
    const ratio =
      halfWidthOf(fitted(wide))(0.25) / halfWidthOf(fitted(unit))(0.25);
    assert.ok(Math.abs(ratio - 1.2) < 0.04, `${ratio}`);
  });

  const PROFILE =
    "profile 0 0.3 0.2 0.42 0.26 0.41 0.285 0.5 0.31 0.41 0.4 0.42 0.7 0.36 1 0";

  it("follows its profile broadly at the cheek and exactly in the middle", () => {
    const shaped = fitted(
      resolve(`${FRONT_LINE}\nillustrated\n${PROFILE}`, ROUND).spec,
    );
    const shift = depthShiftOf(shaped);
    let last = shift(0);
    for (let y = 0.005; y <= 1; y += 0.005) {
      assert.ok(Math.abs(shift(y)) <= DEPTH_SHIFT + 1e-3);
      assert.ok(Math.abs(shift(y) - last) < 0.006, `a step at ${y}`);
      last = shift(y);
    }
    assert.ok(shift(0.2) > 0.01, `${shift(0.2)}`);
    // The nose's spike is not carried out to the cheeks.
    assert.ok(Math.abs(shift(0.285) - (shift(0.24) + shift(0.33)) / 2) < 0.008);
    const head = illustratedHead(shaped);
    for (const y of [0.2, 0.285, 0.4])
      assert.ok(
        Math.abs(
          head.at(y, 0)[0] - curve(defined(shaped.profile, "a profile"))(y),
        ) < 0.005,
        `the profile at ${y}`,
      );
    // Unfitted, nothing moves.
    const unfitted = { ...shaped };
    delete unfitted.fit;
    assert.equal(depthShiftOf(unfitted)(0.2), 0);
  });
});

/** A slim illustrated face's half widths, measured on its drawing. */
const SLIM: [number, number][] = [
  [0, 0.002],
  [0.037, 0.076],
  [0.074, 0.129],
  [0.111, 0.174],
  [0.148, 0.209],
  [0.185, 0.23],
  [0.222, 0.245],
  [0.259, 0.256],
  [0.296, 0.267],
  [0.333, 0.278],
  [0.37, 0.287],
  [0.407, 0.294],
];

/** A mesh's half width at a height, from where its triangles cross it. */
const halfAt = (mesh: THREE.Mesh, height: number): number => {
  const box = new THREE.Box3().setFromObject(mesh);
  const unit = box.max.y - box.min.y;
  const level = box.min.y + height * unit;
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  const count = index ? index.count : position.count;
  const corner = (i: number): THREE.Vector3 =>
    new THREE.Vector3()
      .fromBufferAttribute(position, index ? index.getX(i) : i)
      .applyMatrix4(mesh.matrixWorld);
  let most = 0;
  for (let i = 0; i < count; i += 3) {
    const corners = [corner(i), corner(i + 1), corner(i + 2)];
    corners.forEach((a, k) => {
      const b = at(corners, (k + 1) % 3);
      if ((a.y - level) * (b.y - level) > 0 || a.y === b.y) return;
      const z = a.z + ((b.z - a.z) * (level - a.y)) / (b.y - a.y);
      most = Math.max(most, Math.abs(z) / unit);
    });
  }
  return most;
};

describe("a slim face's mesh, read back from a GLB", () => {
  const read = async (): Promise<THREE.Mesh> => {
    const asset = drawn({ half: curve(SLIM), size: 512 });
    const glb = await sceneToGlb(build(rig(), asset, false));
    const { scene } = await new GLTFLoader().parseAsync(
      glb.buffer.slice(
        glb.byteOffset,
        glb.byteOffset + glb.byteLength,
      ) as ArrayBuffer,
      "",
    );
    return headOf(scene);
  };

  it("has its drawing's widths, a gentle temple and a round crown", async () => {
    const head = await read();
    for (const [y, half] of SLIM.slice(2))
      assert.ok(
        Math.abs(halfAt(head, y) - half) < 0.016,
        `at ${y}: ${halfAt(head, y)} against ${half}`,
      );
    const heights = Array.from({ length: 90 }, (_, i) => 0.05 + i * 0.01);
    const halves = heights.map((y) => halfAt(head, y));
    const top = halves.indexOf(Math.max(...halves));
    assert.ok(at(heights, top) >= 0.56 && at(heights, top) <= 0.66);
    assert.ok(at(halves, top) < 0.355, `${at(halves, top)}`);
    // Up to the broadest, then in: one swell, with no shoulder or wave.
    for (let i = 1; i < halves.length; i++) {
      const step = at(halves, i) - at(halves, i - 1);
      assert.ok(i <= top ? step > -0.002 : step < 0.002, `${heights[i]}`);
      if (at(heights, i) > 0.2 && at(heights, i) < 0.75)
        assert.ok(Math.abs(step) < 0.008, `a step at ${heights[i]}: ${step}`);
    }
  });

  it("smooths a sharp step in a drawn outline", () => {
    const step = (y: number): number =>
      curve(SLIM)(y) + (y > 0.19 && y < 0.24 ? 0.022 : 0);
    const fit = scan(drawn({ half: step, size: 512 }));
    assert.equal(fit.source, "inferred", fit.reason);
    const slopes = fit.points
      .slice(1)
      .map(
        ([y, w], i) => (w - at(fit.points, i)[1]) / (y - at(fit.points, i)[0]),
      );
    for (let i = 1; i < slopes.length; i++)
      assert.ok(at(slopes, i) <= at(slopes, i - 1) + 1e-9);
    assert.ok(slopes.every((s) => s >= 0));
  });
});

describe("`contour`", () => {
  const CONTOUR = "contour 0.05 0.12 0.2 0.33 0.35 0.41";

  it("says the outline by hand, over the picture's", () => {
    const { spec, warnings } = resolve(
      `${FRONT_LINE}\nillustrated\nwidth 1.3\n${CONTOUR}`,
      NARROW,
    );
    assert.deepEqual(warnings, []);
    const half = halfWidthOf({
      ...spec,
      fit: { source: "explicit", points: defined(spec.contour, "a contour") },
    });
    assert.ok(Math.abs(half(0.2) - 0.33) < 1e-9);
    assert.ok(Math.abs(half(0.35) - 0.41) < 1e-9);
  });

  it("refuses what is not an outline", () => {
    for (const bad of [
      "contour 0.1 0.2",
      "contour 0.1 0.2 0.3",
      "contour 0.2 0.2 0.1 0.3",
      "contour 0.1 0.2 0.1 0.3",
      "contour 0.1 0.9 0.2 0.3",
      "contour 0.1 0 0.2 0.3",
      "contour 0.1 0.2 1.2 0.3",
    ])
      assert.throws(
        () => resolve(`${FRONT_LINE}\nillustrated\n${bad}`),
        /contour/,
        bad,
      );
  });

  it("needs `illustrated`, and keeps the shape without a picture", () => {
    const plain = resolve(`${FRONT_LINE}\n${CONTOUR}`);
    assert.equal(plain.spec.contour, undefined);
    assert.match(plain.warnings.join(" "), /contour.*illustrated/);
    assert.ok(resolve(`illustrated\n${CONTOUR}`).spec.contour);
  });
});

const rig = (more = ""): string =>
  `rig anime {\nanimeHead {\n${FRONT_LINE}\nillustrated\n${more}\n}\n}`;
const build = (
  script: string,
  asset: TextureAsset,
  drawTextures?: false,
): THREE.Group =>
  astToThreeJS(parseShapeScript(script), {
    textures: { "front.png": asset },
    ...(drawTextures === false ? { drawTextures } : {}),
  });
const headOf = (root: THREE.Object3D): THREE.Mesh => {
  let found: THREE.Mesh | undefined;
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    if (o.name === "anime head" || o.name === "anime_head")
      found = o as THREE.Mesh;
  });
  assert.ok(found, "a head");
  return found;
};
const widthOf = (mesh: THREE.Object3D): number =>
  new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3()).z;
/** The head's width low on the jaw, as a share of its height. */
const jawOf = (mesh: THREE.Mesh): number => {
  const box = new THREE.Box3().setFromObject(mesh);
  const unit = box.max.y - box.min.y;
  const position = mesh.geometry.getAttribute("position");
  const point = new THREE.Vector3();
  let most = 0;
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    const y = (point.y - box.min.y) / unit;
    if (y > 0.19 && y < 0.23) most = Math.max(most, Math.abs(point.z) / unit);
  }
  return most;
};

describe("the fitted mesh", () => {
  it("differs by the drawing, and says what it came from", () => {
    const narrow = build(rig(), NARROW);
    const round = build(rig(), ROUND);
    assert.ok(jawOf(headOf(round)) - jawOf(headOf(narrow)) > 0.06);
    const said = (group: THREE.Group): string =>
      at(sceneInfoOf(group).headShapes ?? [], 0);
    assert.match(said(round), /inferred.*contour 0\./);
    assert.match(
      said(build(rig("contour 0.1 0.2 0.3 0.35"), ROUND)),
      /explicit/,
    );
    assert.match(said(build(rig(), BLANK)), /fallback/);
    assert.equal(
      sceneInfoOf(build("rig anime { animeHead { width 1.1 } }", BLANK))
        .headShapes,
      undefined,
    );
  });

  it("keeps its shape where the picture is not drawn, and in a GLB", async () => {
    const textured = headOf(build(rig(), ROUND));
    const bare = build(rig(), ROUND, false);
    assert.ok(Math.abs(jawOf(headOf(bare)) - jawOf(textured)) < 1e-6);
    const glb = await sceneToGlb(bare);
    const { scene } = await new GLTFLoader().parseAsync(
      glb.buffer.slice(
        glb.byteOffset,
        glb.byteOffset + glb.byteLength,
      ) as ArrayBuffer,
      "",
    );
    const read = headOf(scene);
    assert.ok(Math.abs(jawOf(read) - jawOf(textured)) < 1e-4);
    assert.ok(Math.abs(widthOf(read) - widthOf(headOf(bare))) < 1e-4);
  });

  it("keeps ears and the eye and mouth patches on the new surface", () => {
    const group = build(rig("ears size 1\nhair shoulder"), ROUND);
    const head = headOf(group);
    for (const name of ["painted mouth", "painted eye left"]) {
      const patch = group.getObjectByName(name);
      assert.ok(patch, name);
      const box = new THREE.Box3().setFromObject(patch);
      assert.ok(box.max.x <= new THREE.Box3().setFromObject(head).max.x + 0.01);
    }
  });
});
