// A `cloth` in an `attach`: a strip pinned at its bone that trails behind how
// the bone moves (`trailCloth.ts`). What must hold: its vertices move; a pose
// is of its time alone, in any order of seeks; it never stretches, so it stays
// within its length of the pin; it lags a bone that goes somewhere and rests
// under one that does not; a model nothing else moves loops its flutter; what
// is wrong is said; and a `cloth` at the root is the sheet it always was.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { animationOf, poseModel, seekPose } from "../src/shapescript/pose";
import { MAX_TRAIL_CLOTHS } from "../src/shapescript/trailCloth";

const build = (script: string) => astToThreeJS(parseShapeScript(script));

const ROWS = 11;
/** The strip of `segments 11`: three vertices a row. */
function stripOf(root: THREE.Object3D): THREE.Mesh {
  const found: THREE.Mesh[] = [];
  root.traverse((each) => {
    if (
      each instanceof THREE.Mesh &&
      each.geometry.getAttribute("position")?.count === (ROWS + 1) * 3 &&
      each.geometry.index?.count === ROWS * 12
    )
      found.push(each);
  });
  const [strip] = found;
  assert.ok(strip && found.length === 1, "the strip is one mesh of the model");
  return strip;
}
const placesOf = (mesh: THREE.Mesh): number[] =>
  Array.from(mesh.geometry.getAttribute("position").array);
const centreOf = (mesh: THREE.Mesh, row: number): THREE.Vector3 =>
  new THREE.Vector3().fromBufferAttribute(
    mesh.geometry.getAttribute("position"),
    row * 3 + 1,
  );

/** A bone that goes 4 along X in 2 s, and a strip 1 long hung from it. */
const towed = (lines: string) => `skeleton {
    bone "lead" {
        ease linear
        key 0 position 0 0 0
        key 2 position 4 0 0
        cube { size 0.1 }
    }
    attach "lead" {
        cloth {
            segments ${ROWS}
            size 0.2 1
            ${lines}
        }
    }
}`;

