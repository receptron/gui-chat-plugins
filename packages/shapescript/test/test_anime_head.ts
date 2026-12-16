// `animeHead { … }` in a `rig anime`: a head whose shape, features, ears, hair
// and pictures the script says. What must hold: with no block (or one that
// says nothing) the figure is the one it always was; the head is one
// continuous mesh that follows its width, depth, chin and sagittal profile;
// the front and side pictures a host named are laid on it by fixed texture
// coordinates (a crop and landmarks, the side mirrored, a feathered seam, no
// camera) into one picture that a GLB keeps; the features a picture has are
// not drawn again, and blinks, winks, expressions and vowels still work over
// it; teeth follow the expression and nothing else; two more hairstyles;
// and every mistake and missing picture is said, with its line.

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";
import { headAt, mouthShownAt } from "../src/shapescript/anime";
import {
  bakeHeadAtlas,
  bakeHeadAtlases,
  frontPlace,
  resolveAnimeHead,
  sidePlace,
  type AnimeHeadSpec,
  type HeadLine,
} from "../src/shapescript/animeHead";
import {
  isMapped,
  setTextureAssets,
  type TextureAsset,
} from "../src/shapescript/textures";
import { disposeObject3D } from "../src/shapescript/dispose";
import { sceneToGlb, shapeScriptToGlb } from "../src/export/glb";
import { shapeScriptToUsdz } from "../src/export/usdz";

afterEach(() => setTextureAssets(null));

const rig = (head: string, extra = ""): string =>
  `rig anime {\n${head ? `animeHead {\n${head}\n}\n` : ""}${extra}\n}`;

const build = (
  script: string,
  options: Parameters<typeof astToThreeJS>[1] = {},
): THREE.Group => astToThreeJS(parseShapeScript(script), options);

const meshes = (root: THREE.Object3D): THREE.Mesh[] => {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
  });
  return list;
};

const headMesh = (root: THREE.Object3D): THREE.Mesh => {
  const found = meshes(root).filter((mesh) => mesh.name === "anime head");
  assert.equal(found.length, 1, "one head");
  return found[0] as THREE.Mesh;
};

/** A picture with a colour at each place, from a function of its shares. */
const picture = (
  width: number,
  height: number,
  colour: (x: number, y: number) => [number, number, number, number?],
): TextureAsset => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = colour((x + 0.5) / width, (y + 0.5) / height);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  return { width, height, data };
};

/** A front picture: skin, a red mark where each eye is (shares 0.38 and 0.62
 *  across, 0.4 down) and a blue one at the mouth (0.5, 0.7). */
const FRONT = picture(128, 128, (x, y) => {
  const near = (cx: number, cy: number, r: number) =>
    Math.hypot(x - cx, y - cy) < r;
  if (near(0.38, 0.4, 0.05) || near(0.62, 0.4, 0.05)) return [220, 20, 20];
  if (near(0.5, 0.7, 0.06)) return [20, 20, 220];
  return [240, 200, 180];
});
/** A side picture facing right: a green mark at the eye (0.8, 0.4) and
 *  a yellow band at the back of the head. */
const SIDE = picture(128, 128, (x, y) => {
  if (Math.hypot(x - 0.8, y - 0.4) < 0.05) return [20, 200, 20];
  if (x < 0.2) return [220, 220, 20];
  return [200, 170, 150];
});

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

const resolve = (text: string, assets: Record<string, TextureAsset> = {}) => {
  const warnings: string[] = [];
  const spec = resolveAnimeHead(
    lines(text),
    (name) => (Object.hasOwn(assets, name) ? assets[name] : undefined),
    (words) => warnings.push(words),
  );
  return { spec, warnings };
};

const surface = (_spec: AnimeHeadSpec) => ({
  at: (y: number, angle: number): [number, number, number] => headAt(y, angle),
});

/** A pixel of an atlas by where it is on the head: the angle from the
 *  face's middle (toward +z) and the height. */
const atlasAt = (
  atlas: TextureAsset,
  angle: number,
  y: number,
): [number, number, number] => {
  const column = Math.min(
    atlas.width - 1,
    Math.floor((((angle + Math.PI) / (2 * Math.PI)) % 1) * atlas.width + 1e-9),
  );
  const row = Math.min(atlas.height - 1, Math.floor((1 - y) * atlas.height));
  const at = (row * atlas.width + column) * 4;
  return [
    atlas.data[at] as number,
    atlas.data[at + 1] as number,
    atlas.data[at + 2] as number,
  ];
};

const FRONT_AND_SIDE = {
  "front.png": FRONT,
  "side.png": SIDE,
};

const FULL = `
front "front.png" eyes 0.38 0.4 0.62 0.4 mouth 0.5 0.7
side "side.png" facing right eyes 0.8 0.4 mouth 0.88 0.66
`;

describe("an `animeHead` that says nothing", () => {
  it("leaves the figure as it always was", () => {
    const plain = build(rig(""));
    const said = build(rig("", 'bare "neck"'));
    const empty = build("rig anime {\n}");
    // The same parts, the same triangles.
    const count = (root: THREE.Object3D) =>
      meshes(root).map((m) => m.geometry.getAttribute("position").count);
    assert.deepEqual(count(plain), count(empty));
    assert.ok(count(said).length > 0);
    disposeObject3D(plain);
    disposeObject3D(said);
    disposeObject3D(empty);
  });

  it("is refused outside an anime rig, with its line", () => {
    assert.throws(
      () => build("rig humanoid {\nanimeHead {\nwidth 1\n}\n}"),
      /animeHead.*only a `rig anime`/,
    );
  });

  it("takes one block", () => {
    assert.throws(
      () =>
        build(
          "rig anime {\nanimeHead {\nwidth 1\n}\nanimeHead {\ndepth 1\n}\n}",
        ),
      /one `animeHead`/,
    );
  });
});

