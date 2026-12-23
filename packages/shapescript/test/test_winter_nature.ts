// `snowpine` and `ridge` (winterNature.ts), through the functions `nature`
// calls: what the fields are and what is refused, that a seed gives the same
// scene again, that the vertices stay under what each `detail` promises, and
// that what is drawn is a fir and a mountain: where the base is, how far the
// boughs hang, where the snow lies.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  RIDGE_CELLS,
  SNOWPINE_LIMITS,
  ridge,
  snowpine,
} from "../src/shapescript/winterNature";
import { disposeObject3D } from "../src/shapescript/dispose";
import type { SceneField } from "../src/shapescript/types";

type Kind = typeof snowpine;
type Given = [name: string, ...numbers: number[]][];

/** The fields as a script gives them, and the numbers each evaluates to. */
function build(kind: Kind, given: Given = []) {
  const numbers = new Map<SceneField, number[]>();
  const fields = given.map(([name, ...value]) => {
    const field: SceneField = { name, value: { type: "number", value: 0 } };
    numbers.set(field, value);
    return field;
  });
  return kind(fields, (name, value, most) => {
    const found = fields.find((f) => f.name === name && f.value === value);
    const read = (found && numbers.get(found)) ?? [];
    assert.ok(most >= 1 && most <= 3, `${name} asked for ${most}`);
    return read;
  });
}

interface Part {
  name: string;
  mesh: THREE.Mesh;
  position: THREE.BufferAttribute;
  color: THREE.BufferAttribute;
  box: THREE.Box3;
}

function parts(group: THREE.Group): Part[] {
  return group.children.map((child) => {
    assert.ok(child instanceof THREE.Mesh);
    const geometry: THREE.BufferGeometry = child.geometry;
    const position = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    assert.ok(position instanceof THREE.BufferAttribute);
    assert.ok(color instanceof THREE.BufferAttribute);
    assert.ok(geometry.boundingBox);
    return {
      name: child.name,
      mesh: child,
      position,
      color,
      box: geometry.boundingBox,
    };
  });
}

function drawn<T>(kind: Kind, given: Given, read: (parts: Part[]) => T): T {
  const { object, effect } = build(kind, given);
  try {
    assert.equal(effect, undefined);
    assert.ok(object instanceof THREE.Group);
    return read(parts(object));
  } finally {
    disposeObject3D(object);
  }
}

const vertices = (all: Part[]) =>
  all.reduce((sum, part) => sum + part.position.count, 0);
const named = (all: Part[], name: string) => {
  const part = all.find((p) => p.name === name);
  assert.ok(part, `no ${name}`);
  return part;
};
/** The corners of the triangle whose indices start at `t`. */
function corners(
  position: THREE.BufferAttribute,
  index: THREE.BufferAttribute,
  t: number,
) {
  const corner = (k: number) =>
    new THREE.Vector3().fromBufferAttribute(position, index.getX(t + k));
  return [corner(0), corner(1), corner(2)] as const;
}
/** Every number of every attribute, for comparing two builds. */
const numbersOf = (all: Part[]) =>
  all.flatMap((part) =>
    Object.values(part.mesh.geometry.attributes)
      .map((attribute) => Array.from(attribute.array))
      .concat([Array.from(part.mesh.geometry.index?.array ?? [])]),
  );

/** What every mesh has to be for the viewers and the exports: indexed,
 *  finite, with unit normals and colours a light can only darken. */
function sound(all: Part[]) {
  assert.ok(all.length >= 1 && all.length <= 2, "two draw calls at most");
  for (const { mesh, position, color } of all) {
    const geometry = mesh.geometry;
    const index = geometry.index;
    assert.ok(index && index.count % 3 === 0 && index.count > 0);
    assert.ok(Array.from(index.array).every((i) => i < position.count));
    assert.ok(Array.from(position.array).every(Number.isFinite));
    assert.ok(Array.from(color.array).every((c) => c >= 0 && c <= 1));
    const normal = geometry.getAttribute("normal");
    assert.equal(normal.count, position.count);
    const n = new THREE.Vector3();
    for (let i = 0; i < normal.count; i += 97) {
      const length = n.fromBufferAttribute(normal, i).length();
      // A needle folded flat leaves no face to take a normal from.
      assert.ok(length < 1.001 && (length > 0.999 || length === 0));
    }
    const material = mesh.material;
    assert.ok(material instanceof THREE.MeshStandardMaterial);
    assert.equal(material.vertexColors, true);
    assert.equal(material.map, null);
  }
}

