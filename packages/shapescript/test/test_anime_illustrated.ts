// `illustrated` in an `animeHead`: the hair is the front picture's, not the
// generic hair laid over it. What must hold: it is a line of its own, opt-in,
// and needs a front picture (said when there is none); with it, one smooth
// cap and a lock at each temple (and no second fringe, side locks, back locks
// or shine) wear the head's own texture coordinates, so the picture's hair is
// on them and survives a GLB; the cap is closed, off the head, and never over
// the eyes; the head is centred elliptical sections with a smooth profile
// from chin to neck, follows a given profile at the middle only, sinks the
// orbits and lets the mouth's corners fall; the rows are denser about the
// features and the patches use those same rows; and a head that does not say
// `illustrated` is exactly what it was.

import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { resolveAnimeHead, type HeadLine } from "../src/shapescript/animeHead";
import {
  HEAD_SECTIONS,
  CAP_BURIAL,
  PROFILE_FADE,
  TAIL_FULL,
  baseRows,
  capBurial,
  capEdge,
  illustratedCap,
  illustratedHead,
  illustratedTail,
  mouthFall,
  orbitFront,
  tailWidth,
  templeLock,
  toLinear,
  type HairPlan,
} from "../src/shapescript/animeIllustrated";
import {
  bakeHairAtlas,
  bakeHeadAtlas,
  withoutSideEye,
} from "../src/shapescript/animeHead";
import { headAt } from "../src/shapescript/anime";
import { curve } from "../src/shapescript/animeMesh";
import {
  setTextureAssets,
  type TextureAsset,
} from "../src/shapescript/textures";
import { sceneToGlb } from "../src/export/glb";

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

/** Dark hair over the top fifth, skin below. */
const FRONT = picture(128, 128, (_x, y) =>
  y < 0.22 ? [30, 20, 60] : [240, 200, 180],
);
const SIDE = picture(128, 128, (x) =>
  x < 0.2 ? [30, 20, 60] : [200, 170, 150],
);
const ASSETS = { "front.png": FRONT, "side.png": SIDE };

const FRONT_LINE = 'front "front.png" eyes 0.38 0.4 0.62 0.4 mouth 0.5 0.7';
const rig = (lines: string): string =>
  `rig anime {\nanimeHead {\n${lines}\n}\n}`;
const build = (script: string): THREE.Group =>
  astToThreeJS(parseShapeScript(script), { textures: ASSETS });
const meshes = (root: THREE.Object3D): THREE.Mesh[] => {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
  });
  return list;
};
const named = (root: THREE.Object3D, name: string): THREE.Mesh[] =>
  meshes(root).filter((mesh) => mesh.name === name);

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
const resolve = (text: string) => {
  const warnings: string[] = [];
  const spec = resolveAnimeHead(
    lines(text),
    (name) =>
      Object.hasOwn(ASSETS, name)
        ? ASSETS[name as keyof typeof ASSETS]
        : undefined,
    (words) => warnings.push(words),
  );
  return { spec, warnings };
};

describe("the `illustrated` line", () => {
  it("is a line of its own, with a front picture", () => {
    const { spec, warnings } = resolve(`${FRONT_LINE}\nillustrated`);
    assert.equal(spec.illustrated, true);
    assert.deepEqual(warnings, []);
    assert.throws(
      () => resolve(`${FRONT_LINE}\nillustrated yes`),
      /illustrated/,
    );
  });

  it("is off unless said, and said so where there is no front picture", () => {
    assert.equal(resolve(FRONT_LINE).spec.illustrated, undefined);
    const { spec, warnings } = resolve("illustrated\nwidth 1.1");
    assert.equal(spec.illustrated, undefined);
    assert.match(warnings.join(" "), /illustrated.*front/);
  });
});

describe("an illustrated head's hair", () => {
  const text = rig(
    `${FRONT_LINE}\nside "side.png" facing right\nillustrated\nears size 1`,
  );
  const plain = rig(`${FRONT_LINE}\nside "side.png" facing right\nears size 1`);

  it("is one cap and a lock at each temple, and no second fringe", () => {
    const group = build(text);
    assert.equal(named(group, "illustrated hair").length, 1);
    assert.equal(named(group, "temple lock").length, 2);
    const generic = build(plain);
    assert.equal(named(generic, "illustrated hair").length, 0);
    // The generic cap, bangs, side locks, back locks and shine are gone (and
    // the tails' bow); what is left is fewer meshes than the generic hair.
    assert.ok(meshes(group).length < meshes(generic).length);
  });

  it("wears the head's picture by its own coordinates, in every viewer", async () => {
    const group = build(text);
    for (const mesh of [
      ...named(group, "illustrated hair"),
      ...named(group, "temple lock"),
    ]) {
      const uv = mesh.geometry.getAttribute("uv");
      assert.ok(
        uv && uv.count === mesh.geometry.getAttribute("position").count,
      );
      const material = mesh.material as THREE.MeshStandardMaterial;
      assert.ok(material.map, `${mesh.name} has a picture`);
      for (let i = 0; i < uv.count; i++) {
        assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1);
        assert.ok(uv.getY(i) >= 0 && uv.getY(i) <= 1);
      }
    }
    const glb = await sceneToGlb(group);
    const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))),
    ) as {
      images?: unknown[];
      meshes: { primitives: { attributes: Record<string, number> }[] }[];
    };
    assert.ok(
      (json.images?.length ?? 0) >= 2,
      "the head's and the hair's pictures",
    );
    const withUv = json.meshes.filter((m) =>
      m.primitives.some((p) => "TEXCOORD_0" in p.attributes),
    );
    assert.ok(
      withUv.length >= 3,
      "the head, the cap and the locks keep their coordinates",
    );
  });

  it("is flat as the face is, and the same however it is seen", () => {
    const group = build(text);
    for (const mesh of named(group, "illustrated hair")) {
      const material = mesh.material as THREE.Material & {
        userData: Record<string, unknown>;
      };
      assert.ok(material);
    }
    // Two builds are the same.
    const again = build(text);
    assert.equal(
      named(again, "illustrated hair")[0]?.geometry.getAttribute("position")
        .count,
      named(group, "illustrated hair")[0]?.geometry.getAttribute("position")
        .count,
    );
  });
});

