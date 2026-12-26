import { it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { textureProjectionOf } from "../src/shapescript/textures";
import {
  geometryLiteral,
  encodeGeometry,
} from "../src/shapescript/binaryGeometry";

const vertices = [
  [-2, -1, 0, 0, 0],
  [2, -1, 0, 1, 0],
  [2, 1, 0, 1, 1],
  [-2, 1, 0, 0, 1],
];
const faces = [
  [0, 1, 2],
  [0, 2, 3],
];
const rows = (data: number[][]) => data.map((row) => row.join(" ")).join("\n");
const data = `vertices {
${rows(vertices)}
}
faces {
${rows(faces)}
}`;
const scene = (body: string) => `mesh {
texture "test-pattern"
position 0 0 2
${body}
}`;
for (const [name, body] of Object.entries({
  inline: data,
  binary: 'geometry "' + geometryLiteral(encodeGeometry(vertices, faces)) + '"',
})) {
  it("builds one indexed UV mesh from " + name + " data", () => {
    const group = astToThreeJS(parseShapeScript(scene(body)));
    const meshes: THREE.Mesh[] = [];
    group.traverse((o) => {
      if (o instanceof THREE.Mesh) meshes.push(o);
    });
    assert.equal(meshes.length, 1);
    const [mesh] = meshes;
    assert.ok(mesh);
    assert.equal(mesh.position.z, 2);
    const geometry = mesh.geometry;
    assert.deepEqual(Array.from(geometry.index?.array ?? []), faces.flat());
    assert.deepEqual(
      Array.from(geometry.getAttribute("position").array),
      vertices.flatMap((v) => v.slice(0, 3)),
    );
    assert.deepEqual(
      Array.from(geometry.getAttribute("uv").array),
      vertices.flatMap((v) => v.slice(3)),
    );
    assert.deepEqual(
      Array.from(geometry.getAttribute("normal").array),
      vertices.flatMap(() => [0, 0, 1]),
    );
    assert.equal(textureProjectionOf(mesh.material as THREE.Material), "uv");
  });
}
it("refuses incomplete rows, mixed declarations, nonfinite data, invalid UVs or indices", () => {
  for (const body of [
    data.replace("0 1 2", "0 1"),
    data.replace("0 1 2", "0 1 2 3"),
    data.replace("0 1 2", "0 1 4"),
    data.replace("0 1 2", "0 1 0"),
    data.replace("0 1 2", "0 1 1.5"),
    data.replace("0 1 2", "0 -1 2"),
    data.replace("-2", "1e50"),
    data.replace("0 0 0", "0 0 1.1"),
    data + '\ngeometry "m3d1:"',
    data + "\npolygon {}",
    data + "\n" + data,
    "vertices {}",
    "faces {}",
  ]) {
    assert.throws(() => parseShapeScript(scene(body)), /Parse error/, body);
  }
});
it("charges repeated indices before geometry allocation", () => {
  assert.throws(
    () => astToThreeJS(parseShapeScript(scene(data)), { maxVertices: 5 }),
    /exceeds 5 vertices/,
  );
});

it("leaves a polygon loop over a variable called faces alone", () => {
  const group = astToThreeJS(
    parseShapeScript(`define faces (1 2)
mesh {
 for f in faces {
  polygon {
   point 0 0 f
   point 1 0 f
   point 0 1 f
  }
 }
}`),
  );
  assert.equal(group.children.length, 1);
});