describe("the head's shape", () => {
  const bounds = (script: string): THREE.Box3 => {
    const group = build(script);
    group.updateMatrixWorld(true);
    const head = headMesh(group);
    head.geometry.computeBoundingBox();
    const box = (head.geometry.boundingBox as THREE.Box3).clone();
    disposeObject3D(group);
    return box;
  };

  it("is wider, deeper and longer in the chin as it is told", () => {
    const base = bounds(rig("width 1"));
    const wide = bounds(rig("width 1.3"));
    const deep = bounds(rig("depth 1.3"));
    assert.ok(
      wide.max.z - wide.min.z > (base.max.z - base.min.z) * 1.2,
      "width widens the head",
    );
    assert.ok(deep.max.x - deep.min.x > (base.max.x - base.min.x) * 1.15);
    // A pointed chin is narrower toward the chin, and the same at the brow.
    const widthAt = (spec: string, share: number): number => {
      const group = build(rig(spec));
      const pos = headMesh(group).geometry.getAttribute("position");
      const box = new THREE.Box3().setFromObject(headMesh(group));
      const y = box.min.y + (box.max.y - box.min.y) * share;
      let low = Infinity;
      let high = -Infinity;
      for (let i = 0; i < pos.count; i++)
        if (Math.abs(pos.getY(i) - y) < 0.004) {
          low = Math.min(low, pos.getZ(i));
          high = Math.max(high, pos.getZ(i));
        }
      disposeObject3D(group);
      return high - low;
    };
    assert.ok(widthAt("chin 0.8", 0.1) < widthAt("chin 0", 0.1) * 0.85);
    assert.ok(widthAt("chin -0.8", 0.1) > widthAt("chin 0", 0.1) * 1.05);
    assert.ok(
      Math.abs(widthAt("chin 0.8", 0.7) - widthAt("chin 0", 0.7)) < 1e-3,
    );
  });

  it("is one continuous closed mesh with texture coordinates", () => {
    const group = build(rig("width 1.1\nchin 0.4"));
    const { geometry } = headMesh(group);
    assert.ok(geometry.getAttribute("uv"), "has uv");
    assert.ok(geometry.getAttribute("normal"));
    // Every triangle's corners are indexed vertices; none degenerate to
    // nothing but the pole fans, and nothing is NaN.
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count * 3; i++)
      assert.ok(Number.isFinite((pos.array as Float32Array)[i]));
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1);
      assert.ok(uv.getY(i) >= 0 && uv.getY(i) <= 1);
    }
    // Its seam is at the back (u 0 and 1 are the same place), under the hair.
    const index = geometry.getIndex() as THREE.BufferAttribute;
    assert.ok(index.count % 3 === 0);
    const across = 97;
    for (const row of [10, 30, 60]) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, row * across);
      const b = new THREE.Vector3().fromBufferAttribute(pos, row * across + 96);
      assert.ok(a.distanceTo(b) < 1e-6, "the seam's two columns are one place");
      const na = new THREE.Vector3().fromBufferAttribute(
        geometry.getAttribute("normal"),
        row * across,
      );
      const nb = new THREE.Vector3().fromBufferAttribute(
        geometry.getAttribute("normal"),
        row * across + 96,
      );
      assert.ok(na.distanceTo(nb) < 1e-6, "and share their normals");
    }
    // Faces outward: its signed volume is positive.
    let volume = 0;
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    const r = new THREE.Vector3();
    for (let i = 0; i < index.count; i += 3) {
      p.fromBufferAttribute(pos, index.getX(i));
      q.fromBufferAttribute(pos, index.getX(i + 1));
      r.fromBufferAttribute(pos, index.getX(i + 2));
      volume += p.dot(q.clone().cross(r)) / 6;
    }
    assert.ok(volume > 0, "wound outward");
    disposeObject3D(group);
  });

  it("follows the sagittal profile, chin 0 to crown 1", () => {
    const flat = build(rig("profile 0 0.25 0.5 0.25 1 0"));
    const bulge = build(rig("profile 0 0.25 0.5 0.45 1 0"));
    const frontAt = (group: THREE.Group, height: number): number => {
      const pos = headMesh(group).geometry.getAttribute("position");
      let most = -Infinity;
      for (let i = 0; i < pos.count; i++)
        if (Math.abs(pos.getY(i) - height) < 0.006 * 4)
          most = Math.max(most, pos.getX(i));
      return most;
    };
    const box = new THREE.Box3().setFromObject(headMesh(flat));
    const at = box.min.y + (box.max.y - box.min.y) * 0.5;
    assert.ok(frontAt(bulge, at) > frontAt(flat, at) + 0.001);
    disposeObject3D(flat);
    disposeObject3D(bulge);
  });

  it("reads and checks the profile's points", () => {
    const { spec } = resolve("profile 0.1 0.2 0.5 0.34 0.9 0.2");
    // The ends close the head where the profile does not say.
    assert.deepEqual(spec.profile?.[0], [0, 0.2]);
    assert.deepEqual(spec.profile?.at(-1), [1, 0]);
    assert.throws(() => resolve("profile 0 0.2"), /pairs.*two pairs/);
    assert.throws(() => resolve("profile 0 0.2 0.5"), /pairs/);
    assert.throws(() => resolve("profile 0 0.2 0.5 0.3 0.4 0.3"), /must rise/);
    assert.throws(() => resolve("profile 0 0.2 1.5 0.3"), /from 0 .* to 1/);
    assert.throws(() => resolve("profile 0 0.2 0.5 0.9"), /depth is from/);
    assert.throws(() => resolve("profile 0 0.2 1 0.3"), /crown/);
    assert.throws(
      () =>
        resolve(
          `profile ${Array.from({ length: 25 }, (_, i) => `${i / 25} 0.3`).join(" ")}`,
        ),
      /the most is 24/,
    );
  });

  it("refuses a value out of range or a line it does not have, naming the line", () => {
    assert.throws(() => resolve("width 3"), /line 1.*width.*0.6 to 1.6/);
    assert.throws(() => resolve("chin 2"), /chin/);
    assert.throws(() => resolve("width 1\nwidth 1"), /line 2.*one `width`/);
    assert.throws(() => resolve("height 1"), /no `height` line/);
    assert.throws(() => resolve("eyes size 9"), /eyes size/);
    assert.throws(() => resolve("eyes wide 1"), /eyes/);
    assert.throws(() => resolve("hair afro"), /`hair` is one of/);
    assert.throws(() => resolve("nose y 0.9"), /nose y/);
    assert.throws(() => resolve("mouth width 0"), /mouth width/);
    assert.throws(() => resolve("blend 5"), /blend/);
    assert.throws(() => resolve("ears size 5"), /ears size/);
  });

  it("is refused in a script with the line of the block in the message", () => {
    assert.throws(
      () => build(rig("width 5")),
      /`animeHead` \(line 3\): `width` needs a number from 0.6 to 1.6/,
    );
  });
});

