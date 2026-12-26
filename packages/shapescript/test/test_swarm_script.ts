// `swarm Name { model …; count …; … }`: what the parser reads of it, that the
// model is built once and handed to the renderer with what the block says,
// that the scene is as long as the swarm runs and a seek moves it, that what
// costs too much or is malformed is refused, and that a script from before
// there was one (its own `swarm` included) is what it was.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as THREE from "three";
import { linkParts, parseShapeScript } from "../src/shapescript/parser";
import {
  ShapeScriptLimitError,
  astToThreeJS,
  sceneInfoOf,
} from "../src/shapescript/toThreeJS";
import { animationOf, seekPose } from "../src/shapescript/pose";
import {
  MAX_SWARMS,
  MAX_SWARM_COUNT,
  MAX_SWARM_SECONDS,
  describeSwarms,
  swarmObjectsOf,
  swarmsOf,
} from "../src/shapescript/swarmScene";
import { motionBounds, movedRoots } from "../src/display/playback";
import { createModelDisplay } from "../src/display/instancing";
import { disposeObject3D } from "../src/shapescript/dispose";
import { ParseError, type SwarmNode } from "../src/shapescript/types";

// (The tail is a shape with a name: a part of the model the renderer finds.)
const SARDINE = `define Sardine {
  sphere { size 0.3 0.06 0.04 }
  cube {
    name "tail"
    position -0.15 0 0
    size 0.08 0.06 0.01
  }
}
`;
/** The line `swarm Shoal {` is on, after the model. */
const AT = SARDINE.split("\n").length;

const SHOAL = `${SARDINE}swarm Shoal {
  model Sardine
  count 500
  seed 42
  spawn box(4 4 4)
  duration 8
  behavior Boids
  perception 1.2
  spacing .35
  separation 4
  alignment 1.2
  cohesion .8
  tail "tail"
}
`;

const build = (source: string, options = {}): THREE.Group =>
  astToThreeJS(parseShapeScript(source), options);

const swarm = (lines: string, before = SARDINE): string =>
  `${before}swarm Shoal {\n${lines}\n}\n`;

/** Everything a seek may have written, whatever the renderer draws with:
 *  each object's own placement, and each run's instances. */
function standing(root: THREE.Object3D): number[] {
  const numbers: number[] = [];
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    numbers.push(...object.matrixWorld.elements);
    const run = object as Partial<THREE.InstancedMesh>;
    if (run.isInstancedMesh && run.instanceMatrix)
      numbers.push(...Array.from(run.instanceMatrix.array));
  });
  return numbers;
}

