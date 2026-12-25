import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { skyOf } from "../src/shapescript/sky";
import { parseShapeScript } from "../src/shapescript/parser";
import { astToThreeJS, sceneInfoOf } from "../src/shapescript/toThreeJS";
import { seekPose } from "../src/shapescript/pose";
import { TOOL_DEFINITION } from "../src/core/definition";

const build = (s: string) => astToThreeJS(parseShapeScript(s));
const read = (fields: string) => {
  const scene = build("sky {\n" + fields + "\n}\ncube");
  const sky = skyOf(scene);
  assert.ok(sky);
  const { defines, uniforms, fragmentShader } = sky.object.material;
  sky.dispose();
  return {
    scene,
    defines,
    uniforms,
    fragmentShader,
    stop: (name: string): number[] | undefined =>
      uniforms[name]?.value.toArray(),
    night: uniforms.night?.value.toArray() as number[],
    sun: uniforms.sun?.value.y as number,
  };
};
const near = (a: number[] | undefined, b: number[]) => {
  assert.ok(a && a.length === b.length, String(a));
  a.forEach((n, i) =>
    assert.ok(Math.abs(n - (b[i] as number)) < 1e-6, a.join()),
  );
};

it("reads horizon and zenith, and a straight line between them without a mid", () => {
  const sky = read(" horizon 1 .8 .6\n zenith .2 .4 1");
  assert.deepEqual(sky.defines, { LAYERS: 0, GRADIENT: 1 });
  near(sky.stop("gradHorizon"), [1, 0.8, 0.6]);
  near(sky.stop("gradZenith"), [0.2, 0.4, 1]);
  // The halfway colour, halfway up: the two segments are one line.
  near(sky.stop("gradMid"), [0.6, 0.6, 0.8, 0.5]);
  // Still day, with the sun where a plain sky has it.
  assert.ok(sky.sun > 0);
});

it("places an optional mid colour, by default at .35 of the way up", () => {
  const fields = " horizon 1 .8 .6\n zenith .2 .4 1\n mid .9 .5 .7";
  near(read(fields).stop("gradMid"), [0.9, 0.5, 0.7, 0.35]);
  near(read(fields + "\n midHeight .2").stop("gradMid"), [0.9, 0.5, 0.7, 0.2]);
  // A defined colour and expressions are read as any field's are.
  const sky = skyOf(
    build(
      "define pink 1 .7 (.4 * 2)\nsky {\n horizon pink\n zenith 0 0 (1 / 2)\n}",
    ),
  );
  assert.ok(sky);
  const { gradHorizon, gradZenith } = sky.object.material.uniforms;
  sky.dispose();
  near(gradHorizon?.value.toArray(), [1, 0.7, 0.8]);
  near(gradZenith?.value.toArray(), [0, 0, 0.5]);
});

