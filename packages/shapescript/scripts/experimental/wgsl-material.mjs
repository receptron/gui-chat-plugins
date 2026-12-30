import {
  mix,
  vec2,
  instanceIndex,
  attribute,
  mat3,
  vec3,
  vec4,
  materialColor,
  materialOpacity,
  materialEmissive,
  normalView,
  positionView,
  faceDirection,
  float,
  modelScale,
  modelWorldMatrix,
  positionGeometry,
  normalGeometry,
  referenceAttribute,
  Fn,
  modelViewMatrix,
  positionViewDirection,
  varying,
  positionLocal,
  normalLocal,
  uniform,
  wgslFn,
} from "three/tsl";
import { Vector4 } from "three";
import {
  captureGlslStacks,
  glslOf,
  glslShellOf,
  glslOverlayOf,
  glslParamsOf,
} from "../../src/shapescript/glslMaterial";
import { glslInfo, glslHeightHeld } from "../../src/shapescript/glsl";
import { shadeWGSL, growWGSL } from "./wgsl-shade.mjs";

// Match WebGL's surface gradient in view space. The determinant absorbs
// camera distance, resolution and the sign of screen-space Y.
export const bump =
  wgslFn(`fn surfaceBump(at:vec3f,n:vec3f,hx:f32,hy:f32,facing:f32)->vec3f{
 let sx=dpdx(at);
 // Three lowers TSL dFdy to -dpdy. Use the same screen axis for position.
 let sy= -dpdy(at);
 let r1=cross(sy,n);
 let r2=cross(n,sx);
 let det=dot(sx,r1)*facing;
 let v=abs(det)*n-sign(det)*(hx*r1+hy*r2);
 let len=dot(v,v);
 return select(n,normalize(v),det!=0.0 && len>0.0 && len<3.4e38);
}`);
const finite = wgslFn(`fn surfaceFinite(v:f32,fallback:f32)->f32{
 return select(fallback,v,(bitcast<u32>(v)&0x7f800000u)!=0x7f800000u);
}`);

// One seed per root. Use unsigned integer arithmetic before converting to
// float so both crossed ribbons and the light pass see the same value.
const rootSeed = wgslFn(`fn rootSeed(i:u32)->f32{
 return f32((i*1664525u+1013904223u)>>8u)/16777216.;
}`);
const growth =
  wgslFn(`fn strandShift(blade:vec4f,layer:f32,limits:vec2f)->vec4f{
 var bend=blade.xyz;
 if(layer==0. || any((bitcast<vec3u>(bend)&vec3u(0x7f800000u))==vec3u(0x7f800000u))){bend=vec3f(0.);}
 let peak=max(max(abs(bend.x),abs(bend.y)),abs(bend.z));
 if(peak>0.){
  let axis=bend/peak;
  bend=axis*min(peak,limits.x/length(axis));
 }
 let width=select(clamp(blade.w,0.,limits.y)/limits.y,0.,(bitcast<u32>(blade.w)&0x7f800000u)==0x7f800000u);
 return vec4f(bend,width);
}`);

function prepareLayerGeometry(material, shell, clock) {
  const [count, height, fade, blade, source, bend, width] = shell;
  const scale = modelScale.max(1e-6);
  const level = blade
    ? attribute("uv", "vec2").y
    : float(instanceIndex).add(1).div(count);
  const layer = varying(level);
  if (!blade) {
    const n = normalGeometry.div(scale);
    material.positionNode = positionLocal.add(
      n.div(n.length().max(1e-12)).mul(height).mul(level).div(scale),
    );
    const factor = uniform(1).onRenderUpdate(() => fade.value);
    const p = varying(positionGeometry.mul(scale));
    const cell = p.mul(12 / Math.max(height, 1e-6)).floor();
    const jitter = cell
      .dot(vec3(0.06711, 0.00584, 0.03173))
      .fract()
      .mul(52.982)
      .fract();
    return {
      layer,
      visible: layer.sub(jitter.div(count)).lessThanEqual(factor),
    };
  }
  const frame = referenceAttribute("instanceMatrix", "mat4");
  const root = frame[3].xyz.mul(scale);
  const normal = frame[1].xyz;
  const grow = source ? wgslFn(growWGSL(source)) : null;
  const params = uniform(
    new Vector4(...(glslParamsOf(material) ?? [0, 0, 0, 0])),
  );
  // Three has already applied instanceMatrix to positionLocal. Rebuild the
  // ribbon from the prototype in physical units, then undo parent scale.
  material.positionNode = Fn(() => {
    const delta = grow
      ? growth(
          grow(root, normal, params, clock, level, rootSeed(instanceIndex)),
          level,
          vec2(bend, width),
        ).toVar()
      : vec4(0, 0, 0, 1);
    const offset = mat3(frame).mul(
      positionGeometry.mul(vec3(delta.w, 1, delta.w)),
    );
    return frame[3].xyz.add(offset.add(delta.xyz).div(scale));
  })();
  return { layer, root: varying(root), normal: varying(normal) };
}

