// Dawn counterpart of the night sky in src/shapescript/sky.ts. The same
// seeded volume and the engine's absolute-time uniforms feed both sky passes.
import {
  If,
  cos,
  cross,
  dFdx,
  dFdy,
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
  pow,
  sin,
  smoothstep,
  sqrt,
  uniform,
  vec2,
  vec3,
} from "three/tsl";

const sq = (v) => v.mul(v);

function stars(d, scale, footprint, offset, noise) {
  const p = d.mul(scale).add(offset).toVar();
  const id = floor(p).toVar();
  const h = fract(id.mul(vec3(0.1031, 0.103, 0.0973))).toVar();
  h.addAssign(dot(h, h.yxz.add(33.33)));
  h.assign(fract(h.xxy.add(h.yxx).mul(h.zyx)));
  const delta = fract(p).sub(h.mul(0.64).add(0.18));
  const r2 = dot(delta, delta);
  const lum = pow(noise(id), 14);
  const radius = lum.mul(0.044).add(0.043);
  const w2 = sq(radius).add(min(0.04, sq(footprint).mul(0.23 * scale * scale)));
  const core = exp(r2.negate().div(w2)).mul(sq(radius)).div(w2);
  const tint = mix(vec3(0.48, 0.7, 1), vec3(1, 0.72, 0.48), h.z);
  return tint.mul(
    lum
      .mul(3.4)
      .add(0.14)
      .mul(core)
      .add(lum.mul(0.23).mul(exp(r2.mul(-29)))),
  );
}

function galaxy(d, night, offset, noise, footprint) {
  const dust = (p) =>
    noise(p)
      .mul(0.44)
      .add(noise(p.mul(2.1)).mul(0.26))
      .add(noise(p.mul(4.3)).mul(0.16))
      .add(noise(p.mul(9)).mul(0.09))
      .add(noise(p.mul(21)).mul(0.05));
  const core = normalize(vec3(0, 0.35, -1));
  const axis = vec3(1, 0, 0);
  const pole = cross(axis, core)
    .mul(cos(night.z))
    .sub(axis.mul(sin(night.z)));
  const p = d.mul(9).add(offset);
  const warp = dust(p.mul(0.75)).sub(0.5);
  const band = dot(d, pole).add(warp.mul(0.16));
  const bulge = pow(max(0, dot(core, d)), 12);
  const grain = dust(p.mul(3).add(warp.mul(2)));
  const emission = exp(sq(band).mul(-44))
    .mul(bulge.mul(0.8).add(0.2))
    .mul(pow(grain.mul(1.85), 3));
  const lane = band
    .add(grain.sub(0.5).mul(0.075))
    .add(sin(d.x.mul(22)).mul(0.028));
  const extinction = exp(sq(lane).mul(-480)).mul(
    smoothstep(0.24, 0.66, dust(p.mul(1.8).add(18))),
  );
  const gas = mix(
    vec3(0.09, 0.12, 0.27),
    vec3(0.38, 0.2, 0.11),
    bulge.mul(grain).mul(1.4),
  );
  const light = gas
    .mul(emission)
    .add(vec3(0.025, 0.022, 0.05).mul(exp(sq(band).mul(-12))))
    .mul(extinction.mul(0.96).oneMinus());
  return light.add(
    stars(d, 195, footprint, offset, noise)
      .mul(night.x)
      .mul(emission.add(0.15))
      .mul(exp(sq(band).mul(-30)))
      .mul(extinction.oneMinus()),
  );
}

