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
const NIGHT = ["cottage-night", "village-night"] as const;
/** The frame every scene is composed for. */
const ASPECT = 16 / 9;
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
/** A scene's lights as written (a `shadow` is a word, not a number). */
const lightsOf = (script: string): Record<string, number[]>[] =>
  blocksOf(script, "light").map((l) =>
    written(l.fields.filter((f) => f.name !== "shadow")),
  );
/** A scene's `postprocess` numbers (its `tone` is a word). */
const postOf = (script: string): Record<string, number[]> =>
  written(
    (blocksOf(script, "postprocess")[0]?.fields ?? []).filter(
      (f) => f.name !== "tone",
    ),
  );
/** The first block of a kind, as written. */
const blockOf = (script: string, kind: string): Record<string, number[]> =>
  written(natureOf(script).find((b) => b.kind === kind)?.fields ?? []);
/** A scene's camera as the renderer's, at the frame it is composed for. */
async function cameraOf(script: string) {
  const { PerspectiveCamera } = await import("three");
  const { position, target, fov } = written(
    blocksOf(script, "camera")[0]?.fields ?? [],
  );
  assert.ok(position && target && fov, "a camera with position, target, fov");
  const camera = new PerspectiveCamera((fov[0] ?? 0) * 180, ASPECT, 0.1, 1000);
  camera.position.fromArray(position);
  camera.lookAt(target[0] ?? 0, target[1] ?? 0, target[2] ?? 0);
  camera.updateMatrixWorld(true);
  return camera;
}
/** How high a scene's snow lies at a point of the world, and the height of a
 *  sight line above it at its lowest: negative where the snow hides its end. */
