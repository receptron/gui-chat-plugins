// `motion … plant`: a standing foot held still (`vrmPlant.ts`), on a pair of
// legs made here, and the option in a script.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf, type PoseTrack } from "../src/shapescript/pose";
import { disposeObject3D } from "../src/shapescript/dispose";
import { plantVrmFeet } from "../src/shapescript/vrmPlant";
import { loadVrmLibrary } from "../src/vrm/index";
import { syntheticVrm } from "./syntheticVrm";
import { syntheticVrma } from "./syntheticVrma";

type Place = [number, number, number];

/** Legs with their knees a little forward, each bone's own axes turned some
 *  way of its own. */
function skeleton(toes = true) {
  const model = new THREE.Group();
  const nodes = new Map<string, THREE.Object3D>();
  let turned = 0;
  const bone = (name: string, parent: string | null, at: Place): void => {
    const above = parent ? (nodes.get(parent) as THREE.Object3D) : model;
    model.updateMatrixWorld(true);
    const node = new THREE.Object3D();
    above.add(node);
    node.position.copy(
      above.worldToLocal(
        (parent
          ? above.getWorldPosition(new THREE.Vector3())
          : new THREE.Vector3()
        ).add(new THREE.Vector3(...at)),
      ),
    );
    turned++;
    node.quaternion.setFromEuler(
      new THREE.Euler(turned * 0.7, turned * 1.3, turned * 0.4),
    );
    nodes.set(name, node);
  };
  bone("hips", null, [0, 0.9, 0]);
  for (const [side, x] of [
    ["left", 0.1],
    ["right", -0.1],
  ] as const) {
    bone(`${side}UpperLeg`, "hips", [x, -0.02, 0]);
    bone(`${side}LowerLeg`, `${side}UpperLeg`, [0, -0.4, 0.08]);
    bone(`${side}Foot`, `${side}LowerLeg`, [0, -0.4, -0.08]);
    if (toes) bone(`${side}Toes`, `${side}Foot`, [0, -0.05, 0.12]);
  }
  model.updateMatrixWorld(true);
  return { model, nodes };
}

/** A second of the hips going where `hips` says, the legs as they rest: the
 *  feet go with them. */
function carried(
  nodes: ReadonlyMap<string, THREE.Object3D>,
  hips: (time: number) => Place,
  seconds = 1,
): PoseTrack[] {
  const node = nodes.get("hips") as THREE.Object3D;
  const times = Array.from({ length: seconds * 60 + 1 }, (_, k) => k / 60);
  return [
    {
      target: node,
      ease: "linear",
      rest: {
        position: node.position.clone(),
        quaternion: node.quaternion.clone(),
        scale: node.scale.clone(),
      },
      position: { times, values: times.flatMap(hips) },
      turn: { times, values: times.flatMap(() => node.quaternion.toArray()) },
    },
  ];
}

interface Seen {
  place: THREE.Vector3;
  turn: THREE.Quaternion;
}

/** Where a bone is at each key. */
function path(
  model: THREE.Object3D,
  nodes: ReadonlyMap<string, THREE.Object3D>,
  tracks: readonly PoseTrack[],
  name: string,
): Seen[] {
  const count = tracks[0]?.turn?.times.length ?? 0;
  const node = nodes.get(name) as THREE.Object3D;
  const kept = tracks.map(({ target }) => [target, target.clone(false)]);
  const out = Array.from({ length: count }, (_, key) => {
    for (const { target, turn, position } of tracks) {
      if (turn) target.quaternion.fromArray(turn.values as number[], key * 4);
      if (position)
        target.position.fromArray(position.values as number[], key * 3);
    }
    model.updateMatrixWorld(true);
    return {
      place: node.getWorldPosition(new THREE.Vector3()),
      turn: node.getWorldQuaternion(new THREE.Quaternion()),
    };
  });
  for (const [target, was] of kept as [THREE.Object3D, THREE.Object3D][]) {
    target.position.copy(was.position);
    target.quaternion.copy(was.quaternion);
  }
  return out;
}

/** The widest x or z of some places. */
function span(seen: readonly Seen[]): number {
  return Math.max(
    ...(["x", "z"] as const).map((axis) => {
      const all = seen.map(({ place }) => place[axis]);
      return Math.max(...all) - Math.min(...all);
    }),
  );
}

/** 10 cm over the ground in a second: a slide, far slower than a swing. */
const slide = (time: number): Place => [0.02 * time, 0.9, 0.1 * time];

