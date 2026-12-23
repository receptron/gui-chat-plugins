// The winter root blocks (`snowfield`, `cottage`, `snowpine`, `ridge`,
// `penguin`) as the parser reads them and the converter places them, and the
// Snowbound scenes in examples/winter. The parser's tests need none of the
// modules that build the blocks; the converter's load them.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseShapeScript } from "../src/shapescript/parser";
import { FINISHES, MATERIAL_PRESETS } from "../src/shapescript/evaluator";
import type { SceneField, SceneNode } from "../src/shapescript/types";

const KINDS = ["snowfield", "cottage", "snowpine", "ridge", "penguin"] as const;
const SCENES = [
  "cottage-day",
  "cottage-night",
  "village-night",
  "cottage-window",
] as const;
/** The scenes the sun lights: no warm lights, the key from the front. */
const DAY: readonly string[] = ["cottage-day", "cottage-window"];
/** The most firs one `snowpine` plants, by its detail. */
const MOST_FIRS = [120, 16, 4] as const;
const example = (name: string): string =>
  readFileSync(
    join(import.meta.dirname, "../examples/winter", name + ".shape"),
    "utf8",
  );
const converter = () => import("../src/shapescript/toThreeJS");

type Nature = Extract<SceneNode, { type: "nature" }>;
const natureOf = (script: string): Nature[] =>
  parseShapeScript(script).filter((n): n is Nature => n.type === "nature");
const blocksOf = (script: string, type: "light" | "postprocess" | "camera") =>
  parseShapeScript(script).filter(
    (n): n is Extract<SceneNode, { type: typeof type }> => n.type === type,
  ) as { fields: SceneField[] }[];
const numbersOf = (field: SceneField): number[] => {
  const { value } = field;
  const all = value.type === "tuple" ? value.elements : [value];
  return all.map((one) => {
    const negative = one.type === "unary" && one.operator === "-";
    const digits = negative ? one.operand : one;
    assert.equal(digits.type, "number", field.name);
    const { value } = digits as { value: number };
    return negative ? -value : value;
  });
};
const written = (fields: SceneField[]): Record<string, number[]> =>
  Object.fromEntries(fields.map((f) => [f.name, numbersOf(f)]));

describe("winter blocks in the parser", () => {
  it("reads each as a root nature block with its numeric fields", () => {
    const script = `snowfield {
 position 0 -.1 2
 size 40 30
 seed 7
 depth .4
 path 1.2
 tracks 1
 wind .6 -.2
 detail 2
}
cottage {
 position 1 0 -2
 width 5
 depth 4
 height 3
 pitch 40
 floors 2
 seed 3
 snow .35
 lit 1
 yaw -.25
 detail 0
}
snowpine {
 position 0 0 -6
 height 5
 seed 2
 snow .8
 count 9
 size 16 8
 detail 1
}
ridge {
 position 0 0 -70
 size 200 40
 height 24
 seed 4
 snow .8
 detail 1
}
penguin {
 position 0 0 4
 height 2
 seed 1
 yaw .5
 detail 2
 lantern 1
 duration 8
}`;
    const blocks = natureOf(script);
    assert.deepEqual(
      blocks.map((b) => b.kind),
      KINDS,
    );
    const [field, house, firs, , bird] = blocks.map((b) => written(b.fields));
    assert.deepEqual(field, {
      position: [0, -0.1, 2],
      size: [40, 30],
      seed: [7],
      depth: [0.4],
      path: [1.2],
      tracks: [1],
      wind: [0.6, -0.2],
      detail: [2],
    });
    assert.deepEqual(house?.yaw, [-0.25]);
    assert.deepEqual(house?.floors, [2]);
    assert.deepEqual(firs?.count, [9]);
    assert.deepEqual(bird?.lantern, [1]);
    assert.deepEqual(blocks[0]?.line, 1);
  });

  it("takes expressions and an empty block", () => {
    const [bird, house] = natureOf(
      "define tall 1.5\npenguin {\n height (tall * 2)\n position 0 0 tall\n}\ncottage {}",
    );
    assert.equal(bird?.kind, "penguin");
    assert.deepEqual(
      bird?.fields.map((f) => f.name),
      ["height", "position"],
    );
    assert.deepEqual(house?.fields, []);
  });

  it("leaves a script's own shape of the same name to the script", () => {
    for (const kind of KINDS) {
      const nodes = parseShapeScript(
        `define ${kind} {\n option height 1\n cube { size height }\n}\n${kind} { height 2 }`,
      );
      assert.ok(!nodes.some((n) => n.type === "nature"), kind);
      assert.ok(
        nodes.some((n) => n.type === "customShape"),
        kind,
      );
      // (And a value of that name is still a value.)
      assert.ok(
        !parseShapeScript(`define ${kind} 2\ncube { size ${kind} }`).some(
          (n) => n.type === "nature",
        ),
        kind,
      );
    }
  });
});

