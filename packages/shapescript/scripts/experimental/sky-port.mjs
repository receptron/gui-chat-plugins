// Experiment: the sky of `src/shapescript/sky.ts` as a node material, for
// three's WebGPURenderer (the Dawn stage beside this file). Nothing in `src/`
// imports this and it is not built, tested or published.
//
//   const updateSky = portSky(scene, camera);   // once, after the model is in
//   …
//   updateSky();                                // each frame, before the draw
//
// The engine's sky is a GLSL `ShaderMaterial` on a clip-space plane, which
// the WebGPU renderer cannot draw. `portSky` finds that mesh and gives it a
// `NodeMaterial` of the same arithmetic written in TSL. The numbers are not
// copied: each uniform here holds the very Vector/Texture the engine's
// uniform holds, so whatever the engine's seeks write (cloud drift, …) is
// what is drawn.
//
// Drawn: the daytime and sunset sky, a `horizon`/`mid`/`zenith` gradient, the
// sun's glow and disc, `rainbow`, and `clouds` (all three forms, up to three
// layers), and the dark of a sky whose sun is below the horizon.
// Night skies include stars, the Milky Way and aurora curtains.
import { addNight } from "./night-port.mjs";
import {
  Break,
  Fn,
  If,
  Loop,
  abs,
  acos,
  asin,
  ceil,
  clamp,
  degrees,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  normalize,
  positionGeometry,
  pow,
  screenCoordinate,
  select,
  smoothstep,
  step,
  texture3D,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  Matrix3,
  NodeMaterial,
  Vector3,
  Vector4,
  PMREMGenerator,
  PerspectiveCamera,
} from "three/webgpu";

/** What this port does not do, whatever the scene. */
export const LIMITS = [
  "tone mapping and sRGB are left to the renderer's output pass, not done in the material",
];

/** The engine's sky mesh: by the uniforms only its material has. */
const isSky = (object) => {
  const uniforms = object.isMesh && object.material?.uniforms;
  return (
    !!uniforms &&
    object.material.isShaderMaterial === true &&
    !!uniforms.sun &&
    !!uniforms.night &&
    !!uniforms.bow &&
    !!uniforms.volume
  );
};

/**
 * Replaces the sky's ShaderMaterial in `scene` with a node material.
 * Returns the function to call before each draw (after the camera has been
 * moved), which takes the camera's projection and pose. It carries
 * `object`, `material`, `unsupported` (what this scene asks for that is not
 * drawn) and `dispose()`. With no sky in the scene it does nothing and its
 * `object` is null.
 */