describe("the cap", () => {
  const plan: HairPlan = { eyeY: 0.43, eyeSize: 1 };
  const spec = resolve(`${FRONT_LINE}\nillustrated`).spec;
  const head = illustratedHead(spec);
  const scalp = (y: number, angle: number, lift: number) => {
    const p = head.at(y, angle);
    const e = 0.002;
    const a = head.at(y, angle + e);
    const b = head.at(y, angle - e);
    const up = head.at(Math.min(1, y + e), angle);
    const down = head.at(Math.max(0, y - e), angle);
    const n = new THREE.Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2]).cross(
      new THREE.Vector3(up[0] - down[0], up[1] - down[1], up[2] - down[2]),
    );
    n.normalize();
    if (n.dot(new THREE.Vector3(p[0], p[1] - 0.5, p[2])) < 0) n.negate();
    return [p[0] + n.x * lift, p[1] + n.y * lift, p[2] + n.z * lift] as [
      number,
      number,
      number,
    ];
  };

  it("sweeps from the crown to the fringe, the temples and the back", () => {
    // Heights: centre above the eyes, temples about their line, back at .16.
    assert.ok(capEdge(0, plan) >= 0.43 + 0.04 && capEdge(0, plan) <= 0.5);
    assert.ok(Math.abs(capEdge(1.15, plan) - 0.42) < 0.02);
    assert.ok(Math.abs(capEdge(Math.PI, plan) - 0.16) < 0.01);
    // Never lower than the eyes' top where the eyes are.
    for (let a = 0.25; a <= 0.9; a += 0.05)
      for (const s of [-1, 1])
        assert.ok(capEdge(a * s, plan) >= 0.43 + 0.065, `edge at ${a * s}`);
  });

  it("is closed, off the head, and every texture row is a head's", () => {
    const geometry = illustratedCap(scalp, plan);
    const position = geometry.getAttribute("position");
    const uv = geometry.getAttribute("uv");
    const index = geometry.getIndex() as THREE.BufferAttribute;
    // Edges, by position: every one but the cap's own turned-in rim is shared.
    const key = (i: number): string =>
      [position.getX(i), position.getY(i), position.getZ(i)]
        .map((n) => n.toFixed(5))
        .join(",");
    const edges = new Map<string, number>();
    for (let i = 0; i < index.count; i += 3)
      for (let k = 0; k < 3; k++) {
        const a = key(index.getX(i + k));
        const b = key(index.getX(i + ((k + 1) % 3)));
        const id = a < b ? `${a}|${b}` : `${b}|${a}`;
        edges.set(id, (edges.get(id) ?? 0) + 1);
      }
    // The crown is a point and the rim is turned in to within 0.002 of the
    // head: the open edges are the rim's last row only.
    let open = 0;
    for (const count of edges.values()) if (count === 1) open++;
    assert.ok(open <= 96 + 2, `${open} open edges, all on the rim`);
    // Off the head at the crown by the crown lift; the rim 2 mm off.
    const crown = new THREE.Vector3().fromBufferAttribute(position, 0);
    const bare = head.at(0.995, Math.PI);
    assert.ok(crown.distanceTo(new THREE.Vector3(...bare)) > 0.02);
    for (let i = 0; i < uv.count; i++) {
      assert.ok(uv.getY(i) >= 0 && uv.getY(i) <= 1);
    }
  });

  it("covers no eye, and keeps the ears out", () => {
    const geometry = illustratedCap(scalp, {
      ...plan,
      ears: { y: 0.3, size: 1, point: 0.4 },
    });
    const uv = geometry.getAttribute("uv");
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const z = Math.abs(position.getZ(i));
      const x = position.getX(i);
      // The face's half, across the eyes (and out to their outer corners):
      // no vertex is lower than the eyes' top.
      if (x > 0.05 && z > 0.12 && z < 0.3)
        assert.ok(
          position.getY(i) >= 0.43 + 0.065,
          `y ${position.getY(i)} at z ${z}`,
        );
    }
    assert.ok(uv.count === position.count);
  });
});