describe("vrm foot planting", () => {
  for (const toes of [true, false])
    it(`holds a sliding stance, ${toes ? "by the toes" : "without toes"}`, () => {
      const { model, nodes } = skeleton(toes);
      const clip = carried(nodes, slide);
      const planted = plantVrmFeet(model, nodes, clip, 1, 1);
      for (const side of ["left", "right"]) {
        const held = `${side}${toes ? "Toes" : "Foot"}`;
        assert.ok(span(path(model, nodes, clip, held)) > 0.09);
        assert.ok(span(path(model, nodes, planted, held)) < 1e-6, held);
        const before = path(model, nodes, clip, `${side}Foot`);
        const after = path(model, nodes, planted, `${side}Foot`);
        after.forEach(({ place, turn }, key) => {
          const was = before[key] as Seen;
          assert.ok(Math.abs(place.y - was.place.y) < 1e-6, "height");
          assert.ok(turn.angleTo(was.turn) < 1e-6, "the foot's turn");
        });
        // The knee stays ahead of the line from hip to ankle.
        const hip = path(model, nodes, planted, `${side}UpperLeg`);
        const knee = path(model, nodes, planted, `${side}LowerLeg`);
        knee.forEach(({ place }, key) => {
          const from = (hip[key] as Seen).place;
          const to = (after[key] as Seen).place;
          const ahead = place.z - (from.z + to.z) / 2;
          assert.ok(ahead > 0.04, `knee ${key}: ${ahead}`);
        });
      }
      // The hips are the clip's own.
      assert.equal(planted[0], clip[0]);
    });

  it("releases a lifted foot even inside the time fade", () => {
    const { model, nodes } = skeleton();
    const clip = carried(nodes, (t) =>
      t < 0.5 ? slide(t) : [0.01, 1.05, 0.05],
    );
    const planted = plantVrmFeet(model, nodes, clip, 1, 1);
    const was = path(model, nodes, clip, "leftFoot");
    const now = path(model, nodes, planted, "leftFoot");
    for (let i = 30; i < now.length; ++i)
      assert.ok(
        (now[i] as Seen).place.distanceTo((was[i] as Seen).place) < 1e-8,
      );
  });

  it("leaves a zero-length shin alone", () => {
    const { model, nodes } = skeleton();
    (nodes.get("leftFoot") as THREE.Object3D).position.setScalar(0);
    const clip = carried(nodes, slide);
    const planted = plantVrmFeet(model, nodes, clip, 1, 1);
    const was = path(model, nodes, clip, "leftFoot");
    path(model, nodes, planted, "leftFoot").forEach(({ place }, i) => {
      assert.ok(place.distanceTo((was[i] as Seen).place) < 1e-8);
    });
  });

  it("takes a share of the correction", () => {
    const { model, nodes } = skeleton();
    const clip = carried(nodes, slide);
    const half = plantVrmFeet(model, nodes, clip, 0.5, 1);
    const left = span(path(model, nodes, half, "leftToes"));
    assert.ok(Math.abs(left - 0.05) < 1e-4, `${left}`);
    assert.deepEqual(plantVrmFeet(model, nodes, clip, 0, 1), clip);
  });

  it("leaves a swing, a jump and a long slide alone", () => {
    const { model, nodes } = skeleton();
    for (const hips of [
      (t: number): Place => [0, 0.9, 2 * t],
      (): Place => [0, 1.1, 0],
      (t: number): Place => [0, 0.9, 0.5 * t],
    ]) {
      const clip = carried(nodes, hips);
      assert.deepEqual(plantVrmFeet(model, nodes, clip, 1, 1), clip);
    }
  });

  it("comes and goes smoothly around a contact", () => {
    const { model, nodes } = skeleton();
    // Stands (sliding) for a second, then lifts and flies forward.
    const clip = carried(
      nodes,
      (t) =>
        t <= 1
          ? slide(t)
          : [0.02, 0.9 + 0.3 * (t - 1), 0.1 + 1.5 * (t - 1) ** 2],
      2,
    );
    const planted = plantVrmFeet(model, nodes, clip, 1, 1);
    const before = path(model, nodes, clip, "leftToes");
    const after = path(model, nodes, planted, "leftToes");
    let moved = 0;
    after.forEach(({ place }, key) => {
      const off = place.clone().sub((before[key] as Seen).place);
      const last = (after[key - 1] ?? after[key])?.place as THREE.Vector3;
      const lastOff = last
        .clone()
        .sub((before[key - 1] ?? before[key])?.place as THREE.Vector3);
      moved = Math.max(moved, off.distanceTo(lastOff));
      if (key > 90) assert.ok(off.length() < 1e-9, `flying at ${key}`);
    });
    assert.ok(moved < 0.015, `a step of ${moved}`);
  });

  it("is an option of `motion`, off unless asked", async () => {
    const library = await loadVrmLibrary({
      "a.vrm": syntheticVrm(),
      "walk.vrma": syntheticVrma(),
      "stand.vrma": syntheticVrma({ end: 20 }),
    });
    const tracks = (options: string, name = "stand.vrma") => {
      const model = astToThreeJS(
        parseShapeScript(`vrm "a.vrm" {\n motion "${name}" ${options}\n}`),
        { vrm: library },
      );
      const out = (animationOf(model)?.tracks ?? []).map((track) => ({
        name: track.target.name,
        turn: track.turn?.values,
      }));
      disposeObject3D(model);
      return out;
    };
    try {
      const plain = tracks("");
      assert.deepEqual(tracks("plant 0"), plain);
      const planted = tracks("speed 1 repeat 1 plant 1");
      assert.notDeepEqual(planted, plain);
      assert.deepEqual(tracks("speed 1 repeat 1 plant 1"), planted);
      for (const bad of ["plant 2", "plant -0.5"])
        assert.throws(() => tracks(bad), /`plant` from 0 to 1/);
      assert.throws(() => tracks("plant 1 plant 1"), /one `plant`/);
    } finally {
      library.dispose();
    }
  });
});
