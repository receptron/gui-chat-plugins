import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "three";
import { parseShapeScript, astToThreeJS, Survey } from "../src/core/index";
import { seekPose } from "../src/shapescript/pose";

function compile(mesh: T.Mesh) {
  const shader = {
    uniforms: {},
    vertexShader: "#include <begin_vertex>\n#include <project_vertex>",
    fragmentShader: "#include <color_fragment>\n#include <alphamap_fragment>",
  } as T.WebGLProgramParametersWithUniforms;
  (mesh.material as T.Material).onBeforeCompile(shader, {} as T.WebGLRenderer);
  return shader.uniforms.contactMap?.value as T.DataTexture;
}
const scene = readFileSync("demos/interaction/Putting.shape", "utf8");
it("replays local putt pressure, leaving the rolling ball and cup physics intact", () => {
  const build = (s: string) => astToThreeJS(parseShapeScript(s));
  const root = build(scene),
    plain = build(scene.replace(/ simulation tracks[^}]+/, ""));
  const mesh = root.children[0] as T.Mesh;
  const map = compile(mesh);
  assert.ok(map.image.width <= 512 && map.image.height <= 512);
  assert.equal(compile(plain.children[0] as T.Mesh), undefined);
  const sample = (t: number) => {
    seekPose(root, t);
    seekPose(plain, t);
    const ball = root.getObjectByName("putt"),
      other = plain.getObjectByName("putt");
    assert.ok(ball && other);
    assert.deepEqual(ball.position, other.position);
    assert.deepEqual(ball.quaternion.toArray(), other.quaternion.toArray());
    return Buffer.from(map.image.data as Uint8Array);
  };
  const early = sample(0.7);
  assert.ok(early.some(Boolean));
  assert.notDeepEqual(early, sample(1.6));
  assert.ok(!sample(5).some(Boolean));
  assert.deepEqual(sample(0.7), early);
});
it("samples surveyed ground height and excludes bunker contacts", () => {
  const build = (code: number) => {
    const grid = {
      height: [2, 2, 0.5, 0, 0.5, 0.5, -0.5, 0],
      surface: [2, 2, 0.5, 0, 0.5, 0.5, -0.5, 0],
      size: [2, 2],
      datum: 10,
    };
    const data = new Survey(
      new Float32Array(4).fill(12),
      new Uint8Array(4).fill(code),
      grid,
    );
    const root = astToThreeJS(
      parseShapeScript(`terrain {
 heightMap "height.f32"
 surfaceMap "surface.u8"
 simulation tracks
 interact "shoe"
 duration 1
}
animate {
 name "shoe"
 key 0 position 0 2 0
 key 1 position .5 2 0
 cube { size .05 }
}`),
      { models: new Map([["terrain.zip", data]]) },
    );
    seekPose(root, 0.5);
    return compile(root.children[0]?.children[0] as T.Mesh).image.data?.some(
      Boolean,
    );
  };
  assert.equal(build(1), true);
  assert.equal(build(6), false);
});
it("validates powder and course options", () => {
  const build = (s: string) => astToThreeJS(parseShapeScript(s));
  assert.throws(
    () => build(scene.replace("simulation tracks", "simulation waves")),
    /incompatible|tracks/,
  );
  assert.throws(
    () => build("surface {\n simulation waves\n powder .4\n}"),
    /powder/,
  );
  assert.throws(
    () => build("surface {\n simulation tracks\n powder 2\n}"),
    /powder/,
  );
  assert.ok(
    build(
      readFileSync("demos/interaction/Dunes.shape", "utf8"),
    ).getObjectByName("powder"),
  );
});
it("takes contact height from an offset sloping grass mesh", () => {
  const sample = (y: number) => {
    const root = astToThreeJS(
      parseShapeScript(`grass {
 type rough
 count 10
 simulation tracks
 interact "shoe"
 surface {
 parametric {
 segments 4 4
 point (40+4*u) (u+2*v) (4*v)
 }
 }
}
animate {
 name "shoe"
 key 0 position 42 ${y} 2
 key 1 position 42 ${y} 2
 cube { size .05 }
}`),
    );
    return compile(root.children[0] as T.Mesh).image.data?.some(Boolean);
  };
  assert.equal(sample(1.5), true);
  assert.equal(sample(0), false);
});