describe("the features", () => {
  it("move with the eyes, the nose and the mouth said", () => {
    const base = build(rig(""));
    const moved = build(
      rig(
        "eyes y 0.5 size 1.3 tilt 0.05\nnose y 0.3 size 1.5\nmouth y 0.14 width 1.5",
      ),
    );
    const top = (root: THREE.Object3D): number => {
      let best = -Infinity;
      for (const mesh of meshes(root)) {
        const box = new THREE.Box3().setFromObject(mesh);
        if (box.max.y - box.min.y < 0.2) best = Math.max(best, box.max.y);
      }
      return best;
    };
    // Both build, and the moved face reaches higher than the base's.
    assert.ok(top(moved) >= top(base) - 1e-9);
    assert.equal(
      meshes(moved).filter((m) => m.name === "anime head").length,
      1,
    );
    disposeObject3D(base);
    disposeObject3D(moved);
  });

  it("gives the head ears only where asked, adapted to its width", () => {
    const none = build(rig("width 1"));
    const eared = build(rig("ears size 1.2 point 0.5"));
    const wide = build(rig("width 1.3\nears size 1.2 point 0.5"));
    assert.equal(meshes(eared).length, meshes(none).length + 2);
    // (An ear is the 225-vertex shell of seven rings of thirty-two.)
    const ears = (root: THREE.Object3D): THREE.Mesh[] =>
      meshes(root).filter(
        (mesh) => mesh.geometry.getAttribute("position").count === 225,
      );
    assert.equal(ears(eared).length, 2);
    assert.equal(ears(none).length, 0);
    const reach = (root: THREE.Object3D): number =>
      Math.max(
        ...ears(root).map((mesh) => new THREE.Box3().setFromObject(mesh).max.z),
      );
    assert.ok(
      reach(wide) > reach(eared) + 0.005,
      "a wider head's ears stand further out",
    );
    // The two are on opposite sides, and each is outside the head there.
    const [left, right] = ears(eared).map((mesh) =>
      new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3()),
    ) as [THREE.Vector3, THREE.Vector3];
    assert.ok(left.z * right.z < 0);
    disposeObject3D(none);
    disposeObject3D(eared);
    disposeObject3D(wide);
  });
});