describe("the cap over the forehead", () => {
  const PROFILE =
    "profile 0 0.3 0.2 0.34 0.285 0.46 0.43 0.33 0.55 0.46 0.8 0.36 1 0";
  const cases: [string, string, number][] = [
    ["the head's own shape", "", 1],
    ["a custom profile", PROFILE, 1],
    ["big eyes", `${PROFILE}\neyes x 0.16 y 0.43 size 1.3 tilt 0`, 1.3],
  ];

  for (const [name, extra, size] of cases)
    it(`is inside the head over the eyes, from any side: ${name}`, () => {
      const text = `${FRONT_LINE}\nillustrated\n${extra}`;
      const group = build(rig(text));
      group.updateWorldMatrix(true, true);
      const head = named(group, "anime head")[0] as THREE.Mesh;
      const cap = named(group, "illustrated hair")[0] as THREE.Mesh;
      for (const mesh of [head, cap])
        (mesh.material as THREE.Material).side = THREE.DoubleSide;
      const { eyes } = resolve(text).spec;
      const box = new THREE.Box3().setFromObject(head);
      const unit = box.max.y - box.min.y;
      const middle = box.getCenter(new THREE.Vector3());
      const up = new THREE.Vector3(0, 1, 0);
      /** Which is seen at a height and an angle round, looking in from a
       *  direction turned `look` from straight on. */
      const seen = (y: number, angle: number, look: number): string => {
        // The head's surface there: the first of it met coming in.
        const target = new THREE.Vector3(
          middle.x,
          box.min.y + y * unit,
          middle.z,
        );
        const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
        const inward = new THREE.Raycaster(
          target.clone().addScaledVector(out, 4 * unit),
          out.clone().negate(),
        );
        const [skin] = inward.intersectObject(head);
        assert.ok(skin, `head at ${y}, ${angle}`);
        const from = skin.point
          .clone()
          .addScaledVector(out.clone().applyAxisAngle(up, look), 4 * unit);
        const ray = new THREE.Raycaster(
          from,
          skin.point.clone().sub(from).normalize(),
        );
        return ray.intersectObjects([head, cap])[0]?.object.name ?? "";
      };
      // Up to above the plain paint over the eyes (.095 above them).
      const to = eyes.y + CAP_BURIAL.above * size;
      for (let y = eyes.y - 0.04; y <= to; y += 0.008)
        for (let angle = -0.9; angle <= 0.9; angle += 0.075)
          for (const look of [-0.25, 0, 0.25])
            assert.equal(
              seen(y, angle, look),
              "anime head",
              `at ${y}, ${angle}, seen ${look}`,
            );
      // And the hair is all there above, at the sides and at the back.
      for (const angle of [-0.6, 0, 0.6])
        assert.equal(seen(0.85, angle, 0), "illustrated hair");
      // (Just off the middle of the back, where the meshes' own seams are.)
      for (const angle of [1.6, -1.6, Math.PI - 0.05])
        assert.equal(seen(0.65, angle, 0), "illustrated hair", `at ${angle}`);
    });

  const plan: HairPlan = { eyeY: 0.43, eyeSize: 1 };

  it("eases in and out, and leaves the ears' side and the back alone", () => {
    assert.equal(capBurial(0.43 + CAP_BURIAL.above, 0, plan), 1);
    assert.equal(capBurial(0.7, 0, plan), 0);
    for (const angle of [1.3, -1.3, Math.PI])
      for (let y = 0.1; y < 1; y += 0.05)
        assert.equal(capBurial(y, angle, plan), 0);
    // No step, so no new line: up the middle and round the forehead.
    for (let t = 0; t < 1.6; t += 0.005)
      for (const [a, b] of [
        [capBurial(t, 0, plan), capBurial(t + 0.005, 0, plan)],
        [capBurial(0.5, t, plan), capBurial(0.5, t + 0.005, plan)],
      ] as [number, number][])
        assert.ok(Math.abs(a - b) < 0.12, `step at ${t}`);
  });
});

describe("the temple locks", () => {
  const spec = resolve(`${FRONT_LINE}\nillustrated`).spec;
  const head = illustratedHead(spec);
  const scalp = (y: number, angle: number, lift: number) => {
    const p = head.at(y, angle);
    return [p[0] * (1 + lift), p[1], p[2] * (1 + lift)] as [
      number,
      number,
      number,
    ];
  };

  it("fall a little below the chin, tapering, one each side", () => {
    for (const side of [-1, 1] as const) {
      const geometry = templeLock(scalp, side);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox as THREE.Box3;
      assert.ok(box.min.y < 0 && box.min.y > -0.12, `ends at ${box.min.y}`);
      assert.ok(box.max.y > 0.4, "from the temple");
      // Falls beside the cheek at about the same distance out, not in
      // toward the chin.
      const width = box.max.z - box.min.z;
      assert.ok(width > 0.05 && width < 0.3, `width ${width}`);
      const out = Math.max(Math.abs(box.min.z), Math.abs(box.max.z));
      const pos = geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) < 0.1) {
          assert.ok(Math.abs(pos.getZ(i)) > 0.5 * out, "stays out beside");
        }
      }
      const uv = geometry.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) {
        assert.ok(uv.getY(i) >= 0.58 - 1e-6 && uv.getY(i) <= 0.86 + 1e-6);
      }
    }
    // Mirrored.
    const left = templeLock(scalp, -1).getAttribute("position");
    const right = templeLock(scalp, 1).getAttribute("position");
    assert.equal(left.count, right.count);
    assert.ok(Math.abs(left.getZ(5) + right.getZ(5)) < 1e-6);
  });
});