describe("a `cloth` in an `attach`", () => {
  it("trails a bone that moves, and rests under one that has not yet", () => {
    const root = build(towed("lag 0.5\ndroop 0\namplitude 0"));
    assert.deepEqual(sceneInfoOf(root).warnings, []);
    const strip = stripOf(root);
    // At the start nothing is behind it: straight down, 1 long.
    const tip = centreOf(strip, ROWS);
    assert.ok(Math.abs(tip.x) < 1e-6 && Math.abs(tip.y + 1) < 1e-6);
    seekPose(root, 1);
    // The bone goes toward +X: the tip is left toward -X, and lifted.
    const trailing = centreOf(strip, ROWS);
    assert.ok(trailing.x < -0.4, `${trailing.x}`);
    assert.ok(trailing.y > -0.95, `${trailing.y}`);
    // Each row further behind than the one above.
    for (let row = 1; row <= ROWS; row++)
      assert.ok(centreOf(strip, row).x < centreOf(strip, row - 1).x);
    // With no `lag` it is carried as any shape of the bone is.
    const stiff = build(towed("lag 0\ndroop 0\namplitude 0"));
    seekPose(stiff, 1);
    assert.ok(Math.abs(centreOf(stripOf(stiff), ROWS).x) < 1e-6);
  });

  it("is of its time alone, in any order of seeks", () => {
    const script = towed("lag 0.4");
    const root = build(script);
    const strip = stripOf(root);
    const start = placesOf(strip);
    seekPose(root, 1.3);
    const later = placesOf(strip);
    assert.notDeepEqual(later, start);
    seekPose(root, 0.2);
    seekPose(root, 2);
    seekPose(root, 1.3);
    assert.deepEqual(placesOf(strip), later);
    seekPose(root, 0);
    assert.deepEqual(placesOf(strip), start);
    // And of nothing a build before it left.
    const again = build(script);
    seekPose(again, 1.3);
    assert.deepEqual(placesOf(stripOf(again)), later);
  });

  it("never stretches: pinned, and within its length of the pin", () => {
    const root = build(
      `rig humanoid {
    clip walk
    attach "neck" {
        cloth {
            position 0 0 -0.08
            segments ${ROWS}
            size 0.14 0.7
            taper 0.5
            amplitude 0.05
        }
    }
}`,
    );
    assert.deepEqual(sceneInfoOf(root).warnings, []);
    const strip = stripOf(root);
    const duration = animationOf(root)?.duration ?? 0;
    assert.ok(duration > 0);
    const seen = new Set<string>();
    for (let step = 0; step <= 24; step++) {
      poseModel(root, (duration * step) / 24);
      const places = placesOf(strip);
      assert.ok(places.every(Number.isFinite));
      seen.add(places.join());
      assert.equal(centreOf(strip, 0).length(), 0);
      for (let row = 1; row <= ROWS; row++)
        assert.ok(
          Math.abs(
            centreOf(strip, row).distanceTo(centreOf(strip, row - 1)) -
              0.7 / ROWS,
          ) < 1e-5,
        );
      for (let at = 0; at < places.length; at += 3)
        assert.ok(
          Math.hypot(
            places[at] as number,
            places[at + 1] as number,
            places[at + 2] as number,
          ) <=
            0.7 + 0.07 + 1e-5,
        );
      // What draws it knows where it is.
      const ball = strip.geometry.boundingSphere;
      assert.ok(ball && ball.radius > 0 && ball.radius < 1);
    }
    assert.ok(seen.size > 3, "its geometry changes through the walk");
  });

  it("flutters round a loop where nothing else moves", () => {
    const root = build(`skeleton {
    bone "post" { cube }
    attach "post" {
        cloth {
            segments ${ROWS}
            duration 3
        }
    }
}`);
    assert.equal(animationOf(root)?.duration, 3);
    const strip = stripOf(root);
    const start = placesOf(strip);
    seekPose(root, 1.1);
    assert.notDeepEqual(placesOf(strip), start);
    seekPose(root, 3);
    placesOf(strip).forEach((each, at) =>
      assert.ok(Math.abs(each - (start[at] as number)) < 1e-5),
    );
    // Without a flutter it gives the model no motion of its own.
    const calm = build(`skeleton {
    bone "post" { cube }
    attach "post" {
        cloth { amplitude 0 }
    }
}`);
    assert.equal(animationOf(calm)?.duration ?? 0, 0);
  });

  it("says what is wrong, and is bounded in number and size", () => {
    const inAttach = (cloth: string) =>
      build(`skeleton {\nbone "a" { cube }\nattach "a" {\n${cloth}\n}\n}`);
    for (const [line, why] of [
      ["segments 1", /segments/],
      ["segments 49", /segments/],
      ["segments 2.5", /whole number/],
      ["lag 3", /lag/],
      ["droop 2", /droop/],
      ["size 0 1", /out of range/],
      ["direction 0 0 0", /direction/],
      ["rain 1", /unknown or duplicate field rain/],
    ] as const)
      assert.throws(() => inAttach(`cloth { ${line} }`), why, line);
    const many = (count: number) =>
      inAttach(Array.from({ length: count }, () => "cloth { }").join("\n"));
    assert.ok(many(MAX_TRAIL_CLOTHS));
    assert.throws(() => many(MAX_TRAIL_CLOTHS + 1), /use up to 16/);
  });
});

describe("examples/cloth/scarf", () => {
  it("builds with no warning, and its three strips move", () => {
    const root = build(
      readFileSync(
        join(import.meta.dirname, "../examples/cloth/scarf.shape"),
        "utf8",
      ),
    );
    assert.deepEqual(sceneInfoOf(root).warnings, []);
    const duration = animationOf(root)?.duration ?? 0;
    assert.ok(duration > 0);
    const meshes: THREE.Mesh[] = [];
    root.traverse((each) => {
      if (each instanceof THREE.Mesh) meshes.push(each);
    });
    const before = meshes.map(placesOf);
    seekPose(root, duration / 3);
    const moved = meshes.filter(
      (mesh, at) => placesOf(mesh).join() !== (before[at] as number[]).join(),
    );
    assert.equal(moved.length, 3);
  });
});

describe("a `cloth` at the root", () => {
  it("is the sheet it was, and goes nowhere else", () => {
    const root = build("cloth { duration 3 }");
    const sheet = root.children[0] as THREE.Mesh;
    assert.equal(sheet.geometry.getAttribute("position").count, 65 * 49);
    const before = placesOf(sheet);
    seekPose(root, 1);
    assert.notDeepEqual(placesOf(sheet), before);
    seekPose(root, 0);
    assert.deepEqual(placesOf(sheet), before);
    // The strip's lines are not the sheet's, nor the sheet a group's.
    assert.throws(() => build("cloth { lag 0.2 }"), /unknown or duplicate/);
    assert.throws(() => build("group {\ncloth { }\n}"), /at the root/);
  });
});
