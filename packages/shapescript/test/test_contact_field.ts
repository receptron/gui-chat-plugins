import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import {
  parseShapeScript,
  linkParts,
  partDirectives,
} from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf, seekPose } from "../src/shapescript/pose";
import {
  compileContacts,
  type ContactJob,
} from "../src/shapescript/contactField";
const build = (s: string) =>
  astToThreeJS(parseShapeScript(s, { authoring: true }));
const line = `animate {
 name "puck"
 key 0 position 2 .12 1
 key 1 position 3 .12 1
 sphere { size .3 }
}`;
it("collects contacts after all named objects exist, in local space, deterministically", () => {
  const block = `surface {
 simulation tracks
 style mud
 size 3 3
 detail .4
 duration 2
 recovery .5
 }`;
  const part = partDirectives("export define Silt " + block).exports[0];
  assert.ok(part);
  assert.equal(part.unsafe, undefined);
  const root = build(
    linkParts(
      `import "demo/silt@1.0" as Bed
 surface Bed {
 position 2 0 1
 interact "puck"
 contactRadius .35
 }
 ${line}`,
      new Map([["demo/silt@1.0", block]]),
    ),
  );
  assert.equal(animationOf(root)?.duration, 2);
  const mesh = root.children[0]?.children[0] as THREE.Mesh;
  const sample = (t: number) => {
    seekPose(root, t);
    return Array.from(mesh.geometry.getAttribute("position").array);
  };
  const end = sample(2);
  const mid = sample(0.5);
  assert.notDeepEqual(mid, end);
  assert.deepEqual(sample(2), end);
  assert.deepEqual(sample(0.5), mid);
  const unmarked = build(block);
  assert.notDeepEqual(
    end,
    Array.from(
      (unmarked.children[0]?.children[0] as THREE.Mesh).geometry.getAttribute(
        "position",
      ).array,
    ),
  );
});
it("filters outside stamps and samples stationary, nested contacts only once for water", () => {
  const root = new THREE.Group(),
    parent = new THREE.Group(),
    target = new THREE.Group(),
    object = new THREE.Group();
  object.position.set(3, 0, 1);
  parent.position.set(3, 0, 1);
  target.position.set(0.25, 0, 0.3);
  target.name = "buoy";
  root.add(parent, object);
  parent.add(target);
  const job: ContactJob = {
    object,
    width: 2,
    depth: 2,
    targets: ["buoy"],
    radius: 0.1,
    strength: 0.8,
    duration: 2,
    events: [
      { time: 0.5, x: 0, z: 0, radius: 0.12, strength: 0.4 },
      { time: 0, x: 8, z: 0, radius: 0.1, strength: 1 },
    ],
  };
  compileContacts(root, [job], new Map());
  assert.deepEqual(
    job.events.map((e) => e.time),
    [0, 0.5],
  );
  assert.equal(job.events[0]?.x, 0.25);
});
it("supports all wave styles, and keeps the legacy surface path strict", () => {
  for (const style of ["realistic", "ink", "lava", "ice", "neon"]) {
    const root = build(`surface {
 simulation waves
 style ${style}
 stamp 0 0 0 .2 .4
 stamp .4 .2 .2 .2 -.4
 interact "puck"
 duration 2
 }
 ${line}`);
    assert.equal(animationOf(root)?.duration, 2);
  }
  for (const item of [
    "resolution 9",
    "resolution 64.5",
    "damping 1.01",
    "style snow",
    "stamp 1 0 0 .1",
    "stamp 1 0 0 0 1",
    "recovery 1",
    "speed 0",
    'interact "missing"',
    'interact "puck"\n interact "puck"',
  ]) {
    assert.throws(
      () => build(`surface { simulation waves\n ${item} }\n${line}`),
      /surface|interact|stamp/,
    );
  }
  assert.throws(() => build("surface { spray .1 }"), /unknown/);
  assert.throws(
    () => build("surface { simulation tracks\n style mud\n spray .5 }"),
    /incompatible/,
  );
  assert.throws(
    () => build("surface { simulation waves\n resolution 512 }\n".repeat(3)),
    /budget/,
  );
});