describe("swarm: the parser", () => {
  it("reads every line of the block", () => {
    const nodes = parseShapeScript(SHOAL);
    const node = nodes.find((each) => each.type === "swarm") as SwarmNode;
    assert.equal(node.name, "Shoal");
    assert.equal(node.line, AT);
    assert.deepEqual(node.model, { line: AT + 1, name: "Sardine" });
    assert.deepEqual(node.behavior, { line: AT + 6, name: "Boids" });
    assert.deepEqual(node.count, {
      line: AT + 2,
      value: { type: "number", value: 500 },
    });
    assert.deepEqual(
      node.spawn?.size.map((each) => (each as { value: number }).value),
      [4, 4, 4],
    );
    assert.deepEqual(node.spacing?.value, { type: "number", value: 0.35 });
    assert.deepEqual(node.tail?.value, { type: "string", value: "tail" });
  });

  it("reads a box with commas, a behaviour with parentheses, and values", () => {
    const [, , node] = parseShapeScript(
      `define n 20\n${swarm("model Sardine\nspawn box(2, 3 * 2, n / 4)\nbehavior Boids()\ncount n * 2")}`,
    ) as [unknown, unknown, SwarmNode];
    assert.equal(node.spawn?.size.length, 3);
    assert.equal(node.behavior?.name, "Boids");
    const root = build(
      `define n 20\n${swarm("model Sardine\nspawn box(2, 3 * 2, n / 4)\nbehavior Boids()\ncount n * 2")}`,
    );
    assert.deepEqual(swarmsOf(root)?.[0]?.spawn, [2, 6, 5]);
    assert.equal(swarmsOf(root)?.[0]?.count, 40);
    disposeObject3D(root);
  });

  it("refuses what is malformed, and says where", () => {
    const refused = (lines: string, why: RegExp): void => {
      assert.throws(
        () => parseShapeScript(swarm(lines)),
        (error: unknown) =>
          error instanceof ParseError && why.test(error.message),
        lines,
      );
    };
    refused("model Sardine\nmodel Sardine", /takes one `model`/);
    refused("model Sardine\nspeed 3", /not `speed`/);
    refused("model Sardine count 5", /line of its own/);
    refused("model Sardine\ncount 5 seed 2", /one value|line of its own/);
    refused('model "Sardine"', /name of a block/);
    refused("model Sardine\nspawn sphere(2)", /box of three widths/);
    refused("model Sardine\nspawn box(4 4)", /box of three widths/);
    refused("model Sardine\nspawn box(4 4 4 4)", /box of three widths/);
    refused("model Sardine\ncount", /needs its value/);
    refused("model Sardine\ncube { size 1 }", /has the lines/);
  });

  it("refuses one inside a block, a loop or a condition", () => {
    for (const [open, close] of [
      ["group {", "}"],
      ["for i in 1 to 2 {", "}"],
      ["if 1 > 0 {", "}"],
      ["define School {", "}"],
    ] as const)
      assert.throws(
        () =>
          parseShapeScript(
            `${SARDINE}${open}\nswarm Shoal {\nmodel Sardine\n}\n${close}\n`,
          ),
        /statement of the script itself/,
        open,
      );
    // (And a tree that was not parsed is refused by the converter.)
    const [define, node] = parseShapeScript(swarm("model Sardine"));
    assert.throws(
      () =>
        astToThreeJS([define, { type: "group", children: [node] }] as never),
      /statement of the script itself/,
    );
  });
});