export function portSky(scene, camera) {
  let sky = null;
  scene.traverse((object) => {
    if (!sky && isSky(object)) sky = object;
  });
  if (!sky) {
    const nothing = () => {};
    return Object.assign(nothing, {
      object: null,
      material: null,
      unsupported: [],
      dispose() {},
    });
  }
  const old = sky.material;
  const from = old.uniforms;

  // The engine's own values, by reference.
  const sun = uniform(from.sun.value);
  const bow = uniform(from.bow.value);
  const volume = from.volume.value;
  const gradient = old.defines?.GRADIENT
    ? {
        horizon: uniform(from.gradHorizon.value),
        zenith: uniform(from.gradZenith.value),
        mid: uniform(from.gradMid.value),
      }
    : null;
  const layers = (from.layers?.value ?? []).map((layer) => ({
    // A layer's form does not change: the branch is taken here.
    form: layer.settings.x,
    center: uniform(layer.center),
    span: uniform(layer.span),
    wind: uniform(layer.wind),
    offset: uniform(layer.offset),
    settings: uniform(layer.settings),
  }));

  // The camera's: written by the callback.
  const cameraTurn = uniform(new Matrix3());
  const cameraAt = uniform(new Vector3());
  /** projection[2].xy and 1 / (projection[0].x, projection[1].y). */
  const slope = uniform(new Vector4(0, 0, 1, 1));

  // `(slope, -1) * mat3(viewMatrix)` of the GLSL: linear in the corner, so
  // the interpolated ray is the pixel's.
  const ray = varying(
    cameraTurn.mul(
      vec3(positionGeometry.xy.add(slope.xy).mul(slope.zw), float(-1)),
    ),
  );

  const noise = Fn(([p]) => {
    const f = fract(p);
    const at = floor(p)
      .add(f.mul(f).mul(f.mul(-2).add(3)))
      .add(0.5)
      .div(64);
    return texture3D(volume, at).level(0).r;
  });

  const skyGradient = (y) => {
    const { horizon, zenith, mid } = gradient;
    const h = asin(clamp(y, 0, 1)).mul(0.63661977);
    return select(
      h.lessThan(mid.w),
      mix(horizon, mid.xyz, h.div(mid.w)),
      mix(mid.xyz, zenith, h.sub(mid.w).div(mid.w.oneMinus())),
    );
  };

  /** Density of one layer at a world point. */
  const cloudOf = (layer) =>
    Fn(([p]) => {
      const { center, span, wind, offset, settings, form } = layer;
      const b = p.sub(center).div(span).toVar();
      const edge = max(abs(b.x), abs(b.z));
      const q = p.add(offset).div(span.y).toVar();
      const t = settings.w;
      const cover = settings.y;
      let d;
      if (form < 0.5) {
        // Wide, flat bases with billowing towers eroded by smaller eddies.
        q.mulAssign(vec3(1.85, 2.1, 1.85));
        q.addAssign(
          vec3(noise(q.mul(2)), noise(q.mul(2.3)), noise(q.mul(2.7)))
            .sub(0.5)
            .mul(0.18),
        );
        const base = noise(q.mul(vec3(0.72, 0.18, 0.72)));
        const billow = noise(q)
          .mul(0.49)
          .add(noise(q.mul(2.21).add(t)).mul(0.28))
          .add(noise(q.mul(4.73).sub(t)).mul(0.15))
          .add(noise(q.mul(10.3)).mul(0.08));
        const profile = smoothstep(-0.24, 0.5, b.y)
          .mul(0.21)
          .add(smoothstep(-0.5, -0.36, b.y).oneMinus().mul(0.15));
        d = smoothstep(
          0.515,
          0.605,
          base
            .mul(0.43)
            .add(billow.mul(0.57))
            .add(cover.mul(0.65).sub(0.31))
            .add(noise(q.mul(18)).sub(0.5).mul(0.06))
            .sub(profile),
        );
      } else if (form < 1.5) {
        const dir = select(
          length(wind.xz).greaterThan(0.00001),
          normalize(wind.xz),
          vec2(1, 0),
        ).toVar();
        const u = vec2(
          dot(q.xz, dir),
          dot(q.xz, vec2(dir.y.negate(), dir.x)),
        ).toVar();
        const curl = noise(vec3(u.mul(0.36), t))
          .mul(0.8)
          .add(noise(vec3(u.mul(1.2), t)).mul(0.16))
          .add(noise(q.mul(5)).mul(0.04))
          .toVar();
        const streak = vec3(
          u.x.mul(0.36),
          q.y.mul(1.8),
          u.y.add(curl.mul(1.45)).add(b.y.mul(0.4)).mul(8),
        ).toVar();
        d = smoothstep(
          0.44,
          0.86,
          noise(streak)
            .mul(0.5)
            .add(noise(streak.mul(2.7).add(t)).mul(0.23))
            .add(curl.mul(0.27))
            .add(cover.mul(0.46))
            .sub(0.25),
        ).mul(0.26);
      } else {
        // Rounded cells in staggered rows, with variable spacing and gaps.
        const u = q.xz.mul(vec2(1.4, 1.9)).toVar();
        u.addAssign(
          vec2(noise(q.mul(0.54)), noise(q.mul(0.45).add(7))).mul(1.4),
        );
        u.x.addAssign(u.y.mul(0.45).add(noise(q.mul(0.31).add(2)).mul(1.45)));
        const id = floor(u).toVar();
        const jitter = vec2(noise(vec3(id, 1)), noise(vec3(id, 2)))
          .sub(0.5)
          .toVar();
        const puff = length(
          vec3(fract(u).sub(0.5).sub(jitter.mul(0.33)), b.y.mul(1.9)),
        );
        d = smoothstep(
          0.03,
          0.33,
          float(0.48)
            .sub(puff)
            .add(noise(q.mul(6).add(t)).sub(0.5).mul(0.33))
            .add(jitter.x.mul(0.29))
            .add(cover.sub(0.5).mul(0.43)),
        ).mul(
          smoothstep(
            0.29,
            0.63,
            noise(q.mul(0.38)).add(cover.mul(0.5)).sub(0.25),
          ),
        );
      }
      const inside = abs(b.y)
        .lessThan(0.5)
        .and(edge.lessThan(0.5))
        .and(cover.greaterThan(0));
      return select(
        inside,
        d
          .mul(smoothstep(0.36, 0.5, edge).oneMinus())
          .mul(smoothstep(0.36, 0.5, abs(b.y)).oneMinus()),
        float(0),
      );
    });

  /** One layer along the ray between `hit.x` and `hit.y`: premultiplied. */
  const marchOf = (layer) => {
    const cloud = cloudOf(layer);
    const { center, span, settings } = layer;
    return Fn(([rd, hit, tint]) => {
      const depth = hit.y.sub(hit.x);
      const steps = clamp(ceil(depth.mul(20).div(span.y)), 20, 56).toVar();
      const ds = depth.div(steps).toVar();
      const stepSize = ds.div(span.y);
      const acc = vec4(0).toVar();
      // Stable screen-space jitter breaks up visible slices on long grazing rays.
      const jitter = texture3D(volume, vec3(screenCoordinate.xy, 0.5).div(64))
        .level(0)
        .r.toVar();
      const silver = pow(max(dot(rd, sun), 0), 12).toVar();
      Loop(56, ({ i }) => {
        If(float(i).greaterThanEqual(steps), () => {
          Break();
        });
        const p = cameraAt
          .add(rd.mul(hit.x.add(float(i).add(jitter).mul(ds))))
          .toVar();
        const rho = cloud(p).toVar();
        If(rho.greaterThanEqual(0.002), () => {
          const lightStep = sun.mul(span.y);
          const shade = exp(
            settings.z.negate().mul(
              cloud(p.add(lightStep.mul(0.08)))
                .mul(1.5)
                .add(cloud(p.add(lightStep.mul(0.24))).mul(2)),
            ),
          );
          const lighting = vec3(0.12, 0.19, 0.32)
            .mul(
              sun.y
                .mul(0.6)
                .add(0.65)
                .add(p.y.sub(center.y).div(span.y).mul(0.55)),
            )
            .add(tint.mul(silver.mul(2).add(1.28)).mul(shade));
          const alpha = exp(
            rho.negate().mul(settings.z).mul(stepSize).mul(6),
          ).oneMinus();
          acc.addAssign(vec4(lighting, 1).mul(alpha.mul(acc.a.oneMinus())));
        });
        If(acc.a.greaterThan(0.995), () => {
          Break();
        });
      });
      return acc;
    });
  };
  const marches = layers.map(marchOf);

  const fragment = Fn(() => {
    const rd = normalize(ray).toVar();
    const day = smoothstep(-0.1, 0.32, sun.y);
    const warm = smoothstep(0.015, 0.38, sun.y).oneMinus();
    const tint = mix(vec3(1, 0.96, 0.89), vec3(1, 0.38, 0.11), warm).toVar();
    const mu = clamp(dot(rd, sun), -1, 1).toVar();
    const y = max(0, rd.y).toVar();
    const toSun = max(mu, 0);
    const sunLight = tint
      .mul(
        pow(toSun, 8)
          .mul(0.4)
          .add(pow(toSun, 128).mul(0.85))
          .add(smoothstep(0.99979, 0.99986, mu).mul(8)),
      )
      .mul(mix(0.08, 1, smoothstep(-0.23, 0.04, sun.y)));
    const col = vec3(0).toVar();
    const dark = vec3(0).toVar();
    if (gradient) {
      // The script's colours stand as given: only the sun's own light dims.
      dark.assign(skyGradient(rd.y));
      col.assign(dark.add(sunLight));
    } else {
      const zenith = mix(
        vec3(0.025, 0.035, 0.11),
        vec3(0.035, 0.22, 0.65),
        day,
      );
      const horizon = mix(vec3(0.85, 0.27, 0.12), vec3(0.68, 0.84, 1), day);
      // (The dimming is the same factor on both terms in the GLSL.)
      col.assign(
        mix(zenith, horizon, exp(y.mul(-5)))
          .mul(mix(0.08, 1, smoothstep(-0.23, 0.04, sun.y)))
          .add(sunLight),
      );
      dark.assign(
        vec3(0.001, 0.002, 0.009)
          .add(vec3(0.013, 0.035, 0.079).mul(exp(y.mul(-4))))
          .add(vec3(0.085, 0.031, 0.012).mul(exp(y.mul(-18)))),
      );
    }
    addNight(dark, rd, noise, from);
    const darkness = smoothstep(-0.28, -0.035, sun.y).oneMinus().toVar();
    col.assign(mix(col, dark, darkness));

    // Degrees from the antisolar point. The outer bow reverses the spectrum.
    const angle = degrees(acos(mu.negate()));
    const primary = vec3(42, 41.19, 40.3);
    const a = vec3(angle).sub(primary).div(0.72);
    const b = vec3(angle)
      .sub(vec3(51).add(vec3(42).sub(primary).mul(1.45)))
      .div(1.04);
    col.addAssign(
      exp(a.mul(a).negate())
        .add(exp(b.mul(b).negate()).mul(bow.y).mul(0.52))
        .mul(bow.x)
        .mul(smoothstep(0, 0.012, y))
        .mul(smoothstep(0, 0.05, sun.y)),
    );

    if (layers.length) {
      const inv = vec3(1)
        .div(mix(vec3(0.000001), rd, step(vec3(0.000001), abs(rd))))
        .toVar();
      // Every layer is marched, then they are laid nearest first. (The GLSL
      // stops once the nearer ones are opaque: the same picture, less work.)
      const drawn = layers.map((layer, index) => {
        const mid = layer.center.sub(cameraAt).mul(inv);
        const r = layer.span.mul(0.5).mul(abs(inv));
        const lo = mid.sub(r).toVar();
        const hi = mid.add(r).toVar();
        const hit = vec2(
          max(0, max(lo.x, max(lo.y, lo.z))),
          min(hi.x, min(hi.y, hi.z)),
        ).toVar();
        const colour = vec4(0).toVar();
        If(hit.y.greaterThan(hit.x), () => {
          colour.assign(marches[index](rd, hit, tint));
        });
        const near = select(
          hit.y.greaterThan(hit.x),
          hit.x,
          float(1e10),
        ).toVar();
        return { near, colour };
      });
      // A stable sort by `near`: as the GLSL picks, the lower index on a tie.
      for (let end = drawn.length - 1; end > 0; end -= 1)
        for (let at = 0; at < end; at += 1) {
          const one = drawn[at];
          const two = drawn[at + 1];
          const swap = two.near.lessThan(one.near);
          drawn[at] = {
            near: select(swap, two.near, one.near).toVar(),
            colour: select(swap, two.colour, one.colour).toVar(),
          };
          drawn[at + 1] = {
            near: select(swap, one.near, two.near).toVar(),
            colour: select(swap, one.colour, two.colour).toVar(),
          };
        }
      const stack = vec4(0).toVar();
      for (const { colour } of drawn)
        stack.addAssign(colour.mul(stack.a.oneMinus()));
      col.assign(
        stack.xyz
          .mul(mix(vec3(1), vec3(0.036, 0.066, 0.15), darkness))
          .add(col.mul(stack.a.oneMinus())),
      );
    }
    // PMREM's lower hemisphere sees the darker ground.
    if (old.defines?.PROBE)
      col.mulAssign(mix(0.065, 1, smoothstep(-0.14, 0.015, rd.y)));
    return vec4(col, 1);
  });

  const material = new NodeMaterial();
  material.name = "sky-port";
  material.transparent = old.transparent;
  material.depthWrite = old.depthWrite;
  material.depthTest = old.depthTest;
  material.blending = old.blending;
  material.fog = false;
  material.lights = false;
  material.vertexNode = vec4(positionGeometry.xy, 1, 1);
  material.fragmentNode = fragment();
  sky.material = material;

  const unsupported = [];
  const update = (seen = camera) => {
    seen.updateMatrixWorld();
    const p = seen.projectionMatrix.elements;
    slope.value.set(p[8], p[9], 1 / p[0], 1 / p[5]);
    cameraTurn.value.setFromMatrix4(seen.matrixWorld);
    cameraAt.value.setFromMatrixPosition(seen.matrixWorld);
  };
  update();
  return Object.assign(update, {
    object: sky,
    material,
    unsupported,
    /** The engine disposes its own material, texture and geometry. */
    dispose() {
      if (sky.material === material) sky.material = old;
      material.dispose();
    },
  });
}

// captureSky creates a second, short-lived sky mesh before the main scene.
// Translate this one too and orient its rays separately for each cube face.
export class SkyPMREM extends PMREMGenerator {
  fromScene(scene, ...args) {
    const probe = scene.children.find(
      (o) => isSky(o) && o.material.defines?.PROBE,
    );
    if (!probe) return super.fromScene(scene, ...args);
    const update = portSky(scene, new PerspectiveCamera());
    const original = probe.onBeforeRender;
    probe.onBeforeRender = (_renderer, _scene, face) => update(face);
    try {
      return super.fromScene(scene, ...args);
    } finally {
      probe.onBeforeRender = original;
      update.dispose();
    }
  }
}