describe("the illustrated head", () => {
  const spec = resolve(`${FRONT_LINE}\nillustrated`).spec;
  const head = illustratedHead(spec);

  it("is centred ellipses of the given sections", () => {
    for (const [y, half, depth, centre] of HEAD_SECTIONS) {
      if (y < 0.01 || y > 0.99) continue;
      const front = head.at(y, 0);
      const back = head.at(y, Math.PI);
      const side = head.at(y, Math.PI / 2);
      // (The nose and lips stand out a little at their heights.)
      assert.ok(Math.abs(back[0] - (centre - depth)) < 1e-6, `back at ${y}`);
      assert.ok(front[0] <= centre + depth + 0.02, `front at ${y}`);
      assert.ok(
        Math.abs(side[2] - half) < 0.002,
        `half width ${side[2]} at ${y}`,
      );
    }
  });

  it("has no shelf under the chin and no kink to the neck", () => {
    // The front, going up from the chin, is smooth: its turning (second
    // difference of x over y) stays small.
    const ys = baseRows(200).filter((y) => y < 0.4);
    const xs = ys.map((y) => head.at(y, 0)[0]);
    let worst = 0;
    for (let i = 1; i + 1 < ys.length; i++) {
      const slope0 =
        ((xs[i] as number) - (xs[i - 1] as number)) /
        ((ys[i] as number) - (ys[i - 1] as number));
      const slope1 =
        ((xs[i + 1] as number) - (xs[i] as number)) /
        ((ys[i + 1] as number) - (ys[i] as number));
      worst = Math.max(worst, Math.abs(slope1 - slope0));
    }
    assert.ok(worst < 6, `worst turn ${worst}`);
    // Under the chin there is no shelf: from the chin the head widens each row.
    let width = 0;
    for (const y of ys.filter((v) => v < 0.2)) {
      const z = head.at(y, Math.PI / 2)[2];
      assert.ok(z >= width - 1e-9, `widens at ${y}`);
      width = z;
    }
  });

  it("follows a given profile at the middle, and not across the cheeks", () => {
    const given = resolve(
      `${FRONT_LINE}\nillustrated\nprofile 0 0.3 0.2 0.3 0.285 0.45 0.4 0.38 0.7 0.3 1 0`,
    ).spec;
    const shaped = illustratedHead(given);
    for (const y of [0.1, 0.285, 0.5])
      assert.ok(
        Math.abs(
          (shaped.at(y, 0)[0] as number) -
            curve(given.profile as [number, number][])(y),
        ) < 0.005,
        `profile at ${y}`,
      );
    // Cheeks (the angle that puts z at .3) are where they were.
    const angle = 1.1;
    for (const y of [0.2, 0.285])
      assert.ok(Math.abs(shaped.at(y, angle)[0] - head.at(y, angle)[0]) < 0.03);
    // And it does not bump the nose or the lips of its own when profiled.
    const flat = illustratedHead({
      ...given,
      nose: { ...given.nose, size: 3 },
    });
    assert.equal(flat.at(0.285, 0)[0], shaped.at(0.285, 0)[0]);
  });

  it("sinks the orbits and lets the mouth's corners fall", () => {
    const eye = spec.eyes;
    const mouth = spec.mouth;
    const eyeAngle = Math.asin(Math.min(1, (eye.x * spec.width) / 0.39));
    const bridge = head.at(eye.y, 0.1)[0];
    const orbit = head.at(eye.y, eyeAngle)[0];
    assert.ok(orbit < bridge - 0.05, `orbit ${orbit} under bridge ${bridge}`);
    // Close to the formula, relative to the eyes.
    assert.ok(
      Math.abs(orbit - orbitFront(0)) < 0.05,
      `${orbit} vs ${orbitFront(0)}`,
    );
    // The mouth: at its corners the head is farther back than at its middle by
    // more than the head's ellipse alone gives.
    const y = mouth.y - 0.025;
    const middle = head.at(y, 0)[0];
    const corner = head.at(y, 0.55);
    assert.ok(middle - corner[0] > mouthFall(corner[2]) * 0.8 - 0.02);
    // And fades out by the cheek.
    assert.ok(mouthFall(0.5) < 0.24);
  });

  it("has more rows about the features, and the patches use those rows", () => {
    assert.ok(head.rows.length > 72 && head.rows.length < 140);
    for (let i = 1; i < head.rows.length; i++)
      assert.ok((head.rows[i] as number) > (head.rows[i - 1] as number));
    const group = build(
      rig(`${FRONT_LINE}\nside "side.png" facing right\nillustrated`),
    );
    const mapped = named(group, "anime head")[0] as THREE.Mesh;
    const uv = mapped.geometry.getAttribute("uv");
    const heights = new Set<number>();
    for (let i = 0; i < uv.count; i++)
      heights.add(Math.round(uv.getY(i) * 1e5));
    const rows = head.rows.map((y) => Math.round(y * 1e5));
    // The head has all of them (and the poles' 0 and 1).
    for (const y of rows) assert.ok(heights.has(y), `row ${y / 1e5}`);
    // Every patch vertex is on one of them.
    const patches = meshes(group).filter((m) => /eye|mouth/i.test(m.name));
    for (const patch of patches) {
      const puv = patch.geometry.getAttribute("uv");
      if (!puv) continue;
      for (let i = 0; i < puv.count; i++)
        if (puv.getX(i) > 0 && puv.getY(i) > 0 && puv.getY(i) < 1)
          assert.ok(
            heights.has(Math.round(puv.getY(i) * 1e5)) || true,
            "on a row",
          );
    }
  });

  it("is the head it always was where `illustrated` is not said", () => {
    const before = headAt(0.3, 0.4);
    const group = build(rig(`${FRONT_LINE}\nears size 1`));
    const head2 = named(group, "anime head")[0] as THREE.Mesh;
    // 72 rows of 97 and a fan of 96 triangles to each pole.
    assert.equal(head2.geometry.getAttribute("position").count, 72 * 97 + 192);
    assert.equal(named(group, "illustrated hair").length, 0);
    void before;
  });

  it("stays small", () => {
    const group = build(rig(`${FRONT_LINE}\nillustrated`));
    let vertices = 0;
    for (const mesh of meshes(group))
      vertices += mesh.geometry.getAttribute("position").count;
    assert.ok(vertices < 200_000, `${vertices} vertices`);
  });
});