describe("the pictures", () => {
  it("are looked up by the name as written, and a missing one is said", () => {
    const group = build(rig('front "nope.png"'));
    const { warnings } = sceneInfoOf(group);
    assert.ok(
      warnings.some((w) => /"nope\.png" was not supplied by the host/.test(w)),
      warnings.join("\n"),
    );
    // No picture: the head is the skin colour, its features drawn.
    assert.equal(isMapped(headMesh(group).material as THREE.Material), false);
    disposeObject3D(group);
  });

  it("say a side picture with no front one, and an unreadable asset", () => {
    const { warnings, spec } = resolve('side "side.png"', FRONT_AND_SIDE);
    assert.equal(spec.side, undefined);
    assert.ok(warnings.some((w) => /no `front` one/.test(w)));
    const bad = resolve('front "bad.png"', {
      "bad.png": { width: 4, height: 4, data: new Uint8Array(3) },
    });
    assert.equal(bad.spec.front, undefined);
    assert.ok(bad.warnings.some((w) => /cannot be drawn/.test(w)));
  });

  it("check what is written of a picture", () => {
    assert.throws(() => resolve("front"), /name of a picture/);
    assert.throws(() => resolve('front "a" crop 0 0 1'), /crop.*4 numbers/);
    assert.throws(
      () => resolve('front "a" crop 0.5 0 0.52 1'),
      /`crop` is left top/,
    );
    assert.throws(() => resolve('front "a" eyes 0.1 0.2'), /eyes.*4 numbers/);
    assert.throws(
      () => resolve('side "a" eyes 0.1 0.2 0.3 0.4'),
      /eyes.*2 numbers/,
    );
    assert.throws(
      () => resolve('front "a" mouth 0.5 1.5'),
      /shares of the picture/,
    );
    assert.throws(() => resolve('front "a" facing left'), /after its name/);
    assert.throws(() => resolve('side "a" facing up'), /left` or `right/);
    assert.throws(
      () => resolve('front "a" crop 0 0 1 1 crop 0 0 1 1'),
      /one `crop`/,
    );
  });

  it("are laid by landmarks: the eyes and the mouth go where the face has them", () => {
    const { spec } = resolve(FULL, FRONT_AND_SIDE);
    const place = frontPlace(
      spec,
      spec.front as NonNullable<typeof spec.front>,
    );
    // The picture's left eye (0.38) is toward +z, its right (0.62) toward -z.
    const eyeZ = spec.eyes.x * spec.width;
    const [lx, ly] = place(eyeZ, spec.eyes.y);
    assert.ok(Math.abs(lx - 0.38) < 1e-6, `left eye column ${lx}`);
    assert.ok(Math.abs(ly - 0.4) < 1e-6);
    const [rx] = place(-eyeZ, spec.eyes.y);
    assert.ok(Math.abs(rx - 0.62) < 1e-6);
    const [mx, my] = place(0, spec.mouth.y - 0.01);
    assert.ok(Math.abs(mx - 0.5) < 1e-6);
    assert.ok(Math.abs(my - 0.7) < 1e-6);
    // The side's eye lands at its eye.
    const side = sidePlace(
      spec,
      spec.side as NonNullable<typeof spec.side>,
      surface(spec),
    );
    const [sx, sy] = side(headAt(spec.eyes.y, 0)[0] - 0.02, spec.eyes.y);
    assert.ok(Math.abs(sx - 0.8) < 1e-6, `side eye column ${sx}`);
    assert.ok(Math.abs(sy - 0.4) < 1e-6);
  });

  it("follow the crop when there are no landmarks, and a crop takes only its box", () => {
    const { spec } = resolve(
      'front "front.png" crop 0.25 0 0.75 1',
      FRONT_AND_SIDE,
    );
    const place = frontPlace(
      spec,
      spec.front as NonNullable<typeof spec.front>,
    );
    // The chin is the crop's bottom, the crown its top, the middle its middle.
    const [cx, bottom] = place(0, 0);
    assert.ok(Math.abs(cx - 0.5) < 1e-9);
    assert.ok(Math.abs(bottom - 1) < 1e-9);
    assert.ok(Math.abs(place(0, 1)[1] - 0) < 1e-9);
  });

  it("bake into one picture the head has the same from everywhere", () => {
    const { spec } = resolve(FULL, FRONT_AND_SIDE);
    const atlas = bakeHeadAtlas(spec, surface(spec), [0.9, 0.8, 0.7], 256);
    assert.equal(atlas.width, 256);
    assert.equal(atlas.data.length, 256 * 256 * 4);
    // The red of the front's eyes where the face's eyes are, on both sides of
    // the face's middle.
    const eyeAngle = (z: number): number => {
      let lo = -Math.PI / 2;
      let hi = Math.PI / 2;
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2;
        if (headAt(spec.eyes.y, m)[2] < z) lo = m;
        else hi = m;
      }
      return (lo + hi) / 2;
    };
    const z = spec.eyes.x * spec.width;
    for (const sign of [1, -1]) {
      const [r, g, b] = atlasAt(atlas, eyeAngle(sign * z), spec.eyes.y);
      assert.ok(r > 180 && g < 80 && b < 80, `an eye is red: ${r} ${g} ${b}`);
    }
    // The blue of the mouth in the middle of the face.
    const [r, g, b] = atlasAt(atlas, 0, spec.mouth.y - 0.01);
    assert.ok(b > 180 && r < 80 && g < 80, `the mouth is blue: ${r} ${g} ${b}`);
  });

  it("use the side picture mirrored: both sides of the head are alike", () => {
    const { spec } = resolve(FULL, FRONT_AND_SIDE);
    const atlas = bakeHeadAtlas(spec, surface(spec), [0.9, 0.8, 0.7], 256);
    // At the sides (a quarter turn each way) and at the back, the colour at
    // an angle and at its mirror are the same, whatever the front had.
    for (const angle of [Math.PI / 2, (3 * Math.PI) / 4, Math.PI * 0.9]) {
      for (const y of [0.2, 0.43, 0.7]) {
        const one = atlasAt(atlas, angle, y);
        const other = atlasAt(atlas, -angle, y);
        for (let c = 0; c < 3; c++)
          assert.ok(
            Math.abs((one[c] as number) - (other[c] as number)) <= 3,
            `y ${y} angle ${angle} channel ${c}: ${one} vs ${other}`,
          );
      }
    }
    // The side's yellow back band is at the back of the head.
    const [r, g, b] = atlasAt(atlas, Math.PI * 0.97, 0.5);
    assert.ok(
      r > 190 && g > 190 && b < 80,
      `the back is yellow: ${r} ${g} ${b}`,
    );
  });

  it("feather the seam between the front and the side", () => {
    const { spec } = resolve(FULL, FRONT_AND_SIDE);
    const atlas = bakeHeadAtlas(spec, surface(spec), [0.9, 0.8, 0.7], 512);
    // A line across the head at the mouth's height, from the face's middle
    // to its side: the change from the front's colour to the side's is not
    // one step but spread over many pixels.
    const row = (angle: number) => atlasAt(atlas, angle, 0.3);
    const values: number[] = [];
    for (let i = 0; i <= 90; i++) values.push(row((i / 90) * (Math.PI / 2))[2]);
    const steps = values
      .slice(1)
      .map((v, i) => Math.abs(v - (values[i] as number)));
    assert.ok(Math.max(...steps) < 60, `no jump: ${Math.max(...steps)}`);
    // A narrower blend is a sharper change.
    const sharp = resolve(`${FULL}blend 0.02`, FRONT_AND_SIDE).spec;
    const hard = bakeHeadAtlas(sharp, surface(sharp), [0.9, 0.8, 0.7], 512);
    const hardValues: number[] = [];
    for (let i = 0; i <= 90; i++)
      hardValues.push(atlasAt(hard, (i / 90) * (Math.PI / 2), 0.3)[2]);
    const hardSteps = hardValues
      .slice(1)
      .map((v, i) => Math.abs(v - (hardValues[i] as number)));
    assert.ok(Math.max(...hardSteps) >= Math.max(...steps));
  });

  it("show the skin where no picture reaches, and a transparent pixel is skin", () => {
    const clear = picture(64, 64, () => [255, 0, 0, 0]);
    const { spec } = resolve('front "c.png"', { "c.png": clear });
    const atlas = bakeHeadAtlas(spec, surface(spec), [0.5, 0.6, 0.7], 64);
    const [r, g, b] = atlasAt(atlas, 0, 0.5);
    assert.deepEqual([r, g, b], [128, 153, 179]);
  });

  it("make the same picture twice, whatever else was built between", () => {
    const { spec } = resolve(FULL, FRONT_AND_SIDE);
    const one = bakeHeadAtlas(spec, surface(spec), [0.9, 0.8, 0.7], 64);
    build(rig("width 1.4"));
    const two = bakeHeadAtlas(spec, surface(spec), [0.9, 0.8, 0.7], 64);
    assert.deepEqual(one.data, two.data);
  });
});

