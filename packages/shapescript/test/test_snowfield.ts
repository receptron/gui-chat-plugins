import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  snowfield,
  snowHeight,
  snowCap,
  snowMaterial,
  SNOWFIELD_MAX_VERTICES,
  type SnowSpec,
} from "../src/shapescript/snowfield";
import type { Expression, SceneField } from "../src/shapescript/types";

// The parser's part, stood in for: a field's value is already its numbers.
const field = (name: string, ...numbers: number[]): SceneField =>
  ({ name, value: numbers as unknown as Expression }) as SceneField;
const read = (_name: string, value: Expression, most: number) => {
  const numbers = value as unknown as number[];
  assert.ok(numbers.length <= most || most > 0);
  return numbers;
};
const build = (...fields: SceneField[]) => {
  const { object, effect } = snowfield(fields, read);
  assert.equal(effect, undefined);
  assert.ok(object instanceof THREE.Group);
  assert.equal(object.children.length, 1);
  return { object, mesh: object.children[0] as THREE.Mesh };
};
const small = [field("size", 6, 8), field("detail", 0.5)];

it("refuses unknown, duplicate, mis-sized, non-finite and out-of-range fields", () => {
  const bad: SceneField[][] = [
    [field("colour", 1)],
    [field("depth", 1), field("depth", 1)],
    [field("size", 6)],
    [field("size", 6, 6, 6)],
    [field("wind", 1)],
    [field("depth", Number.NaN)],
    [field("position", 0, Infinity, 0)],
    [field("seed", 1.5)],
    [field("tracks", 2)],
    [field("depth", 0)],
    [field("depth", 4)],
    [field("size", 1, 6)],
    [field("size", 6, 500)],
    [field("path", -1)],
    [field("path", 0.1)],
    [field("size", 6, 6), field("path", 4)],
    [field("wind", 3, 3)],
    [field("detail", 0)],
    [field("detail", 3)],
  ];
  for (const fields of bad)
    assert.throws(() => snowfield(fields, read), /^Error: snowfield /);
});

it("is the height sampler, sampled, with its own normals", () => {
  const { object, mesh } = build(...small, field("position", 1, 2, 3));
  assert.deepEqual(object.position.toArray(), [1, 2, 3]);
  const spec = object.userData.snow as SnowSpec;
  assert.deepEqual(spec.size, [6, 8]);
  const p = mesh.geometry.getAttribute("position");
  const n = mesh.geometry.getAttribute("normal");
  const c = mesh.geometry.getAttribute("color");
  let within = 0;
  for (let i = 0; i < p.count; i++) {
    assert.ok(Math.abs(p.getX(i)) <= 3 + 1e-5 && Math.abs(p.getZ(i)) <= 4.001);
    // Coarse columns leave out what they cannot resolve; never the lie of the land.
    const d = Math.abs(p.getY(i) - snowHeight(p.getX(i), p.getZ(i), spec));
    assert.ok(d < 0.08, `vertex ${i} is ${d} off the sampler`);
    if (d < 1e-5) within++;
    const length = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
    assert.ok(Math.abs(length - 1) < 1e-4 && n.getY(i) > 0.2);
    for (const v of [c.getX(i), c.getY(i), c.getZ(i)])
      assert.ok(v > 0.4 && v <= 1);
    assert.ok(c.getZ(i) >= c.getX(i));
  }
  assert.ok(within > 0);
  // Every triangle faces up: the warped, zipped grid never folds.
  const index = mesh.geometry.getIndex();
  assert.ok(index);
  const t = new THREE.Triangle(),
    up = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    t.setFromAttributeAndIndices(
      p,
      index.getX(i),
      index.getX(i + 1),
      index.getX(i + 2),
    );
    assert.ok(t.getArea() > 0 && t.getNormal(up).y > 0);
  }
});