const stackOf = captureGlslStacks();
function compileLayer(
  { shade, info, params, stock, mask },
  index,
  clock,
  level,
) {
  const fn = wgslFn(
    shadeWGSL(shade).replace("fn shade(", "fn shade" + index + "("),
  );
  const args = [];
  if (info.arity >= 5)
    args.push(uniform(new Vector4(...(params ?? [0, 0, 0, 0]))), clock);
  if (info.stock) args.push(uniform(new Vector4(...(stock ?? [0, 0, 0, 0]))));
  else if (info.viewDir) {
    const axis = (i) => varying(modelViewMatrix[i].xyz.normalize());
    args.push(
      vec3(
        positionViewDirection.dot(axis(0)),
        positionViewDirection.dot(axis(1)),
        positionViewDirection.dot(axis(2)),
      ).normalize(),
    );
  } else if (info.arity === 6) args.push(level ?? float(0));
  return { info, mask, run: (p, n, rgb) => fn(p, n, rgb, ...args).toVar() };
}

// A masked coat interpolates finish without cutting a hole through its
// substrate. Unmasked layers multiply coverage and add light and height.
function compose(
  layers,
  material,
  p,
  n,
  tint = materialColor.rgb,
  alpha = materialOpacity,
) {
  let rgb = tint,
    height = float(0),
    opacity = alpha;
  let rough = float(material.roughness),
    metal = float(material.metalness),
    emission = vec3(0);
  for (const layer of layers) {
    const sample = layer.run(p, n, rgb);
    const { info, mask } = layer;
    const rgba = info.surface ? sample.element(0) : sample;
    const colour = rgba.rgb.clamp(0, 1);
    const coverage = info.coverage
      ? finite(sample.element(2).y, 0).clamp(0, 1)
      : float(1);
    const weight = mask ? coverage : float(1);
    rgb = mask ? mix(rgb, colour, weight) : colour;
    if (info.mode !== 3) height = height.add(finite(rgba.w, 0).mul(weight));
    if (info.surface) {
      const er = sample.element(1);
      const r = finite(er.w, material.roughness).clamp(0, 1);
      const m = finite(sample.element(2).x, material.metalness).clamp(0, 1);
      const glow = vec3(finite(er.x, 0), finite(er.y, 0), finite(er.z, 0)).max(
        0,
      );
      rough = mask ? mix(rough, r, weight) : r;
      metal = mask ? mix(metal, m, weight) : m;
      emission = mask ? mix(emission, glow, weight) : emission.add(glow);
      if (!mask && !layer.solid) opacity = opacity.mul(coverage);
    }
  }
  return { rgb, height, rough, metal, emission, opacity };
}

