import { createModelDisplay } from "../src/display/instancing";
import { InstancedMesh } from "three";
import { it } from "node:test";
import assert from "node:assert/strict";
import {
  Mesh,
  MeshStandardMaterial,
  ShaderLib,
  type WebGLRenderer,
} from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS } from "../src/shapescript/toThreeJS";
import { animationOf, seekPose } from "../src/shapescript/pose";
import { normalizeDeform } from "../src/shapescript/glsl";

const program =
  "vec3 deform(vec3 p, vec3 root, vec3 n, vec4 params, float time, float seed) { return n * params.x * sin(p.y + root.x + time + seed); }";
const vertex = `vertex {
 glsl "${program}"
 params .2 1 2 3
 maxOffset .3
 duration 5
}`;
const forest = `export define Grove material {
 params 1 0 0 42
 scatter {
  density params.x
  seed params.w
  cone {
   position 0 1 0
   size .4 2 .4
  }
 }
}`;
const stand = (motion: string) => `cube {
 size 3 .01 3
 material Grove
 ${motion}
}`;
const build = (s: string) => astToThreeJS(parseShapeScript(s));
function compile(mesh: Mesh) {
  const material = mesh.material;
  assert.ok(material instanceof MeshStandardMaterial);
  const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<
    typeof material.onBeforeCompile
  >[0];
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  return shader;
}
it("validates the single bounded vec3 vertex function and prints it canonically", () => {
  const normalized = normalizeDeform(program);
  assert.equal(normalizeDeform(normalized), normalized);
  for (const bad of [
    program + program,
    program.replace("return n", "return base"),
    program.replace("vec3 deform", "vec4 deform"),
    program.replace("return n", "return dFdx(n)"),
    program.replace("return n", "return 1.0"),
    program.replace("float seed", "float layer"),
  ])
    assert.throws(() => normalizeDeform(bad));
});
it("deforms a named surface with its own clock, bounds and separate controls", () => {
  const scene = build(`export define Pulse material {
 ${vertex}
}
sphere { material Pulse }`);
  const mesh = scene.children[0];
  assert.ok(mesh instanceof Mesh);
  const shader = compile(mesh);
  assert.match(shader.vertexShader, /vec3 deform/);
  assert.deepEqual(shader.uniforms.groveParams?.value.toArray(), [
    Math.fround(0.2),
    1,
    2,
    3,
  ]);
  assert.ok(mesh.customDepthMaterial && mesh.customDistanceMaterial);
  assert.equal(animationOf(scene)?.duration, 5);
  for (const t of [4, 2, 0, 2]) {
    seekPose(scene, t);
    assert.equal(shader.uniforms.groveTime?.value, t);
  }
  assert.equal(
    animationOf(build("sphere { " + vertex.replace(" + time", "") + " }")),
    undefined,
  );
});
it("leaves plants and ground in place, shares wind and preserves existing scene duration", () => {
  const scene = build(
    [
      forest,
      stand("wind { period 12 }"),
      stand(""),
      stand(vertex),
      "animate {\n key 0 position 0\n key 3 position 1\n cube\n}",
    ].join("\n"),
  );
  const [wind, still, custom] = scene.children;
  assert.ok(wind && still && custom);
  assert.equal(animationOf(scene)?.duration, 3);
  assert.equal(wind.children.length, 10);
  for (const plot of [wind, custom]) {
    assert.deepEqual(
      plot.children.map((o) => o.position),
      still.children.map((o) => o.position),
    );
    assert.equal(plot.children.at(-1)?.customDepthMaterial, undefined);
    assert.ok(plot.children[0]?.customDepthMaterial);
  }
  assert.equal(
    (wind.children[0] as Mesh).material,
    (wind.children[1] as Mesh).material,
  );
  assert.equal(still.children[0]?.customDepthMaterial, undefined);
  assert.equal(
    animationOf(build(forest + "\n" + stand("wind {}")))?.duration,
    12,
  );
  assert.equal(
    animationOf(build(forest + "\n" + stand("wind { amplitude 0 }"))),
    undefined,
  );
});
it("rejects ambiguous, unbounded and invalid vertex settings", () => {
  for (const bad of [
    "wind { direction 0 0 0 }",
    "wind { period 0 }",
    "wind { amplitude -1 }",
    "wind { wavelength 0 }",
    "wind { stiffness 0 }",
    "wind {}\n" + vertex,
    vertex.replace("maxOffset .3", ""),
    vertex.replace("maxOffset .3", "maxOffset -1"),
    vertex.replace("duration 5", "duration 0"),
    vertex.replace("params .2 1 2 3", "params 1 2 3"),
  ])
    assert.throws(() => build(forest + "\n" + stand(bad)));
  assert.throws(() => build("cube { wind {} }"), /scattering material/);
});

it("batches wind with matching depth and distance passes", () => {
  const display = createModelDisplay(build(forest + "\n" + stand("wind {}")));
  try {
    assert.equal(display.stats.instances, 9);
    let batches = 0;
    display.object.traverse((o) => {
      if (o instanceof InstancedMesh) {
        batches++;
        assert.ok(o.customDepthMaterial && o.customDistanceMaterial);
      }
    });
    assert.equal(batches, 1);
  } finally {
    display.dispose();
  }
});
