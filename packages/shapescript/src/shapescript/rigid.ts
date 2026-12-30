// Fixed-step rigid scenes bake into the same tracks as the continuous ball solver.
import {
  Body,
  Box,
  GSSolver,
  HingeConstraint,
  Spring,
  Material,
  Sphere,
  Vec3,
  World,
  type ContactEquation,
} from "cannon-es";
import { Matrix3, Matrix4, Quaternion, Vector3 } from "three";
import { OBB } from "three/examples/jsm/math/OBB.js";
import { at } from "./at";
import {
  MAX_PHYSICS_IMPACTS,
  PHYSICS_KEY_RATE,
  PHYSICS_RATE,
  PhysicsLimitError,
  type PhysicsScene,
  type PhysicsRun,
  type BallPath,
  type Triple,
} from "./physics";

export type Joint =
  | { kind: "hinge"; axis: Triple; pivot: Triple; motor?: number }
  | {
      kind: "spring";
      anchor: Triple;
      stiffness: number;
      damping: number;
      restLength: number;
    };

export interface RigidScene extends PhysicsScene {
  boxes: readonly (PhysicsScene["boxes"][number] & {
    joint?: Joint;
    mass: number;
    velocity: Triple;
    angularVelocity: Triple;
  })[];
}

// Allow touching faces, including rotated ones with floating point roundoff.
export function overlappingBoxes({
  boxes,
}: RigidScene): [number, number] | undefined {
  const bounds = boxes.map(
    ({ position, quaternion, size }) =>
      new OBB(
        new Vector3(...position),
        new Vector3(...size).multiplyScalar(0.5).addScalar(-1e-8),
        new Matrix3().setFromMatrix4(
          new Matrix4().makeRotationFromQuaternion(
            new Quaternion(...quaternion),
          ),
        ),
      ),
  );
  for (let i = 0; i < boxes.length; i++)
    for (let j = 0; j < i; j++) {
      if (
        (at(boxes, i).mass || at(boxes, j).mass) &&
        at(bounds, i).intersectsOBB(at(bounds, j))
      )
        return [i, j];
    }
  return undefined;
}

// Moving bodies first: the legacy 'ball' field indexes paths, while 'other'
// retains its original kind and index (including fixed boxes).
export function simulateRigid(
  scene: RigidScene,
  checkBudget: () => void,
  beforeStep?: (bodies: readonly Body[], time: number, dt: number) => void,
  ballDensity = 1,
): PhysicsRun {
  const solver = new GSSolver();
  solver.iterations = 20;
  const world = new World({
    gravity: new Vec3(...scene.gravity),
    solver,
    allowSleep: true,
  });
  const entries = [
    ...scene.balls.map((data, index) => ({
      data,
      ref: { kind: "ball" as const, index },
    })),
    ...scene.boxes.map((data, index) => ({
      data,
      ref: { kind: "box" as const, index },
    })),
  ].sort(
    (a, b) =>
      Number("mass" in a.data && !a.data.mass) -
      Number("mass" in b.data && !b.data.mass),
  );
  const paths: BallPath[] = [];
  const run: PhysicsRun = { paths, impacts: [], dropped: 0 };
  const threshold = Math.max(
    0.001,
    (world.gravity.length() * 3) / PHYSICS_RATE,
  );
  let time = 0;
  const contacts = new Map<
    number,
    { speed: number; position: [number, number, number] }
  >();
  function collide({ contact }: { contact: ContactEquation }) {
    const a = Math.min(contact.bi.index, contact.bj.index);
    const b = Math.max(contact.bi.index, contact.bj.index);
    const speed = contact.getImpactVelocityAlongNormal();
    const key = a * entries.length + b;
    if (speed > threshold && speed > (contacts.get(key)?.speed ?? 0)) {
      // Capture the two contact anchors before the solver moves either body.
      const i = contact.bi.position.vadd(contact.ri);
      const j = contact.bj.position.vadd(contact.rj);
      contacts.set(key, {
        speed,
        position: [(i.x + j.x) / 2, (i.y + j.y) / 2, (i.z + j.z) / 2],
      });
    }
  }
  for (const { data } of entries) {
    const ball = "radius" in data;
    const body = new Body({
      mass: ball
        ? (4 / 3) * Math.PI * data.radius ** 3 * ballDensity
        : data.mass,
      shape: ball
        ? new Sphere(data.radius)
        : new Box(new Vec3(...data.size).scale(0.5)),
      position: new Vec3(...data.position),
      material: new Material({
        friction: Math.sqrt(data.friction),
        restitution: Math.sqrt(data.restitution),
      }),
      linearDamping: 0,
      angularDamping: 0.01,
      sleepSpeedLimit: 0.025,
      sleepTimeLimit: 0.45,
    });
    body.quaternion.set(...data.quaternion);
    body.updateInertiaWorld(true);
    if (body.mass) {
      if ("velocity" in data) body.velocity.set(...data.velocity);
      if (!ball) body.angularVelocity.set(...data.angularVelocity);
      body.addEventListener("collide", collide);
      paths.push({ times: [], positions: [], quaternions: [] });
    }
    world.addBody(body);
  }
  // Append shapeless anchors after the bodies to preserve impact/path indices.
  const springs: Spring[] = [];
  entries.forEach(({ data }, index) => {
    if (!("joint" in data) || !data.joint) return;
    const joint = data.joint;
    const body = at(world.bodies, index);
    const fixed = new Body({
      mass: 0,
      position: body.pointToWorldFrame(
        new Vec3(...(joint.kind === "hinge" ? joint.pivot : joint.anchor)),
      ),
    });
    world.addBody(fixed);
    if (joint.kind === "hinge") {
      const axisA = new Vec3(...joint.axis);
      const hinge = new HingeConstraint(body, fixed, {
        pivotA: new Vec3(...joint.pivot),
        axisA,
        axisB: body.vectorToWorldFrame(axisA),
      });
      if (joint.motor !== undefined) {
        hinge.enableMotor();
        hinge.setMotorSpeed(joint.motor);
        body.allowSleep = false;
      }
      world.addConstraint(hinge);
    } else {
      body.allowSleep = false;
      springs.push(new Spring(fixed, body, joint));
    }
  });
  function sample() {
    paths.forEach(({ times, positions, quaternions }, i) => {
      const { position: p, quaternion: q } = at(world.bodies, i);
      if (!Number.isFinite(p.x + p.y + p.z + q.x + q.y + q.z + q.w))
        throw new PhysicsLimitError("unstable rigid body motion");
      times.push(time);
      positions.push(p.x, p.y, p.z);
      quaternions.push(q.x, q.y, q.z, q.w);
    });
  }
  sample();
  const steps = Math.ceil(scene.duration * PHYSICS_RATE - 1e-9);
  for (let step = 1; step <= steps; step++) {
    if (step % 16 === 1) checkBudget();
    const next = step === steps ? scene.duration : step / PHYSICS_RATE;
    for (const spring of springs) spring.applyForce();
    beforeStep?.(world.bodies, time, next - time);
    world.step(next - time);
    for (const [key, { speed, position }] of contacts) {
      if (run.impacts.length < MAX_PHYSICS_IMPACTS)
        run.impacts.push({
          time,
          speed,
          position,
          ball: Math.floor(key / entries.length),
          other: at(entries, key % entries.length).ref,
        });
      else run.dropped++;
    }
    time = next;
    if (step % (PHYSICS_RATE / PHYSICS_KEY_RATE) === 0 || step === steps)
      sample();
    contacts.clear();
  }
  return run;
}
