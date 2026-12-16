// A `rig anime`'s body, clothes and hair: the proportions it already has
// (`head`, `neck`, `body`, `legs`, `arms`, `width`, each a factor of its own
// from 0.4 to 2.5 at a `height` that stays), an `outfit` ("concert" the
// default, or "casual") and a `hairLength`. What must hold: each proportion
// moves the part it names and the figure stays its `height`; the outfit
// changes what is worn and nothing under it (the same bones, the same skin,
// the same skirt and tail that swing the same); the hair's length moves its
// own bones and meshes, and a mistake is said, naming the line.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { samples } from "../src/core/samples";

const build = (script: string): THREE.Group =>
  astToThreeJS(parseShapeScript(script));
const rig = (lines: string): string => `rig anime {\n${lines}\n}`;

const at = (root: THREE.Object3D, name: string): THREE.Vector3 => {
  const found = root.getObjectByName(name);
  assert.ok(found, `no "${name}"`);
  return found.getWorldPosition(new THREE.Vector3());
};

const meshes = (root: THREE.Object3D): THREE.Mesh[] => {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) list.push(o as THREE.Mesh);
  });
  return list;
};

/** The meshes drawn in a colour (the figure's colours are told apart by it). */
const inColour = (
  root: THREE.Object3D,
  [r, g, b]: [number, number, number],
): THREE.Mesh[] =>
  meshes(root).filter((mesh) => {
    const c = (mesh.material as THREE.MeshStandardMaterial).color;
    return (
      Math.abs(c.r - r) < 0.02 &&
      Math.abs(c.g - g) < 0.02 &&
      Math.abs(c.b - b) < 0.02
    );
  });

/** The lowest a mesh reaches at rest. */
const lowest = (list: THREE.Mesh[]): number =>
  Math.min(...list.map((mesh) => new THREE.Box3().setFromObject(mesh).min.y));

/** A dance that ends where it began, so the skirt and the tails swing. */
const DANCE =
  "dance {\n step bars 1 with clap\n sidestep beats 4 left\n sidestep beats 4 right\n spin bars 1 left\n}";

const turnOf = (root: THREE.Object3D, name: string): number =>
  2 *
  Math.acos(
    Math.min(
      1,
      Math.abs((root.getObjectByName(name) as THREE.Object3D).quaternion.w),
    ),
  );

describe("the proportions a `rig anime` already has", () => {
  const stand = (line: string) => {
    const group = build(rig(line));
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    const found = {
      height: box.max.y - box.min.y,
      hips: at(group, "hips").y,
      chest: at(group, "chest").y,
      neck: at(group, "neck").y,
      head: at(group, "head").y,
      span: Math.abs(
        at(group, "upper arm left").z - at(group, "upper arm right").z,
      ),
      arm: at(group, "upper arm left").distanceTo(at(group, "hand left")),
      warnings: sceneInfoOf(group).warnings ?? [],
    };
    disposeObject3D(group);
    return found;
  };

  it("each move the part they name, at a height that stays", () => {
    const base = stand("");
    assert.deepEqual(base.warnings, []);
    const legs = stand("legs 1.4");
    assert.ok(legs.hips > base.hips + 0.05, "longer legs lift the hips");
    const body = stand("body 1.4");
    assert.ok(
      body.neck - body.chest > base.neck - base.chest + 0.02,
      "a longer body",
    );
    const neck = stand("neck 1.4");
    assert.ok(neck.head - neck.neck > base.head - base.neck + 0.02, "a neck");
    const arms = stand("arms 1.4");
    assert.ok(arms.arm > base.arm * 1.3, "longer arms");
    assert.ok(Math.abs(arms.hips - base.hips) < 1e-6, "and nothing else");
    const width = stand("width 1.4");
    assert.ok(width.span > base.span * 1.3, "broader shoulders");
    const head = stand("head 1.4");
    assert.ok(head.hips < base.hips - 0.02, "a bigger head leaves less body");
    for (const each of [base, legs, body, neck, arms, width, head])
      assert.ok(
        Math.abs(each.height - base.height) < 0.08,
        `still her height: ${each.height} for ${base.height}`,
      );
  });

  it("are limited to 0.4 to 2.5, and said when they are not", () => {
    assert.throws(() => build(rig("legs 3")), /legs.*0\.4 to 2\.5/);
    assert.throws(() => build(rig("hairLength 0.1")), /hairLength/);
  });

  it("keep the skin and the sway of the tails and the skirt", () => {
    const group = build(rig(`legs 1.2\nwidth 1.15\n${DANCE}`));
    seekPose(group, 2.2);
    assert.ok(turnOf(group, "skirt 1") > 1e-4, "the skirt swings");
    assert.ok(turnOf(group, "twin tail left 2") > 1e-4, "the tail swings");
    assert.ok(
      meshes(group).some((m) => (m as THREE.SkinnedMesh).isSkinnedMesh),
    );
    assert.deepEqual(sceneInfoOf(group).warnings ?? [], []);
    disposeObject3D(group);
  });
});