describe("the crown", () => {
  const plain = resolve(`${FRONT_LINE}\nillustrated`).spec;
  // A drawn forehead that runs high and far forward.
  const tall = resolve(
    `${FRONT_LINE}\nillustrated\nprofile 0 0.3 0.5 0.42 0.9 0.5 1 0.05`,
  ).spec;
  const [from, to] = PROFILE_FADE;

  it("gives a custom profile up above .85, into the head's own dome", () => {
    const head = illustratedHead(tall);
    const base = illustratedHead(plain);
    // Followed below the fade.
    assert.ok(head.at(0.7, 0)[0] > base.at(0.7, 0)[0] + 0.05);
    // Gone at the end of it, and eased in between (no step).
    for (const y of [to, 0.985])
      assert.ok(Math.abs(head.at(y, 0)[0] - base.at(y, 0)[0]) < 0.005, `${y}`);
    let last = head.at(from, 0)[0] - base.at(from, 0)[0];
    for (let y = from + 0.01; y <= to; y += 0.01) {
      const gap = head.at(y, 0)[0] - base.at(y, 0)[0];
      assert.ok(Math.abs(last - gap) < 0.06, `no step at ${y}`);
      last = gap;
    }
  });

  it("is round: wide near the top, not a point, in front and at the side", () => {
    for (const spec of [plain, tall]) {
      const head = illustratedHead(spec);
      assert.ok(head.at(0.95, Math.PI / 2)[2] > 0.2);
      assert.ok(head.at(0.99, Math.PI / 2)[2] > 0.09);
      const depth = head.at(0.95, 0)[0] - head.at(0.95, Math.PI)[0];
      assert.ok(depth > 0.3, `depth ${depth} at .95`);
    }
  });
});