for (const [kind, name] of [
  [snowpine, "snowpine"],
  [ridge, "ridge"],
] as const)
  describe(`${name} fields`, () => {
    const refused = (given: Given, why: RegExp) =>
      assert.throws(() => build(kind, given), why);

    it("builds from nothing but defaults", () => {
      drawn(kind, [], (all) => {
        sound(all);
        assert.deepEqual(
          all
            .map((p) => p.name)
            .sort()
            .at(-1),
          "snow",
        );
      });
    });

    it("refuses a field it does not have, and one given twice", () => {
      refused([["colour", 1, 0, 0]], /unknown field colour/);
      refused([["constructor", 1]], /unknown field constructor/);
      refused(
        [
          ["seed", 1],
          ["seed", 2],
        ],
        /duplicate seed/,
      );
    });

    it("refuses the wrong number of numbers, and numbers that are not", () => {
      refused([["position", 1, 2]], /invalid position/);
      refused([["size", 4]], /invalid size/);
      refused([["size", 4, 4, 4]], /invalid size/);
      refused([["height"]], /invalid height/);
      refused([["height", NaN]], /invalid height/);
      refused([["height", Infinity]], /invalid height/);
      refused([["position", 0, 20000, 0]], /invalid position/);
    });

    it("refuses what is out of range", () => {
      refused([["seed", 1.5]], /seed must be an integer/);
      refused([["detail", 3]], /detail must be 0, 1 or 2/);
      refused([["detail", 0.5]], /detail must be 0, 1 or 2/);
      refused([["snow", -0.1]], /snow ranges from 0 to 1/);
      refused([["snow", 1.1]], /snow ranges from 0 to 1/);
      refused([["height", 0]], /out of range/);
      refused([["size", 4, -1]], /out of range/);
    });

    it("gives the same scene for the same seed, and another for another", () => {
      const of = (seed: number) =>
        drawn(
          kind,
          [
            ["seed", seed],
            ["detail", 0],
          ],
          numbersOf,
        );
      assert.deepEqual(of(5), of(5));
      assert.notDeepEqual(of(5), of(6));
    });

    it("stands on its position", () => {
      const { object } = build(kind, [
        ["position", 3, -2, 7],
        ["detail", 0],
      ]);
      assert.deepEqual(object.position.toArray(), [3, -2, 7]);
      disposeObject3D(object);
    });
  });