describe("`outfit`", () => {
  const SKIN = "skin 1 0.1 0.1";
  const CLOTH = "color 0.1 0.1 1";
  const worn = (outfit: string) => build(rig(`${SKIN}\n${CLOTH}\n${outfit}`));

  it('is the concert dress unless it says, and `"concert"` says so', () => {
    const plain = worn("");
    const said = worn('outfit "concert"');
    assert.equal(meshes(plain).length, meshes(said).length);
    disposeObject3D(plain);
    disposeObject3D(said);
  });

  it("changes what is worn and nothing under it", () => {
    // (A rig that moves, so what is worn is skinned to its bones.)
    const concert = worn(DANCE);
    const casual = worn(`outfit "casual"\n${DANCE}`);
    // Less is worn: no frill, corset, belt, lacing, choker, sleeves or gloves.
    assert.ok(
      meshes(casual).length < meshes(concert).length - 6,
      `${meshes(casual).length} against ${meshes(concert).length}`,
    );
    // The same bones, to the name.
    const names = (root: THREE.Object3D): string[] => {
      const found: string[] = [];
      root.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh && o.name) found.push(o.name);
      });
      return found.sort();
    };
    assert.deepEqual(names(casual), names(concert));
    assert.ok(names(casual).includes("skirt 1"));
    assert.ok(names(casual).includes("twin tail left 1"));
    // Hands and arms are skin and are cloth no longer: more of her is skin
    // and less is cloth than before, and the skirt is still cloth.
    const skin = (root: THREE.Object3D) => inColour(root, [1, 0.1, 0.1]).length;
    const cloth = (root: THREE.Object3D) =>
      inColour(root, [0.1, 0.1, 1]).length;
    assert.ok(skin(casual) >= skin(concert), "the skin is kept");
    assert.ok(cloth(casual) < cloth(concert), "and less cloth");
    assert.ok(cloth(casual) >= 2, "a top and a skirt");
    // The top and the skirt are skinned to the bones, so they move with them.
    assert.ok(
      inColour(casual, [0.1, 0.1, 1]).filter(
        (mesh) => (mesh as THREE.SkinnedMesh).isSkinnedMesh,
      ).length >= 2,
      "a top and a skirt that bend",
    );
    assert.deepEqual(sceneInfoOf(casual).warnings ?? [], []);
    disposeObject3D(concert);
    disposeObject3D(casual);
  });

  it("keeps the secondary animation: the skirt and the tails swing as they did", () => {
    const concert = build(rig(DANCE));
    const casual = build(rig(`outfit "casual"\n${DANCE}`));
    let swung = 0;
    for (const t of [1.1, 2.6, 4.2]) {
      seekPose(concert, t);
      seekPose(casual, t);
      for (const bone of ["skirt 1", "skirt 6 tip", "twin tail left 2"]) {
        assert.ok(
          Math.abs(turnOf(concert, bone) - turnOf(casual, bone)) < 1e-9,
          `${bone} at ${t}`,
        );
        swung = Math.max(swung, turnOf(casual, bone));
      }
    }
    assert.ok(swung > 1e-3, `they swing at all (${swung})`);
    disposeObject3D(concert);
    disposeObject3D(casual);
  });

  it("works with the face, the head's own and every hairstyle", () => {
    for (const hair of ["twintails", "bob", "long"]) {
      const group = build(
        rig(
          `outfit "casual"\nanimeHead {\nhair ${hair}\n}\nface {\nkey 0 expression smile\nkey 2 wink left\n}`,
        ),
      );
      assert.deepEqual(sceneInfoOf(group).warnings ?? [], [], hair);
      disposeObject3D(group);
    }
  });

  it("is refused when it is not one of them, or on a rig that has none", () => {
    assert.throws(
      () => build(rig('outfit "kimono"')),
      /outfit.*"concert", "casual"/,
    );
    assert.throws(() => build(rig("outfit 3")), /outfit/);
    assert.throws(
      () => build('rig humanoid {\noutfit "casual"\n}'),
      /humanoid.*no `outfit`/,
    );
    assert.throws(
      () => build('rig anime {\noutfit "casual"\noutfit "concert"\n}'),
      /one `outfit`/,
    );
  });
});