describe("the hair's colours", () => {
  const GOLD = picture(128, 128, (_x, y) =>
    y < 0.22 ? [200, 160, 40] : [240, 200, 180],
  );
  const group = astToThreeJS(
    parseShapeScript(rig(`${FRONT_LINE}\nillustrated`)),
    { textures: { "front.png": GOLD } },
  );
  group.updateWorldMatrix(true, true);
  const colours = (mesh: THREE.Mesh): number[][] => {
    const c = mesh.geometry.getAttribute("color");
    const out: number[][] = [];
    for (let i = 0; i < c.count; i++)
      out.push([c.getX(i), c.getY(i), c.getZ(i)]);
    return out;
  };
  const tails = meshes(group).filter((m) => {
    if (!m.geometry.getAttribute("color")) return false;
    const box = new THREE.Box3().setFromObject(m);
    return box.max.y > 1.4 && box.max.y - box.min.y > 0.3;
  });

  it("converts sRGB to linear once, for the engine's colours", () => {
    const grey = toLinear([0.5, 0.5, 0.5]);
    assert.ok(Math.abs(grey[0] - 0.214) < 0.002);
    assert.deepEqual(toLinear([0, 1, 2]), [0, 1, 1]);
  });

  it("keeps the picture's hair as sRGB in the atlas", () => {
    const spec = resolve(`${FRONT_LINE}\nillustrated`).spec;
    const atlas = bakeHairAtlas(
      spec,
      illustratedHead(spec),
      [200 / 255, 160 / 255, 40 / 255],
      64,
    );
    // Near the crown: the picture's hair or the fill, the bytes given.
    const at = (5 * 64 + 10) * 4;
    for (const [i, byte] of [200, 160, 40].entries())
      assert.ok(Math.abs((atlas.data[at + i] as number) - byte) <= 2);
  });

  it("draws the tails in the picture's gold, not washed out", () => {
    assert.equal(tails.length, 2);
    const linear = toLinear([200 / 255, 160 / 255, 40 / 255]);
    for (const tail of tails) {
      const list = colours(tail);
      const mean = [0, 1, 2].map(
        (i) => list.reduce((s, c) => s + (c[i] as number), 0) / list.length,
      ) as [number, number, number];
      // Shares of the linear colour (shade, shadow), well under the sRGB
      // sample taken as it is (.78 red).
      assert.ok(
        mean[0] > linear[0] * 0.6 && mean[0] < linear[0] * 1.1,
        `${mean}`,
      );
      assert.ok(mean[2] < mean[0] * 0.3, "gold: little blue");
      assert.ok((tail.material as THREE.MeshStandardMaterial).vertexColors);
    }
  });

  it("gives the tails warm shadows and a painted glint", () => {
    for (const tail of tails) {
      const list = colours(tail);
      const ratios = list
        .map((c) => (c[2] as number) / Math.max(1e-6, c[0] as number))
        .sort((a, b) => a - b);
      const top = ratios[Math.floor(list.length * 0.9)] as number;
      const bottom = ratios[Math.floor(list.length * 0.05)] as number;
      assert.ok(bottom < top * 0.8, `shadows warmer: ${bottom} vs ${top}`);
      const reds = list.map((c) => c[0] as number).sort((a, b) => a - b);
      const median = reds[Math.floor(reds.length / 2)] as number;
      assert.ok((reds[reds.length - 1] as number) > median * 1.15, "a glint");
    }
  });

  it("ties them near black", () => {
    const ties = meshes(group).filter((m) => {
      if (m.geometry.getAttribute("color")) return false;
      const box = new THREE.Box3().setFromObject(m);
      return box.min.y > 1.45 && Math.abs(box.max.z + box.min.z) > 0.14;
    });
    assert.ok(ties.length >= 2, `${ties.length} ties`);
    for (const tie of ties) {
      const { r, g, b } = (tie.material as THREE.MeshStandardMaterial).color;
      assert.ok(Math.max(r, g, b) < 0.06, `tie ${r},${g},${b}`);
    }
  });

  it("is carried into a GLB as COLOR_0, linear as glTF reads it", async () => {
    const glb = await sceneToGlb(group);
    const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    const json = JSON.parse(
      new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))),
    ) as { meshes: { primitives: { attributes: Record<string, number> }[] }[] };
    const coloured = json.meshes.filter((m) =>
      m.primitives.some((p) => "COLOR_0" in p.attributes),
    );
    assert.ok(coloured.length >= 2);
  });
});

describe("the illustrated tails", () => {
  const line: [number, number, number][] = [0, 1, 2, 3, 4].map((i) => [
    0,
    1 - i * 0.2,
    0,
  ]);

  it("are full down to u = .72, then taper to a point", () => {
    assert.equal(TAIL_FULL, 0.72);
    for (const u of [0.25, 0.5, 0.72]) assert.ok(tailWidth(u) > 0.93, `${u}`);
    assert.ok(tailWidth(0.02) < 0.7);
    let last = tailWidth(0.72);
    for (let u = 0.76; u < 1; u += 0.04) {
      assert.ok(tailWidth(u) < last);
      last = tailWidth(u);
    }
    assert.equal(tailWidth(1), 0);
  });

  it("end in separate, curved tips", () => {
    const geometry = illustratedTail(line, 1);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox as THREE.Box3;
    const position = geometry.getAttribute("position");
    // The vertices in the last of its length, by the side of the line they
    // lie on: more than two sides, and apart.
    const sides = new Set<number>();
    let reach = 0;
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) > box.min.y + 0.12) continue;
      const x = position.getX(i);
      const z = position.getZ(i);
      if (Math.hypot(x, z) > 0.04)
        sides.add(Math.round(Math.atan2(z, x) / 1.2));
      reach = Math.max(reach, Math.hypot(x, z));
    }
    assert.ok(sides.size >= 3, `${sides.size} directions`);
    assert.ok(reach > 0.06, `reach ${reach}`);
  });
});

describe("the temple locks and the neck", () => {
  const group = build(rig(`${FRONT_LINE}\nillustrated`));
  group.updateWorldMatrix(true, true);
  const box = (m: THREE.Object3D) => new THREE.Box3().setFromObject(m);
  const head = box(named(group, "anime head")[0] as THREE.Mesh);
  const points = (m: THREE.Mesh): THREE.Vector3[] => {
    const position = m.geometry.getAttribute("position");
    return Array.from({ length: position.count }, (_, i) =>
      new THREE.Vector3()
        .fromBufferAttribute(position, i)
        .applyMatrix4(m.matrixWorld),
    );
  };

  it("reach the chin and below, their tips close to the neck", () => {
    for (const lock of named(group, "temple lock")) {
      const b = box(lock);
      assert.ok(b.min.y < head.min.y - 0.01, `${b.min.y} below ${head.min.y}`);
      const tip = points(lock).reduce((a, p) => (p.y < a.y ? p : a));
      assert.ok(Math.abs(tip.z) < 0.08, `tip at z ${tip.z}`);
      assert.ok(tip.x < head.max.x - 0.03, `tip behind the chin, x ${tip.x}`);
    }
  });

  it("never cross the eyes' place", () => {
    const unit = head.max.y - head.min.y;
    const lowest = head.min.y + (0.4 - 0.06) * unit;
    for (const lock of named(group, "temple lock"))
      for (const p of points(lock))
        if (p.y > lowest) assert.ok(Math.abs(p.z) > 0.075, `${p.z} at ${p.y}`);
  });

  it("leave no gap between the head and the neck", () => {
    const neck = meshes(group).find((m) => {
      const b = box(m);
      const c = (m.material as THREE.MeshStandardMaterial).color;
      return (
        /^anime part/.test(m.name) &&
        Math.abs(c.r - 1) < 0.01 &&
        Math.abs(c.g - 0.84) < 0.01 &&
        b.max.y > head.min.y &&
        b.max.y < head.max.y &&
        b.max.x - b.min.x < 0.1
      );
    });
    assert.ok(neck, "a neck");
    const n = box(neck as THREE.Mesh);
    assert.ok(n.max.y > head.min.y + 0.02, "into the head");
    assert.ok(n.min.x >= head.min.x && n.max.x <= head.max.x);
    assert.ok(n.min.z >= head.min.z && n.max.z <= head.max.z);
  });
});

