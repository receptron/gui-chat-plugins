// A swarm, drawn (`swarmView.ts`). What must hold: one instanced mesh for
// each mesh of the model, with the model's own geometry and materials; an
// instance stands where the simulation has it, +x the way it goes and +y up,
// times its mesh's transform within the model; a time's matrices are the
// same sought directly, played at 30 or 60 frames a second, and after going
// back; the bounds are of the matrices; a tail swings by the phase of the
// time and the distance; a seek moves only the views under its root; and
// what cannot be drawn is refused, never left out.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  buildSwarmView,
  seekSwarmView,
  SWARM_TAIL,
  SWARM_VIEW_LIMITS,
  SwarmViewError,
  type SwarmViewSpec,
} from "../src/shapescript/swarmView";
import {
  createSwarm,
  SwarmError,
  swarmPhase,
  type Swarm,
  type SwarmBehavior,
  type SwarmSample,
} from "../src/shapescript/swarm";

/** The reference boids, as `test_swarm.ts` has it: what the view's own must
 *  be the same as. */
function boids(
  radius = 1.2,
  separation = 0.35,
  weights = { separate: 4, align: 1.2, cohere: 0.8 },
): SwarmBehavior {
  return {
    key: "test/boids@1.0",
    radius,
    accelerate(self, neighbors) {
      const count = neighbors.length;
      if (count === 0) return [0, 0, 0];
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (const n of neighbors) {
        const near = n.distance < separation && n.distance > 0;
        const push = near
          ? (weights.separate * (separation - n.distance)) /
            separation /
            n.distance
          : 0;
        const pull = weights.cohere - push;
        ax += pull * n.dx + weights.align * (n.vx - self.vx);
        ay += pull * n.dy + weights.align * (n.vy - self.vy);
        az += pull * n.dz + weights.align * (n.vz - self.vz);
      }
      return [ax / count, ay / count, az / count];
    },
  };
}

const spec = (more: Partial<SwarmViewSpec> = {}): SwarmViewSpec => ({
  name: "Shoal",
  count: 40,
  seed: 42,
  spawn: [2, 2, 2],
  duration: 4,
  perception: 1.2,
  spacing: 0.35,
  separation: 4,
  alignment: 1.2,
  cohesion: 0.8,
  ...more,
});

/** The simulation a spec's view is of, made here and not by the view. */
const swarmOf = (of: SwarmViewSpec): Swarm =>
  createSwarm({
    name: of.name,
    count: of.count,
    seed: of.seed,
    spawn: { size: of.spawn },
    behavior: boids(of.perception, of.spacing, {
      separate: of.separation,
      align: of.alignment,
      cohere: of.cohesion,
    }),
  });

const material = new THREE.MeshStandardMaterial();

/** A fish of two meshes: a body, and a fin in a tail group behind it. The
 *  body is moved, turned and scaled within the model. */
function fish(): THREE.Group {
  const model = new THREE.Group();
  model.name = "Sardine";
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 0.2, 0.1), material);
  body.name = "body";
  body.position.set(0.1, 0.02, 0);
  body.rotation.set(0, 0, 0.1);
  body.scale.set(0.5, 0.5, 0.5);
  body.castShadow = true;
  const tail = new THREE.Group();
  tail.name = "tail";
  tail.position.set(-0.3, 0, 0);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.02), material);
  fin.name = "fin";
  fin.position.set(-0.1, 0, 0);
  tail.add(fin);
  model.add(body, tail);
  return model;
}

const parts = (view: THREE.Group): THREE.InstancedMesh[] =>
  view.children as THREE.InstancedMesh[];

const matrixAt = (mesh: THREE.InstancedMesh, id: number): THREE.Matrix4 => {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(id, matrix);
  return matrix;
};

/** Every instance matrix of a view, as numbers of its own. */
const matricesOf = (view: THREE.Group): number[][] =>
  parts(view).map((mesh) => Array.from(mesh.instanceMatrix.array));

