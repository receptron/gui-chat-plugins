import { it } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import {
  parseShapeScript,
  partDirectives,
  linkParts,
} from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { createModelDisplay, setLodViewport } from "../src/display/instancing";
import { disposeObject3D } from "../src/shapescript/dispose";
const build = (s: string) =>
  astToThreeJS(parseShapeScript(s, { authoring: true }));
const unit = `impostor {
 pixels 100
 resolution 32
 views 3
 cube { color .8 .1 .2 }
}`;
it("pins an impostor recipe and selects the projected level without baking on check", () => {
  const block = partDirectives("export define Rock {\n" + unit + "\n}")
    .exports[0]?.block;
  assert.ok(block);
  const root = build(
    linkParts(
      'import "demo/rock@1.0" as Stone\nStone {}',
      new Map([["demo/rock@1.0", block]]),
    ),
  );
  const lod = root.getObjectByProperty("isLOD", true);
  assert.ok(lod instanceof T.LOD);
  const far = lod.children[1] as T.Mesh;
  const mat = far.material as T.Material & { impostorColor: T.DataTexture };
  const map = mat.impostorColor;
  assert.equal(map.image.width, 1);
  const eye = new T.PerspectiveCamera(90, 1);
  setLodViewport(eye, 1000);
  root.updateMatrixWorld();
  for (const distance of [4, 80, 4]) {
    eye.position.z = distance;
    eye.updateMatrixWorld();
    lod.update(eye);
    assert.equal(far.visible, distance === 80);
  }
  const shader = {
    uniforms: {},
    vertexShader: "",
    fragmentShader: "",
  } as T.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, {} as T.WebGLRenderer);
  assert.equal(map.image.width, 96);
  const bytes = map.image.data;
  assert.ok(bytes?.some(Boolean));
  far.customDepthMaterial?.onBeforeCompile(shader, {} as T.WebGLRenderer);
  assert.equal(map.image.data, bytes);
  let disposed = 0;
  map.addEventListener("dispose", () => disposed++);
  disposeObject3D(root);
  assert.equal(disposed, 1);
});
it("shares one impostor and shadow shader across scatter placements", () => {
  const root = build(`scatter {
 count 24
 surface { cube { size 4 .01 4 } }
 ${unit}
 }`);
  const display = createModelDisplay(root);
  const group = display.object;
  assert.ok(group instanceof T.LOD);
  const eye = new T.PerspectiveCamera(90, 1);
  eye.position.z = 200;
  eye.updateMatrixWorld();
  group.update(eye);
  const far = group.children.filter(
    (m) =>
      m instanceof T.InstancedMesh && m.visible && m.material.userData.impostor,
  );
  assert.equal(far.length, 1);
  const batch = far[0] as T.InstancedMesh;
  assert.equal(batch.count, 24);
  assert.ok(batch.customDepthMaterial);
  assert.ok(batch.customDistanceMaterial);
  display.dispose();
  disposeObject3D(root);
});
it("rejects invalid options, dynamic and incompatible sources", () => {
  for (const s of [
    "views 1",
    "views 3.2",
    "resolution 0",
    "resolution 256\nviews 9",
    "pixels -1",
    "views 3\nviews 5",
    "pixels 100\nopacity .3",
    "glow 1 1 1",
  ])
    assert.throws(() => build("impostor {\n" + s + "\ncube\n}"), /impostor/);
  assert.throws(() => build("impostor { " + unit + " }"), /impostor/);
  assert.throws(() => build("impostor { tree { wind .3 } }"), /static/);
  assert.throws(() => build("impostor {}"), /impostor/);
});

it("supports a shared static tree inside material scatter", () => {
  const scene = `camera {
 position 0 8 20
 target 0 2 0
 fov .23
}
export define Woodland material {
 scatter {
 density .08
 slope .1
 seed 22
 impostor {
 pixels 1000000
 views 5
 tree {
 type pine
 height 3
 seed 2
 }
 }
 }
}
cube {
 size 14 .05 12
 color .26 .43 .15
 material Woodland
}
`;
  const root = build(scene);
  assert.ok(root.getObjectByProperty("isLOD", true));
  disposeObject3D(root);
});

it("keeps the source geometry without WebGL impostor shaders for WebGPU", () => {
  const convert = (script: string) =>
    astToThreeJS(parseShapeScript(script), { impostors: false });
  const root = convert(unit);
  assert.equal(root.getObjectByProperty("isLOD", true), undefined);
  assert.ok(root.getObjectByProperty("isMesh", true));
  disposeObject3D(root);
  assert.throws(
    () => convert(unit.replace("pixels 100", "pixels -1")),
    /pixels/,
  );
});
