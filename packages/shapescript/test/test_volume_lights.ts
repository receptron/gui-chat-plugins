import { it } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { traceShader } from "../src/display/volumeShaders";
import { pointSamples } from "../src/display/volumeRenderer";

const volume = (type: string, extra = "") => {
  const result = sceneInfoOf(
    astToThreeJS(parseShapeScript(`volume { type ${type}\n${extra}\n}`)),
  ).volumes?.[0];
  assert.ok(result);
  return result;
};

it("opts in per medium, with no lighting uniforms by default", () => {
  const fog = volume("fog");
  assert.equal(fog.localLights, undefined);
  assert.doesNotMatch(traceShader([fog]), /localPower/);
  for (const type of ["fog", "smoke", "steam"]) {
    const v = volume(type, "localLights 1.5");
    assert.equal(v.localLights, 1.5);
    const shader = traceShader([fog, v]);
    assert.match(shader, /localGain1\*pointRadiance/);
    assert.doesNotMatch(shader, /localGain0/);
  }
  assert.throws(() => volume("cumulus", "localLights 1"), /localLights/);
  assert.throws(() => volume("fog", "localLights 9"), /locallights/i);
});
it("samples two visible point lights in world space per pose", () => {
  const scene = new T.Scene(),
    camera = new T.Camera();
  const hidden = new T.Group(),
    group = new T.Group();
  hidden.visible = false;
  hidden.add(new T.PointLight());
  const masked = new T.PointLight();
  masked.layers.set(1);
  group.position.x = 3;
  const lamp = new T.PointLight(0xff0000, 5, 7, 2);
  lamp.position.set(1, 2, 3);
  group.add(lamp);
  scene.add(
    hidden,
    masked,
    new T.PointLight(0xffffff, 0),
    group,
    new T.PointLight(),
    new T.PointLight(),
  );
  const { uniforms, update } = pointSamples();
  update(scene, camera);
  assert.equal(uniforms.localCount.value, 2);
  assert.deepEqual(
    Array.from(uniforms.localPosition.value.slice(0, 4)),
    [4, 2, 3, 7],
  );
  assert.deepEqual(
    Array.from(uniforms.localPower.value.slice(0, 4)),
    [5, 0, 0, 2],
  );
  group.position.x = 5;
  update(scene, camera);
  assert.equal(uniforms.localPosition.value[0], 6);
  scene.clear();
  update(scene, camera);
  assert.equal(uniforms.localCount.value, 0);
});

it("advects only opt-in built-in plumes with upward flow", () => {
  for (const kind of ["smoke", "steam"]) {
    const still = volume(kind, "advection 0");
    assert.deepEqual(still, volume(kind, ""));
    assert.doesNotMatch(traceShader([still]), /uniform float advection/);
    const moving = volume(kind, "advection .7\n lift 1\n wind .1 -.2 0");
    assert.equal(moving.advection, 0.7);
    assert.match(traceShader([still, moving]), /uniform float advection1/);
    assert.throws(
      () => volume(kind, "advection 1\n lift .25\n wind 0 -.25 0"),
      /positive lift/,
    );
    assert.throws(
      () =>
        volume(
          kind,
          'advection 1\n glsl "float densityAt(vec3 p, vec4 params, float time) { return 1.0; }"',
        ),
      /without glsl/,
    );
  }
  for (const kind of ["fog", "cumulus"])
    assert.throws(() => volume(kind, "advection 1"), /advection/);
  for (const strength of [-0.1, 1.1])
    assert.throws(() => volume("steam", "advection " + strength), /advection/);
});