/** Where one stands and faces, worked out here: +x along its heading, its
 *  right forward × the world's up, its up right × forward. */
function bodyOf(sample: SwarmSample, id: number): THREE.Matrix4 {
  const at = (from: Float64Array, axis: number): number =>
    Math.fround(from[id * 3 + axis] as number);
  const forward = new THREE.Vector3(
    at(sample.heading, 0),
    at(sample.heading, 1),
    at(sample.heading, 2),
  ).normalize();
  const up =
    Math.abs(forward.y) > 0.995
      ? new THREE.Vector3(1, 0, 0)
      : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(forward, up).normalize();
  const top = new THREE.Vector3().crossVectors(right, forward);
  return new THREE.Matrix4()
    .makeBasis(forward, top, right)
    .setPosition(
      at(sample.position, 0),
      at(sample.position, 1),
      at(sample.position, 2),
    );
}

const near = (
  actual: THREE.Matrix4,
  expected: THREE.Matrix4,
  tolerance: number,
  what: string,
): void => {
  actual.elements.forEach((value, index) => {
    const wanted = expected.elements[index] as number;
    assert.ok(
      Math.abs(value - wanted) <= tolerance,
      `${what}: element ${index} is ${value}, not ${wanted}`,
    );
  });
};

const refuses = (pattern: RegExp, run: () => unknown): void => {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof SwarmViewError, String(error));
    assert.match(error.message, pattern);
    return true;
  });
};

describe("a swarm view", () => {
  it("is one instanced mesh for each mesh, of the model's own", () => {
    const model = fish();
    model.updateMatrixWorld();
    const before = model.children.map((child) => child.matrix.clone());
    const view = buildSwarmView(model, spec());
    assert.equal(view.name, "Shoal");
    assert.equal(view.type, "Group");
    assert.deepEqual(
      parts(view).map((mesh) => [mesh.name, mesh.count, mesh.isInstancedMesh]),
      [
        ["body", 40, true],
        ["fin", 40, true],
      ],
    );
    const [body, tail] = model.children as [THREE.Mesh, THREE.Group];
    const fin = tail.children[0] as THREE.Mesh;
    assert.equal(parts(view)[0]?.geometry, body.geometry);
    assert.equal(parts(view)[1]?.geometry, fin.geometry);
    assert.equal(parts(view)[0]?.material, material);
    assert.equal(parts(view)[0]?.castShadow, true);
    assert.equal(parts(view)[1]?.castShadow, false);
    // The model is read, not moved or taken apart (its matrices are only
    // brought up to date).
    assert.equal(model.children.length, 2);
    assert.equal(model.parent, null);
    assert.deepEqual(
      model.children.map((child) => child.matrix),
      before,
    );
  });

  it("stands each where the simulation has it, +x forward and +y up", () => {
    const model = fish();
    const view = buildSwarmView(model, spec());
    const swarm = swarmOf(spec());
    const [body] = model.children as [THREE.Mesh];
    for (const time of [0, 0.5, 1 + 1 / 120, 2.345, 4]) {
      seekSwarmView(view, time);
      const sample = swarm.sample(time);
      for (let id = 0; id < 40; id++) {
        const stands = bodyOf(sample, id);
        near(
          matrixAt(parts(view)[0] as THREE.InstancedMesh, id),
          stands.clone().multiply(body.matrix),
          2e-5,
          `time ${time}, one ${id}`,
        );
        // Its own up is never below the horizon.
        assert.ok((stands.elements[5] as number) >= 0);
      }
    }
  });

  it("includes the model's own scale, and not where its parent is", () => {
    const model = fish();
    model.scale.setScalar(0.085);
    const parent = new THREE.Group();
    parent.position.set(100, 0, 0);
    parent.add(model);
    const view = buildSwarmView(model, spec());
    const sample = swarmOf(spec()).sample(0);
    model.updateMatrix();
    const [body] = model.children as [THREE.Mesh];
    near(
      matrixAt(parts(view)[0] as THREE.InstancedMesh, 3),
      bodyOf(sample, 3).multiply(model.matrix).multiply(body.matrix),
      2e-5,
      "scaled",
    );
  });
});