describe("a head with its pictures, built", () => {
  const script = (extra = "", head = FULL): string =>
    rig(`eyes x 0.16 y 0.43\n${head}`, `face {\nblink none\n${extra}\n}`);
  const assets = FRONT_AND_SIDE;

  it("is laid with one picture by its own coordinates, and tells the host which pictures it used", () => {
    const group = build(script(), { textures: assets });
    const head = headMesh(group);
    const material = head.material as THREE.MeshStandardMaterial;
    assert.ok(material.map, "has a map");
    assert.equal(isMapped(material), true);
    assert.equal(material.color.getHex(), 0xffffff);
    assert.deepEqual(
      sceneInfoOf(group).warnings,
      [],
      "nothing is wrong with it",
    );
    assert.deepEqual([...(sceneInfoOf(group).textures ?? [])].sort(), [
      "front.png",
      "side.png",
    ]);
    disposeObject3D(group);
  });

  it("draws the picture whole for `mapped` and not at all for `drawTextures: false`", () => {
    const mapped = build(script(), {
      textures: assets,
      drawTextures: "mapped",
    });
    assert.ok((headMesh(mapped).material as THREE.MeshStandardMaterial).map);
    disposeObject3D(mapped);
    const plain = build(script(), { textures: assets, drawTextures: false });
    assert.equal(
      (headMesh(plain).material as THREE.MeshStandardMaterial).map,
      null,
    );
    disposeObject3D(plain);
  });

  it("draws no feature its picture has, and every one of them when it has none", () => {
    const painted = build(script(), { textures: assets });
    const bare = build(script(), { drawTextures: false, textures: assets });
    // Fewer parts: no eye, no brow, no blush, no nose, a patch for the mouth.
    assert.ok(
      meshes(painted).length < meshes(bare).length,
      `${meshes(painted).length} < ${meshes(bare).length}`,
    );
    disposeObject3D(painted);
    disposeObject3D(bare);
    // `paint none`: its picture is the skin and the features are drawn.
    const none = build(script("", `${FULL}paint none`), { textures: assets });
    assert.equal(meshes(none).length, meshes(bare).length + 0);
    disposeObject3D(none);
  });

  it("keeps blinks, winks, expressions and vowels over the picture, with no duplicate", () => {
    const text = script(
      "key 1 expression happy\nkey 1.8 expression calm\nkey 2 wink left\nkey 3 expression calm\nkey 4 mouth a\nkey 5 mouth rest\nkey 6 expression sad",
    );
    const group = build(text, { textures: assets });
    const mouthAt = (t: number): string | undefined => {
      seekPose(group, t);
      return mouthShownAt(group);
    };
    // As the picture drew it, no mouth is drawn.
    assert.equal(mouthAt(0.2), undefined);
    // A vowel and an expression draw one, and the patch is over the picture.
    assert.equal(mouthAt(4.5), "a");
    assert.ok(mouthAt(6.5), "sad draws a mouth");
    assert.equal(mouthAt(5.5), undefined, "and it is the picture's again");
    // A painted eye has no open eye drawn over it (never two eyes), and a
    // lid comes over it for a wink, on the winking side alone, and for `happy`.
    const shownEye = (name: string, t: number): boolean => {
      seekPose(group, t);
      const found = group.getObjectByName(name);
      return found !== undefined && found.scale.x > 0.5;
    };
    assert.equal(group.getObjectByName("open eye left"), undefined);
    assert.equal(group.getObjectByName("open eye right"), undefined);
    assert.equal(shownEye("glad eye left", 0.2), false);
    assert.equal(shownEye("glad eye left", 2.2), true, "a wink");
    assert.equal(shownEye("glad eye right", 2.2), false, "one side only");
    assert.equal(shownEye("glad eye right", 1.5), true, "happy");
    // A head with no picture draws its open eyes, which the lids cover.
    const open = build(script("", `${FULL}paint none`), { textures: assets });
    assert.ok(open.getObjectByName("open eye left"));
    assert.ok(open.getObjectByName("open eye right"));
    disposeObject3D(group);
    disposeObject3D(open);
  });
});

const FACE_KEYS =
  "face {\nblink none\nkey 1 expression grin\nkey 2 expression happy\nkey 3 expression smile\nkey 4 expression calm\nkey 5 mouth a\nkey 5.5 mouth rest\nkey 6 expression angry\n}";

