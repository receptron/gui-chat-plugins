// `cottage`: the chalet through its own function, as `nature` will call it.
// What is refused and why; that a seed makes the same house twice; that the
// vertices stay bounded at every level and size; that every lit surface faces
// outward; that it is a handful of draw calls and no lights; that the rooms
// sit behind the walls and glow by themselves; that snow and the light on it
// come and go with their fields; and that a snow cap made elsewhere is put on
// each roof face the way its maker was told.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { cottage, COTTAGE_FIELDS } from "../src/shapescript/cottage";
import { disposeObject3D } from "../src/shapescript/dispose";
import type { Expression, SceneField } from "../src/shapescript/types";

type Given = Record<string, number | number[]>;
type Triple = [number, number, number];
const numbers = new Map<Expression, number[]>();
function fieldsOf(given: Given, extra: [string, number | number[]][] = []) {
  return [...Object.entries(given), ...extra].map(([name, v]): SceneField => {
    const value: Expression = { type: "string", value: name } as Expression;
    numbers.set(value, [v].flat());
    return { name, value };
  });
}
const read = (_: string, value: Expression, most: number) =>
  (numbers.get(value) ?? []).slice(0, most + 1);
const build = (given: Given = {}, cap?: Parameters<typeof cottage>[2]) =>
  cottage(fieldsOf(given), read, cap).object;

const meshes = (object: THREE.Object3D) => object.children as THREE.Mesh[];
const find = (object: THREE.Object3D, name: string) =>
  meshes(object).find((m) => m.name === "cottage-" + name);
function part(object: THREE.Object3D, name: string) {
  const mesh = find(object, name);
  assert.ok(mesh, "no " + name);
  return mesh;
}
/** A part's attribute, by default its points. */
const attr = (object: THREE.Object3D, name: string, attribute = "position") =>
  part(object, name).geometry.getAttribute(attribute) as THREE.BufferAttribute;
const count = (object: THREE.Object3D) =>
  meshes(object).reduce(
    (sum, m) => sum + m.geometry.getAttribute("position").count,
    0,
  );
const most = (attribute: THREE.BufferAttribute, sign = 1) =>
  Array.from(attribute.array).reduce(
    (a, b) => Math.max(a, sign * b),
    -Infinity,
  );
const radians = (degrees: number) => (degrees * Math.PI) / 180;

describe("cottage fields", () => {
  it("refuses what it does not know, twice given, or out of range", () => {
    const bad = (given: Given, why: RegExp, extra?: [string, number][]) =>
      assert.throws(() => cottage(fieldsOf(given, extra), read), why);
    bad({ colour: 1 }, /unknown field colour/);
    bad({ constructor: 1 }, /unknown field constructor/);
    bad({ width: 5 }, /duplicate width/, [["width", 5]]);
    bad({ position: [1, 2] }, /position needs 3 numbers/);
    bad({ width: [5, 4] }, /width needs a number/);
    bad({ width: NaN }, /width needs a number/);
    bad({ depth: Infinity }, /depth needs a number/);
    bad({ width: 1.9 }, /width needs a number from 2 to 20/);
    bad({ pitch: 61 }, /pitch/);
    bad({ snow: -0.1 }, /snow/);
    bad({ lit: 1.1 }, /lit/);
    bad({ detail: 3 }, /detail/);
    bad({ detail: 0.5 }, /whole numbers/);
    bad({ floors: 1.5 }, /whole numbers/);
    bad({ seed: 0.5 }, /whole numbers/);
    bad({ floors: 2 }, /2\.4 for each floor/);
  });

  it("documents every field it reads", () => {
    assert.deepEqual(
      [...COTTAGE_FIELDS.keys()].sort(),
      "depth detail floors height lit pitch position seed snow width yaw".split(
        " ",
      ),
    );
  });
});