describe("a swarm view's seek", () => {
  it("is of the time alone: direct, played at 30 and 60, and after going back", () => {
    const end = 173 / 60;
    const direct = buildSwarmView(fish(), spec({ tail: "tail" }));
    seekSwarmView(direct, end);
    const wanted = matricesOf(direct);

    for (const rate of [30, 60]) {
      const played = buildSwarmView(fish(), spec({ tail: "tail" }));
      for (let frame = 0; frame / rate < end; frame++)
        seekSwarmView(played, frame / rate);
      seekSwarmView(played, end);
      assert.deepEqual(matricesOf(played), wanted, `${rate} frames a second`);
    }

    const mid = (() => {
      seekSwarmView(direct, 1.2345);
      return matricesOf(direct);
    })();
    assert.notDeepEqual(mid, wanted);
    seekSwarmView(direct, 4);
    seekSwarmView(direct, 1.2345);
    assert.deepEqual(matricesOf(direct), mid);
    seekSwarmView(direct, end);
    assert.deepEqual(matricesOf(direct), wanted);
  });

  it("stands at 0 as built, and again after going back to it", () => {
    const view = buildSwarmView(fish(), spec({ tail: "tail" }));
    const start = matricesOf(view);
    seekSwarmView(view, 0);
    assert.deepEqual(matricesOf(view), start);
    seekSwarmView(view, 3);
    assert.notDeepEqual(matricesOf(view), start);
    seekSwarmView(view, 0);
    assert.deepEqual(matricesOf(view), start);
    // Before the start is the start, and so is what is not a time.
    seekSwarmView(view, 2);
    seekSwarmView(view, -5);
    assert.deepEqual(matricesOf(view), start);
    seekSwarmView(view, 2);
    seekSwarmView(view, Number.NaN);
    assert.deepEqual(matricesOf(view), start);
  });

  it("stands at its end past its duration", () => {
    const view = buildSwarmView(fish(), spec({ duration: 1.5 }));
    seekSwarmView(view, 1.5);
    const end = matricesOf(view);
    seekSwarmView(view, 0.2);
    seekSwarmView(view, 99);
    assert.deepEqual(matricesOf(view), end);
    seekSwarmView(view, Number.POSITIVE_INFINITY);
    assert.deepEqual(
      matricesOf(view),
      matricesOf(buildSwarmView(fish(), spec())),
    );
  });

  it("stays at the start with no duration", () => {
    const view = buildSwarmView(fish(), spec({ duration: 0 }));
    const start = matricesOf(view);
    seekSwarmView(view, 3);
    assert.deepEqual(matricesOf(view), start);
  });

  it("computes a step once: a seek back reads what was kept", () => {
    const view = buildSwarmView(fish(), spec({ count: 200 }));
    const timed = (time: number): number => {
      const began = process.hrtime.bigint();
      seekSwarmView(view, time);
      return Number(process.hrtime.bigint() - began);
    };
    const first = timed(4);
    seekSwarmView(view, 0);
    const again = timed(4);
    assert.ok(again * 5 < first, `first ${first} ns, again ${again} ns`);
  });
});

