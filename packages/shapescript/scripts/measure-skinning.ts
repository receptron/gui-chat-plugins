// What a `skinned` mesh keeps of itself as it bends, and what it costs.
//
//   yarn tsx scripts/measure-skinning.ts
//
// A round arm of one mesh (0.2 in radius, 2 long, a joint in its middle) is
// bent and twisted, with the half joint a script's skins have and, to compare,
// with the two bones alone. For each: its volume and its thinnest section as
// shares of what they are at rest, and how far its normals are from its faces'.
// Then what the "Skinning" sample takes to build, to seek and to write.

import { performance } from "node:perf_hooks";
import * as THREE from "three";
import { samples } from "../src/core/samples";
import { sceneToGlb } from "../src/export/glb";
import { sceneToStl } from "../src/export/stl";
import { sceneToUsdz } from "../src/export/usdz";
import { at } from "../src/shapescript/at";
import { disposeObject3D } from "../src/shapescript/dispose";
import { parseShapeScript } from "../src/shapescript/parser";
import { poseModel, samplePoseClip } from "../src/shapescript/pose";
import {
  fitBlends,
  posedGeometry,
  refineSkin,
  skinsOf,
  type SkinJoint,
} from "../src/shapescript/skin";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";

const RADIUS = 0.2;
const free = (): void => undefined;
const up = (y: number): THREE.Vector3 => new THREE.Vector3(0, y, 0);

function arm(halves: boolean): THREE.SkinnedMesh {
  const cylinder = new THREE.CylinderGeometry(RADIUS, RADIUS, 2, 48, 1);
  cylinder.translate(0, 1, 0);
  const joints: SkinJoint[] = [
    { place: up(0), segments: [[up(0), up(1)]], most: 0.5 },
    { parent: 0, place: up(1), segments: [[up(1), up(2)]], most: 0.5 },
  ];
  fitBlends(joints, [cylinder], free);
  const geometry = refineSkin(cylinder, joints, [], free, free, halves);
  const bones = [0, 1, 0, 1].map((y) => {
    const bone = new THREE.Bone();
    bone.position.y = y;
    return bone;
  });
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  for (const bone of bones) bone.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
  return mesh;
}

const corner = new THREE.Vector3();
const triangle = (geometry: THREE.BufferGeometry, k: number) => {
  const { index } = geometry;
  if (!index) throw new Error("no index");
  return [0, 1, 2].map((m) => {
    const v = index.getX(k + m);
    return {
      v,
      place: corner
        .fromBufferAttribute(geometry.getAttribute("position"), v)
        .clone(),
    };
  });
};

function measure(
  mesh: THREE.SkinnedMesh,
  quaternion: THREE.Quaternion,
): { volume: number; section: number; normals: number } {
  const { bones } = mesh.skeleton;
  at(bones, 1).quaternion.copy(quaternion);
  at(bones, 3).quaternion.identity().slerp(quaternion, 0.5);
  for (const bone of bones) bone.updateMatrixWorld(true);
  const rest = mesh.geometry;
  const posed = posedGeometry(mesh);
  const volumeOf = (geometry: THREE.BufferGeometry): number => {
    let sum = 0;
    for (let k = 0; k < (geometry.index?.count ?? 0); k += 3) {
      const [a, b, c] = triangle(geometry, k).map(({ place }) => place);
      if (a && b && c) sum += a.dot(b.cross(c));
    }
    return sum / 6;
  };
  // A section is a ring of the vertices that were at one height: the area
  // its polygon has now, as a share of the circle's. (Where it is not flat,
  // the area of it seen from where that is largest.)
  const rings = new Map<number, { angle: number; place: THREE.Vector3 }[]>();
  const before = rest.getAttribute("position");
  const after = posed.getAttribute("position");
  for (let v = 0; v < before.count; v++) {
    const [x, y, z] = [before.getX(v), before.getY(v), before.getZ(v)];
    if (Math.hypot(x, z) < RADIUS * 0.999) continue;
    const height = Math.round(y * 1e5);
    const ring = rings.get(height) ?? [];
    rings.set(height, ring);
    ring.push({
      angle: Math.atan2(z, x),
      place: new THREE.Vector3().fromBufferAttribute(after, v),
    });
  }
  let section = Infinity;
  for (const ring of rings.values()) {
    if (ring.length < 48) continue;
    ring.sort((a, b) => a.angle - b.angle);
    const area = new THREE.Vector3();
    const origin = at(ring, 0).place;
    for (let k = 1; k + 1 < ring.length; k++)
      area.add(
        at(ring, k)
          .place.clone()
          .sub(origin)
          .cross(
            at(ring, k + 1)
              .place.clone()
              .sub(origin),
          ),
      );
    const circle = 48 * Math.sin((2 * Math.PI) / 48) * RADIUS ** 2;
    section = Math.min(section, area.length() / circle);
  }
  let [turned, total] = [0, 0];
  const normal = posed.getAttribute("normal");
  for (let k = 0; k < (posed.index?.count ?? 0); k += 3) {
    const corners = triangle(posed, k);
    const [a, b, c] = corners.map(({ place }) => place);
    if (!a || !b || !c) continue;
    const face = b.sub(a).cross(c.sub(a));
    const size = face.length();
    if (size < 1e-9) continue;
    const mean = new THREE.Vector3();
    for (const { v } of corners)
      mean.add(corner.fromBufferAttribute(normal, v));
    turned += mean.angleTo(face) * size;
    total += size;
  }
  return {
    volume: volumeOf(posed) / volumeOf(rest),
    section,
    normals: THREE.MathUtils.radToDeg(turned / total),
  };
}