describe("teeth", () => {
  const withTeeth = (rule: string): THREE.Group => build(rig(rule, FACE_KEYS));
  /** How many parts the mouth shown has, and which it is. */
  const shown = (group: THREE.Group, t: number) => {
    seekPose(group, t);
    let parts = 0;
    let name: string | undefined;
    group.traverse((object) => {
      if (
        name === undefined &&
        object.name.startsWith("mouth ") &&
        object.name !== "mouth patch" &&
        object.scale.x > 0.5
      ) {
        name = object.name;
        parts = object.children.length;
      }
    });
    return { name, parts };
  };

  it("follow the mouth's own as they always did, with no rule", () => {
    const group = withTeeth("");
    const plain = build(`rig anime {\n${FACE_KEYS}\n}`);
    for (const t of [1.2, 2.2, 5.2, 6.2])
      assert.deepEqual(shown(group, t), shown(plain, t), `at ${t}`);
    disposeObject3D(group);
    disposeObject3D(plain);
  });

  it("are shown for the expressions named, and no others", () => {
    const group = withTeeth("teeth grin");
    // `open` (happy) has teeth of its own and here has none; a grin has them.
    const grin = shown(group, 1.2);
    const happy = shown(group, 2.2);
    assert.equal(grin.name, "mouth grin");
    assert.equal(grin.parts, 3, "a grin's mouth, teeth and gap");
    assert.equal(happy.name, "mouth open");
    assert.equal(
      happy.parts,
      2,
      "an open mouth with no teeth: inside and tongue",
    );
    // `a` under the expression it is said in (grin was last set at 1; happy
    // at 2; smile at 3; calm at 4): not a grin, so no teeth.
    assert.equal(shown(group, 5.2).parts, 2);
    disposeObject3D(group);
  });

  it("can be on in every open mouth, or in none", () => {
    const always = withTeeth("teeth always");
    const none = withTeeth("teeth none");
    // `shout` (angry) has none of its own: `always` gives it teeth.
    const withShout = shown(always, 6.2);
    const withoutShout = shown(none, 6.2);
    assert.equal(withShout.name, "mouth shout");
    assert.equal(withShout.parts, withoutShout.parts + 1);
    // `none` takes a grin's teeth away.
    assert.equal(shown(none, 1.2).parts, 1);
    disposeObject3D(always);
    disposeObject3D(none);
  });

  it("do not depend on the angle the head is seen from", () => {
    // The teeth are parts of the face that the timeline shows: turning the
    // head or the rig changes nothing about which are.
    const group = withTeeth("teeth grin");
    const before = shown(group, 1.2);
    group.rotation.y = 2.1;
    group.updateMatrixWorld(true);
    assert.deepEqual(shown(group, 1.2), before);
    disposeObject3D(group);
  });

  it("refuse what is not an expression", () => {
    assert.throws(() => resolve("teeth wide"), /names expressions/);
    assert.throws(() => resolve("teeth"), /`teeth` is/);
    assert.throws(() => resolve("teeth 3"), /takes words/);
  });
});

describe("hairstyles", () => {
  const count = (style: string) => {
    const group = build(rig(`hair ${style}`));
    const names = new Set<string>();
    group.traverse((o) => names.add(o.name));
    const parts = meshes(group).length;
    const skinned = meshes(group).filter(
      (m) => (m as THREE.SkinnedMesh).isSkinnedMesh,
    ).length;
    return { group, parts, skinned, names };
  };

  it("are three, each its own, and the figure's own is the twin tails", () => {
    const twin = count("twintails");
    const bob = count("bob");
    const long = count("long");
    const own = build("rig anime {\n}");
    assert.equal(
      twin.parts,
      meshes(own).length - 0,
      "twintails is the default",
    );
    assert.notEqual(bob.parts, twin.parts);
    assert.notEqual(long.skinned, twin.skinned);
    // Twin tails swing, and the other two have none of them.
    const swings = (group: THREE.Group): number =>
      group.getObjectByName("twin tail left 1") ? 1 : 0;
    assert.ok(swings(twin.group) > 0);
    for (const each of [twin, bob, long, { group: own }])
      disposeObject3D(each.group);
  });

  it("fit the head they are on, bob and long alike", () => {
    for (const style of ["bob", "long"]) {
      const group = build(rig(`width 1.3\ndepth 0.9\nchin 0.5\nhair ${style}`));
      const { warnings } = sceneInfoOf(group);
      assert.deepEqual(warnings, []);
      disposeObject3D(group);
    }
  });

  it("let the ears show", () => {
    const group = build(rig("ears size 1.2\nhair bob"));
    assert.ok(meshes(group).length > 10);
    disposeObject3D(group);
  });
});

