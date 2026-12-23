// `penguin { … }` (`src/shapescript/penguin.ts`), through the function `nature`
// calls: what its fields are and what it refuses, that a build is the same for
// a seed and bounded for a `detail`, that it draws in five calls with one
// light that hangs with the lantern, that it stands on the ground facing +Z
// with the lantern on +X, that its motion is small, seekable and goes round,
// and `shortFur`, the fibres it shares with other shapes.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { penguin, shortFur } from "../src/shapescript/penguin";
import { disposeObject3D } from "../src/shapescript/dispose";
import type { Expression, SceneField } from "../src/shapescript/types";

const number = (value: number): Expression => ({ type: "number", value });
const fields = (values: Record<string, number | number[]>): SceneField[] =>
  Object.entries(values).map(([name, value]) => ({
    name,
    value: Array.isArray(value)
      ? { type: "tuple", elements: value.map(number) }
      : number(value),
  }));
/** As the builder's `fieldNumbers` reads a field: up to `most` numbers. */
function read(name: string, value: Expression, most: number): number[] {
  const numbers = (value.type === "tuple" ? value.elements : [value]).map(
    (one) => (one.type === "number" ? one.value : NaN),
  );
  if (numbers.length > most) throw Error(name + " takes up to " + most);
  return numbers;
}
const build = (values: Record<string, number | number[]> = {}) =>
  penguin(fields(values), read);
const meshes = (root: THREE.Object3D) => {
  const found: THREE.Mesh[] = [];
  root.traverse((part) => {
    if (part instanceof THREE.Mesh) found.push(part);
  });
  return found;
};
const mesh = (root: THREE.Object3D, name: string) => {
  const found = root.getObjectByName(name);
  assert.ok(found instanceof THREE.Mesh, name);
  return found as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
};
const positions = (root: THREE.Object3D, name: string) =>
  Array.from(mesh(root, name).geometry.getAttribute("position").array);
const vertices = (root: THREE.Object3D) =>
  meshes(root).reduce(
    (sum, part) => sum + part.geometry.getAttribute("position").count,
    0,
  );
const lightOf = (root: THREE.Object3D) => root.getObjectByName("lantern-light");