describe("`hairLength`", () => {
  const HAIR = "hair 1 0 1";
  it("lengthens and shortens the twin tails, on the bones that swing", () => {
    const tip = (line: string) => {
      const group = build(rig(`${HAIR}\n${line}`));
      group.updateMatrixWorld(true);
      const y = at(group, "twin tail left tip").y;
      const reach = lowest(inColour(group, [1, 0, 1]));
      disposeObject3D(group);
      return { y, reach };
    };
    const short = tip("hairLength 0.6");
    const own = tip("");
    const long = tip("hairLength 1.6");
    assert.ok(short.y > own.y + 0.05 && own.y > long.y + 0.05, "the bones");
    assert.ok(short.reach > own.reach && own.reach > long.reach, "the hair");
  });

  it("takes a bob and long hair to where it says", () => {
    for (const hair of ["bob", "long"]) {
      // How low each mesh of the figure reaches, one by one: a longer length
      // takes some lower and none higher (the fringe and the rest are the
      // same whatever it is).
      const reaches = (line: string): number[] => {
        const group = build(rig(`${line}\nanimeHead {\nhair ${hair}\n}`));
        group.updateMatrixWorld(true);
        const found = meshes(group).map(
          (mesh) => new THREE.Box3().setFromObject(mesh).min.y,
        );
        disposeObject3D(group);
        return found;
      };
      const [short, own, long] = [
        reaches("hairLength 0.5"),
        reaches(""),
        reaches("hairLength 1.5"),
      ];
      assert.equal(short.length, long.length);
      const moved = (a: number[], b: number[]): number =>
        Math.max(...a.map((y, i) => y - (b[i] as number)));
      assert.ok(moved(short, own) > 0.01, `${hair}: shorter reaches higher`);
      assert.ok(moved(own, long) > 0.01, `${hair}: longer reaches lower`);
      assert.ok(moved(long, short) < 1e-9, `${hair}: nothing the other way`);
      assert.ok(moved(own, short) < 1e-9, `${hair}: nothing the other way`);
    }
  });

  it("keeps the sway of the tails and the skin, whatever the length", () => {
    for (const length of [0.6, 1.5]) {
      const group = build(rig(`hairLength ${length}\n${DANCE}`));
      seekPose(group, 2.4);
      assert.ok(turnOf(group, "twin tail left 2") > 1e-4, `at ${length}`);
      assert.deepEqual(sceneInfoOf(group).warnings ?? [], []);
      disposeObject3D(group);
    }
  });
});

describe("the wardrobe sample", () => {
  it("builds with no warning, and says its outfit and hair length", () => {
    const sample = samples.find((one) => one.name === "Anime wardrobe");
    assert.ok(sample, "the sample is there");
    const script = (sample?.args as { script: string }).script;
    assert.match(script, /outfit "casual"/);
    assert.match(script, /hairLength/);
    const group = build(script);
    assert.deepEqual(sceneInfoOf(group).warnings ?? [], []);
    disposeObject3D(group);
  });
});