it("zips its columns of differing spacing without a gap", () => {
  const { mesh } = build(field("size", 20, 6), field("detail", 0.5));
  const index = mesh.geometry.getIndex();
  assert.ok(index);
  const edges = new Map<string, number>();
  for (let i = 0; i < index.count; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = index.getX(i + k),
        b = index.getX(i + ((k + 1) % 3));
      const key = Math.min(a, b) + "," + Math.max(a, b);
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  const p = mesh.geometry.getAttribute("position");
  let rim = 0;
  for (const [key, uses] of edges) {
    assert.ok(uses <= 2);
    if (uses === 2) continue;
    // An edge with one triangle is on the field's outline, nowhere inside.
    const [a, b] = key.split(",").map(Number) as [number, number];
    for (const v of [a, b])
      assert.ok(
        Math.abs(Math.abs(p.getZ(v)) - 3) < 1e-4 ||
          Math.abs(Math.abs(p.getX(v)) - 10) < 0.5,
      );
    rim++;
  }
  assert.ok(rim > 0);
});

it("gives the same field for the same seed, another for another", () => {
  const positions = (seed: number) =>
    build(...small, field("seed", seed)).mesh.geometry.getAttribute("position")
      .array;
  assert.deepEqual(positions(5), positions(5));
  assert.notDeepEqual(positions(5), positions(6));
  assert.equal(snowHeight(1.25, -2.5), snowHeight(1.25, -2.5, {}));
});

it("keeps its vertices under the budget whatever is asked", () => {
  const vertices = (...fields: SceneField[]) =>
    build(...fields).mesh.geometry.getAttribute("position").count;
  const usual = vertices();
  assert.ok(usual > 20000 && usual <= SNOWFIELD_MAX_VERTICES);
  assert.ok(vertices(field("detail", 0.5)) < usual);
  for (const fields of [
    [field("detail", 2)],
    [field("size", 400, 400), field("detail", 2)],
    [field("size", 2, 400), field("path", 0)],
  ])
    assert.ok(vertices(...fields) <= SNOWFIELD_MAX_VERTICES);
});

it("treads a path along Z, lower than its banks, with the ground at 0 in its middle", () => {
  const spec = { depth: 0.8, path: 2, tracks: 0 };
  for (let z = -10; z <= 10; z += 0.37) {
    let centre = 0,
      best = Infinity;
    // The path wanders; its floor is where the snow is lowest.
    for (let x = -1.5; x <= 1.5; x += 0.05) {
      const y = snowHeight(x, z, spec);
      if (y < best) [best, centre] = [y, x];
    }
    assert.ok(Math.abs(best) < 0.05, `floor ${best} at z ${z}`);
    for (const side of [-1, 1])
      assert.ok(snowHeight(centre + side * 2.6, z, spec) > best + 0.12);
  }
  assert.ok(Math.abs(snowHeight(0, 0, spec)) < 0.03);
  // No path: open snow, still met at 0 in the middle.
  const open = { path: 0, tracks: 0 };
  assert.ok(Math.abs(snowHeight(0, 0, open)) < 0.02);
  let lowest = Infinity,
    highest = -Infinity;
  for (let x = -12; x <= 12; x += 0.5) {
    const y = snowHeight(x, 0.3, open);
    lowest = Math.min(lowest, y);
    highest = Math.max(highest, y);
  }
  assert.ok(highest - lowest > 0.1 && highest - lowest < 0.7);
});

it("presses footprints in pairs, each with a raised lip", () => {
  const walked: Partial<SnowSpec> = { path: 0, tracks: 1 },
    untouched: Partial<SnowSpec> = { path: 0, tracks: 0 };
  const change = (x: number, z: number) =>
    snowHeight(x, z, walked) - snowHeight(x, z, untouched);
  let left = 0,
    right = 0,
    deepest = 0,
    lip = 0;
  // Both walk the same line, so the difference is the prints alone.
  for (let z = -6; z <= 6; z += 0.02)
    for (let x = -0.45; x <= 0.45; x += 0.01) {
      const d = change(x, z);
      deepest = Math.min(deepest, d);
      lip = Math.max(lip, d);
    }
  assert.ok(deepest < -0.15 && deepest > -0.25);
  assert.ok(lip > 0.02 && lip < 0.12);
  // Along the walk, the deep prints alternate sides, a stride apart.
  for (let z = -6; z <= 6; z += 0.02) {
    let side = 0,
      low = -0.12;
    for (let x = -0.45; x <= 0.45; x += 0.01) {
      const d = change(x, z);
      if (d < low) [low, side] = [d, x];
    }
    if (!side) continue;
    // `side` is absolute; the walk itself sways less than the feet are apart.
    const mid = midline(z);
    if (side < mid) left++;
    else right++;
  }
  assert.ok(left > 40 && right > 40 && Math.abs(left - right) < 0.5 * left);
  assert.equal(change(3, 0), 0);
  // The prints stop short of the field's ends.
  assert.equal(change(0.1, 11.9), 0);

  function midline(z: number) {
    let sum = 0,
      weight = 0;
    for (let dz = -0.72; dz <= 0.72; dz += 0.04)
      for (let x = -0.6; x <= 0.6; x += 0.02) {
        const d = Math.min(0, change(x, z + dz));
        sum += d * x;
        weight += d;
      }
    return weight ? sum / weight : 0;
  }
});

it("ripples the snow across the wind, and not when it is calm", () => {
  const rough = (wind: [number, number], dx: number, dz: number) => {
    const spec = { path: 0, tracks: 0, wind };
    let sum = 0;
    for (let i = 0; i < 4000; i++) {
      const x = -8 + dx * i * 0.004,
        z = 5 + dz * i * 0.004;
      const bend =
        snowHeight(x + dx * 0.09, z + dz * 0.09, spec) +
        snowHeight(x - dx * 0.09, z - dz * 0.09, spec) -
        2 * snowHeight(x, z, spec);
      sum += Math.abs(bend);
    }
    return sum;
  };
  assert.ok(rough([1, 0], 1, 0) > 1.5 * rough([1, 0], 0, 1));
  assert.ok(rough([0, 1], 0, 1) > 1.5 * rough([0, 1], 1, 0));
  assert.ok(rough([1, 0], 1, 0) > 1.5 * rough([0, 0], 1, 0));
});

it("keeps nothing between calls: no scene's changes reach another", () => {
  const { mesh } = build(...small);
  const again = build(...small).mesh;
  const cap = snowCap(4, 6, 0.6, 0.4, 1);
  const next = snowCap(4, 6, 0.6, 0.4, 1);
  const materials = [mesh, again, cap, next].map(
    (m) => m.material as THREE.MeshPhysicalMaterial,
  );
  assert.equal(new Set(materials).size, 4);
  assert.notEqual(cap.geometry, next.geometry);
  assert.notEqual(mesh.geometry, again.geometry);
  const before = Array.from(next.geometry.getAttribute("position").array);
  // One scene bakes a transform in, recolours and disposes what it was given.
  cap.geometry.translate(5, 5, 5);
  cap.geometry.deleteAttribute("color");
  materials[2]?.color.set(0xff0000);
  materials[2]?.dispose();
  cap.geometry.dispose();
  const later = snowCap(4, 6, 0.6, 0.4, 1);
  for (const other of [next, later]) {
    assert.deepEqual(
      Array.from(other.geometry.getAttribute("position").array),
      before,
    );
    assert.ok(other.geometry.getAttribute("color"));
    const material = other.material as THREE.MeshPhysicalMaterial;
    assert.equal(material.color.getHex(), 0xffffff);
    assert.ok(material.vertexColors);
  }
});

it("draws a scene's caps with one material when given it, and one program anyway", () => {
  const material = snowMaterial();
  assert.notEqual(snowMaterial(), material);
  const a = snowCap(4, 6, 0.6, 0.4, 1, material),
    b = snowCap(2, 3, 0, 0.4, 2, material);
  assert.equal(a.material, material);
  assert.equal(b.material, material);
  // three keys its program cache on this function's source.
  assert.equal(snowMaterial().onBeforeCompile, material.onBeforeCompile);
  assert.equal(
    snowMaterial().customProgramCacheKey(),
    material.customProgramCacheKey(),
  );
});

it("patches the shader, with every smoothstep's edges in order", () => {
  const shader = {
    vertexShader: "void main(){\n#include <begin_vertex>\n}",
    fragmentShader:
      "#include <lights_physical_pars_fragment>\nvoid main(){\n#include <normal_fragment_maps>\n}",
  };
  snowMaterial().onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    undefined as unknown as THREE.WebGLRenderer,
  );
  assert.match(shader.vertexShader, /snowP=position;/);
  assert.match(shader.fragmentShader, /#define RE_Direct RE_Direct_Snow/);
  assert.match(shader.fragmentShader, /normal=normalize\(normal\+/);
  // GLSL leaves smoothstep undefined when edge0 >= edge1.
  const edges = [
    ...shader.fragmentShader.matchAll(/smoothstep\(([^,()]+),([^,()]+),/g),
  ];
  assert.ok(edges.length >= 2);
  for (const [call, low, high] of edges)
    assert.ok(Number(low) < Number(high), call);
  // The grain's weight is 1 near a cell's centre and 0 from half a cell out,
  // and scales the whole vec4, not only its last term.
  assert.ok(
    shader.fragmentShader.includes(
      "return vec4(h*2.-1.,step(.84,fract(h.x*7.13+h.y*3.7)))*(1.-smoothstep(.15,.5,length(fract(p)-.5)));",
    ),
  );
});

const box = (mesh: THREE.Mesh) => {
  assert.ok(mesh.geometry.boundingBox);
  return mesh.geometry.boundingBox;
};

it("caps a plane with snow that rounds over every edge and sits on it", () => {
  const cap = snowCap(4, 6, 0, 0.4, 3);
  const { min, max } = box(cap);
  assert.ok(min.x < -2.03 && max.x > 2.03 && min.z < -3.03 && max.z > 3.03);
  assert.ok(max.x < 2.5 && max.z < 3.5);
  assert.ok(max.y > 0.3 && max.y < 0.6 && min.y > -0.1 && min.y <= 0);
  const p = cap.geometry.getAttribute("position"),
    n = cap.geometry.getAttribute("normal"),
    c = cap.geometry.getAttribute("color");
  assert.ok(p.count < 12000);
  let under = 0,
    side = 0,
    top = 0;
  for (let i = 0; i < p.count; i++) {
    const out = Math.abs(p.getX(i)) > 2 || Math.abs(p.getZ(i)) > 3;
    // Over the plane there is only snow above it; past it, the lip may hang.
    if (!out) assert.ok(p.getY(i) >= -1e-6);
    if (n.getY(i) < -0.5) {
      under++;
      assert.ok(c.getX(i) < 0.8);
    } else if (Math.abs(n.getY(i)) < 0.3) side++;
    else if (n.getY(i) > 0.9) top++;
  }
  assert.ok(under > 50 && side > 50 && top > 500);
  // Outward all the way round: a closed skin but for the plane it sits on.
  const index = cap.geometry.getIndex();
  assert.ok(index);
  let volume = 0;
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    d = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(p, index.getX(i));
    b.fromBufferAttribute(p, index.getX(i + 1));
    d.fromBufferAttribute(p, index.getX(i + 2));
    volume += a.dot(b.cross(d)) / 6;
  }
  assert.ok(volume > 0.6 * 4 * 6 * 0.4 && volume < 1.6 * 4 * 6 * 0.4);
});

it("thins the cap with the slope and hangs it over the lower eave", () => {
  const flat = box(snowCap(4, 6, 0, 0.4, 3));
  const pitched = box(snowCap(4, 6, 0.7, 0.4, 3));
  assert.ok(pitched.max.y < flat.max.y);
  // Positive slope rises with X: the lower eave is at -X.
  assert.ok(-pitched.min.x - 2 > 1.5 * (pitched.max.x - 2));
  assert.ok(pitched.min.y < flat.min.y - 0.01);
  const other = box(snowCap(4, 6, -0.7, 0.4, 3));
  assert.ok(other.max.x - 2 > 1.5 * (-other.min.x - 2));
  assert.ok(box(snowCap(4, 6, 1.4, 0.4, 3)).max.y < 0.5 * pitched.max.y);
});

it("refuses a cap it cannot make", () => {
  for (const [w, l, s, d, seed] of [
    [0, 6, 0, 0.4, 1],
    [4, -1, 0, 0.4, 1],
    [4, 6, Math.PI / 2, 0.4, 1],
    [4, 6, 0, 0, 1],
    [4, 6, 0, 11, 1],
    [4, 6, 0, 0.4, 1.5],
    [Number.NaN, 6, 0, 0.4, 1],
    [4, 6, 0, Infinity, 1],
  ] as [number, number, number, number, number][])
    assert.throws(() => snowCap(w, l, s, d, seed), /snowCap/);
  // Small and thick still closes without folding back through itself.
  const tiny = box(snowCap(0.3, 0.3, 0.2, 2, 1));
  assert.ok(Number.isFinite(tiny.min.x) && tiny.max.y > 0);
});