describe("penguin", () => {
  it("stands 2 tall on the ground, facing +Z with the lantern on +X", () => {
    const { object, effect } = build();
    assert.equal(effect, undefined);
    assert.equal(object.name, "penguin");
    assert.equal(object.scale.x, 2);
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    assert.ok(Math.abs(box.min.y) < 0.02, "feet on the ground");
    assert.ok(box.max.y > 2 && box.max.y < 2.3, "the pole tops the crown");
    const down = new THREE.Box3().setFromObject(mesh(object, "penguin-down"));
    assert.ok(Math.abs(down.max.y - 2) < 0.2, "the crown is at `height`");
    const eyes = new THREE.Box3().setFromObject(mesh(object, "penguin-gloss"));
    assert.ok(eyes.min.z > 0.2 && eyes.max.y > 1.5, "eyes at the front, high");
    const lamp = object.getObjectByName("lantern");
    assert.ok(lamp);
    const at = lamp.getWorldPosition(new THREE.Vector3());
    assert.ok(at.x > 1 && at.y > 2, "the lantern is high on +X");
    disposeObject3D(object);
  });

  it("draws in five calls with four materials, vertex colours and unit normals", () => {
    const { object } = build({ detail: 0 });
    const parts = meshes(object);
    assert.deepEqual(parts.map((part) => part.name).sort(), [
      "lantern-frame",
      "lantern-shade",
      "penguin-down",
      "penguin-gloss",
      "penguin-leather",
    ]);
    assert.equal(new Set(parts.map((part) => part.material)).size, 4);
    for (const part of parts) {
      const { geometry } = part;
      const p = geometry.getAttribute("position"),
        n = geometry.getAttribute("normal"),
        c = geometry.getAttribute("color");
      assert.ok(geometry.index && c.count === p.count, part.name);
      assert.ok(Array.from(p.array).every(Number.isFinite), part.name);
      assert.ok(
        Array.from(c.array).every((v) => v >= 0 && v <= 1),
        part.name,
      );
      const index = geometry.index.array;
      let most = 0;
      for (const at of index) most = Math.max(most, at);
      assert.ok(most < p.count, part.name);
      const normal = new THREE.Vector3();
      for (let k = 0; k < n.count; k += 97)
        assert.ok(
          Math.abs(normal.fromBufferAttribute(n, k).length() - 1) < 1e-3,
          part.name,
        );
    }
    disposeObject3D(object);
  });

  it("paints the one skin: warm white in front, blue black behind", () => {
    const { object } = build({ detail: 0, height: 1 });
    const { geometry } = mesh(object, "penguin-down");
    const p = geometry.getAttribute("position"),
      c = geometry.getAttribute("color");
    let front = 0,
      back = 0,
      red = 0;
    for (let k = 0; k < p.count; k++) {
      const [r, g, b] = [c.getX(k), c.getY(k), c.getZ(k)];
      if (r > 0.7 && g > 0.6 && b > 0.5) {
        if (p.getZ(k) > 0.1) front++;
        // (Both flippers are pale beneath, so only between them.)
        if (p.getZ(k) < -0.05 && Math.abs(p.getX(k)) < 0.15) back++;
      }
      if (r > 0.4 && g < 0.12) red++;
    }
    assert.ok(front > 500, "a belly and a mask");
    assert.equal(back, 0, "none on the back");
    assert.ok(red > 500, "a red scarf");
  });

  it("is the same for a seed and differs between seeds", () => {
    const a = build({ detail: 0, seed: 5 }).object,
      b = build({ detail: 0, seed: 5 }).object,
      c = build({ detail: 0, seed: 6 }).object;
    for (const name of ["penguin-down", "penguin-leather", "lantern-shade"])
      assert.deepEqual(positions(a, name), positions(b, name), name);
    assert.notDeepEqual(
      positions(a, "penguin-down"),
      positions(c, "penguin-down"),
    );
    assert.equal(vertices(a), vertices(b));
    assert.ok(
      Math.abs(vertices(a) - vertices(c)) < 0.02 * vertices(a),
      "a seed hardly changes the cost",
    );
  });

  it("bounds its vertices by `detail`", () => {
    const counts = [0, 1, 2].map((detail) =>
      vertices(build({ detail }).object),
    );
    assert.ok(counts[0] && counts[1] && counts[2]);
    assert.ok(counts[0] < 70_000, String(counts[0]));
    assert.ok(counts[0] < counts[1] && counts[1] < 190_000, String(counts[1]));
    assert.ok(counts[1] < counts[2] && counts[2] < 400_000, String(counts[2]));
    assert.equal(vertices(build({ detail: 1 }).object), counts[1]);
  });

  it("places, turns by half turns and scales", () => {
    const { object } = build({
      detail: 0,
      position: [3, 1, -2],
      yaw: 0.5,
      height: 0.5,
    });
    assert.deepEqual(object.position.toArray(), [3, 1, -2]);
    assert.ok(Math.abs(object.rotation.y - Math.PI / 2) < 1e-12);
    assert.deepEqual(object.scale.toArray(), [0.5, 0.5, 0.5]);
  });

  it("lights the lantern by `lantern`, and not at all at 0", () => {
    const lit = build({ detail: 0 }).object,
      half = build({ detail: 0, lantern: 0.5 }).object,
      dark = build({ detail: 0, lantern: 0 }).object;
    const light = lightOf(lit),
      dim = lightOf(half);
    assert.ok(light instanceof THREE.PointLight);
    assert.ok(dim instanceof THREE.PointLight);
    assert.equal(light.parent?.name, "lantern");
    assert.ok(light.color.r > light.color.b, "warm");
    assert.ok(Math.abs(dim.intensity - light.intensity / 2) < 1e-9);
    assert.equal(lightOf(dark), undefined);
    const paper = (root: THREE.Object3D) =>
      mesh(root, "lantern-shade").material as THREE.MeshStandardMaterial;
    assert.ok(paper(lit).emissiveIntensity > paper(half).emissiveIntensity);
    assert.ok(paper(lit).emissiveMap);
    assert.equal(paper(dark).emissive.getHex(), 0);
    assert.equal(paper(dark).emissiveMap, null);
    for (const root of [lit, half, dark]) disposeObject3D(root);
  });

  it("refuses unknown, repeated, mis-sized, unbounded and out-of-range fields", () => {
    const refuses = (
      values: Record<string, number | number[]>,
      message: RegExp,
    ) => assert.throws(() => build(values), message, JSON.stringify(values));
    refuses({ colour: 1 }, /unknown field colour/);
    assert.throws(
      () => penguin([...fields({ seed: 1 }), ...fields({ seed: 2 })], read),
      /duplicate seed/,
    );
    refuses({ position: [1, 2] }, /invalid position/);
    assert.throws(() => build({ height: [1, 2] }), /height/);
    refuses({ height: NaN }, /invalid height/);
    refuses({ yaw: Infinity }, /invalid yaw/);
    refuses({ position: [0, 0, 1e6] }, /invalid position/);
    refuses({ seed: 1.5 }, /seed must be an integer/);
    for (const values of [
      { height: 0 },
      { height: -2 },
      { height: 101 },
      { detail: -0.1 },
      { detail: 2.1 },
      { lantern: -0.1 },
      { lantern: 1.1 },
      { duration: 0 },
      { duration: -1 },
      { duration: 301 },
    ])
      refuses(values, /out of range/);
  });
});