it("leaves a sky without a gradient as it was", () => {
  for (const fields of ["", " sun 0 -.5 -1", " stars 2", " aurora 1"]) {
    const sky = read(fields);
    assert.deepEqual(sky.defines, { LAYERS: 0 }, fields);
    for (const name of ["gradHorizon", "gradZenith", "gradMid"])
      assert.equal(sky.uniforms[name], undefined, fields);
  }
  // A sun below the horizon alone still brings out the stars and the band.
  assert.deepEqual(read(" sun 0 -.5 -1").night.slice(0, 2), [1, 1]);
  // Every line the gradient adds is behind its own define, and the lines of
  // the sky's own colours are still there.
  const { fragmentShader } = read("");
  const without = fragmentShader.replace(
    /#ifdef GRADIENT\n[\s\S]*?#endif\n/g,
    "",
  );
  assert.doesNotMatch(without, /grad|GRADIENT/);
  assert.equal(fragmentShader.match(/#ifdef GRADIENT\n/g)?.length, 3);
  assert.ok(without.includes("vec3 col=mix(zenith,horizon,exp(-5.*y));"));
  assert.ok(without.includes("col*=mix(.08,1.,smoothstep(-.23,.04,sun.y));\n"));
  assert.ok(
    without.includes(
      "vec3 sky=vec3(.001,.002,.009)+vec3(.013,.035,.079)*exp(-4.*y)",
    ),
  );
});

it("keeps stars and the aurora over a gradient, and adds none unasked", () => {
  const colours = " horizon .3 .1 .2\n zenith .02 .02 .08\n";
  // The script's colours alone: no stars, even with the sun down.
  assert.deepEqual(read(colours).night.slice(0, 2), [0, 0]);
  assert.deepEqual(read(colours + " sun 0 -.5 -1").night.slice(0, 2), [0, 0]);
  // Asked for, they are what they are without a gradient.
  const stars = read(colours + " stars 2\n seed 44");
  const plain = read(" stars 2\n seed 44");
  assert.ok(stars.sun < 0);
  assert.deepEqual(stars.night, plain.night);
  assert.deepEqual(
    stars.uniforms.starOffset?.value.toArray(),
    plain.uniforms.starOffset?.value.toArray(),
  );
  assert.deepEqual(read(colours + " milkyWay .8").night.slice(0, 2), [1, 0.8]);
  const aurora = read(colours + " aurora { curtains 4 }\n duration 6");
  const bare = read(" aurora { curtains 4 }\n duration 6");
  assert.equal(aurora.defines.GRADIENT, 1);
  assert.deepEqual(aurora.night, bare.night);
  assert.deepEqual(
    aurora.uniforms.curtain?.value.toArray(),
    bare.uniforms.curtain?.value.toArray(),
  );
  seekPose(aurora.scene, 4);
  assert.equal(aurora.uniforms.aurora?.value.y, 4);
});

it("draws a gradient behind clouds and keeps it out of the model", () => {
  const scene = build(
    "sky {\n horizon 1 .8 .9\n zenith .5 .7 1\n}\nclouds { type cirrus }\ncube",
  );
  assert.equal(scene.children.length, 1);
  const sky = skyOf(scene);
  assert.ok(sky);
  assert.deepEqual(sky.object.material.defines, { LAYERS: 1, GRADIENT: 1 });
  sky.dispose();
});

it("says what is wrong with a gradient's colours", () => {
  const zenith = "\n zenith .2 .4 1";
  for (const [fields, why] of [
    [" horizon 1 .8 .6", /needs both horizon and zenith/],
    [zenith, /needs both horizon and zenith/],
    [" mid 1 1 1", /needs both horizon and zenith/],
    [" midHeight .3", /needs both horizon and zenith/],
    [" horizon 1 .8 .6" + zenith + "\n midHeight .3", /midHeight needs a mid/],
    [" horizon 1 .8" + zenith, /sky horizon takes three finite numbers/],
    [" horizon 1" + zenith, /sky horizon takes three finite numbers/],
    [" horizon 1 .8 .6 1" + zenith, /sky horizon takes three finite numbers/],
    [' horizon "pink"' + zenith, /sky horizon takes three finite numbers/],
    [" horizon 1 -.1 .6" + zenith, /sky horizon takes three finite numbers/],
    [" horizon 1 .8 4.5" + zenith, /sky horizon takes three finite numbers/],
    [" horizon 1 .8 .6\n zenith 0 0 nope", /sky zenith takes three finite/],
    [
      " horizon 1 .8 .6" + zenith + "\n mid 1 2 9",
      /sky mid takes three finite numbers/,
    ],
    [
      " horizon 1 .8 .6" + zenith + "\n mid 1 1 1\n midHeight 0",
      /sky invalid midheight/,
    ],
    [
      " horizon 1 .8 .6" + zenith + "\n mid 1 1 1\n midHeight 1",
      /sky invalid midheight/,
    ],
    [" horizon 1 .8 .6\n horizon 1 .8 .6" + zenith, /sky duplicate horizon/],
    [" horizon 1 .8 .6" + zenith + "\n nadir 0 0 0", /sky unknown field nadir/],
  ] as const)
    assert.throws(() => read(fields), why, fields);
  // A number that is not finite never reaches the shader.
  assert.throws(
    () => read(" horizon (1 / 0) .8 .6" + zenith),
    /sky horizon takes three finite numbers/,
  );
});

it("builds the sample, which SKY-GRADIENT.md and the language guide name", () => {
  const here = join(import.meta.dirname, "..");
  const scene = build(
    readFileSync(join(here, "examples/sky/sakura-dusk.shape"), "utf8"),
  );
  assert.deepEqual(sceneInfoOf(scene).warnings, []);
  const sky = skyOf(scene);
  assert.ok(sky);
  const { defines, uniforms } = sky.object.material;
  sky.dispose();
  assert.equal(defines.GRADIENT, 1);
  near(uniforms.gradMid?.value.toArray().slice(3), [0.3]);
  const doc = readFileSync(join(here, "SKY-GRADIENT.md"), "utf8");
  assert.ok(doc.includes("examples/sky/sakura-dusk.shape"));
  // The document's own example is read as it says.
  const example = /```shapescript\n([\s\S]*?)```/.exec(doc)?.[1] ?? "";
  near(
    read(example.replace(/^sky \{|\}\s*$/g, "")).stop("gradMid"),
    [1, 0.72, 0.8, 0.3],
  );
  const said = JSON.stringify(TOOL_DEFINITION);
  for (const word of ["horizon", "zenith", "midHeight"])
    assert.ok(said.includes(word), word);
});