describe("snowpine", () => {
  it("is a tree of the height asked, its base at the origin", () => {
    drawn(
      snowpine,
      [
        ["height", 9],
        ["snow", 0],
      ],
      (all) => {
        sound(all);
        assert.deepEqual(
          all.map((p) => p.name),
          ["needles"],
        );
        const { box } = named(all, "needles");
        assert.ok(Math.abs(box.min.y) < 0.2, `base at ${box.min.y}`);
        assert.ok(box.max.y > 9 && box.max.y < 9 * 1.15, `top at ${box.max.y}`);
        // Narrow for its height, as a fir is, and standing over its base.
        for (const wide of [box.max.x - box.min.x, box.max.z - box.min.z])
          assert.ok(wide > 9 * 0.25 && wide < 9 * 0.7, `${wide} wide`);
        assert.ok(Math.abs(box.max.x + box.min.x) < 9 * 0.2);
      },
    );
  });

  it("stays under the vertices its detail promises, for any seed", () => {
    SNOWPINE_LIMITS.forEach((limit, detail) => {
      let fewest = Infinity;
      for (let seed = 0; seed < (detail === 2 ? 3 : 8); seed++)
        for (const snow of [0, 1]) {
          const count = drawn(
            snowpine,
            [
              ["detail", detail],
              ["seed", seed * 31 - 40],
              ["snow", snow],
            ],
            vertices,
          );
          assert.ok(count <= limit.vertices, `${count} at detail ${detail}`);
          fewest = Math.min(fewest, count);
        }
      // Each level is worth having: more than the most of the one below.
      const below = SNOWPINE_LIMITS[detail - 1]?.vertices ?? 2000;
      assert.ok(fewest > below * 0.6, `${fewest} at detail ${detail}`);
    });
  });

  it("is not a stack of cones: the outline is broken all the way up", () => {
    drawn(
      snowpine,
      [
        ["height", 10],
        ["detail", 1],
        ["snow", 0.5],
      ],
      (all) => {
        const { position } = named(all, "needles");
        // The farthest reach in each of 16 directions, in the lower crown.
        const reach = new Array<number>(16).fill(0);
        for (let i = 0; i < position.count; i++) {
          const [x, y, z] = [
            position.getX(i),
            position.getY(i),
            position.getZ(i),
          ];
          if (y < 2 || y > 5) continue;
          const sector = Math.floor((Math.atan2(z, x) / Math.PI + 1) * 8) % 16;
          reach[sector] = Math.max(reach[sector] ?? 0, Math.hypot(x, z));
        }
        const [least, most] = [Math.min(...reach), Math.max(...reach)];
        assert.ok(least > 0.5, "foliage on every side");
        assert.ok(most / least > 1.25, `too round: ${least} to ${most}`);
      },
    );
  });

  it("has fine needles: most of the dark triangles are slivers", () => {
    drawn(
      snowpine,
      [
        ["height", 6],
        ["detail", 2],
      ],
      (all) => {
        const { mesh, position } = named(all, "needles");
        const index = mesh.geometry.index;
        assert.ok(index);
        let slivers = 0;
        for (let t = 0; t < index.count; t += 3) {
          const [a, b, c] = corners(position, index, t);
          const sides = [a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)];
          const long = Math.max(...sides);
          // Needles are a few centimetres long on a six metre tree.
          if (long < 0.2 && Math.min(...sides) < long * 0.3) slivers++;
        }
        assert.ok(slivers > (index.count / 3) * 0.6, `${slivers} slivers`);
        assert.ok(slivers > 15000);
      },
    );
  });

  it("is dark under white: needles dark green, snow bright and cool", () => {
    drawn(snowpine, [["snow", 1]], (all) => {
      const mean = ({ color }: Part) => {
        const sum = new THREE.Vector3();
        const one = new THREE.Vector3();
        for (let i = 0; i < color.count; i++)
          sum.add(one.fromBufferAttribute(color, i));
        return sum.divideScalar(color.count).toArray();
      };
      const [r = 0, g = 0, b = 0] = mean(named(all, "needles"));
      assert.ok(g > r && g > b && g < 0.2, `needles ${r} ${g} ${b}`);
      const [sr = 0, sg = 0, sb = 0] = mean(named(all, "snow"));
      assert.ok(sr > 0.55 && sb > sg && sg > sr, `snow ${sr} ${sg} ${sb}`);
      // Shaded at its edges, not one flat white.
      const { color } = named(all, "snow");
      const reds = Array.from({ length: color.count }, (_, i) => color.getX(i));
      assert.ok(Math.max(...reds) - Math.min(...reds) > 0.25);
    });
  });

  it("carries more snow, and hangs lower, the more snow there is", () => {
    const at = (snow: number) =>
      drawn(
        snowpine,
        [
          ["snow", snow],
          ["height", 8],
          ["seed", 3],
        ],
        (all) => {
          const white = all.find((p) => p.name === "snow");
          const { position } = named(all, "needles");
          let reach = 0;
          for (let i = 0; i < position.count; i++)
            reach += Math.hypot(position.getX(i), position.getZ(i));
          return {
            snow: white?.position.count ?? 0,
            top: white?.box.max.y ?? 0,
            reach: reach / position.count,
          };
        },
      );
    const [none, some, deep] = [at(0), at(0.4), at(1)];
    assert.equal(none.snow, 0);
    assert.ok(some.snow > 500 && deep.snow > some.snow * 1.3);
    // Snow to the top of the tree, in patches before it is a blanket.
    assert.ok(deep.top > 8);
    // Laden boughs droop towards the trunk.
    assert.ok(deep.reach < none.reach * 0.97, `${none.reach} ${deep.reach}`);
  });

  it("lays its snow on top of the boughs", () => {
    drawn(
      snowpine,
      [
        ["height", 8],
        ["snow", 0.8],
        ["detail", 1],
      ],
      (all) => {
        const { mesh, position } = named(all, "snow");
        const normal = mesh.geometry.getAttribute("normal");
        let up = 0;
        for (let i = 0; i < normal.count; i++) if (normal.getY(i) > 0.2) up++;
        assert.ok(up > normal.count * 0.75, `${up} of ${normal.count} face up`);
        // In many separate clumps over the height, not one shell.
        const levels = new Set<number>();
        for (let i = 0; i < position.count; i++)
          levels.add(Math.floor(position.getY(i) * 2));
        assert.ok(levels.size >= 14, `${levels.size} levels`);
      },
    );
  });

  it("scatters a stand over its size, in two meshes however many", () => {
    drawn(
      snowpine,
      [
        ["count", 30],
        ["size", 40, 20],
        ["detail", 0],
        ["height", 5],
      ],
      (all) => {
        sound(all);
        assert.ok(vertices(all) <= 30 * SNOWPINE_LIMITS[0].vertices);
        const { box } = named(all, "needles");
        assert.ok(box.max.x - box.min.x > 28 && box.max.x - box.min.x < 46);
        assert.ok(box.max.z - box.min.z > 12 && box.max.z - box.min.z < 26);
        // The tallest is the height asked; none is taller.
        assert.ok(box.max.y > 5 && box.max.y < 5 * 1.15);
      },
    );
    const one = drawn(snowpine, [["detail", 0]], vertices);
    const three = drawn(
      snowpine,
      [
        ["detail", 0],
        ["count", 3],
      ],
      vertices,
    );
    assert.ok(three > one * 2 && three < one * 4);
  });

  it("takes only as many trees as its detail allows", () => {
    SNOWPINE_LIMITS.forEach(({ count }, detail) =>
      assert.throws(
        () =>
          build(snowpine, [
            ["detail", detail],
            ["count", count + 1],
          ]),
        new RegExp(`count ranges from 1 to ${count} at detail ${detail}`),
      ),
    );
    for (const count of [0, 1.5, -2])
      assert.throws(() => build(snowpine, [["count", count]]), /count ranges/);
    assert.throws(() => build(snowpine, [["height", 201]]), /out of range/);
  });
});

