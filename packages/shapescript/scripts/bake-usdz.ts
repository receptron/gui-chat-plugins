// Quick Look expects a diffuse material per face colour. Quantize triangle
// averages before using sceneToUsdz so procedural gradients have a bounded
// number of resulting meshes.
import * as T from "three";
import { USDLoader } from "three/examples/jsm/loaders/USDLoader.js";
import { sceneToUsdz } from "../src/export/usdz";
import { disposeObject3D } from "../src/shapescript/dispose";

function bucket(ids: number[], rgb: T.Vector3[]) {
  const box = new T.Box3();
  for (const id of ids) box.expandByPoint(rgb[id] as T.Vector3);
  const span = box.getSize(new T.Vector3()).toArray();
  const width = Math.max(...span);
  return { ids, axis: span.indexOf(width), score: ids.length * width * width };
}

function paint(g: T.BufferGeometry) {
  const attr = g.getAttribute("color");
  const rgb: T.Vector3[] = [];
  const v = new T.Vector3();
  for (let i = 0; i < attr.count; i += 3) {
    const c = new T.Vector3();
    for (let j = 0; j < 3; j++) c.add(v.fromBufferAttribute(attr, i + j));
    rgb.push(c.multiplyScalar(1 / 3));
  }
  const groups = [
    bucket(
      rgb.map((_, i) => i),
      rgb,
    ),
  ];
  while (groups.length < 64) {
    groups.sort((a, b) => b.score - a.score);
    const first = groups[0];
    if (!first || first.score <= 1e-10) break;
    groups.shift();
    const { ids, axis } = first;
    ids.sort(
      (a, b) =>
        (rgb[a] as T.Vector3).getComponent(axis) -
        (rgb[b] as T.Vector3).getComponent(axis),
    );
    const half = Math.floor(ids.length / 2);
    groups.push(bucket(ids.slice(0, half), rgb), bucket(ids.slice(half), rgb));
  }
  for (const { ids } of groups) {
    const mean = new T.Vector3();
    for (const i of ids) mean.add(rgb[i] as T.Vector3);
    mean.multiplyScalar(1 / ids.length);
    for (const i of ids)
      for (let j = 0; j < 3; j++)
        attr.setXYZ(3 * i + j, mean.x, mean.y, mean.z);
  }
}

function count(mesh: T.Mesh) {
  return (
    (mesh.geometry.index?.count ??
      mesh.geometry.getAttribute("position").count) / 3
  );
}

function add(hist: Map<string, number>, c: T.Color, n: number) {
  const k = c
    .toArray()
    .map((x) => Math.round(x * 1000))
    .join(",");
  hist.set(k, (hist.get(k) ?? 0) + n);
}

export async function exportPalette(root: T.Group) {
  const expected = new Map<string, number>();
  let chunks = 0,
    total = 0;
  root.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const faces = count(o);
    total += faces;
    if (!Number.isInteger(faces) || !faces || total > 200000)
      throw Error("Expected 1–200000 triangles in USDZ bake");
    if (!o.material.vertexColors) {
      add(expected, o.material.color, faces);
      chunks++;
    } else {
      if (o.geometry.index) {
        // Baked meshes always own a private geometry.
        const old = o.geometry;
        o.geometry = old.toNonIndexed();
        old.dispose();
      }
      paint(o.geometry);
      const colours = o.geometry.getAttribute("color");
      const local = new Map<string, number>();
      for (let i = 0; i < faces; i++) {
        const c = new T.Color().fromBufferAttribute(colours, i * 3);
        add(local, c, 1);
        add(expected, c, 1);
      }
      chunks += local.size;
    }
    if (chunks > 1024) throw Error("USDZ bake exceeds 1024 material groups");
  });
  const bytes = await sceneToUsdz(root);
  const model = new USDLoader().parse(bytes.buffer);
  try {
    const actual = new Map<string, number>();
    model.traverse((o) => {
      if (o instanceof T.Mesh) add(actual, o.material.color, count(o));
    });
    if (
      actual.size !== expected.size ||
      [...expected].some(([key, n]) => actual.get(key) !== n)
    )
      throw Error("USDZ reimport changed face colours or triangle counts");
  } finally {
    disposeObject3D(model);
  }
  return { bytes, chunks };
}