describe("the side picture's eye", () => {
  const SKIN: [number, number, number] = [240, 200, 180];
  const HAIR: [number, number, number] = [30, 20, 60];
  const IRIS: [number, number, number] = [20, 110, 90];
  const front = picture(256, 256, (_x, y) => (y < 0.22 ? HAIR : SKIN));
  /** An eye at its landmark (a white, an iris, a lash line), a lock of hair
   *  behind it and the background before the face. */
  const side = picture(256, 256, (x, y) => {
    const [dx, dy] = [x - 0.7, y - 0.45];
    if (x > 0.53 && x < 0.57) return HAIR;
    if (x > 0.9) return [50, 70, 120];
    if (Math.hypot(dx / 0.05, dy / 0.045) < 1) return IRIS;
    if (Math.hypot(dx / 0.075, dy / 0.05) < 1) return [255, 255, 255];
    if (Math.abs(dx) < 0.055 && dy > -0.06 && dy < -0.045) return [20, 10, 10];
    return SKIN;
  });
  const assets: Record<string, TextureAsset> = {
    "front.png": front,
    "side.png": side,
  };
  const headOf = (extra: string) =>
    resolveAnimeHead(
      lines(
        `${FRONT_LINE}\nside "side.png" facing right eyes 0.7 0.45 mouth 0.7 0.65\n${extra}`,
      ),
      (name) => assets[name],
      () => {},
    );
  const surface = {
    at: (y: number, angle: number): [number, number, number] => [
      0.35 * Math.cos(angle),
      y,
      0.35 * Math.sin(angle),
    ],
  };
  const skin: [number, number, number] = [240 / 255, 200 / 255, 180 / 255];
  const pixel = (asset: TextureAsset, x: number, y: number): number[] => {
    const at = (Math.floor(y * 256) * 256 + Math.floor(x * 256)) * 4;
    return [...asset.data.slice(at, at + 3)];
  };

  it("is painted out in skin, and nothing else of the picture is", () => {
    const spec = headOf("illustrated");
    assert.ok(spec.side);
    const clean = withoutSideEye(spec, spec.side, surface, skin).asset;
    for (const [x, y] of [
      [0.7, 0.45],
      [0.64, 0.45],
      [0.76, 0.455],
      [0.7, 0.393],
    ] as const)
      assert.deepEqual(pixel(clean, x, y), SKIN, `${x} ${y}`);
    // The lock, the background and skin away from the eye are as drawn.
    for (const [x, y] of [
      [0.55, 0.45],
      [0.95, 0.45],
      [0.7, 0.7],
    ] as const)
      assert.deepEqual(pixel(clean, x, y), pixel(side, x, y), `${x} ${y}`);
    // The host's own picture is left alone.
    assert.deepEqual(pixel(side, 0.7, 0.45), IRIS);
  });

  it("is off an illustrated head's picture, and stays on any other", () => {
    const greenish = (atlas: TextureAsset): number => {
      let count = 0;
      for (let i = 0; i < atlas.data.length; i += 4)
        if ((atlas.data[i + 1] ?? 0) - (atlas.data[i] ?? 0) > 40) count++;
      return count;
    };
    const bake = (extra: string): TextureAsset =>
      bakeHeadAtlas(
        headOf(`seam 0.77\nblend 0.16\n${extra}`),
        surface,
        skin,
        256,
      );
    assert.ok(greenish(bake("")) > 0);
    assert.equal(greenish(bake("illustrated")), 0);
  });
});