describe("a swarm view's bounds", () => {
  it("hold every instance at each time, and move with them", () => {
    const view = buildSwarmView(fish(), spec({ tail: "tail" }));
    const root = new THREE.Group();
    root.add(view);
    const boxes: THREE.Box3[] = [];
    for (const time of [0, 2, 4, 1]) {
      seekSwarmView(root, time);
      const whole = new THREE.Box3();
      for (const mesh of parts(view)) {
        assert.ok(mesh.boundingBox && mesh.boundingSphere);
        const sphere = mesh.boundingSphere;
        const position = mesh.geometry.getAttribute("position");
        const corner = new THREE.Vector3();
        const reached = new THREE.Box3();
        for (let id = 0; id < mesh.count; id++) {
          const matrix = matrixAt(mesh, id);
          for (let v = 0; v < position.count; v++) {
            corner.fromBufferAttribute(position, v).applyMatrix4(matrix);
            reached.expandByPoint(corner);
            assert.ok(
              sphere.center.distanceTo(corner) <= sphere.radius + 1e-5,
              `time ${time}: outside the sphere`,
            );
          }
        }
        // The box is of the matrices as they stand: exactly what they reach.
        for (const key of ["min", "max"] as const) {
          assert.ok(
            mesh.boundingBox[key].distanceTo(reached[key]) < 1e-5,
            `time ${time}: ${mesh.name} ${key}`,
          );
        }
        whole.union(reached);
      }
      const measured = new THREE.Box3().setFromObject(root);
      assert.ok(measured.min.distanceTo(whole.min) < 1e-5);
      assert.ok(measured.max.distanceTo(whole.max) < 1e-5);
      boxes.push(measured);
    }
    assert.ok(
      (boxes[0] as THREE.Box3).max.distanceTo((boxes[2] as THREE.Box3).max) >
        0.1,
    );
    // At 1 s after 4 s: the bounds of 1 s, not what was left of 4 s.
    const fresh = buildSwarmView(fish(), spec({ tail: "tail" }));
    seekSwarmView(fresh, 1);
    assert.deepEqual(boxes[3], new THREE.Box3().setFromObject(fresh));
  });
});

describe("a swarm view's tail", () => {
  /** The angle the fin of `id` is swung by: what is left of its matrix
   *  when the one's standing, the pivot and the fin's own are taken off. */
  const swungBy = (
    view: THREE.Group,
    model: THREE.Group,
    sample: SwarmSample,
    id: number,
  ): { angle: number; rest: THREE.Matrix4 } => {
    const [, tail] = model.children as [THREE.Mesh, THREE.Group];
    const fin = tail.children[0] as THREE.Mesh;
    const before = bodyOf(sample, id).multiply(tail.matrix).invert();
    const rest = before
      .multiply(matrixAt(parts(view)[1] as THREE.InstancedMesh, id))
      .multiply(fin.matrix.clone().invert());
    return {
      angle: Math.atan2(rest.elements[8] as number, rest.elements[0] as number),
      rest,
    };
  };

  it("swings about its own +y by the phase of the time and the distance", () => {
    const model = fish();
    const of = spec({ tail: "tail" });
    const view = buildSwarmView(model, of);
    const swarm = swarmOf(of);
    let widest = 0;
    for (const time of [0, 0.75, 2 + 1 / 120, 3.5]) {
      seekSwarmView(view, time);
      const sample = swarm.sample(time);
      // The speed is of the two steps the time is between.
      const step = Math.min(Math.floor(time * 60 + 1e-6), 239);
      const d0 = swarm.sample(step / 60).distance;
      const d1 = swarm.sample((step + 1) / 60).distance;
      for (let id = 0; id < 40; id++) {
        const speed = ((d1[id] as number) - (d0[id] as number)) * 60;
        const phase = swarmPhase(
          swarm.initialPhase[id] as number,
          SWARM_TAIL.idleHz,
          SWARM_TAIL.cyclesPerMeter,
          time,
          sample.distance[id] as number,
        );
        const wanted =
          (SWARM_TAIL.restAngle + SWARM_TAIL.speedAngle * Math.min(1, speed)) *
          Math.sin(phase);
        const { angle, rest } = swungBy(view, model, sample, id);
        assert.ok(
          Math.abs(angle - wanted) < 2e-4,
          `time ${time}, one ${id}: ${angle}, not ${wanted}`,
        );
        // Nothing but a turn about y is left.
        near(rest, new THREE.Matrix4().makeRotationY(angle), 2e-4, "a turn");
        widest = Math.max(widest, Math.abs(angle));
      }
    }
    assert.ok(widest > 0.3 && widest <= 0.44 + 1e-6, `widest ${widest}`);
  });

  it("leaves the rest of the model, and a model with no tail named, still", () => {
    const model = fish();
    const swung = buildSwarmView(model, spec({ tail: "tail" }));
    const plain = buildSwarmView(model, spec());
    seekSwarmView(swung, 1.7);
    seekSwarmView(plain, 1.7);
    assert.deepEqual(matricesOf(swung)[0], matricesOf(plain)[0]);
    assert.notDeepEqual(matricesOf(swung)[1], matricesOf(plain)[1]);
    const sample = swarmOf(spec()).sample(1.7);
    const [, tail] = model.children as [THREE.Mesh, THREE.Group];
    const fin = tail.children[0] as THREE.Mesh;
    near(
      matrixAt(parts(plain)[1] as THREE.InstancedMesh, 7),
      bodyOf(sample, 7).multiply(tail.matrix).multiply(fin.matrix),
      2e-5,
      "the fin, not swung",
    );
  });

  it("can be a mesh, which swings about its own origin", () => {
    const model = fish();
    const view = buildSwarmView(model, spec({ tail: "fin" }));
    seekSwarmView(view, 1);
    const still = buildSwarmView(model, spec());
    seekSwarmView(still, 1);
    const swung = matrixAt(parts(view)[1] as THREE.InstancedMesh, 0);
    const rest = matrixAt(parts(still)[1] as THREE.InstancedMesh, 0);
    // The fin's own origin stays where it was.
    for (const index of [12, 13, 14])
      assert.ok(
        Math.abs(
          (swung.elements[index] as number) - (rest.elements[index] as number),
        ) < 1e-6,
      );
    assert.notDeepEqual(swung.elements, rest.elements);
  });
});