describe("penguin duration", () => {
  const moving = () => build({ detail: 0, duration: 6, seed: 3 });

  it("is off by default and as long as `duration` when given", () => {
    assert.equal(build({ detail: 0 }).effect, undefined);
    assert.equal(moving().effect?.end, 6);
  });

  it("stands the same pose at a time in any order of seeks, and goes round", () => {
    const poser = () => {
      const { object, effect } = moving();
      const light = lightOf(object);
      assert.ok(effect && light);
      return (time: number) => {
        effect.seek(time, 6);
        object.updateMatrixWorld(true);
        return [
          ...positions(object, "penguin-down"),
          ...positions(object, "penguin-gloss"),
          ...light.getWorldPosition(new THREE.Vector3()).toArray(),
        ];
      };
    };
    const pose = poser();
    const first = pose(2.3);
    assert.notDeepEqual(pose(5.1), first);
    pose(0.4);
    assert.ok(
      pose(2.3).every((v, k) => v === first[k]),
      "in any order",
    );
    assert.ok(
      poser()(2.3).every((v, k) => v === first[k]),
      "in any build",
    );
    const start = pose(0);
    assert.ok(
      pose(6).every((v, k) => v === start[k]),
      "round at the end",
    );
    assert.ok(
      pose(12).every((v, k) => v === start[k]),
      "and after it",
    );
    const before = pose(-3.7);
    assert.ok(
      first.every((v, k) => Math.abs(v - (before[k] ?? 0)) < 1e-5),
      "and before it",
    );
  });

  it("breathes, looks to the lantern, blinks and sways a little", () => {
    const { object, effect } = moving();
    assert.ok(effect);
    const light = lightOf(object);
    assert.ok(light);
    const rest = build({ detail: 0, seed: 3 }).object;
    const still = {
      down: positions(rest, "penguin-down"),
      gloss: positions(rest, "penguin-gloss"),
      leather: positions(rest, "penguin-leather"),
    };
    const eyesX = (values: number[]) => {
      let sum = 0;
      for (let k = 0; k < values.length; k += 3) sum += values[k] ?? 0;
      return (sum * 3) / values.length;
    };
    const moved = (a: number[], b: number[]) => {
      let most = 0;
      for (let k = 0; k < a.length; k += 3)
        most = Math.max(
          most,
          Math.hypot(
            (a[k] ?? 0) - (b[k] ?? 0),
            (a[k + 1] ?? 0) - (b[k + 1] ?? 0),
            (a[k + 2] ?? 0) - (b[k + 2] ?? 0),
          ),
        );
      return most;
    };
    let turned = 0,
      swung = 0,
      blinked = 0,
      breathed = 0,
      furthest = 0;
    const hung = new Set<string>();
    for (let time = 0; time < 6; time += 0.05) {
      effect.seek(time, 6);
      object.updateMatrixWorld(true);
      const gloss = positions(object, "penguin-gloss"),
        down = positions(object, "penguin-down");
      turned = Math.max(turned, eyesX(gloss) - eyesX(still.gloss));
      // Before the head turns, the satchel only breathes with the belly.
      if (time < 1)
        breathed = Math.max(
          breathed,
          moved(positions(object, "penguin-leather"), still.leather),
        );
      // Lids move more than the head they are on does.
      blinked = Math.max(
        blinked,
        moved(down, still.down) - moved(gloss, still.gloss),
      );
      furthest = Math.max(furthest, moved(down, still.down));
      const lamp = object.getObjectByName("lantern");
      assert.ok(lamp);
      swung = Math.max(swung, Math.abs(lamp.rotation.z));
      const from = lamp.getWorldPosition(new THREE.Vector3());
      hung.add(
        light
          .getWorldPosition(new THREE.Vector3())
          .sub(from)
          .length()
          .toFixed(6),
      );
    }
    assert.ok(turned > 0.02, "the eyes go toward the lantern (+X)");
    assert.ok(breathed > 0.001 && breathed < 0.02, "a breath is small");
    assert.ok(blinked > 0.01, "the lids close");
    assert.ok(swung > 0.03 && swung < 0.12, "the lantern sways a few degrees");
    assert.ok(furthest < 0.16, "nothing flies off");
    assert.equal(hung.size, 1, "the light hangs with the shade");
    const sphere = mesh(object, "penguin-down").geometry.boundingSphere;
    assert.ok(sphere && sphere.radius > 0.5);
    disposeObject3D(object);
  });
});