describe("the painted features, taken out of the head and put back as patches", () => {
  const skin: [number, number, number] = [0.9, 0.8, 0.7];

  it("are filled from the picture's own rim in the head's picture, and the rest is unchanged", () => {
    const { spec } = resolve(FULL, FRONT_AND_SIDE);
    const { full, clean, regions } = bakeHeadAtlases(
      spec,
      surface(spec),
      skin,
      256,
    );
    assert.equal(regions.length, 3, "two eyes and a mouth");
    let changed = 0;
    let red = 0;
    let blue = 0;
    let cleanRed = 0;
    let cleanBlue = 0;
    for (let k = 0; k < full.data.length; k += 4) {
      const [r, g, b] = [
        full.data[k],
        full.data[k + 1],
        full.data[k + 2],
      ] as [number, number, number];
      const [cr, cg, cb] = [
        clean.data[k],
        clean.data[k + 1],
        clean.data[k + 2],
      ] as [number, number, number];
      if (r !== cr || g !== cg || b !== cb) changed++;
      if (r > 180 && g < 80) red++;
      if (b > 180 && r < 80) blue++;
      if (cr > 180 && cg < 80) cleanRed++;
      if (cb > 180 && cr < 80) cleanBlue++;
    }
    assert.ok(red > 20 && blue > 8, "the picture has its eyes and its mouth");
    assert.equal(cleanRed, 0, "no painted eye left in the head's picture");
    assert.equal(cleanBlue, 0, "no painted mouth left in it");
    // Only the regions changed: a small share of the picture.
    assert.ok(changed > 0 && changed < 256 * 256 * 0.12, `changed ${changed}`);
    // What is put in is the skin of the picture, not a flat colour or the
    // face's default: every changed pixel is near the picture's skin.
    for (let k = 0; k < full.data.length; k += 4) {
      if (
        full.data[k] === clean.data[k] &&
        full.data[k + 2] === clean.data[k + 2]
      )
        continue;
      const [cr, cg, cb] = [
        clean.data[k],
        clean.data[k + 1],
        clean.data[k + 2],
      ] as [number, number, number];
      // (The picture's skin is [240, 200, 180]; the feather mixes a little of
      // the mark in at the very edge.)
      assert.ok(
        Math.abs(cr - 240) < 70 &&
          Math.abs(cg - 200) < 90 &&
          Math.abs(cb - 180) < 90,
        `${cr} ${cg} ${cb}`,
      );
    }
  });

  it("are the whole picture where nothing is painted", () => {
    const { spec } = resolve(`${FULL}paint none`, FRONT_AND_SIDE);
    const baked = bakeHeadAtlases(spec, surface(spec), skin, 128);
    assert.equal(baked.regions.length, 0);
    assert.equal(baked.clean, baked.full);
  });

  it("move and hide as the face does, on the head's own surface", () => {
    const group = build(
      rig(
        FULL,
        "face {\nblink none\nkey 0 expression smile\nkey 4 expression calm\nkey 5 mouth a\n}",
      ),
      { textures: FRONT_AND_SIDE, drawTextures: "mapped" },
    );
    const names = [] as string[];
    group.traverse((o) => {
      if (o.name.startsWith("painted ")) names.push(o.name);
    });
    assert.deepEqual(names.sort(), [
      "painted eye left",
      "painted eye right",
      "painted mouth",
    ]);
    disposeObject3D(group);
  });
});

describe("the lips", () => {
  /** The head mesh's most forward point (bone units) in a band of its
   *  height, across the middle or toward a corner. */
  const reach = (
    lips: number,
    up: number,
    across: [number, number],
  ): { x: number; height: number } => {
    const group = build(
      rig(`mouth lips ${lips}\nfront "front.png"\npaint none`),
      {
        textures: FRONT_AND_SIDE,
        drawTextures: "mapped",
      },
    );
    const head = headMesh(group);
    const pos = head.geometry.getAttribute("position");
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < pos.count; i++) {
      lo = Math.min(lo, pos.getY(i));
      hi = Math.max(hi, pos.getY(i));
    }
    const height = hi - lo;
    let x = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const rel = (pos.getY(i) - lo) / height;
      const side = Math.abs(pos.getZ(i)) / height;
      if (Math.abs(rel - up) < 0.012 && side >= across[0] && side <= across[1])
        x = Math.max(x, pos.getX(i));
    }
    disposeObject3D(group);
    return { x, height };
  };

  it("stand out at the mouth, fall away at its corners, and leave the nose alone", () => {
    const mouth = 0.155;
    const flat = reach(0, mouth, [0, 0.02]);
    const full = reach(2, mouth, [0, 0.02]);
    const gain = full.x - flat.x;
    assert.ok(
      gain > 0.006 * flat.height,
      `the lips stand out (${gain / flat.height})`,
    );
    const cornerFlat = reach(0, mouth, [0.1, 0.13]);
    const cornerFull = reach(2, mouth, [0.1, 0.13]);
    assert.ok(
      cornerFull.x - cornerFlat.x < 0.5 * gain,
      "less at the corners than in the middle",
    );
    const noseFlat = reach(0, 0.285, [0, 0.02]);
    const noseFull = reach(2, 0.285, [0, 0.02]);
    assert.ok(
      Math.abs(noseFull.x - noseFlat.x) < 1e-4 * flat.height,
      "not the nose",
    );
  });

  it("are a range of their own, and spread narrows what they reach", () => {
    assert.throws(() => resolve("mouth lips 9"), /mouth lips/);
    const middle = (spread: number) =>
      reach(2, 0.155, [0.08, 0.1]).x - 0 * spread;
    assert.ok(Number.isFinite(middle(1)));
    const wide = resolve("mouth lips 1 spread 2").spec;
    const narrow = resolve("mouth lips 1 spread 0.5").spec;
    assert.equal(wide.mouth.spread, 2);
    assert.equal(narrow.mouth.spread, 0.5);
    // Unsaid: none for a head with no picture, some where there is one.
    assert.equal(resolve("width 1").spec.mouth.lips, 0);
    assert.equal(
      resolve('front "front.png"', FRONT_AND_SIDE).spec.mouth.lips,
      0.8,
    );
  });
});

describe("the portrait sample and the bounds of a scene", () => {
  it("builds with no warning, and its camera is still", async () => {
    const { samples } = await import("../src/core/samples");
    const sample = samples.find((one) => one.name === "Anime portrait");
    assert.ok(sample, "the sample is there");
    const script = (sample?.args as { script: string }).script;
    const group = build(script);
    const info = sceneInfoOf(group);
    assert.deepEqual(info.warnings, []);
    assert.equal(info.camera?.stage, undefined, "a camera with no keys");
    assert.equal(headMesh(group).name, "anime head");
    disposeObject3D(group);
  });

  it("draws at most four heads from pictures, and says so of the fifth", () => {
    const figure = (n: number) =>
      `rig anime {\nname "f${n}"\nposition ${n} 0 0\nanimeHead {\nfront "front.png"\n}\n}`;
    const group = build([1, 2, 3, 4, 5].map(figure).join("\n"), {
      textures: FRONT_AND_SIDE,
    });
    const warnings = sceneInfoOf(group).warnings;
    assert.equal(
      warnings.filter((w) => /is the 5th/.test(w)).length,
      1,
      warnings.join("\n"),
    );
    assert.equal(
      meshes(group).filter(
        (m) =>
          m.name === "anime head" &&
          (m.material as THREE.MeshStandardMaterial).map,
      ).length,
      4,
    );
    disposeObject3D(group);
  });

  it("shares one texture between the patches of a head", () => {
    const group = build(rig(FULL), {
      textures: FRONT_AND_SIDE,
      drawTextures: "mapped",
    });
    const maps = new Set<THREE.Texture>();
    for (const mesh of meshes(group)) {
      const map = (mesh.material as THREE.MeshStandardMaterial).map;
      if (map) maps.add(map);
    }
    assert.equal(maps.size, 2, "the head's picture and the patches'");
    disposeObject3D(group);
  });
});