describe("a seek's reach", () => {
  it("moves the views under its root, however deep, and no other", () => {
    const a = buildSwarmView(fish(), spec());
    const b = buildSwarmView(fish(), spec({ seed: 7 }));
    const rootA = new THREE.Group();
    const deep = new THREE.Group();
    rootA.add(new THREE.Group().add(deep));
    deep.add(a);
    const rootB = new THREE.Group();
    rootB.add(b);
    const startA = matricesOf(a);
    const startB = matricesOf(b);
    assert.notDeepEqual(startA, startB);

    seekSwarmView(rootA, 2);
    assert.notDeepEqual(matricesOf(a), startA);
    assert.deepEqual(matricesOf(b), startB);

    seekSwarmView(rootB, 1);
    const alone = buildSwarmView(fish(), spec({ seed: 7 }));
    seekSwarmView(alone, 1);
    assert.deepEqual(matricesOf(b), matricesOf(alone));

    // Two under one root are both moved, each as it would be alone.
    rootA.add(b);
    seekSwarmView(rootA, 3);
    seekSwarmView(alone, 3);
    assert.deepEqual(matricesOf(b), matricesOf(alone));
    const aAlone = buildSwarmView(fish(), spec());
    seekSwarmView(aAlone, 3);
    assert.deepEqual(matricesOf(a), matricesOf(aAlone));
  });

  it("does nothing to a root with no view, or one a view has left", () => {
    const view = buildSwarmView(fish(), spec());
    const start = matricesOf(view);
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    seekSwarmView(root, 2);
    seekSwarmView(new THREE.Scene(), 2);
    assert.deepEqual(matricesOf(view), start);
    root.add(view);
    seekSwarmView(root, 2);
    const moved = matricesOf(view);
    assert.notDeepEqual(moved, start);
    root.remove(view);
    seekSwarmView(root, 3);
    assert.deepEqual(matricesOf(view), moved);
  });

  it("does not reach from a view to the one beside it", () => {
    const a = buildSwarmView(fish(), spec());
    const b = buildSwarmView(fish(), spec());
    const root = new THREE.Group();
    root.add(a, b);
    const start = matricesOf(b);
    seekSwarmView(a, 2);
    assert.deepEqual(matricesOf(b), start);
    // The same swarm twice is the same matrices, in arrays of their own.
    seekSwarmView(b, 2);
    assert.deepEqual(matricesOf(b), matricesOf(a));
    assert.notEqual(
      parts(a)[0]?.instanceMatrix.array,
      parts(b)[0]?.instanceMatrix.array,
    );
  });
});