describe("shortFur", () => {
  const ball = () => new THREE.SphereGeometry(1, 12, 8);

  it("roots tapered fibres on any mesh, the same for a seed", () => {
    const options = { count: 500, length: 0.2, seed: 9, color: 0x3366cc };
    const a = shortFur(ball(), options),
      b = shortFur(ball(), options),
      c = shortFur(ball(), { ...options, seed: 10 });
    const p = a.getAttribute("position");
    assert.equal(p.count, 500 * 7);
    assert.equal(a.index?.count, 500 * 27);
    assert.deepEqual(
      Array.from(p.array),
      Array.from(b.getAttribute("position").array),
    );
    assert.notDeepEqual(
      Array.from(p.array),
      Array.from(c.getAttribute("position").array),
    );
    const at = new THREE.Vector3();
    let beyond = 0;
    for (let k = 6; k < p.count; k += 7)
      if (at.fromBufferAttribute(p, k).length() > 1.05) beyond++;
    assert.ok(beyond > 450, "tips stand off the surface");
    const colour = a.getAttribute("color");
    assert.ok(colour.getZ(6) > colour.getX(6), "the colour given");
    assert.ok(a.getAttribute("normal") && a.boundingSphere);
    const bare = ball();
    bare.deleteAttribute("normal");
    assert.equal(shortFur(bare, options).getAttribute("position").count, 3500);
    assert.equal(bare.getAttribute("normal"), undefined, "the source is kept");
    assert.equal(
      shortFur(ball(), { ...options, segments: 1 }).getAttribute("position")
        .count,
      500 * 4,
    );
  });

  it("takes the mesh's colours and thins by `scale` without moving the rest", () => {
    const source = ball();
    const count = source.getAttribute("position").count;
    source.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(new Array(count * 3).fill(0.5), 3),
    );
    const all = shortFur(source, { count: 400, length: 0.1, variation: 0 }),
      top = shortFur(source, {
        count: 400,
        length: 0.1,
        variation: 0,
        scale: (position) => (position.y > 0 ? 1 : 0),
      });
    assert.ok(Math.abs(all.getAttribute("color").getX(3) - 0.5) < 1e-6);
    const some = top.getAttribute("position");
    assert.ok(some.count > 0 && some.count < 400 * 7);
    assert.ok(Array.from(some.array).every((v, k) => k % 3 !== 1 || v > -0.2));
    const kept = new Set(
      Array.from(all.getAttribute("position").array).map((v) => v.toFixed(5)),
    );
    assert.ok(Array.from(some.array).every((v) => kept.has(v.toFixed(5))));
  });

  it("refuses counts and lengths it cannot make", () => {
    for (const options of [
      { count: 0, length: 1 },
      { count: 200001, length: 1 },
      { count: 1.5, length: 1 },
      { count: 10, length: 0 },
      { count: 10, length: 1, seed: 0.5 },
    ])
      assert.throws(() => shortFur(ball(), options), /fur needs/);
    assert.throws(
      () => shortFur(new THREE.BufferGeometry(), { count: 1, length: 1 }),
      /fur needs a surface/,
    );
  });
});