async function snowOf(script: string) {
  const { snowHeight } = await import("../src/shapescript/snowfield");
  const field = blockOf(script, "snowfield");
  const [fx = 0, fy = 0, fz = 0] = field.position ?? [];
  const spec = {
    size: field.size as [number, number],
    seed: field.seed?.[0] ?? 0,
    depth: field.depth?.[0] ?? 0,
    path: field.path?.[0] ?? 0,
    tracks: field.tracks?.[0] ?? 0,
    wind: field.wind as [number, number],
  };
  const at = (x: number, z: number) => fy + snowHeight(x - fx, z - fz, spec);
  /** Where the trodden path's middle is at `z`: the lowest snow near x = 0. */
  const path = (z: number): number => {
    let best = 0;
    for (let x = -1.2; x <= 1.2; x += 0.05)
      if (at(x, z) < at(best, z)) best = x;
    return best;
  };
  const clearance = (
    from: readonly [number, number, number],
    to: readonly [number, number, number],
  ): number => {
    let least = Infinity;
    // (Not the last steps: the line ends on the snow it is aimed at.)
    for (let t = 0; t <= 0.9; t += 0.01) {
      const [x, y, z] = [0, 1, 2].map(
        (i) => (from[i] ?? 0) + t * ((to[i] ?? 0) - (from[i] ?? 0)),
      ) as [number, number, number];
      least = Math.min(least, y - at(x, z));
    }
    return least;
  };
  return { at, path, clearance };
}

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
          warm: lightsOf(script).filter((l) => l.position).length,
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
    assert.ok(night.warm >= 2, "warm light before the door and under the lamp");
  });

  for (const name of NIGHT)
    it(`${name}: cool moonlight, amber glass, a navy haze and nothing lit past its own colour`, () => {
      const script = example(name);
      const lights = lightsOf(script);
      const [key, ...keys] = lights.filter((l) => l.orientation && !l.position);
      const [fill] = lights.filter((l) => !l.orientation && !l.position);
      assert.ok(key && fill && keys.length === 0, "one moon, one fill");
      // The moon and the fill are blue, the fill the dimmer and the bluer.
      const [kr = 0, kg = 0, kb = 0, ka = 1] = key.color ?? [];
      const [fr = 0, fg = 0, fb = 0, fa = 1] = fill.color ?? [];
      assert.ok(kb > kg && kg > kr && kr < 0.6 * kb, "cool blue moonlight");
      assert.ok(fb > fg && fg > fr && fr < 0.4 * fb, "night-blue fill");
      assert.ok(fa * fb < 0.5 * ka * kb, "the fill is well under the moon");
      // A light with a position and no aim is a point light, and the viewer
      // gives those no falloff (display/lighting.ts): one by a window lit
      // every snowfield and ridge as brightly as the snow below it, which is
      // what burnt the first renders out. So every warm light is a cone, aimed
      // down at the snow before it, soft-edged and dim.
      const warm = lights.filter((l) => l.position);
      assert.ok(warm.length > 0);
      const { exposure = [9] } = postOf(script);
      for (const { position, target, orientation, spread, penumbra, color } of [
        ...warm,
      ]) {
        const where = "the light at " + position;
        assert.ok(target && !orientation, where + " is aimed at a point");
        const [x = 0, y = 0, z = 0] = position ?? [];
        const [tx = 0, ty = 0, tz = 0] = target;
        const reach = Math.hypot(tx - x, ty - y, tz - z);
        assert.ok(y < 2.5 && y - ty > 0.7 * reach, where + " shines down");
        assert.ok(reach < 4, where + " is aimed at the snow beside it");
        assert.ok((spread?.[0] ?? 9) <= 0.6, where + " is a cone");
        assert.equal(penumbra?.[0], 1, where + " has a soft edge");
        const [r = 0, g = 0, b = 0, a = 1] = color ?? [];
        assert.ok(r > g && g > 2 * b && r > 3 * b, where + " is amber");
        assert.ok(a <= 0.6, where + " is dim");
        // Where the moon, the fill and a cone all fall on one white surface
        // that faces each, it is still no brighter than white (a light of 1
        // shows a surface in its own colour).
        const most = [kr * ka + fr * fa + r * a, kg * ka + fg * fa + g * a];
        most.push(kb * ka + fb * fa + b * a);
        assert.ok(
          Math.max(...most) * (exposure[0] ?? 9) <= 1,
          `${where} with the moon and the fill reaches ${most.join(" ")}`,
        );
      }
      // The windows glow of themselves, and only glass and the moon bloom.
      for (const block of natureOf(script).filter((b) => b.kind === "cottage"))
        assert.ok((written(block.fields).lit?.[0] ?? 0) >= 0.5, "lit windows");
      const { bloom = [9], threshold = [0], fog, fogcolor } = postOf(script);
      assert.ok((exposure[0] ?? 9) <= 1, "exposed for the night");
      assert.ok((bloom[0] ?? 9) <= 0.4 && (threshold[0] ?? 0) >= 0.8);
      assert.ok((threshold[0] ?? 0) > ka * kb, "moonlit snow does not bloom");
      // A navy haze that leaves the cottage clear and takes a share of a
      // ridge (exponential squared, as the renderer's).
      const [hr = 1, hg = 1, hb = 0] = fogcolor ?? [];
      assert.ok(hb > hg && hg > hr && hb <= 0.25 && hr <= 0.1, "navy haze");
      const hidden = (far: number) =>
        1 - Math.exp(-Math.pow((fog?.[0] ?? 0) * far, 2));
      const camera = written(blocksOf(script, "camera")[0]?.fields ?? []);
      const [cx = 0, , cz = 0] = camera.position ?? [];
      const ridges = natureOf(script)
        .filter((b) => b.kind === "ridge")
        .map((b) => written(b.fields).position ?? [])
        .map(([x = 0, , z = 0]) => Math.hypot(x - cx, z - cz));
      assert.ok(hidden(15) < 0.03, "the foreground is clear");
      for (const far of ridges)
        assert.ok(
          hidden(far) > 0.12 && hidden(far) < 0.6,
          `a ridge ${far} away is ${hidden(far)} haze`,
        );
      // A dark sky: stars, no sun, and an aurora that does not take it over.
      const sky = blockOf(script, "sky");
      assert.ok(!sky.sun && (sky.stars?.[0] ?? 0) > 0);
      const aurora = sky.aurora?.[0] ?? 0;
      assert.ok(aurora > 0 && aurora <= 0.5, `a subtle aurora, not ${aurora}`);
      assert.ok((sky.ibl?.[0] ?? 9) <= 0.3, "little light from the sky");
    });

  it("hazes the day's ridges too, pale, and lights it by the sun alone", () => {
    for (const name of DAY) {
      const script = example(name);
      assert.equal(lightsOf(script).filter((l) => l.position).length, 0, name);
      const { fog, fogcolor } = postOf(script);
      assert.ok((fog?.[0] ?? 0) > 0 && (fog?.[0] ?? 0) <= 0.01, name);
      assert.ok(Math.min(...(fogcolor ?? [0])) > 0.6, name + ": a pale haze");
    }
  });

  it("stands the lamp in the snow, its glass and its snow on the post", async () => {
    const { astToThreeJS } = await converter();
    const { Box3, Vector3 } = await import("three");
    for (const name of ["cottage-day", "cottage-night", "cottage-window"]) {
      const script = example(name);
      // (After the fence: the night's lights have a comment of their own.)
      const lamp = script.slice(
        script.indexOf("// The lamp", script.indexOf("fence along the path")),
      );
      const parts = astToThreeJS(parseShapeScript(lamp)).children.map((part) =>
        new Box3().setFromObject(part),
      );
      // Post, plate, glass, cap, snow: each rests on the one below it, with
      // no gap for the night to show through, and none is wider than the cap.
      assert.equal(parts.length, 5, name);
      const [post, , glass, cap, mound] = parts;
      assert.ok(post && glass && cap && mound);
      const snow = await snowOf(script);
      const { x, z } = post.getCenter(new Vector3());
      assert.ok(post.min.y < snow.at(x, z) - 0.02, name + ": in the snow");
      for (const [index, part] of parts.entries()) {
        const below = parts[index - 1];
        if (below)
          assert.ok(
            part.min.y <= below.max.y + 1e-6 && part.max.y > below.max.y,
            `${name}: part ${index} rests on the one below`,
          );
        assert.ok(part.max.x - part.min.x <= cap.max.x - cap.min.x + 1e-6);
      }
      // The post is stout enough to see, and the snow a mound within the
      // cap's eaves: not a white bar wider than everything under it.
      assert.ok(post.max.x - post.min.x >= 0.1, name + ": a stout post");
      const wide = mound.max.x - mound.min.x;
      assert.ok(wide < 3 * (mound.max.y - mound.min.y), name + ": a mound");
      assert.ok(wide < 0.8 * (cap.max.x - cap.min.x), name + ": on the cap");
      // By night the glass glows amber; by day nothing does.
      const glow = /^\s*glow\s+(\S+)\s+(\S+)\s+(\S+)/m.exec(lamp);
      assert.equal(!!glow, name === "cottage-night", name);
      if (glow) assert.ok(Number(glow[1]) > 2 * Number(glow[3]), "amber glass");
    }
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

  it("gives the village a penguin, five or more different cottages and a warm light each", () => {
    const script = example("village-night");
    const blocks = natureOf(script);
    assert.equal(blocks.filter((b) => b.kind === "penguin").length, 1);
    const cottages = blocks
      .filter((b) => b.kind === "cottage")
      .map((b) => written(b.fields));
    assert.ok(cottages.length >= 5);
    for (const field of ["position", "seed", "width", "height", "pitch"])
      assert.equal(
        new Set(cottages.map((c) => String(c[field]))).size,
        cottages.length,
        field,
      );
    assert.ok(new Set(cottages.map((c) => c.floors?.[0])).size > 1, "floors");
    assert.ok(new Set(cottages.map((c) => c.yaw?.[0])).size >= 4, "turned");
    // An alpine valley, not a row: cottages on both sides of the path, from
    // near to far of the camera in uneven steps, and no two an even pace
    // apart; firs before, among and behind them; rock on either side and
    // the far range between and beyond.
    const camera = written(blocksOf(script, "camera")[0]?.fields ?? []);
    const [cx = 0, , cz = 0] = camera.position ?? [];
    const away = (block: Record<string, number[]>): number =>
      Math.hypot(
        (block.position?.[0] ?? 0) - cx,
        (block.position?.[2] ?? 0) - cz,
      );
    const depths = cottages.map(away).sort((a, b) => a - b);
    const steps = depths.slice(1).map((depth, i) => depth - (depths[i] ?? 0));
    const nearest = depths[0] ?? 99;
    const farthest = depths.at(-1) ?? 0;
    assert.ok(nearest < 22 && farthest > 2 * nearest, "near to far: " + depths);
    assert.ok(Math.max(...steps) > 3 * Math.min(...steps), "uneven: " + steps);
    assert.ok(new Set(depths.map((d) => Math.round(d / 6))).size >= 3);
    for (const side of [-1, 1])
      assert.ok(
        cottages.filter((c) => side * (c.position?.[0] ?? 0) > 2).length > 0,
        "cottages on both sides of the path",
      );
    const firs = blocks
      .filter((b) => b.kind === "snowpine")
      .map((b) => written(b.fields));
    assert.ok(firs.length >= 4 && firs.some((f) => (f.count?.[0] ?? 1) >= 12));
    assert.ok(
      firs.some((f) => away(f) < (depths[0] ?? 0)),
      "firs before",
    );
    assert.ok(
      firs.some((f) => away(f) > (depths.at(-1) ?? 99)),
      "and behind",
    );
    assert.ok(
      firs.some(
        (f) => away(f) > (depths[1] ?? 99) && away(f) < (depths.at(-2) ?? 0),
      ),
      "and among the cottages",
    );
    const ridges = blocks
      .filter((b) => b.kind === "ridge")
      .map((b) => written(b.fields));
    assert.ok(ridges.length >= 3);
    for (const side of [-1, 1])
      assert.ok(
        ridges.some((r) => side * (r.position?.[0] ?? 0) > 30),
        "a shoulder on either side",
      );
    const range = ridges.find((r) => Math.abs(r.position?.[0] ?? 99) < 15);
    assert.ok(range, "the far range between them");
    for (const ridge of ridges)
      assert.ok(
        ridge === range ||
          (away(ridge) > (depths.at(-1) ?? 99) &&
            away(ridge) < 0.9 * away(range) &&
            (ridge.height?.[0] ?? 0) < (range.height?.[0] ?? 0)),
        "the shoulders are nearer and lower than the range",
      );
    const points = lightsOf(script).filter((l) => l.position && l.target);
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
    // One each: no cottage is lit twice over.
    assert.equal(points.length, cottages.length);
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

  it("frames the whole cottage, chimney and all, with the path to its door", async () => {
    const { astToThreeJS } = await converter();
    const { Box3, Vector3 } = await import("three");
    // (One camera by day and by night: the test above compares them.)
    const script = example("cottage-night");
    const camera = await cameraOf(script);
    const house = astToThreeJS(
      parseShapeScript(/^cottage \{[^}]*\}/m.exec(script)?.[0] ?? ""),
    );
    house.updateMatrixWorld(true);
    // Its timber, stone and snow: walls, roof, chimney and the snow banked
    // against them (not the light its windows lay on the snow around).
    // Every point of it, where the camera sees it.
    const box = new Box3();
    const xs: number[] = [];
    const ys: number[] = [];
    const point = new Vector3();
    house.traverse((part) => {
      const mesh = part as import("three").Mesh;
      if (part.name !== "cottage-stone" && part.name !== "cottage-snow") return;
      box.expandByObject(part);
      const at = mesh.geometry.getAttribute("position");
      for (let i = 0; i < at.count; i++) {
        point.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld);
        point.project(camera);
        xs.push(point.x);
        ys.push(point.y);
      }
    });
    assert.ok(xs.length > 0);
    const most = (of: number[]) => of.reduce((a, b) => Math.max(a, b), -9);
    const least = (of: number[]) => of.reduce((a, b) => Math.min(a, b), 9);
    // The highest of it is the chimney's crown, well above the walls' eaves.
    const cottage = blockOf(script, "cottage");
    assert.ok(box.max.y > 1.6 * (cottage.height?.[0] ?? 9), "a chimney");
    // Whole, with air above the chimney and to either side, and not small.
    assert.ok(most(ys) < 0.8, `the chimney top is at ${most(ys)}`);
    assert.ok(
      most(xs) < 0.8 && least(xs) > -0.8,
      `the cottage spans ${least(xs)} to ${most(xs)}`,
    );
    const tall = (most(ys) - least(ys)) / 2;
    assert.ok(tall > 0.45 && tall < 0.7, `the cottage is ${tall} of the frame`);
    // The path, from before the door towards the camera: its middle is in
    // the frame's lower half for five paces and more, and no drift between
    // hides it.
    const snow = await snowOf(script);
    const front = (cottage.position?.[2] ?? 0) + (cottage.depth?.[0] ?? 4) / 2;
    const eye = camera.position.toArray();
    for (let z = front + 1.5; z <= front + 6.5; z += 1) {
      const x = snow.path(z);
      const y = snow.at(x, z);
      assert.ok(y < 0.12, `the path is trodden at ${z} (${y})`);
      const spot = new Vector3(x, y, z).project(camera);
      assert.ok(
        Math.abs(spot.x) < 0.9 && spot.y > -0.95 && spot.y < 0,
        `the path at z ${z} is at ${spot.x} ${spot.y}`,
      );
      const clear = snow.clearance(eye, [x, y, z]);
      assert.ok(clear > 0, `the path at z ${z} is behind a drift (${clear})`);
    }
    // And the camera looks down on it: above the banks, below the eaves.
    assert.ok(eye[1] > 2 && eye[1] < (cottage.height?.[0] ?? 0) + 0.4);
  });

  it("stands the penguin on the path, six tenths of the frame tall, before a low camera", async () => {
    const { astToThreeJS } = await converter();
    const { Box3, Vector3 } = await import("three");
    const script = example("village-night");
    const camera = await cameraOf(script);
    const bird = blockOf(script, "penguin");
    const [x = 0, y = 0, z = 0] = bird.position ?? [];
    const height = bird.height?.[0] ?? 0;
    // Feet to crown (`height`), in the frame's height.
    const feet = new Vector3(x, y, z).project(camera);
    const crown = new Vector3(x, y + height, z).project(camera);
    const share = (crown.y - feet.y) / 2;
    assert.ok(share > 0.55 && share < 0.65, `the penguin is ${share} tall`);
    assert.ok(feet.y > -0.95 && crown.y < 0.6, `${feet.y} to ${crown.y}`);
    // All of it, lantern and pole too, inside the frame, to one side.
    const built = astToThreeJS(
      parseShapeScript(/^penguin \{[^}]*\}/m.exec(script)?.[0] ?? ""),
    );
    built.updateMatrixWorld(true);
    const box = new Box3().setFromObject(built);
    assert.ok(Math.abs(box.max.y - box.min.y - height) < 0.35 * height);
    const point = new Vector3();
    let reach = 0;
    built.traverse((part) => {
      const mesh = part as import("three").Mesh;
      if (!mesh.isMesh) return;
      const at = mesh.geometry.getAttribute("position");
      for (let i = 0; i < at.count; i++) {
        point.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld);
        point.project(camera);
        reach = Math.max(reach, Math.abs(point.x), Math.abs(point.y));
      }
    });
    assert.ok(reach > 0.5 && reach < 0.97, `the penguin reaches ${reach}`);
    assert.ok(Math.abs(feet.x) > 0.25, "off the middle of the frame");
    // The camera is low: under the penguin's crown, and looking up a little.
    const eye = camera.position.toArray();
    const { target = [] } = written(
      blocksOf(script, "camera")[0]?.fields ?? [],
    );
    assert.ok(eye[1] < 0.7 * height && (target[1] ?? 0) > eye[1]);
    // Both stand on the trodden path, and no bank hides the penguin's feet.
    const snow = await snowOf(script);
    assert.ok(snow.at(x, z) < 0.1, `the penguin's snow is ${snow.at(x, z)}`);
    assert.ok(Math.abs(y - snow.at(x, z)) < 0.1, "its feet are on the snow");
    assert.ok(eye[1] - snow.at(eye[0], eye[2]) > 0.4, "the camera is clear");
    const clear = snow.clearance(eye, [x, y, z]);
    assert.ok(clear > 0.05, `the feet are behind the snow (${clear})`);
    // Every cottage is behind the penguin, and its eaves at least in part in
    // the frame, above its lower third (the camera looks up from the snow).
    const near = camera.position.distanceTo(new Vector3(x, y, z));
    for (const block of natureOf(script).filter((b) => b.kind === "cottage")) {
      const cottage = written(block.fields);
      const [hx = 0, , hz = 0] = cottage.position ?? [];
      const walls = cottage.height?.[0] ?? 3;
      const top = new Vector3(hx, walls, hz);
      assert.ok(camera.position.distanceTo(top) > 3 * near, "behind the hero");
      const at = top.clone().project(camera);
      const half =
        (cottage.width?.[0] ?? 5) /
        2 /
        (camera.position.distanceTo(top) *
          Math.tan((camera.fov * Math.PI) / 360) *
          ASPECT);
      assert.ok(
        Math.abs(at.x) - half < 0.9 && at.y > -0.3 && at.y < 0.9,
        `the cottage at ${cottage.position} is at ${at.x} ${at.y}`,
      );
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
      // No point light: the viewer's have no falloff. The warm ones are
      // spotlights, each shining down from under the eaves or the lamp.
      assert.deepEqual(
        lights.map((l) => l.kind).filter((kind) => kind !== "spot"),
        ["directional", "ambient"],
      );
      const warm = lights.filter((l) => l.kind === "spot");
      assert.equal(warm.length > 0, night);
      for (const light of warm) {
        assert.ok(light.color[0] > 2 * light.color[2]);
        assert.ok((light.position?.y ?? 9) < 2.5);
        assert.ok((light.direction?.y ?? 0) < -0.7, "it shines down");
        assert.ok((light.spread ?? 180) <= 108 && light.penumbra === 1);
        assert.ok(light.intensity <= 0.6 && !light.shadow);
      }
      if (night) {
        const [r, g, b] = key[0]?.color ?? [1, 1, 1];
        assert.ok(b > g && g > r, "the moon is blue");
      }
      const fx = info.postprocess;
      assert.ok(fx && fx.tone === "aces" && fx.samples === 4);
      assert.ok(fx.ao && fx.bounce && fx.bloom > 0 && fx.bloom <= 0.5);
      assert.ok(fx.exposure >= 0.7 && fx.exposure <= (night ? 1 : 1.3));
      assert.ok(
        fx.fog && fx.fog > 0 && fx.fogColor,
        "a haze of its own colour",
      );
      assert.ok(info.camera);
      const moves = animationOf(root);
      if (name === "village-night") {
        assert.equal(moves?.duration, 8);
        assert.equal(seekPose(root, 4), 4);
      }
    });
});