describe("ridge", () => {
  /** The heights over a grid of the ridge's footprint, from both meshes. */
  function relief(all: Part[], sx: number, sz: number, n = 48) {
    const top = new Float32Array(n * n);
    for (const { position } of all)
      for (let i = 0; i < position.count; i++) {
        const u = Math.min(
          n - 1,
          Math.floor((position.getX(i) / sx + 0.5) * n),
        );
        const v = Math.min(
          n - 1,
          Math.floor((position.getZ(i) / sz + 0.5) * n),
        );
        top[v * n + u] = Math.max(top[v * n + u] ?? 0, position.getY(i));
      }
    return (u: number, v: number) => top[v * n + u] ?? 0;
  }

  it("fills its size and reaches exactly its height from the ground", () => {
    drawn(
      ridge,
      [
        ["size", 100, 40],
        ["height", 30],
      ],
      (all) => {
        sound(all);
        const box = all.reduce((b, p) => b.union(p.box), new THREE.Box3());
        assert.ok(Math.abs(box.max.y - 30) < 1e-3, `top ${box.max.y}`);
        assert.equal(box.min.y, 0);
        assert.ok(box.min.x >= -50 - 1e-3 && box.min.z >= -20 - 1e-3);
        assert.ok(box.max.x <= 50 + 1e-3 && box.max.z <= 20 + 1e-3);
        assert.ok(box.max.x - box.min.x > 80 && box.max.z - box.min.z > 30);
      },
    );
  });

  it("is one connected ridge: the crest never falls to the ground", () => {
    for (const seed of [1, 2, 3, 4])
      drawn(
        ridge,
        [
          ["seed", seed],
          ["size", 120, 40],
          ["height", 30],
        ],
        (all) => {
          const at = relief(all, 120, 40);
          const crest = Array.from({ length: 48 }, (_, u) =>
            Math.max(...Array.from({ length: 48 }, (_, v) => at(u, v))),
          );
          // Between the tapering ends it stays a mountain, with peaks and
          // saddles of different heights.
          const inner = crest.slice(8, 40);
          assert.ok(
            Math.min(...inner) > 30 * 0.3,
            `saddle ${Math.min(...inner)}`,
          );
          assert.ok(Math.max(...inner) - Math.min(...inner) > 30 * 0.12);
          // And it comes down to the ground on every side.
          for (let k = 0; k < 48; k++)
            for (const low of [at(k, 0), at(k, 47), at(0, k), at(47, k)])
              assert.ok(low < 30 * 0.2, `edge at ${low}`);
        },
      );
  });

  it("has steep faces of bare rock and snow on the gentler shoulders", () => {
    drawn(
      ridge,
      [
        ["size", 80, 30],
        ["height", 24],
        ["snow", 0.6],
      ],
      (all) => {
        const slope = ({ mesh, position }: Part) => {
          const index = mesh.geometry.index;
          assert.ok(index);
          const n = new THREE.Vector3();
          let [sum, area, steep] = [0, 0, 0];
          for (let t = 0; t < index.count; t += 3) {
            const [a, b, c] = corners(position, index, t);
            n.crossVectors(b.sub(a), c.sub(a));
            const size = n.length();
            assert.ok(n.y >= 0, "every face is wound to face up");
            const angle = (Math.acos(n.y / (size || 1)) * 180) / Math.PI;
            sum += angle * size;
            area += size;
            if (angle > 50) steep += size;
          }
          return { mean: sum / area, steep: steep / area, area };
        };
        const [rock, snow] = [
          slope(named(all, "rock")),
          slope(named(all, "snow")),
        ];
        assert.ok(rock.mean > snow.mean + 15, `${rock.mean} over ${snow.mean}`);
        assert.ok(rock.steep > 0.3, `${rock.steep} of the rock is steep`);
        // Only the faces where snow meets a cliff are steep.
        assert.ok(snow.steep < 0.15, `${snow.steep} of the snow is steep`);
        const bare = rock.area / (rock.area + snow.area);
        // By area on the slope, which counts a cliff for more than its plan.
        assert.ok(bare > 0.15 && bare < 0.85, `${bare} bare`);
      },
    );
  });

  it("is lit as broken rock under smooth snow, with varied colour", () => {
    drawn(ridge, [], (all) => {
      const [rock, snow] = [named(all, "rock"), named(all, "snow")];
      const material = (part: Part) => {
        assert.ok(part.mesh.material instanceof THREE.MeshStandardMaterial);
        return part.mesh.material;
      };
      assert.equal(material(rock).flatShading, true);
      assert.equal(material(snow).flatShading, false);
      const spread = ({ color }: Part) => {
        const light = Array.from(
          { length: color.count },
          (_, i) => (color.getX(i) + color.getY(i) + color.getZ(i)) / 3,
        ).sort((a, b) => a - b);
        const at = (q: number) =>
          light[Math.floor(q * (light.length - 1))] ?? NaN;
        return { low: at(0.05), mid: at(0.5), high: at(0.95) };
      };
      const [stone, white] = [spread(rock), spread(snow)];
      assert.ok(stone.mid < 0.2 && stone.high > stone.low * 2);
      assert.ok(white.mid > 0.7 && white.high - white.low > 0.08);
    });
  });

  it("is bare with no snow and nearly buried with all of it", () => {
    const share = (snow: number) =>
      drawn(
        ridge,
        [
          ["snow", snow],
          ["detail", 0],
        ],
        (all) => {
          const count = (name: string) =>
            all.find((p) => p.name === name)?.mesh.geometry.index?.count ?? 0;
          return count("snow") / (count("snow") + count("rock"));
        },
      );
    const shares = [0, 0.25, 0.5, 0.75, 1].map(share);
    const [none = NaN, , , , all = NaN] = shares;
    assert.equal(none, 0);
    shares
      .slice(1)
      .forEach((s, i) => assert.ok(s > (shares[i] ?? NaN), `${shares}`));
    // Cliffs stay bare however much falls.
    assert.ok(all > 0.7 && all < 1, `${shares}`);
  });

  it("has the cells its detail promises, whatever its shape", () => {
    RIDGE_CELLS.forEach((cells, detail) => {
      for (const size of [
        [80, 30],
        [400, 10],
        [10, 400],
        [50, 50],
      ] as const) {
        const count = drawn(
          ridge,
          [
            ["detail", detail],
            ["size", ...size],
          ],
          vertices,
        );
        assert.ok(count < cells * 2.2, `${count} vertices at ${detail}`);
        assert.ok(count > cells * 0.9, `${count} vertices at ${detail}`);
      }
    });
    assert.throws(() => build(ridge, [["size", 410, 10]]), /out of range/);
  });
});