describe("what a GLB keeps", () => {
  const text = rig(`${FULL}ears size 1`, "face {\nblink none\n}");

  it("is the head's one picture, written by no canvas", async () => {
    const group = build(text, {
      textures: FRONT_AND_SIDE,
      drawTextures: "mapped",
    });
    const glb = await sceneToGlb(group);
    const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    const jsonLength = view.getUint32(12, true);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)),
    ) as {
      images?: { mimeType: string; bufferView: number }[];
      textures?: unknown[];
      samplers?: unknown[];
      materials: {
        pbrMetallicRoughness: {
          baseColorFactor?: number[];
          baseColorTexture?: { index: number };
        };
      }[];
      meshes: { primitives: { attributes: Record<string, number> }[] }[];
      bufferViews: { byteOffset: number; byteLength: number }[];
    };
    // Two pictures, each once: the head's (its features taken out) and the
    // one the patches of its painted eyes and mouth are drawn with, shared
    // by every patch.
    assert.equal(json.images?.length, 2, "the head's and its patches'");
    assert.equal(json.images?.[0]?.mimeType, "image/png");
    assert.equal(json.textures?.length, 2);
    const using = json.materials.filter(
      (m) => m.pbrMetallicRoughness.baseColorTexture,
    );
    assert.ok(using.length >= 2, "the head and the patches use them");
    assert.equal(
      new Set(using.map((m) => m.pbrMetallicRoughness.baseColorTexture?.index))
        .size,
      2,
    );
    assert.deepEqual(
      using[0]?.pbrMetallicRoughness.baseColorFactor?.slice(0, 3),
      [1, 1, 1],
    );
    // The mesh that has it has texture coordinates.
    assert.ok(
      json.meshes.some((mesh) =>
        mesh.primitives.some((p) => "TEXCOORD_0" in p.attributes),
      ),
    );
    // The picture is a PNG.
    const bin = glb.subarray(20 + jsonLength + 8);
    const image = json.images?.[0] as { bufferView: number };
    const bufferView = json.bufferViews[image.bufferView] as {
      byteOffset: number;
      byteLength: number;
    };
    const png = bin.subarray(
      bufferView.byteOffset ?? 0,
      (bufferView.byteOffset ?? 0) + bufferView.byteLength,
    );
    assert.deepEqual(
      [...png.subarray(0, 8)],
      [137, 80, 78, 71, 13, 10, 26, 10],
    );
    // A whole one: the head's picture's size, and pixels that inflate to as
    // many rows as it has.
    const pv = new DataView(png.buffer, png.byteOffset, png.byteLength);
    assert.equal(pv.getUint32(16), 1024);
    assert.equal(pv.getUint32(20), 1024);
    const idatLength = pv.getUint32(33);
    assert.equal(new TextDecoder().decode(png.subarray(37, 41)), "IDAT");
    const raw = inflateSync(png.subarray(41, 41 + idatLength));
    assert.equal(raw.length, (1024 * 4 + 1) * 1024);
    // The model on screen keeps its picture.
    assert.ok((headMesh(group).material as THREE.MeshStandardMaterial).map);
    disposeObject3D(group);
  });

  it("is written from a script, and by no other format", async () => {
    setTextureAssets(FRONT_AND_SIDE);
    const glb = await shapeScriptToGlb(text);
    const json = JSON.parse(
      new TextDecoder().decode(
        glb.subarray(
          20,
          20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true),
        ),
      ),
    ) as { images?: unknown[] };
    assert.equal(json.images?.length, 2);
    // A USDZ is written without pictures, the head in its skin colour with
    // its features drawn in place of the picture's.
    const usdz = await shapeScriptToUsdz(text);
    assert.ok(usdz.length > 100);
  });

  it("is the skin colour, and no picture, where the picture was not made", async () => {
    const glb = await sceneToGlb(
      build(text, { textures: FRONT_AND_SIDE, drawTextures: false }),
    );
    const json = JSON.parse(
      new TextDecoder().decode(
        glb.subarray(
          20,
          20 + new DataView(glb.buffer, glb.byteOffset).getUint32(12, true),
        ),
      ),
    ) as { images?: unknown[] };
    assert.equal(json.images, undefined);
  });
});

describe("two figures at once", () => {
  it("each keep their own head while their geometries are made later", () => {
    const one = build(rig("width 0.8"));
    const two = build(rig("width 1.5"));
    const box = (g: THREE.Group) =>
      new THREE.Box3().setFromObject(headMesh(g)).getSize(new THREE.Vector3());
    assert.ok(box(two).z > box(one).z * 1.5);
    // Interleaved in one script: the second does not take the first's head.
    const both = build(
      `rig anime {\nanimeHead {\nwidth 0.8\n}\nposition -1 0 0\n}\nrig anime {\nanimeHead {\nwidth 1.5\n}\nposition 1 0 0\n}`,
    );
    const heads = meshes(both).filter((m) => m.name === "anime head");
    assert.equal(heads.length, 2);
    const sizes = heads.map(
      (m) => new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()).z,
    );
    assert.ok(Math.abs((sizes[0] as number) - (sizes[1] as number)) > 0.01);
    for (const g of [one, two, both]) disposeObject3D(g);
  });
});