describe("cottage", () => {
  it("is five draw calls, no lights, and no effect", () => {
    const { object, effect } = cottage([], read);
    assert.equal(effect, undefined);
    assert.deepEqual(
      object.children.map((c) => c.name),
      ["wood", "stone", "snow", "glow", "spill"].map((n) => "cottage-" + n),
    );
    object.traverse((o) => assert.ok(!(o as THREE.Light).isLight));
    for (const name of ["wood", "stone", "snow"]) {
      const material = part(object, name).material;
      assert.ok(material instanceof THREE.MeshStandardMaterial);
      assert.ok(material.vertexColors);
    }
    const light = part(object, "spill").material as THREE.MeshBasicMaterial;
    assert.equal(light.blending, THREE.AdditiveBlending);
    assert.ok(light.transparent && !light.depthWrite);
    const owned = new Set(
      meshes(object).flatMap((m) => [m.geometry, m.material]),
    );
    assert.equal(owned.size, 10);
    disposeObject3D(object);
  });

  it("stands on its position, as wide and deep as asked, gables to z", () => {
    const object = build({ snow: 0, lit: 0 });
    const box = new THREE.Box3().setFromObject(object);
    assert.ok(Math.abs(box.min.y) < 1e-6);
    // Eaves overhang the 5 m of wall by half a metre a side; the ridge is
    // the 3 m of wall on its footing, and the roof's rise above it.
    assert.ok(Math.abs(box.max.x - 3) < 0.15, String(box.max.x));
    assert.ok(Math.abs(box.min.x + 3) < 0.15);
    const rise = 2.5 * Math.tan(radians(38));
    assert.ok(box.max.y > 3.4 + rise && box.max.y < 3.4 + rise + 1.4);
    // The porch is in front of the +z gable.
    assert.ok(box.max.z > 2 + 1.2 && box.min.z > -2.6);
    const moved = build({ position: [10, 2, -4], yaw: 0.5, snow: 0, lit: 0 });
    assert.deepEqual(moved.position.toArray(), [10, 2, -4]);
    assert.equal(moved.rotation.y, Math.PI / 2);
    const turned = new THREE.Box3().setFromObject(moved);
    assert.ok(Math.abs(turned.min.y - 2) < 1e-6);
    assert.ok(turned.max.x > 10 + 2 + 1.2, "the porch now faces +x");
  });

  it("is the same house for the same seed, and another for another", () => {
    const flat = (given: Given) =>
      meshes(build(given)).flatMap((m) => [
        ...m.geometry.getAttribute("position").array,
        ...m.geometry.getAttribute("color").array,
      ]);
    const one = flat({ seed: 7 });
    assert.deepEqual(flat({ seed: 7 }), one);
    assert.notDeepEqual(flat({ seed: 8 }), one);
  });

  it("keeps its vertices bounded at every level and size", () => {
    const [low, mid, high] = [0, 1, 2].map((detail) =>
      count(build({ detail })),
    ) as Triple;
    assert.ok(low < mid * 0.75 && mid <= high, `${low} ${mid} ${high}`);
    assert.ok(mid < 32000, String(mid));
    assert.ok(count(build({ detail: 2, snow: 0 })) < 60000);
    for (const snow of [0, 1]) {
      const big = { width: 20, depth: 20, height: 12, floors: 3, pitch: 60 };
      const n = count(build({ ...big, detail: 2, snow, lit: 1 }));
      assert.ok(n < 150000, `${n} vertices with snow ${snow}`);
    }
    const small = build({ width: 2, depth: 2, height: 2.4, pitch: 15 });
    assert.ok(count(small) > 2000);
  });

  it("makes finite points, unit normals, and faces that look outward", () => {
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      c = new THREE.Vector3(),
      n = new THREE.Vector3();
    for (const given of [{}, { snow: 0, detail: 2, floors: 2, height: 5.4 }])
      for (const mesh of meshes(build(given))) {
        const p = mesh.geometry.getAttribute("position"),
          normal = mesh.geometry.getAttribute("normal"),
          color = mesh.geometry.getAttribute("color"),
          index = mesh.geometry.getIndex();
        assert.ok(index && index.count % 3 === 0, mesh.name);
        assert.ok(p.array.every(Number.isFinite), mesh.name);
        assert.ok(
          color.array.every((x) => x >= 0 && x < 8),
          mesh.name,
        );
        if (!(mesh.material instanceof THREE.MeshStandardMaterial)) continue;
        let wrong = 0;
        for (let t = 0; t < index.count; t += 3) {
          const [i, j, k] = [0, 1, 2].map((o) => index.getX(t + o)) as Triple;
          a.fromBufferAttribute(p, i);
          b.fromBufferAttribute(p, j).sub(a);
          c.fromBufferAttribute(p, k).sub(a);
          const face = b.cross(c);
          if (face.length() < 1e-9) continue;
          n.fromBufferAttribute(normal, i);
          assert.ok(Math.abs(n.length() - 1) < 1e-3, mesh.name);
          n.add(a.fromBufferAttribute(normal, j));
          n.add(a.fromBufferAttribute(normal, k));
          if (face.dot(n) <= 0) wrong++;
        }
        assert.equal(wrong, 0, mesh.name);
      }
  });

  it("varies its boards, and frosts what faces the sky under snow", () => {
    const color = attr(build({ snow: 0 }), "wood", "color");
    const tones = new Set(
      Array.from({ length: color.count }, (_, i) => color.getX(i).toFixed(3)),
    );
    assert.ok(tones.size > 100);
    // Frost is white, and no bare wood is anywhere near as blue.
    const bluest = (given: Given) => {
      const wood = attr(build(given), "wood", "color");
      let blue = 0;
      for (let i = 0; i < wood.count; i++) blue = Math.max(blue, wood.getZ(i));
      return blue;
    };
    assert.ok(bluest({ snow: 0.3 }) > bluest({ snow: 0 }) + 0.15);
  });

  // The house is hollow and one-sided: without these a seam between two
  // boards shows the sky beyond the far wall.
  it("backs each wall with one dark sheet, open only at its openings", () => {
    for (const given of [{}, { floors: 2, height: 5.4, width: 7, seed: 3 }]) {
      const object = build({ snow: 0, ...given }),
        half = (given.width ?? 5) / 2,
        high = 0.4 + (given.height ?? 3),
        p = attr(object, "wood"),
        normal = attr(object, "wood", "normal"),
        color = attr(object, "wood", "color"),
        index = part(object, "wood").geometry.getIndex();
      assert.ok(index);
      // The back gable's sheet: 0.105 behind the face of the wall at z -2.
      const plane = -2 + 0.105,
        on = (i: number) => Math.abs(p.getZ(i) - plane) < 1e-5,
        sheet: Triple[] = [],
        joints = new Set<number>();
      for (let t = 0; t < index.count; t += 3) {
        const ids = [0, 1, 2].map((k) => index.getX(t + k)) as Triple;
        if (!ids.every(on)) continue;
        sheet.push(ids);
        for (const i of ids) {
          joints.add(i);
          assert.equal(normal.getZ(i), -1);
          assert.ok(color.getX(i) < 0.03, "dark");
        }
      }
      assert.ok(sheet.length > 20, String(sheet.length));
      // It lies in no other face's plane: nothing else that faces the same
      // way is within 3 mm of it (but its own corners inside an opening).
      const dark = color.getX(sheet[0]?.[0] ?? 0);
      for (let i = 0; i < p.count; i++)
        assert.ok(
          joints.has(i) ||
            (on(i) && color.getX(i) === dark) ||
            normal.getZ(i) > -0.9 ||
            Math.abs(p.getZ(i) - plane) > 0.003,
        );
      // Its triangles share corners, so they have no seams of their own.
      const edges = new Map<string, number>();
      for (const ids of sheet)
        ids.forEach((i, k) => {
          const j = ids[(k + 1) % 3] ?? 0,
            key = Math.min(i, j) + " " + Math.max(i, j);
          edges.set(key, (edges.get(key) ?? 0) + 1);
        });
      assert.ok([...edges.values()].every((n) => n < 3));
      const covered = (x: number, y: number) =>
        sheet.some((ids) => {
          const [a, b, c] = ids.map((i) => [p.getX(i) - x, p.getY(i) - y]) as [
            number[],
            number[],
            number[],
          ];
          const side = (u: number[], v: number[]) =>
            (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0);
          const s = [side(a, b), side(b, c), side(c, a)];
          return s.every((v) => v >= 0) || s.every((v) => v <= 0);
        });
      // Wherever it is open there is a room behind, and nowhere else: under
      // the rake of the gable as well as on the wall below it.
      const rooms = part(object, "glow"),
        caster = new THREE.Raycaster(),
        tan = Math.tan(radians(38));
      let open = 0,
        shut = 0;
      for (let x = -half + 0.1; x < half - 0.1; x += 0.047)
        for (let y = 0.05; y < high + (half - Math.abs(x)) * tan; y += 0.047) {
          if (covered(x, y)) {
            shut++;
            continue;
          }
          open++;
          caster.set(
            new THREE.Vector3(x, y, -9),
            new THREE.Vector3(0, 0, 1).normalize(),
          );
          assert.ok(caster.intersectObject(rooms).length, `${x} ${y}`);
        }
      assert.ok(open > 100 && shut > open * 3, `${open} ${shut}`);
      // And it is in front of no window: every pale sash, 0.17 back in its
      // recess, is seen through a hole in it.
      let sashes = 0;
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getZ(i) + 1.83) > 0.03 || color.getX(i) < 0.44) continue;
        sashes++;
        assert.ok(!covered(p.getX(i), p.getY(i)), "a sash behind the sheet");
      }
      assert.ok(sashes > 100, String(sashes));
    }
  });

  it("keeps frost and light out of the joints between its boards", () => {
    // A plank's upper side on the +x wall: under snow it was frosted, and
    // its rounded arris drew a pale line along every board.
    for (const snow of [0, 0.3]) {
      const object = build({ snow }),
        p = attr(object, "wood"),
        normal = attr(object, "wood", "normal"),
        color = attr(object, "wood", "color");
      let tops = 0,
        faces = 0,
        top = 0,
        face = 0;
      for (let i = 0; i < p.count; i++) {
        // Between the boards' backs and their faces, then the faces alone:
        // the liners, casings and shutters are all a little further out.
        const x = p.getX(i),
          inWall =
            p.getY(i) > 0.8 && p.getY(i) < 3 && Math.abs(p.getZ(i)) < 1.7;
        if (inWall && x > 2.41 && x < 2.504 && normal.getY(i) > 0.9) {
          tops++;
          top += color.getX(i);
          assert.ok(color.getZ(i) < 0.05, "no frost in a joint");
        }
        if (inWall && x > 2.499 && x < 2.513 && normal.getX(i) > 0.9) {
          faces++;
          face += color.getX(i);
        }
      }
      assert.ok(tops > 20 && faces > 20, `${tops} ${faces}`);
      assert.ok(top / tops < (face / faces) * 0.5, "a joint is in shadow");
    }
  });

  it("cores its chimney and beams its ridge", () => {
    const object = build({ snow: 0 }),
      stone = attr(object, "stone"),
      ridge = 3.5 + 2.5 * Math.tan(radians(38));
    // The cap slab is the highest stone, centred on the stack and 0.26 wider.
    const cap = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let i = 0; i < stone.count; i++)
      if (stone.getY(i) > ridge + 1)
        cap.expandByPoint(point.fromBufferAttribute(stone, i));
    const centre = cap.getCenter(new THREE.Vector3()),
      side = cap.max.x - cap.min.x - 0.26;
    assert.ok(side > 0.5 && side < 0.95, String(side));
    // The core's sides are 0.045 inside the stack's, clear of its stones'
    // 0.03 arrises, and it runs from inside the roof to inside the crown.
    const core = new THREE.Box3();
    for (let i = 0; i < stone.count; i++) {
      point.fromBufferAttribute(stone, i);
      const out = Math.max(
        Math.abs(point.x - centre.x),
        Math.abs(point.z - centre.z),
      );
      if (Math.abs(out - (side / 2 - 0.045)) < 1e-4) core.expandByPoint(point);
    }
    assert.ok(core.min.y < ridge - 0.4 && core.max.y > ridge + 0.7);
    assert.ok(core.max.y < ridge + 0.77, "its head is inside the crown");
    // The ridge beam: wood on the centre line, from below the ridge into
    // the decks, as long as the roof between its barge boards.
    const wood = attr(object, "wood"),
      normal = attr(object, "wood", "normal"),
      beam = new THREE.Box3();
    for (let i = 0; i < wood.count; i++)
      if (
        Math.abs(Math.abs(wood.getX(i)) - 0.05) < 1e-6 &&
        Math.abs(normal.getX(i)) === 1 &&
        Math.abs(wood.getY(i) - ridge) < 0.25
      )
        beam.expandByPoint(point.fromBufferAttribute(wood, i));
    assert.ok(beam.min.y < ridge - 0.15 && beam.max.y > ridge);
    assert.ok(beam.max.z > 2.3 && beam.min.z < -2.3);
  });

  it("recesses its rooms behind the walls and lights them itself", () => {
    const lit = build({ lit: 1 });
    assert.ok(part(lit, "glow").material instanceof THREE.MeshBasicMaterial);
    const box = new THREE.Box3().setFromBufferAttribute(attr(lit, "glow"));
    // Only the lantern by the door stands proud of a wall, on the front.
    assert.ok(box.min.x > -2.5 && box.max.x < 2.5 && box.min.z > -2);
    assert.ok(box.max.z > 2 && box.max.z < 2.3);
    assert.ok(most(attr(lit, "glow", "color")) > 1.2, "bright enough to bloom");
    const dark = build({ lit: 0 });
    assert.ok(most(attr(dark, "glow", "color")) < 0.3);
    assert.equal(find(dark, "spill"), undefined);
  });

  it("lays its light on the ground in front of the lit windows", () => {
    const lit = build({ lit: 1, snow: 0 });
    const p = attr(lit, "spill");
    let ground = 0;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getY(i) - 0.03) > 1e-6) continue;
      ground++;
      // Bounded: it fades out within six metres of the walls.
      assert.ok(Math.abs(p.getX(i)) < 2.5 + 6 && Math.abs(p.getZ(i)) < 2 + 6);
    }
    assert.ok(ground > 100);
    // A pool fades to nothing at its rim; fewer lamps, less light.
    const color = attr(lit, "spill", "color");
    assert.equal(Math.abs(most(color, -1)), 0);
    assert.ok(attr(build({ lit: 0.3, snow: 0 }), "spill").count < p.count);
  });

  it("caps the roof with snow that rounds over the eaves", () => {
    const bare = build({ snow: 0 });
    assert.equal(find(bare, "snow"), undefined);
    const snowy = build({ snow: 0.4 });
    const box = new THREE.Box3().setFromBufferAttribute(attr(snowy, "snow"));
    const eave = 3 + 0.4 * Math.cos(radians(38));
    assert.ok(box.max.x > eave && box.max.x < eave + 0.4, String(box.max.x));
    assert.ok(box.max.y > 3.5 + 2.5 * Math.tan(radians(38)) + 0.4);
    // Slates only where there is no snow to hide them.
    assert.ok(attr(bare, "stone").count > attr(snowy, "stone").count);
  });

  it("puts a cap made elsewhere on each roof face", () => {
    const calls: number[][] = [];
    const cap = (...args: number[]) => {
      calls.push(args);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(args[0], 0.1, args[1]));
      mesh.name = "cap";
      return mesh;
    };
    const pitch = Math.PI / 6,
      slope = 3 / Math.cos(pitch);
    const object = build({ pitch: 30, snow: 0.3, seed: 5 }, cap);
    assert.equal(calls.length, 2);
    for (const [i, call] of calls.entries()) {
      const [width, length, tilt, depth, seed] = call as [
        number,
        number,
        ...Triple,
      ];
      assert.ok(Math.abs(width - slope) < 1e-9);
      assert.ok(Math.abs(length - 4.9) < 1e-9);
      assert.ok(Math.abs(tilt - (i ? pitch : -pitch)) < 1e-9);
      assert.deepEqual([depth, seed], [0.3, 5 + i]);
    }
    const caps = object.children.filter((c) => c.name === "cap");
    assert.equal(caps.length, 2);
    object.updateMatrixWorld(true);
    const ridge = 3.5 + 2.5 * Math.tan(pitch);
    for (const [i, mesh] of caps.entries()) {
      const side = i ? -1 : 1;
      assert.deepEqual(mesh.rotation.toArray().slice(0, 3), [
        0,
        0,
        -side * pitch,
      ]);
      // Its low edge is over the eave, its high edge at the ridge, and it
      // lies on the roof deck: positive slope rises with x.
      const edge = (x: number) =>
        mesh.localToWorld(new THREE.Vector3((x * slope) / 2, 0, 0));
      const low = edge(side),
        high = edge(-side);
      assert.ok(Math.abs(low.x - side * 3) < 0.05, String(low.x));
      assert.ok(Math.abs(high.x) < 0.05 && Math.abs(high.y - ridge) < 0.08);
      assert.ok(low.y < high.y - 1.5 && Math.abs(low.z) < 1e-9);
    }
    // The cottage's own roof slab is not drawn under it.
    const own = build({ pitch: 30, snow: 0.3, seed: 5 });
    assert.ok(attr(object, "snow").count < attr(own, "snow").count);
    build({ snow: 0 }, cap);
    assert.equal(calls.length, 2, "no snow, no cap");
  });

  it("builds storeys, not a taller box", () => {
    const rooms = (given: Given) => attr(build(given), "glow").count;
    assert.ok(rooms({ height: 5.4, floors: 2 }) > rooms({ height: 5.4 }) * 1.3);
  });
});