describe("swarm: the scene", () => {
  it("hands the model, built once, and what the block says to the renderer", () => {
    const root = build(SHOAL);
    const [info] = swarmsOf(root) ?? [];
    assert.deepEqual(info, {
      name: "Shoal",
      count: 500,
      seed: 42,
      spawn: [4, 4, 4],
      duration: 8,
      perception: 1.2,
      spacing: 0.35,
      separation: 4,
      alignment: 1.2,
      cohesion: 0.8,
      tail: "tail",
      line: AT,
      model: "Sardine",
      behavior: "Boids",
    });
    assert.deepEqual(sceneInfoOf(root).swarms, [info]);
    assert.ok(info);
    assert.match(
      describeSwarms([info]),
      /Shoal \(500 of Sardine, seed 42, 8 s\)/,
    );
    // The renderer's group is in the model itself.
    const [view] = swarmObjectsOf(root);
    assert.ok(view);
    let top: THREE.Object3D = view;
    while (top.parent) top = top.parent;
    assert.equal(top, root);
    // The two meshes of the model are allocated once: the rest are repeats.
    const { usage } = sceneInfoOf(root);
    assert.ok(usage);
    const built = build(`${SARDINE}Sardine\n`);
    const once = sceneInfoOf(built).usage?.vertices.used ?? 0;
    assert.ok(once > 0);
    assert.equal(usage.vertices.used, once);
    assert.equal(usage.drawnVertices.used, once * 500);
    disposeObject3D(built);
    disposeObject3D(root);
  });

  it("says what a block leaves out", () => {
    const root = build(swarm("model Sardine"));
    const [info] = swarmsOf(root) ?? [];
    assert.deepEqual(
      { ...info },
      {
        name: "Shoal",
        count: 100,
        seed: 42,
        spawn: [4, 4, 4],
        duration: 8,
        perception: 1.2,
        spacing: 0.35,
        separation: 4,
        alignment: 1.2,
        cohesion: 0.8,
        line: AT,
        model: "Sardine",
        behavior: "Boids",
      },
    );
    assert.ok(info && !("tail" in info));
    disposeObject3D(root);
  });

  it("runs on the scene's clock: as long as the swarm, moved by a seek", () => {
    const root = build(SHOAL);
    assert.equal(animationOf(root)?.duration, 8);
    const start = standing(root);
    assert.equal(seekPose(root, 2), 2);
    const later = standing(root);
    assert.notDeepEqual(later, start);
    seekPose(root, 6);
    assert.notDeepEqual(standing(root), later);
    // A time is a pose, however it is reached.
    seekPose(root, 2);
    assert.deepEqual(standing(root), later);
    seekPose(root, 0);
    assert.deepEqual(standing(root), start);
    // Past the end is the end.
    assert.equal(seekPose(root, 30), 8);
    disposeObject3D(root);
  });

  it("is the same model for the same script", () => {
    const one = build(SHOAL);
    const other = build(SHOAL);
    seekPose(one, 3.5);
    seekPose(other, 3.5);
    assert.deepEqual(standing(one), standing(other));
    disposeObject3D(one);
    disposeObject3D(other);
  });

  it("lengthens a shorter motion, and is held through a longer one", () => {
    const turning = (seconds: number): string =>
      `animate {\n key 0 orientation 0\n key ${seconds} orientation 0.5\n cube { size 1 }\n}\n`;
    const short = build(turning(2) + SHOAL);
    assert.equal(animationOf(short)?.duration, 8);
    const long = build(turning(12) + SHOAL);
    assert.equal(animationOf(long)?.duration, 12);
    seekPose(long, 12);
    disposeObject3D(short);
    disposeObject3D(long);
  });

  it("is where it is written, and is measured and drawn as it moves", () => {
    const root = build(`translate 10 0 0\n${swarm("model Sardine\ncount 50")}`);
    const [view] = swarmObjectsOf(root);
    assert.ok(view);
    assert.ok(movedRoots(root).includes(view));
    const room = motionBounds(root);
    assert.ok(room);
    // About x = 10, and the box it starts in at the least.
    assert.ok(room.min.x > 5 && room.max.x < 20, JSON.stringify(room));
    assert.ok(room.max.x - room.min.x >= 3);
    assert.equal(seekPose(root, 0), 0);
    // A display of it (the viewers') follows the model's seeks.
    const display = createModelDisplay(root);
    const box = (): THREE.Box3 => {
      display.sync();
      display.object.updateMatrixWorld(true);
      return new THREE.Box3().setFromObject(display.object);
    };
    const before = box();
    seekPose(root, 8);
    assert.ok(!box().equals(before));
    display.dispose();
    disposeObject3D(root);
  });

  it("takes an imported part as its model", () => {
    const source = linkParts(
      `import "demo/sardine@1.0" as Fish\n${swarm("model Fish\ncount 10", "")}`,
      new Map([["demo/sardine@1.0", "{\n sphere { size 0.3 0.06 0.04 }\n}"]]),
    );
    const root = build(source);
    assert.equal(swarmsOf(root)?.[0]?.model, "Fish");
    assert.equal(animationOf(root)?.duration, 8);
    disposeObject3D(root);
  });
});