const [kept, alone] = [arm(true), arm(false)];
const percent = (value: number): string => `${(value * 100).toFixed(1)} %`;
console.log(
  `An arm of ${kept.geometry.getAttribute("position").count} vertices; with the half joint / two bones alone:`,
);
for (const [name, axis] of [
  ["bend", new THREE.Vector3(0, 0, 1)],
  ["twist", new THREE.Vector3(0, 1, 0)],
] as const)
  for (const degrees of [45, 90, 135, 179]) {
    const turn = new THREE.Quaternion().setFromAxisAngle(
      axis,
      THREE.MathUtils.degToRad(degrees),
    );
    const [one, two] = [measure(kept, turn), measure(alone, turn)];
    console.log(
      `  ${name} ${degrees}°: volume ${percent(one.volume)} / ${percent(two.volume)}, thinnest section ${percent(one.section)} / ${percent(two.section)}, normals off by ${one.normals.toFixed(1)}° / ${two.normals.toFixed(1)}°`,
    );
  }

const sample = samples.find(({ name }) => name === "Skinning");
if (sample) {
  const nodes = parseShapeScript(String(sample.args.script));
  const median = (values: number[]): number =>
    at(
      [...values].sort((a, b) => a - b),
      values.length >> 1,
    );
  const timed = <T>(run: () => T): [T, number] => {
    const start = performance.now();
    const result = run();
    return [result, performance.now() - start];
  };
  const builds: number[] = [];
  for (let run = 0; run < 5; run++) {
    const [root, took] = timed(() => astToThreeJS(nodes));
    builds.push(took);
    disposeObject3D(root);
  }
  const root = astToThreeJS(nodes);
  const info = sceneInfoOf(root);
  const seeks = Array.from(
    { length: 400 },
    (_, k) => timed(() => poseModel(root, ((k * 37) % 400) / 50))[1],
  );
  const bakes = Array.from({ length: 9 }, () =>
    timed(() => skinsOf(root).forEach((skin) => posedGeometry(skin).dispose())),
  ).map(([, took]) => took);
  console.log(
    `The "Skinning" sample: built in ${median(builds).toFixed(0)} ms, a seek ${median(seeks).toFixed(3)} ms, its skins bent on the processor ${median(bakes).toFixed(1)} ms; ${skinsOf(
      root,
    )
      .map(
        (skin) =>
          `${skin.geometry.getAttribute("position").count} vertices over ${skin.skeleton.bones.length} joints`,
      )
      .join(", ")}`,
  );
  console.log(`  warnings: ${info.warnings.join(" | ") || "none"}`);
  const clip = samplePoseClip(root);
  poseModel(root, 0);
  for (const [name, write] of [
    ["GLB that plays", () => sceneToGlb(root, clip ? { clip } : {})],
    ["still GLB", () => sceneToGlb(root)],
    ["USDZ that plays", () => sceneToUsdz(root, clip ? { clip } : {})],
    ["STL", () => Promise.resolve(sceneToStl(root))],
  ] as const) {
    const start = performance.now();
    const file = await write();
    console.log(
      `  ${name}: ${(file.byteLength / 1e6).toFixed(2)} MB in ${(performance.now() - start).toFixed(0)} ms`,
    );
  }
  disposeObject3D(root);
}