function curtains(rd, footprint, noise, from) {
  const aurora = uniform(from.aurora.value),
    curtain = uniform(from.curtain.value),
    shimmer = uniform(from.shimmer.value);
  const t = aurora.y.mul(shimmer.y),
    T = curtain.w;
  const light = vec3(0).toVar();
  // The count and seed are constant throughout the animation. Only the
  // illumination evolves, so unroll the requested number of curtains.
  for (let k = 0; k < from.curtain.value.x; k++) {
    const id = shimmer.w.add(7.31 * k),
      hash = from.folds.value[k];
    const angle = shimmer.z.add(curtain.z.mul(0.8 * (hash - 0.5)));
    const dir = vec2(sin(angle), cos(angle).negate());
    const f = dot(rd.xz, dir);
    If(rd.y.greaterThanEqual(0.02).and(f.greaterThanEqual(0.02)), () => {
      const u = dot(rd.xz, vec2(dir.y.negate(), dir.x)).div(f).toVar();
      const act = noise(
        vec3(u.mul(1.6).sub(t.mul(0.06)).add(id), id.add(11), t.mul(0.07)),
      ).toVar();
      const m = u.add(T.mul(act.sub(0.5)));
      const wave = vec3(1.1, 3.4, 8.9).mul(0.8 + 0.4 * hash);
      const ph = wave
        .mul(m)
        .add(id.mul(vec3(1.7, 2.9, 4.3)))
        .add(t.mul(vec3(0.11, -0.17, 0.29)));
      const amp = vec3(0.5, 0.24, 0.08).mul(T);
      const z = max(0.35, dot(amp, sin(ph)).add(1));
      const dz = dot(amp.mul(wave), cos(ph));
      const stretch = sq(u).add(1);
      const fold = min(
        3.5,
        length(vec2(z.add(u.mul(dz)), dz))
          .mul(sqrt(stretch))
          .div(z),
      );
      const h = curtain.y.mul(0.7 ** k);
      const x = rd.y.div(f).mul(z).div(h).sub(1).toVar();
      If(x.greaterThanEqual(-0.5), () => {
        const fan = sin(u.mul(1.7).add(id.mul(3)))
          .mul(0.2)
          .add(T.mul(0.4).mul(act.sub(0.5)));
        const s = u.add(h.mul(min(x, 1.5)).mul(fan));
        const grain = footprint.mul(stretch);
        const coarse = noise(vec3(s.mul(9).add(id), id, t.mul(0.12)));
        const mid = mix(
          noise(vec3(s.mul(34).sub(t.mul(0.2)), id.add(3), t.mul(0.35))),
          0.5,
          smoothstep(0.2, 0.8, grain.mul(34)),
        );
        const fine = mix(
          noise(vec3(s.mul(110).add(t.mul(0.5)), id.add(7), t.mul(1.3))),
          0.5,
          smoothstep(0.2, 0.8, grain.mul(110)),
        );
        const ray = mid.mul(fine.mul(0.9).add(0.45));
        const len = coarse.mul(1.1).add(0.25).mul(max(shimmer.x, 0.05));
        const up = max(x, 0);
        const e = exp(min(x, 0).mul(38)).mul(
          exp(up.negate().mul(act.mul(10).add(7)))
            .mul(mid.mul(0.6).add(0.55))
            .add(
              exp(up.negate().div(len))
                .mul(0.42)
                .mul(mix(float(1), sq(ray).mul(3), min(shimmer.x, 1))),
            ),
        );
        const green = vec3(0.16, 1, 0.3);
        const c = mix(
          green,
          vec3(0.5, 0.2, 1.05),
          smoothstep(0.15, 1.1, x).mul(coarse.mul(0.7).add(0.3)),
        )
          .mul(e)
          .toVar();
        c.addAssign(
          vec3(1.3, 0.08, 0.75)
            .mul(exp(sq(x.add(0.04).mul(40)).negate()))
            .mul(smoothstep(0.55, 0.85, act))
            .mul(mid),
        );
        c.addAssign(
          green.mul(0.05).mul(exp(min(x, 0).mul(12).sub(up.mul(2.5)))),
        );
        light.addAssign(
          c
            .mul(fold)
            .mul(act.mul(1.1).add(0.3))
            .mul(0.82 ** k)
            .mul(exp(sq(u).negate().div(sq(curtain.z).mul(2.6))))
            .mul(smoothstep(0.02, 0.2, f)),
        );
      });
    });
  }
  light.mulAssign(smoothstep(0.03, 0.16, rd.y).mul(0.5));
  return light
    .mul(aurora.x)
    .div(max(light.r, max(light.g, light.b)).mul(0.35).add(1));
}

export function addNight(dark, rd, noise, from) {
  if (from.sun.value.y >= -0.035) return;
  const footprint = max(length(dFdx(rd)), length(dFdy(rd))).toVar();
  const night = uniform(from.night.value);
  const offset = uniform(from.starOffset.value);
  const c = cos(night.w),
    s = sin(night.w);
  const d = vec3(
    c.mul(rd.x).add(s.mul(rd.z)),
    rd.y,
    c.mul(rd.z).sub(s.mul(rd.x)),
  ).toVar();
  const clear = smoothstep(0.005, 0.19, rd.y);
  if (from.night.value.x > 0)
    dark.addAssign(
      stars(d, 54, footprint, offset, noise)
        .add(stars(d, 119, footprint, offset, noise).mul(0.52))
        .mul(night.x)
        .mul(clear),
    );
  if (from.night.value.y > 0)
    dark.addAssign(
      galaxy(d, night, offset, noise, footprint).mul(night.y).mul(clear),
    );
  if (from.aurora.value.x > 0)
    dark.addAssign(curtains(rd, footprint, noise, from));
}