describe("the Snowbound scenes as written", () => {
  for (const name of SCENES)
    it(`${name}: one shadow key, fill, occlusion, bounce and HDR within the limits`, () => {
      const script = example(name);
      const blocks = natureOf(script);
      assert.ok(blocks.length <= 16, "at most 16 natural effects");
      for (const kind of ["sky", "snowfield"] as const)
        assert.equal(blocks.filter((b) => b.kind === kind).length, 1, kind);
      for (const kind of ["cottage", "snowpine", "ridge"] as const)
        assert.ok(
          blocks.some((b) => b.kind === kind),
          kind,
        );
      // Numbers alone, one field a line, none twice.
      for (const block of blocks.filter((b) =>
        (KINDS as readonly string[]).includes(b.kind),
      )) {
        const names = block.fields.map((f) => f.name);
        assert.equal(new Set(names).size, names.length, block.kind);
        const values = written(block.fields);
        const one = (field: string, otherwise: number): number =>
          values[field]?.[0] ?? otherwise;
        const within = (field: string, value: number, lo: number, hi: number) =>
          assert.ok(
            value >= lo && value <= hi,
            `${block.kind} ${field} ${value} is not ${lo}..${hi}`,
          );
        const detail = one("detail", 1);
        // What the blocks take (a snowfield's detail starts at a quarter).
        within("detail", detail, block.kind === "snowfield" ? 0.25 : 0, 2);
        if (block.kind === "snowfield") {
          within("depth", one("depth", 0.4), 0.05, 3);
          within("wind", Math.hypot(...(values.wind ?? [0])), 0, 3);
        }
        if (block.kind === "cottage") {
          // `height` is the walls' total, over every floor: 2.4 or more each.
          within("height", one("height", 3), 2.4 * one("floors", 1), 12);
          within("floors", one("floors", 1), 1, 3);
          assert.ok(Number.isInteger(one("floors", 1)), "whole floors");
          within("pitch", one("pitch", 40), 15, 60);
        }
        if (block.kind !== "snowfield" && block.kind !== "penguin")
          within("snow", one("snow", 0.5), 0, 1);
        if (block.kind === "snowpine") {
          assert.ok(Number.isInteger(detail), "a fir's detail is 0, 1 or 2");
          within("count", one("count", 1), 1, MOST_FIRS[detail] ?? 0);
        }
      }
      // Every material a shape names is one the language has.
      for (const [, material = ""] of script.matchAll(/^\s*material\s+(\S+)/gm))
        assert.ok(
          material in MATERIAL_PRESETS || material in FINISHES,
          `material ${material}`,
        );
      const lights = blocksOf(script, "light").map((l) => l.fields);
      const placed = lights.filter((l) =>
        l.some((f) => f.name === "position" || f.name === "orientation"),
      );
      assert.ok(placed.length <= 8);
      assert.equal(lights.length - placed.length, 1, "one ambient fill");
      const shadows = lights.filter((l) => l.some((f) => f.name === "shadow"));
      assert.equal(shadows.length, 1, "one light casts shadows");
      assert.ok(shadows[0]?.some((f) => f.name === "orientation"));
      const [post, ...more] = blocksOf(script, "postprocess");
      assert.equal(more.length, 0);
      const fx = new Map(post?.fields.map((f) => [f.name, f.value]));
      for (const field of [
        "tone",
        "exposure",
        "bloom",
        "ao",
        "reach",
        "bounce",
      ])
        assert.ok(fx.has(field), field);
      assert.equal(blocksOf(script, "camera").length, 1);
    });

  it("shows the same cottage, snow and frame by day and by night", () => {
    const [day, night] = (["cottage-day", "cottage-night"] as const).map(
      (name) => {
        const script = example(name);
        const winter = natureOf(script).filter((b) =>
          (KINDS as readonly string[]).includes(b.kind),
        );
        return {
          camera: blocksOf(script, "camera")[0]?.fields,
          blocks: winter.map((b) => {
            const { lit, ...rest } = written(b.fields);
            return { kind: b.kind, lit, rest };
          }),
          warm: blocksOf(script, "light").filter(
            (l) =>
              l.fields.some((f) => f.name === "position") &&
              !l.fields.some((f) => f.name === "orientation"),
          ).length,
        };
      },
    );
    assert.ok(day && night);
    assert.deepEqual(day.camera, night.camera);
    assert.deepEqual(
      day.blocks.map(({ kind, rest }) => ({ kind, rest })),
      night.blocks.map(({ kind, rest }) => ({ kind, rest })),
    );
    const lit = (of: typeof day) =>
      of.blocks.find((b) => b.kind === "cottage")?.lit?.[0] ?? 0;
    assert.ok(lit(day) < 0.3 && lit(night) === 1);
    assert.equal(day.warm, 0);
    assert.ok(night.warm >= 2, "warm lights by the windows");
  });

  it("comes in close on cottage-day's front window, changing only the camera", () => {
    const [day, close] = (["cottage-day", "cottage-window"] as const).map(
      (name) => {
        const nodes = parseShapeScript(example(name));
        const at = nodes.findIndex((n) => n.type === "camera");
        const camera = written((nodes[at] as { fields: SceneField[] }).fields);
        // Lines differ (the comments above), so the rest is compared without.
        const rest: unknown = JSON.parse(
          JSON.stringify(
            nodes.filter((_, index) => index !== at),
            (key, value: unknown) =>
              key === "line" || key === "column" ? undefined : value,
          ),
        );
        return { camera, rest };
      },
    );
    assert.ok(day && close);
    assert.deepEqual(close.rest, day.rest);
    const cottage = written(
      natureOf(example("cottage-window")).find((b) => b.kind === "cottage")
        ?.fields ?? [],
    );
    const [x = 0, , z = 0] = cottage.position ?? [];
    const front = z + (cottage.depth?.[0] ?? 4) / 2;
    const half = (cottage.width?.[0] ?? 5) / 2;
    const walls = cottage.height?.[0] ?? 3;
    const [tx = 0, ty = 0, tz = 0] = close.camera.target ?? [];
    const [px = 0, py = 0, pz = 0] = close.camera.position ?? [];
    // Aimed at the front wall (which the cottage's yaw swings a little), to
    // one side of the door, between snow and eaves.
    assert.ok(Math.abs(tz - front) < 0.5, "the target is on the front wall");
    assert.ok(Math.abs(tx - x) > 0.6 && Math.abs(tx - x) < half);
    assert.ok(ty > 0.8 && ty < walls);
    // From before the wall at eye height: much nearer than the day's frame,
    // yet far enough to take in the snow below the window and the eaves above.
    const away = Math.hypot(px - tx, py - ty, pz - tz);
    const [dx = 0, dy = 0, dz = 0] = day.camera.position ?? [];
    const [ex = 0, ey = 0, ez = 0] = day.camera.target ?? [];
    assert.ok(pz > front + 2 && py > 1 && py < 2.2);
    assert.ok(away < 0.5 * Math.hypot(dx - ex, dy - ey, dz - ez));
    const turns = close.camera.fov?.[0] ?? 0;
    const tall = 2 * away * Math.tan((turns * Math.PI) / 2);
    assert.ok(tall > walls && tall < 1.5 * walls, `the frame is ${tall} tall`);
  });

  it("builds the fence of round posts and rails, with no boxes for snow", () => {
    for (const name of ["cottage-day", "cottage-night", "cottage-window"]) {
      const script = example(name);
      const from = script.indexOf("fence along the path");
      assert.ok(from > 0, name);
      const fence = script.slice(from, script.indexOf("// The lamp", from));
      assert.ok(!/\bcube\b/.test(fence), name + ": no boxes in the fence");
      // The posts' loop and the two rails; the mounds' loop and the drifts'.
      assert.equal(fence.match(/\bcylinder \{/g)?.length, 3, name);
      assert.equal(fence.match(/\bsphere \{/g)?.length, 2, name);
      assert.equal(fence.match(/\bmaterial snow\b/g)?.length, 2, name);
    }
  });

  it("gives the village a penguin, three or more different cottages and a warm light each", () => {
    const script = example("village-night");
    const blocks = natureOf(script);
    assert.equal(blocks.filter((b) => b.kind === "penguin").length, 1);
    const cottages = blocks
      .filter((b) => b.kind === "cottage")
      .map((b) => written(b.fields));
    assert.ok(cottages.length >= 3);
    for (const field of ["position", "seed", "width", "height", "pitch"])
      assert.equal(
        new Set(cottages.map((c) => String(c[field]))).size,
        cottages.length,
        field,
      );
    const points = blocksOf(script, "light")
      .map((l) => written(l.fields.filter((f) => f.name !== "shadow")))
      .filter((l) => l.position && !l.orientation);
    // Before each front (+Z of its base), within reach of its snow, and warm.
    for (const cottage of cottages) {
      const [x = 0, , z = 0] = cottage.position ?? [];
      const front = z + (cottage.depth?.[0] ?? 4) / 2;
      assert.ok(
        points.some(({ position, color }) => {
          const [px = 0, py = 0, pz = 0] = position ?? [];
          const [r = 0, , b = 0] = color ?? [];
          return (
            Math.abs(px - x) < 1.5 &&
            pz > front &&
            pz < front + 2 &&
            py < 2 &&
            r > 2 * b
          );
        }),
        "a warm light before the cottage at " + cottage.position,
      );
    }
    const sky = written(blocks.find((b) => b.kind === "sky")?.fields ?? []);
    assert.ok((sky.stars?.[0] ?? 0) > 0 && (sky.aurora?.[0] ?? 0) > 0);
  });
});

describe("winter blocks in the converter", () => {
  it("builds each at the root, charged to the budget and the 16 natural effects", async () => {
    const { astToThreeJS } = await converter();
    const build = (script: string) => astToThreeJS(parseShapeScript(script));
    for (const kind of KINDS) {
      // The coarsest each takes: a snowfield's detail starts at a quarter.
      const detail = kind === "snowfield" ? 0.25 : 0;
      const root = build(
        `${kind} {\n position 3 0 -2\n seed 5\n detail ${detail}\n}`,
      );
      assert.equal(root.children.length, 1, kind);
      let vertices = 0;
      root.traverse((part) => {
        const mesh = part as import("three").Mesh;
        if (mesh.isMesh)
          vertices += mesh.geometry.getAttribute("position").count;
      });
      assert.ok(vertices > 0, kind);
      assert.throws(
        () => build(`group {\n ${kind} {}\n}`),
        /natural effects at the root/,
        kind,
      );
      assert.throws(
        () => build(`${kind} {\n position 1 2 3 4\n}`),
        /position/,
        kind,
      );
    }
    const trees = "snowpine { detail 0 }\n";
    build(trees.repeat(15) + "sky {}\ncube");
    // A stand has as many firs as its detail allows.
    for (const [detail, most] of MOST_FIRS.entries())
      build(`snowpine {\n size 40 12\n count ${most}\n detail ${detail}\n}`);
    assert.throws(
      () => build(trees.repeat(16) + "ridge { detail 0 }"),
      /ridge.*up to 16 natural effects/,
    );
  });

  it("aims the close-up at the cottage's wall, from its snow to its eaves", async () => {
    const { astToThreeJS } = await converter();
    const { Raycaster, Vector3 } = await import("three");
    const script = example("cottage-window");
    const block = /^cottage \{[^}]*\}/m.exec(script)?.[0] ?? "";
    const house = astToThreeJS(parseShapeScript(block));
    house.updateMatrixWorld(true);
    const camera = written(blocksOf(script, "camera")[0]?.fields ?? []);
    const from = new Vector3(...(camera.position ?? []));
    const to = new Vector3(...(camera.target ?? []));
    const ray = new Raycaster(from, to.clone().sub(from).normalize());
    const [hit] = ray.intersectObject(house, true);
    // The middle of the frame is the wall (or the window in it) at the target.
    assert.ok(hit, "the camera looks at the cottage");
    assert.ok(
      hit.point.distanceTo(to) < 0.4,
      `the view meets the cottage at ${hit.point.toArray().join(" ")}`,
    );
    // And at that distance the frame runs from the foot of the wall to above
    // the eaves, so both edges of snow are in it.
    const half =
      hit.distance * Math.tan(((camera.fov?.[0] ?? 0) * Math.PI) / 2);
    const eaves =
      0.4 + (written(natureOf(block)[0]?.fields ?? []).height?.[0] ?? 3);
    assert.ok(hit.point.y - half < 0.4, "the foot of the wall");
    assert.ok(hit.point.y + half > eaves, "the eaves");
  });

  it("stands the fence in the snow, its rails clear of it", async () => {
    const { snowHeight } = await import("../src/shapescript/snowfield");
    for (const name of ["cottage-day", "cottage-night", "cottage-window"]) {
      const field = written(
        natureOf(example(name)).find((b) => b.kind === "snowfield")?.fields ??
          [],
      );
      const [fx = 0, fy = 0, fz = 0] = field.position ?? [];
      const spec = {
        size: field.size as [number, number],
        seed: field.seed?.[0] ?? 0,
        depth: field.depth?.[0] ?? 0,
        path: field.path?.[0] ?? 0,
        tracks: field.tracks?.[0] ?? 0,
        wind: field.wind as [number, number],
      };
      // The posts are at x = -1.5, z = 2.2 + 1.7 i, on y = 0; the lower rail's
      // underside is at 0.53.
      for (let i = 0; i <= 4; i++) {
        const snow = fy + snowHeight(-1.5 - fx, 2.2 + i * 1.7 - fz, spec);
        assert.ok(snow > 0.02, `${name}: post ${i} stands in snow (${snow})`);
        assert.ok(snow < 0.5, `${name}: the rails clear the snow (${snow})`);
      }
    }
  });

  for (const name of SCENES)
    it(`builds ${name} with its lights, shadow and motion`, async () => {
      const { astToThreeJS, sceneInfoOf } = await converter();
      const { animationOf, seekPose } = await import("../src/shapescript/pose");
      const root = astToThreeJS(parseShapeScript(example(name)));
      const info = sceneInfoOf(root);
      assert.deepEqual(info.warnings, []);
      const lights = info.lights ?? [];
      const key = lights.filter((l) => l.shadow);
      assert.equal(key.length, 1);
      assert.equal(key[0]?.kind, "directional");
      // The key comes down from above, and by night from behind (+Z is the
      // camera's side): shadows then fall towards the viewer.
      const down = key[0]?.direction;
      assert.ok(down && down.y < -0.2 && down.y > -0.7);
      assert.ok(DAY.includes(name) ? down.z < 0 : down.z > 0.5);
      assert.ok(down.x > 0, "from the left of the frame");
      const night = !DAY.includes(name);
      const warm = lights.filter((l) => l.kind === "point");
      assert.equal(warm.length > 0, night);
      for (const light of warm) {
        assert.ok(light.color[0] > 2 * light.color[2]);
        assert.ok((light.position?.y ?? 9) < 2.5);
      }
      const fx = info.postprocess;
      assert.ok(fx && fx.tone === "aces" && fx.samples === 4);
      assert.ok(fx.ao && fx.bounce && fx.bloom > 0 && fx.bloom <= 0.5);
      assert.ok(fx.exposure >= 0.7 && fx.exposure <= 1.3);
      assert.ok(info.camera);
      const moves = animationOf(root);
      if (name === "village-night") {
        assert.equal(moves?.duration, 8);
        assert.equal(seekPose(root, 4), 4);
      }
    });
});