describe("swarm: what is refused", () => {
  const refused = (source: string, why: RegExp, limit = false): void => {
    assert.throws(
      () => build(source),
      (error: unknown) =>
        error instanceof Error &&
        why.test(error.message) &&
        (!limit || error instanceof ShapeScriptLimitError),
      source.slice(SARDINE.length),
    );
  };

  it("refuses more than a script's swarms may have", () => {
    refused(
      swarm(`model Sardine\ncount ${MAX_SWARM_COUNT + 1}`),
      /`count`/,
      true,
    );
    const two = (first: number, second: number): string =>
      `${swarm(`model Sardine\ncount ${first}`)}swarm Other {\nmodel Sardine\ncount ${second}\n}\n`;
    refused(two(300, 201), /between them \(300 above/, true);
    disposeObject3D(build(two(300, 200)));
    const many = Array.from(
      { length: MAX_SWARMS + 1 },
      (_, index) => `swarm S${index} {\nmodel Sardine\ncount 2\n}\n`,
    ).join("");
    refused(SARDINE + many, /one more than a script has/, true);
    refused(two(2, 2).replace("Other", "Shoal"), /name of a swarm above/);
  });

  it("refuses a time, a box or a weight out of range", () => {
    refused(
      swarm(`model Sardine\nduration ${MAX_SWARM_SECONDS + 1}`),
      /`duration` from 0.1 to 20/,
      true,
    );
    refused(swarm("model Sardine\nduration 0"), /`duration`/, true);
    refused(swarm("model Sardine\ncount 2.5"), /whole number/);
    refused(swarm("model Sardine\ncount 0"), /whole number/);
    refused(swarm("model Sardine\nseed 1.5"), /`seed`/);
    refused(swarm("model Sardine\nspawn box(4 0 4)"), /`spawn`/, true);
    refused(swarm("model Sardine\nspawn box(4 4 5000)"), /`spawn`/, true);
    refused(swarm("model Sardine\nperception 0"), /`perception`/, true);
    refused(swarm("model Sardine\nperception 500"), /`perception`/, true);
    refused(swarm("model Sardine\nspacing 2"), /`spacing` from 0 to 1.2/, true);
    refused(swarm("model Sardine\nseparation -1"), /`separation`/, true);
    refused(swarm("model Sardine\ncohesion 1000"), /`cohesion`/, true);
    refused(swarm('model Sardine\ncount "many"'), /one number/);
    refused(swarm("model Sardine\ntail 3"), /`tail`/);
  });

  it("refuses a model that is none, moves by itself, or has no such tail", () => {
    refused(swarm("count 5"), /needs a `model`/);
    refused(swarm("model Herring"), /no block the script defines/);
    refused(`define Sardine 3\n${swarm("model Sardine", "")}`, /no block/);
    refused(swarm("model Sardine\nbehavior Flock"), /`Boids`/);
    refused(swarm('model Sardine\ntail "fin"'), /no part of `Sardine`/);
    refused(swarm("model Empty", "define Empty {\n}\n"), /draws nothing/);
    refused(
      swarm(
        "model Wiggler",
        "define Wiggler {\n animate {\n  key 0 orientation 0\n  key 1 orientation 0.5\n  cube { size 1 }\n }\n}\n",
      ),
      /moves by itself/,
    );
  });

  it("refuses more vertices than a model may draw, before any is drawn", () => {
    assert.throws(
      () =>
        build(swarm("model Sardine\ncount 500"), { maxDrawnVertices: 5000 }),
      (error: unknown) =>
        error instanceof ShapeScriptLimitError &&
        /500 of the \d+ vertices of `Sardine`/.test(error.message),
    );
  });
});

describe("swarm: scripts from before", () => {
  it("keeps a script's own `swarm` block, value and function", () => {
    const block = `define swarm {\n option count 3\n for i in 1 to count {\n  cube { position i 0 0 }\n }\n}\nswarm { count 4 }\nswarm\n`;
    const nodes = parseShapeScript(block);
    assert.ok(!nodes.some((each) => each.type === "swarm"));
    const root = build(block);
    let meshes = 0;
    root.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes++;
    });
    assert.equal(meshes, 7);
    assert.equal(swarmsOf(root), undefined);
    assert.equal(animationOf(root), undefined);
    assert.ok(!("swarms" in sceneInfoOf(root)));
    disposeObject3D(root);

    // With a `swarm` of its own, the script has no `swarm Name {`: the
    // word is the script's, as it was.
    assert.throws(
      () => parseShapeScript(`${block}${SHOAL}`),
      /one statement per line/,
    );

    const value = build("define swarm 3\ncube { size swarm }\n");
    assert.equal(swarmsOf(value), undefined);
    disposeObject3D(value);
    const called = build(
      "define swarm(n) {\n n * 2\n}\ncube { size swarm(2) }\n",
    );
    assert.equal(swarmsOf(called), undefined);
    disposeObject3D(called);
  });

  it("keeps the words of its lines for a script's own names", () => {
    const root = build(
      "define count 3\ndefine spawn 2\ndefine perception 1\ndefine tail {\n cube { size count spawn perception }\n}\ntail\n",
    );
    assert.equal(root.children.length, 1);
    disposeObject3D(root);
  });

  it("is what a script with none was", () => {
    const root = build(`${SARDINE}Sardine\n`);
    assert.equal(animationOf(root), undefined);
    assert.deepEqual(swarmObjectsOf(root), []);
    assert.deepEqual(movedRoots(root), []);
    disposeObject3D(root);
  });
});
