import assert from "node:assert/strict";
import { it } from "node:test";
import * as THREE from "three";
import { refineRelief } from "../src/shapescript/reliefGeometry";

const shader =
  "vec4 shade(vec3 p,vec3 n,vec3 base){return vec4(base,0.1*(1.0-smoothstep(0.07,0.1,length(p.xy))));}";
function plaque() {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(),
    new THREE.MeshStandardMaterial(),
  );
  m.material.userData.reliefLimit = 0.1;
  return m;
}
it("refines a local ridge without cracks, inverted faces or T-junctions across LODs", () => {
  const mesh = plaque();
  refineRelief(assert.fail)(mesh, [{ glsl: shader }]);
  const g = mesh.geometry;
  assert.ok(g.index);
  assert.ok(g.drawRange.count < (3 * 2 * 256 ** 2) / 4);
  const position = g.getAttribute("position");
  const camera = new THREE.PerspectiveCamera(50, 1);
  for (const z of [1, 25, 100, 10000]) {
    camera.position.z = z;
    camera.updateMatrixWorld();
    mesh.onBeforeRender(
      { domElement: { height: 1000 } } as THREE.WebGLRenderer,
      new THREE.Scene(),
      camera,
      g,
      mesh.material,
      null as never,
    );
    const { start, count } = g.drawRange;
    const edges = new Set<string>();
    let area = 0;
    for (let i = start; i < start + count; i += 3) {
      const pts = [0, 1, 2].map((j) =>
        new THREE.Vector3().fromBufferAttribute(
          position,
          g.index?.getX(i + j) ?? -1,
        ),
      );
      const [a, b, c] = pts;
      assert.ok(a && b && c);
      const cross = b.clone().sub(a).cross(c.clone().sub(a)).z;
      assert.ok(cross > 0);
      area += cross * 0.5;
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ] as const) {
        if (
          (p.x === q.x && Math.abs(p.x) === 0.5) ||
          (p.y === q.y && Math.abs(p.y) === 0.5)
        )
          continue;
        const from = p.toArray().join(),
          to = q.toArray().join();
        if (!edges.delete(to + ":" + from)) edges.add(from + ":" + to);
      }
    }
    assert.equal(area, 1);
    assert.equal(edges.size, 0);
  }
});
it("keeps full detail when the height changes with time or receives imprints", () => {
  for (const dynamic of [false, true]) {
    const mesh = plaque();
    if (!dynamic) mesh.material.userData.imprint = true;
    const glsl = dynamic
      ? "vec4 shade(vec3 p,vec3 n,vec3 base,vec4 params,float time){return vec4(base,sin(p.x+time));}"
      : shader;
    refineRelief(assert.fail)(mesh, [{ glsl }]);
    assert.equal(mesh.geometry.drawRange.count, 3 * 2 * 256 ** 2);
  }
});
it("adapts a static displaced shader through the viewer and retains the uniform fallback for analysis", async () => {
  const { astToThreeJS } = await import("../src/shapescript/toThreeJS");
  const { parseShapeScript } = await import("../src/shapescript/parser");
  const scene = parseShapeScript(`define Seal shader {
 glsl "${shader}"
 displacement .1
}
cube { material Seal }`);
  const count = (drawTextures: boolean) => {
    let triangles = 0;
    astToThreeJS(scene, { drawTextures }).traverse((m) => {
      if (m instanceof THREE.Mesh)
        triangles +=
          Math.min(
            m.geometry.drawRange.count,
            m.geometry.index?.count ??
              m.geometry.getAttribute("position").count,
          ) / 3;
    });
    return triangles;
  };
  assert.equal(count(false), 12);
  const adapted = count(true);
  assert.ok(adapted > 12 && adapted < (12 * 128 ** 2) / 2);
});

it("keys the adaptive topology by the stock override even on a shared base geometry", () => {
  const glsl =
    "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, vec4 stock) { return Surface(base,.05*stock.x*sin(p.x*170.0),vec3(0.0),.7,.0,1.0); }";
  const refine = refineRelief(assert.fail);
  const flat = plaque(),
    ridged = plaque();
  ridged.geometry = flat.geometry;
  refine(flat, [{ glsl, stock: [0, 0, 0, 0] }]);
  refine(ridged, [{ glsl, stock: [1, 0, 0, 0] }]);
  assert.ok(flat.geometry.drawRange.count < ridged.geometry.drawRange.count);
});