// Three copies enumerable properties to the node material. Installing the
// node on the original also lets its observer refresh time on static meshes.
export function colourShaders() {
  const clock = uniform(0);
  return {
    seek(time) {
      clock.value = time;
    },
    prepare(material) {
      const source = glslOf(material);
      const stack = stackOf(material);
      if (!source && !stack && !glslOverlayOf(material)) return false;
      if (!material.isMeshStandardMaterial) return false;
      if (material.colorNode) return true;
      if (!stack && glslOverlayOf(material))
        throw Error("missing validated overlay stack");
      const limit = material.userData.reliefLimit;
      const program = material.customProgramCacheKey();
      if (
        limit &&
        (material.map ||
          material.positionNode ||
          !program.endsWith(":displacement:none"))
      )
        throw Error("textured or combined vertex displacement needs WebGL");
      const key = limit
        ? program.slice(0, -":displacement:none".length)
        : program;
      const shell = glslShellOf(material);
      if (/:marks(:|$)/.test(key)) throw Error("imprints need WebGL");
      const up = key.endsWith(":up");
      const geometry = shell
        ? prepareLayerGeometry(material, shell, clock)
        : undefined;
      const blade = !!shell?.[3];
      if (stack && !key.endsWith("}"))
        throw Error("procedural or textured overlay substrate needs WebGL");
      const base = stack
        ? stack.base
        : {
            shade: source,
            info: glslInfo(source),
            params: glslParamsOf(material),
            stock: material.userData.glslStock,
            mask: key.endsWith(":solid"),
          };
      const upper = stack?.overlays ?? [];
      const layers = [];
      if (base)
        layers.push({
          ...compileLayer({ ...base, mask: false }, 0, clock, geometry?.layer),
          solid: blade || base.mask,
        });
      for (const [i, layer] of upper.entries())
        layers.push(compileLayer(layer, i + 1, clock));
      // WebGL evaluates colour at the original, unbent prototype point.
      // Three's positionLocal already has the placement and bend applied.
      // The same material can be drawn both ways. Select at compile
      // time for each object, independently of traversal order.
      const scale = Fn((builder) => {
        if (!builder.object.isInstancedMesh) return modelScale.max(1e-6);
        const world = modelWorldMatrix.mul(
          referenceAttribute("instanceMatrix", "mat4"),
        );
        return vec3(
          world[0].xyz.length(),
          world[1].xyz.length(),
          world[2].xyz.length(),
        ).max(1e-6);
      })();
      const frame = varying(scale);
      let restView = positionView;
      if (limit) {
        // Evaluate the same stack at the prototype vertex on every pass.
        // Three applies positionNode after instancing, so only transform
        // the offset as a direction. Keep the unshifted tangent plane.
        const tint = uniform(material.color);
        const bound = uniform(limit);
        material.positionNode = Fn((builder) => {
          const unit = normalGeometry.div(scale);
          const normal = unit
            .dot(unit)
            .greaterThan(0)
            .select(unit.normalize(), vec3(0, 0, 1));
          const rise = compose(
            layers,
            material,
            positionGeometry.mul(scale),
            normal,
            tint,
          ).height;
          const delta = normal
            .mul(finite(rise, 0).clamp(bound.negate(), bound))
            .div(scale);
          const shift = builder.object.isInstancedMesh
            ? referenceAttribute("instanceMatrix", "mat4").mul(vec4(delta, 0))
                .xyz
            : delta;
          return positionLocal.add(shift);
        })();
        restView = varying(
          Fn((builder) => {
            const point = vec4(positionGeometry, 1);
            const rest = builder.object.isInstancedMesh
              ? referenceAttribute("instanceMatrix", "mat4").mul(point)
              : point;
            return modelViewMatrix.mul(rest).xyz;
          })(),
        );
      }
      const prototype = (geometry, local) =>
        Fn((builder) =>
          builder.object.isInstancedMesh || material.positionNode
            ? geometry
            : local,
        )();
      const p =
          geometry?.root ??
          prototype(positionGeometry, positionLocal).mul(frame),
        n =
          geometry?.normal ??
          prototype(normalGeometry, normalLocal).div(frame).normalize();
      const active = up ? n.y.greaterThan(0.5) : null;
      const result = shell
        ? compose(
            layers,
            material,
            p,
            n,
            uniform(material.color),
            uniform(material.opacity),
          )
        : compose(layers, material, p, n);
      if (active && !shell) {
        result.rgb = active.select(result.rgb, materialColor.rgb);
        result.rough = active.select(result.rough, material.roughness);
        result.metal = active.select(result.metal, material.metalness);
        result.emission = active.select(result.emission, vec3(0));
        result.opacity = active.select(result.opacity, materialOpacity);
      }
      material.colorNode = result.rgb;
      if (!blade && layers.some((l) => l.info.mode !== 3)) {
        const sampled =
          base?.info.mode === 5 ||
          upper.some(
            (l) => glslHeightHeld(l.shade) || (l.mask && l.info.coverage),
          );
        // Hold the original normal and colour fixed across the entire stack.
        const slope = (axis) =>
          sampled
            ? compose(layers, material, p.add(p[axis]()), n).height.sub(
                result.height,
              )
            : result.height[axis]();
        material.normalNode = bump(
          restView,
          normalView,
          slope("dFdx"),
          slope("dFdy"),
          faceDirection,
        );
        if (active && !shell)
          material.normalNode = active.select(material.normalNode, normalView);
      }
      if (layers.some((l) => l.info.surface)) {
        material.roughnessNode = result.rough;
        material.metalnessNode = result.metal;
        material.emissiveNode = materialEmissive.add(result.emission);
        if (shell) {
          // The same mask is used by Three for depth and shadow draws.
          // The shadow override's colour and opacity are not the author's.
          let keep = result.opacity.greaterThanEqual(0.5);
          if (!blade) {
            keep = keep.and(geometry.visible);
            if (active) keep = keep.and(active);
          }
          material.maskNode = keep;
          material.colorNode = vec4(result.rgb, 1);
        } else {
          if (/:cutout(:|$)/.test(key))
            material.alphaTestNode = float(0.5 - 2 ** -25);
          if (layers.some((l) => l.info.coverage && !l.mask))
            material.opacityNode = result.opacity;
        }
      }
      // Three caches the node graph including its uniform references.
      // Keep params and tint per material, as in wind-port. Identical WGSL
      // still shares the renderer's compiled stages, keyed by source.
      material.customProgramCacheKey = () => program + ":wgsl-" + material.id;
      // An earlier environment pass can already have cached the old key.
      material.needsUpdate = true;
      return true;
    },
  };
}
