import assert from "node:assert/strict";
import { it } from "node:test";
import { evaluateShade } from "../src/shapescript/shadeCpu";

it("wraps repeated patterns at float32 boundaries with scalar and vector periods", () => {
  const source = `vec4 shade(vec3 p, vec3 n, vec3 base) {
    vec3 phase = mod(p, 0.1);
    return vec4(step(0.05, phase), mod(p, vec3(0.2)).x);
  }`;
  const out = evaluateShade(source, [1, 0.5, -0.125], [], [], [], 0);
  assert.deepEqual(out.color, [0, 0, 1]);
  assert.ok(Math.abs(out.height) < 1e-6);
});

it("preserves the sign of zero through unary negation in probe traces", () => {
  const trace: Record<string, readonly number[]> = {};
  evaluateShade(
    "vec3 shade(vec3 p, vec3 n, vec3 base) { return -p.zyx; }",
    [0, -0, 2],
    [],
    [],
    [],
    0,
    [],
    trace,
  );
  assert.deepEqual(trace.return, [-2, 0, -0]);
});

it("applies the renderer's RGB clamp separately from finite height and glow checks", () => {
  const trace: Record<string, readonly number[]> = {};
  const source = `Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
    vec3 raw = p / time;
    return Surface(raw, raw.x, raw, 0.5, 0.0, 1.0);
  }`;
  const out = evaluateShade(source, [1, -1, 0], [], [], [], 0, [], trace);
  assert.deepEqual(trace.shade_l0, [Infinity, -Infinity, NaN]);
  assert.deepEqual(out.color, [1, 0, 0]);
  assert.equal(out.height, 0);
  assert.deepEqual(out.emission, [0, 0, 0]);
});

it("snapshots Surface inputs and computed channels before the cached program runs again", () => {
  const source = `Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, float layer) {
    vec4 controls = params;
    vec3 ray = reflect(normalize(p), n);
    vec3 tint = mix(base, ray, layer);
    return Surface(tint, time, controls.bgr, controls.a, layer, smoothstep(0., 1., layer));
  }`;
  const trace: Record<string, readonly number[]> = {};
  const run = (layer: number) =>
    evaluateShade(
      source,
      [0, -2, 0],
      [0, 1, 0],
      [1, 0, 0],
      [2, 3, 4, layer],
      5,
      [],
      trace,
      layer,
    );
  run(0.5);
  const first = { ...trace };
  run(1);
  assert.deepEqual(first.shade_l0, [2, 3, 4, 0.5]);
  assert.deepEqual(first.shade_l2, [0.5, 0.5, 0]);
  assert.deepEqual(first.return, [0.5, 0.5, 0, 5, 4, 3, 2, 0.5, 0.5, 0.5]);
  assert.deepEqual(trace.return, [0, 1, 0, 5, 4, 3, 2, 1, 1, 1]);
});

it("uses a head-on view for baking, with independent grazing probes", () => {
  const shader =
    "vec3 shade(vec3 p,vec3 n,vec3 base,vec4 params,float time,vec3 viewDir){return base*abs(dot(n,viewDir));}";
  const args = [shader, [], [0, 1, 0], [1, 0.5, 0], [], 0] as const;
  assert.deepEqual(
    evaluateShade(...args, [], undefined, 0, [1, 0, 0]).color,
    [0, 0, 0],
  );
  assert.deepEqual(evaluateShade(...args).color, [1, 0.5, 0]);
});