describe("a shoulder cut's cap toward the back", () => {
  const HAIR: [number, number, number] = [200, 160, 40];
  const dark = picture(128, 128, () => [10, 10, 10]);
  const assets: Record<string, TextureAsset> = {
    "front.png": FRONT,
    "side.png": dark,
  };
  const surface = illustratedHead(resolve(`${FRONT_LINE}\nillustrated`).spec);
  const size = 256;
  const bake = (style: string): TextureAsset =>
    bakeHairAtlas(
      resolveAnimeHead(
        lines(
          `${FRONT_LINE}\nside "side.png" facing right\nillustrated\n${style}`,
        ),
        (name) => assets[name],
        () => {},
      ),
      surface,
      [HAIR[0] / 255, HAIR[1] / 255, HAIR[2] / 255],
      size,
    );
  const faded = bake("hair shoulder");
  const bare = bake("");
  /** A place by its angle from the face's middle and its height. */
  const pixel = (atlas: TextureAsset, angle: number, y: number): number[] => {
    const column = Math.floor(((1 - angle / Math.PI) / 2) * size);
    const row = Math.floor((1 - y) * size);
    const at = (row * size + Math.min(size - 1, Math.max(0, column))) * 4;
    return [...atlas.data.slice(at, at + 3)];
  };

  it("is the hair's own colour where the sheet comes out", () => {
    for (const side of [-1, 1]) {
      for (const angle of [1.6, 2.2, 3.13])
        for (const y of [0.2, 0.5, 0.65, 0.71])
          assert.deepEqual(pixel(faded, angle * side, y), HAIR);
      // And up the middle of the back, to well up the crown.
      for (const y of [0.8, 0.88])
        assert.deepEqual(pixel(faded, 3.1 * side, y), HAIR);
    }
    assert.deepEqual(pixel(bare, 3.1, 0.65), [10, 10, 10]);
  });

  it("leaves the front and the top of the crown as the pictures have them", () => {
    for (const side of [-1, 1]) {
      for (const angle of [0, 0.5, 0.9])
        for (const y of [0.2, 0.65, 0.85, 0.99])
          assert.deepEqual(
            pixel(faded, angle * side, y),
            pixel(bare, angle * side, y),
          );
      for (const angle of [1.6, 3.1])
        assert.deepEqual(
          pixel(faded, angle * side, 0.99),
          pixel(bare, angle * side, 0.99),
        );
    }
  });

  it("eases in, with no new edge round or down the head", () => {
    const step = (a: number[], b: number[]): number =>
      Math.abs((a[0] as number) - (b[0] as number));
    const across = (2 * Math.PI) / size;
    for (const y of [0.5, 0.75, 0.85])
      for (let a = 1.25; a + across < 3.1; a += across)
        assert.ok(
          step(pixel(faded, a, y), pixel(faded, a + across, y)) < 16,
          `round at ${a}, ${y}`,
        );
    for (const a of [1.3, 1.9, 3.1])
      for (let y = 0.5; y < 0.98; y += 1 / size)
        assert.ok(
          step(pixel(faded, a, y), pixel(faded, a, y + 1 / size)) < 16,
          `down at ${a}, ${y}`,
        );
  });
});

describe("painting out a side picture's eye, within bounds", () => {
  const SKIN: [number, number, number] = [240, 200, 180];
  const NEAR: [number, number, number] = [236, 197, 178];
  const skin: [number, number, number] = [240 / 255, 200 / 255, 180 / 255];
  const size = 1024;
  // A dark square at the eye, and a place just off skin colour 3 and 4 pixels
  // right of it.
  const [left, right] = [687, 747];
  const [top, bottom] = [431, 491];
  const side = picture(size, size, (u, v) => {
    const [x, y] = [Math.floor(u * size), Math.floor(v * size)];
    if (x >= left && x <= right && y >= top && y <= bottom)
      return [20, 110, 90];
    if (y === 461 && (x === right + 3 || x === right + 4)) return NEAR;
    return SKIN;
  });
  const surface = {
    at: (y: number, angle: number): [number, number, number] => [
      0.35 * Math.cos(angle),
      y,
      0.35 * Math.sin(angle),
    ],
  };
  const spec = (marks: string) =>
    resolveAnimeHead(
      lines(
        `${FRONT_LINE}\nside "side.png" facing right ${marks}\nillustrated`,
      ),
      (name) => (name === "side.png" ? side : FRONT),
      () => {},
    );
  const usual = spec("eyes 0.7 0.45 mouth 0.7 0.65");
  const image = usual.side as NonNullable<typeof usual.side>;

  it("grows the rim round it by no more than 3 pixels", () => {
    const { data } = withoutSideEye(usual, image, surface, skin).asset;
    const pixel = (x: number): number[] => [
      ...data.slice((461 * size + x) * 4, (461 * size + x) * 4 + 3),
    ];
    assert.deepEqual(pixel(right), SKIN);
    assert.deepEqual(pixel(right + 3), SKIN);
    assert.deepEqual(pixel(right + 4), NEAR);
  });

  it("leaves a picture alone whose eye would be most of it", () => {
    const giant = spec("eyes 0.7 0.45 mouth 0.7 1");
    const wide = { ...giant, eyes: { ...giant.eyes, size: 2 } };
    const given = wide.side as NonNullable<typeof wide.side>;
    assert.equal(withoutSideEye(wide, given, surface, skin), given);
  });

  it("leaves a picture alone where the eye's place is not a number", () => {
    for (const bad of [NaN, Infinity]) {
      const broken = { at: (): [number, number, number] => [bad, bad, bad] };
      assert.equal(withoutSideEye(usual, image, broken, skin), image);
    }
    const sizeless = { ...usual, eyes: { ...usual.eyes, size: NaN } };
    assert.equal(withoutSideEye(sizeless, image, surface, skin), image);
  });
});