describe("what a swarm view refuses", () => {
  it("a count, a duration and numbers it cannot have", () => {
    const build = (more: Partial<SwarmViewSpec>) => () =>
      buildSwarmView(fish(), spec(more));
    refuses(/"Shoal": count 501 is over the most, 500/, build({ count: 501 }));
    refuses(/count must be a whole number/, build({ count: 2.5 }));
    refuses(/count must be a whole number/, build({ count: 0 }));
    refuses(
      /duration 20.5 s is over the most, 20 s/,
      build({ duration: 20.5 }),
    );
    refuses(/duration must be 0 or more/, build({ duration: -1 }));
    refuses(/duration must be 0 or more/, build({ duration: Number.NaN }));
    refuses(/seed must be a whole number/, build({ seed: 1.5 }));
    refuses(/spawn must be three sides/, build({ spawn: [1, -1, 1] }));
    refuses(
      /spawn must be three sides/,
      build({ spawn: [1, Number.POSITIVE_INFINITY, 1] }),
    );
    for (const key of [
      "perception",
      "spacing",
      "separation",
      "alignment",
      "cohesion",
    ] as const) {
      refuses(
        new RegExp(`${key} must be a finite number`),
        build({ [key]: Number.NaN }),
      );
      refuses(
        new RegExp(`${key} must be a finite number`),
        build({ [key]: Number.POSITIVE_INFINITY }),
      );
    }
    refuses(/perception must be more than 0/, build({ perception: 0 }));
    refuses(/spacing must be 0 or more/, build({ spacing: -0.1 }));
    refuses(/spacing 1.5 is over perception 1.2/, build({ spacing: 1.5 }));
    refuses(/needs a name/, build({ name: "" }));
    // The most of each is not refused.
    buildSwarmView(
      fish(),
      spec({ count: 500, duration: 20, spacing: 1.2, spawn: [4, 4, 4] }),
    );
    assert.deepEqual(
      [SWARM_VIEW_LIMITS.maxCount, SWARM_VIEW_LIMITS.maxDuration],
      [500, 20],
    );
  });

  it("what the simulation cannot place, in its own words", () => {
    assert.throws(
      () => buildSwarmView(fish(), spec({ count: 3, spawn: [0, 0, 0] })),
      (error: unknown) =>
        error instanceof SwarmError &&
        error.code === "spawn" &&
        /2 of 3 found no free place/.test(error.message),
    );
  });

  it("a model that is not static meshes", () => {
    const withChild = (child: THREE.Object3D): THREE.Group => {
      const model = fish();
      child.name ||= "odd";
      (model.children[1] as THREE.Group).add(child);
      return model;
    };
    const geometry = new THREE.BoxGeometry();
    refuses(/the model's "odd" is already instanced/, () =>
      buildSwarmView(
        withChild(new THREE.InstancedMesh(geometry, material, 3)),
        spec(),
      ),
    );
    // A swarm of swarms.
    refuses(/the model's "body" is already instanced/, () =>
      buildSwarmView(
        new THREE.Group().add(buildSwarmView(fish(), spec())),
        spec(),
      ),
    );
    refuses(/"odd" is skinned/, () =>
      buildSwarmView(
        withChild(new THREE.SkinnedMesh(geometry, material)),
        spec(),
      ),
    );
    refuses(/"odd" is a line/, () =>
      buildSwarmView(withChild(new THREE.Line(geometry)), spec()),
    );
    refuses(/"odd" is a points/, () =>
      buildSwarmView(withChild(new THREE.Points(geometry)), spec()),
    );
    refuses(/"odd" is a light/, () =>
      buildSwarmView(withChild(new THREE.PointLight()), spec()),
    );
    const morphing = new THREE.BoxGeometry();
    morphing.morphAttributes.position = [
      morphing.getAttribute("position").clone(),
    ];
    refuses(/"odd" has morph targets/, () =>
      buildSwarmView(withChild(new THREE.Mesh(morphing, material)), spec()),
    );
    const mirrored = new THREE.Mesh(geometry, material);
    mirrored.scale.set(-1, 1, 1);
    refuses(/"odd" is mirrored/, () =>
      buildSwarmView(withChild(mirrored), spec()),
    );
    refuses(/has no mesh to draw/, () =>
      buildSwarmView(new THREE.Group(), spec()),
    );
    // What is hidden is not drawn, and so is not in the way.
    const hidden = new THREE.InstancedMesh(geometry, material, 3);
    hidden.visible = false;
    assert.equal(buildSwarmView(withChild(hidden), spec()).children.length, 2);
  });

  it("more meshes and triangles than it draws", () => {
    const many = new THREE.Group();
    const box = new THREE.BoxGeometry();
    for (let n = 0; n < 17; n++) many.add(new THREE.Mesh(box, material));
    refuses(/17 meshes, over the most, 16/, () => buildSwarmView(many, spec()));

    const dense = new THREE.Group().add(
      new THREE.Mesh(new THREE.SphereGeometry(1, 128, 100), material),
    );
    refuses(/the model has \d+ triangles, over the most, 20000/, () =>
      buildSwarmView(dense, spec()),
    );

    // 4900 triangles: fine for 40, too many for 500.
    const ball = new THREE.Group().add(
      new THREE.Mesh(new THREE.SphereGeometry(1, 50, 50), material),
    );
    buildSwarmView(ball, spec());
    refuses(/500 of a model of 4900 triangles is 2450000, over the most/, () =>
      buildSwarmView(ball, spec({ count: 500 })),
    );
  });

  it("a tail that is not one object of the model", () => {
    refuses(/no object named "fluke" for a tail/, () =>
      buildSwarmView(fish(), spec({ tail: "fluke" })),
    );
    refuses(/tail must be the name/, () =>
      buildSwarmView(fish(), spec({ tail: "" })),
    );
    const twice = fish();
    const second = new THREE.Group();
    second.name = "tail";
    second.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    twice.add(second);
    refuses(/2 objects named "tail"/, () =>
      buildSwarmView(twice, spec({ tail: "tail" })),
    );
    const nested = fish();
    const inner = new THREE.Group();
    inner.name = "tail";
    (nested.children[1] as THREE.Group).add(inner);
    refuses(/the tail "tail" is inside another/, () =>
      buildSwarmView(nested, spec({ tail: "tail" })),
    );
    const empty = fish();
    const bare = new THREE.Group();
    bare.name = "stub";
    empty.add(bare);
    refuses(/the tail "stub" has no mesh to swing/, () =>
      buildSwarmView(empty, spec({ tail: "stub" })),
    );
    // The model's own name is not a tail inside it.
    refuses(/no object named "Sardine"/, () =>
      buildSwarmView(fish(), spec({ tail: "Sardine" })),
    );
  });
});

describe("the most a swarm view is", () => {
  it("500, in step with the reference shoal", () => {
    const of = spec({ count: 500, spawn: [4, 4, 4], duration: 20 });
    const view = buildSwarmView(fish(), of);
    const root = new THREE.Group().add(view);
    seekSwarmView(root, 0.5);
    const sample = swarmOf(of).sample(0.5);
    const mesh = parts(view)[1] as THREE.InstancedMesh;
    assert.equal(mesh.count, 500);
    const [, tail] = fish().children as [THREE.Mesh, THREE.Group];
    const fin = tail.children[0] as THREE.Mesh;
    tail.updateMatrix();
    fin.updateMatrix();
    for (const id of [0, 250, 499]) {
      near(
        matrixAt(mesh, id),
        bodyOf(sample, id).multiply(tail.matrix).multiply(fin.matrix),
        2e-5,
        `one ${id}`,
      );
    }
  });
});
