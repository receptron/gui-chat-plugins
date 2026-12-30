import { temporalPass } from "./temporal-port.mjs";
import { indirectPasses } from "./indirect-port.mjs";
import {
  focusAt,
  grainFrameAt,
  waterPlaneAt,
} from "../../src/display/postprocess";
// The lens pass in src/display/postprocess.ts, in linear HDR. Three's
// output pass applies tone mapping and sRGB once, after the last quad.
import {
  DepthTexture,
  UnsignedIntType,
  Matrix4,
  Vector4,
  NoToneMapping,
  LinearSRGBColorSpace,
  HalfFloatType,
  NodeMaterial,
  QuadMesh,
  RenderTarget,
} from "three";
import {
  screenCoordinate,
  sampler,
  wgslFn,
  int,
  ivec2,
  uniform,
  Loop,
  Fn,
  property,
  textureLoad,
  outputStruct,
  renderOutput,
  vec3,
  mix,
  dot,
  float,
  max,
  texture,
  uv,
  vec2,
  vec4,
  smoothstep,
} from "three/tsl";

export function portBloom(
  renderer,
  width,
  height,
  options,
  compositeTitles = false,
) {
  const temporalWeight = !options?.motionBlur && options?.temporal;
  const indirect = options?.ao || options?.bounce;
  const grade =
    options &&
    (options.contrast !== undefined || options.saturation !== undefined);
  if (
    !options ||
    !(
      options.autoexposure ||
      temporalWeight ||
      indirect ||
      options.aperture ||
      options.bloom > 0 ||
      options.painterly > 0 ||
      options.waterFog?.[0] ||
      options.vignette > 0 ||
      options.grain > 0 ||
      grade
    )
  )
    return null;
  const targets = [];
  const passes = [];
  const quad = new QuadMesh();
  function target(w, h, depth = false, count = 1) {
    const t = new RenderTarget(w, h, {
      type: HalfFloatType,
      count,
      depthBuffer: depth,
      samples: depth && options.samples === 4 ? 4 : 0,
    });
    targets.push(t);
    return t;
  }
  function addPass(dest, colour, alpha = 1) {
    const material = new NodeMaterial();
    material.depthTest = false;
    material.depthWrite = false;
    material.fragmentNode = alpha === null ? colour : vec4(colour, alpha);
    const stage = { dest, material };
    passes.push(stage);
    return stage;
  }
  function pass(dest, colour, alpha = 1) {
    addPass(dest, colour, alpha);
    return dest;
  }
  const hdr = target(width, height, true);
  let imageSource = hdr;
  const focus = uniform(1);
  const inverse = uniform(new Matrix4());
  if (temporalWeight || options.aperture || indirect || options.waterFog?.[0]) {
    // Match viewportDepthTexture used by the volume pass (depth24plus).
    hdr.depthTexture = new DepthTexture(width, height, UnsignedIntType);
  }
  if (indirect) {
    const scratch = [target(width, height), target(width, height)];
    let index = 0;
    imageSource = indirectPasses(hdr, inverse, options, (fragment) =>
      pass(scratch[index++ % 2], fragment, null),
    );
  }
  const plane = uniform(new Vector4());
  if (options.waterFog?.[0]) {
    const depthType =
      hdr.samples > 1 ? "texture_depth_multisampled_2d" : "texture_depth_2d";
    const water = wgslFn(`
fn waterExtinction(pixel:vec2f, depth:${depthType}, src:texture_2d<f32>, inv:mat4x4f, plane:vec4f, density:f32, tint:vec3f)->vec4f {
 let coord=pixel/vec2f(textureDimensions(depth));
 let c=textureLoad(src,vec2i(pixel),0);
 let v=inv*vec4f(coord*vec2f(2.,-2.)+vec2f(-1.,1.),textureLoad(depth,vec2i(pixel),0),1.);
 let ray=v.xyz/max(v.w,1e-9);
 let endY=plane.w+dot(ray,plane.xyz);
 let lower=min(plane.w,endY);
 let upper=max(plane.w,endY);
 let wet=select(clamp(-lower/max(upper-lower,1e-9),0.,1.),1.,upper<0.);
 let fade=exp(-density*length(ray)*wet);
 return vec4f(mix(tint*c.a,c.rgb,fade),c.a);
}`);
    imageSource = pass(
      target(width, height),
      water(
        screenCoordinate,
        texture(hdr.depthTexture),
        texture(imageSource.texture),
        inverse,
        plane,
        float(options.waterFog[0]),
        vec3(...(options.fogColor ?? [0.01, 0.19, 0.25])),
      ),
      null,
    );
  }
  if (options.aperture) {
    const radius = Math.ceil(options.aperture);
    // Both passes match the depth-aware lens kernel of postprocess.ts.
    // Vertical filtering reads the closest contributing horizontal sample
    // so a defocused foreground edge cannot pull distant colours into streaks.
    const filtered = property("vec4"),
      spread = property("vec4");
    const lens = (src, depth, horizontal) =>
      Fn(() => {
        const axis = horizontal ? ivec2(1, 0) : ivec2(0, 1);
        const p = ivec2(uv().mul(vec2(width, height))).toVar();
        const defocus = (q) => {
          const d = textureLoad(depth, q).r;
          if (!horizontal) return d;
          // WebGPU's NDC depth already spans 0..1.
          const view = inverse.mul(vec4(0, 0, d, 1));
          return focus
            .mul(view.w)
            .div(view.z)
            .add(1)
            .clamp(-1, 1)
            .mul(options.aperture);
        };
        const center = defocus(p).toVar();
        const nearest = float(center).toVar(),
          sum = vec4(0).toVar(),
          total = float(0).toVar();
        Loop(
          {
            start: int(-radius),
            end: int(radius),
            type: "int",
            condition: "<=",
          },
          ({ i }) => {
            const q = p
              .add(axis.mul(i))
              .clamp(ivec2(0), ivec2(width - 1, height - 1))
              .toVar();
            const other = defocus(q).toVar();
            const span = center.min(other).abs().add(1);
            const t = float(i).div(span);
            const a = t.mul(t).oneMinus().max(0);
            const weight = a.mul(a).div(span).toVar();
            sum.addAssign(textureLoad(src.texture, q).mul(weight));
            total.addAssign(weight);
            if (horizontal)
              nearest.assign(
                weight.greaterThan(0.0002).select(nearest.min(other), nearest),
              );
          },
        );
        const colour = sum.div(total);
        if (!horizontal) return colour;
        filtered.assign(colour);
        spread.assign(vec4(nearest));
        return float(0);
      })();
    const mid = target(width, height, false, 2);
    const first = new NodeMaterial();
    first.depthTest = false;
    first.depthWrite = false;
    first.colorNode = lens(imageSource, hdr.depthTexture, true);
    first.outputNode = outputStruct(filtered, spread);
    passes.push({ dest: mid, material: first });
    imageSource = pass(
      target(width, height),
      lens(mid, mid.textures[1], false),
      null,
    );
  }
  const source = texture(imageSource.texture, uv());

  // Keep all metering on the device. As in WebGL, meter before history
  // filtering and bloom. A seek to the same time produces the same gain.
  let meter;
  if (options.autoexposure) {
    const gain = wgslFn(`
fn sceneGain(src:texture_2d<f32>, linearSampler:sampler, amount:f32)->vec3f{
 var sum=0.;
 var weight=0.;
 for(var y=0;y<16;y++){
  for(var x=0;x<16;x++){
   let c=textureSampleLevel(src,linearSampler,(vec2f(f32(x),f32(y))+.5)/16.,0.);
   let w=clamp(c.a,0.,1.);
   let lum=dot(c.rgb,vec3f(.2126,.7152,.0722))/max(w,.001);
   sum+=w*log2(clamp(lum,.0078125,8.));
   weight+=w;
  }
 }
 let ev=select(0.,clamp(log2(.18)-sum/max(weight,1e-8),-2.,2.),weight>0.);
 return vec3f(exp2(ev*amount));
}`);
    meter = pass(
      target(1, 1),
      gain(source, sampler(source), float(options.autoexposure)),
    );
  }
  const temporal = temporalWeight
    ? temporalPass(
        imageSource,
        source,
        temporalWeight,
        target,
        addPass,
        hdr,
        renderer,
      )
    : null;
  let light = source.rgb;
  if (options.painterly > 0) {
    // Match paint() in display/postprocess.ts, with lower-left canvas origin.
    const stroke = wgslFn(`fn stroke(q:vec2f)->vec4f {
      let row=floor((q.y+3.*sin(.062*q.x+.03*q.y)+1.2*sin(.21*q.x))/4.);
      let stagger=fract(row*.618034);
      let col=floor(q.x/13.+stagger);
      let x=(col+.5-stagger)*13.;
      let y=(row+.5)*4.;
      let phase=.062*x+.03*y;
      let ink=fract((col+row*13.)*(stagger+.37));
      return vec4f(x,y-3.*sin(phase)-1.2*sin(.21*x),-.186*cos(phase)-.252*cos(.21*x),ink);
    }`);
    const scale = Math.max(0.65, height / 540);
    const dims = vec2(width / scale, height / scale);
    const mark = stroke(uv().mul(dims));
    let sum = source.rgb.mul(0.45);
    let weights = float(0.45);
    for (let i = -2; i <= 2; i++) {
      const at = mark.xy.add(vec2(1, mark.z).mul(i * 2.4)).div(dims);
      const dab = texture(imageSource.texture, at);
      const d = source.rgb.sub(dab.rgb).div(source.rgb.add(0.22).add(dab.rgb));
      const w = source.a
        .sub(dab.a)
        .abs()
        .mul(8)
        .oneMinus()
        .max(0)
        .div(dot(d, d).mul(3).add(1));
      sum = sum.add(dab.rgb.mul(w));
      weights = weights.add(w);
    }
    light = mix(
      source.rgb,
      sum.div(weights).mul(mark.w.mul(0.32).add(0.84)),
      options.painterly,
    );
  }
  if (options.bloom > 0) {
    let w = Math.ceil(width / 2),
      h = Math.ceil(height / 2);
    // Match the lower-left origin of WebGL's 2x2 extraction blocks even
    // on odd-sized targets. Clamp-to-edge repeats the last source sample.
    const start = uv()
      .mul(vec2(w * 2, h * 2))
      .sub(vec2(0.5, 0.5 + (height % 2)));
    const highlight = (x, y) => {
      const coord = start.add(vec2(x, y)).div(vec2(width, height));
      const c = source.sample(coord).rgb.clamp(0, 65504);
      const peak = max(c.r, max(c.g, c.b));
      return c.mul(
        float(options.threshold).div(peak.max(1e-6)).min(1).oneMinus(),
      );
    };
    const sum = highlight(0, 0)
      .add(highlight(1, 0))
      .add(highlight(0, 1))
      .add(highlight(1, 1));
    let image = pass(target(w, h), sum.mul(0.25));
    const blur = (src, step) => {
      const sample = (shift) =>
        texture(src.texture, uv().add(step.mul(shift))).rgb;
      const pair = (shift) => sample(shift).add(sample(-shift));
      return pass(
        target(w, h),
        sample(0)
          .mul(0.227027)
          .add(pair(1.384615).mul(0.316216))
          .add(pair(3.230769).mul(0.07027)),
      );
    };
    for (const [near, far] of [
      [0.63, 0.06],
      [0.25, 0.14],
      [0.09, 0.3],
      [0.03, 0.5],
    ]) {
      image = blur(blur(image, vec2(1 / w, 0)), vec2(0, 1 / h));
      const weight = near + (far - near) * options.radius;
      light = light.add(
        texture(image.texture, uv()).rgb.mul(weight * options.bloom),
      );
      w = Math.ceil(w / 2);
      h = Math.ceil(h / 2);
    }
  }
  if (options.vignette > 0) {
    const edge = smoothstep(0.3, 1, uv().sub(0.5).length().mul(1.414214));
    light = light.mul(edge.mul(options.vignette).oneMinus());
  }
  // Preserve additive light even where the underlying surface is transparent.
  // Premultiplying it by the scene alpha would erase the halo over empty space.
  const peak = (c) => max(c.r, max(c.g, c.b));
  if (meter) light = light.mul(texture(meter.texture, vec2(0.5)).r);
  const mapped = renderOutput(
    vec4(light.clamp(0, 65504), 1),
    renderer.toneMapping,
    LinearSRGBColorSpace,
  ).rgb;
  const shown = mapped.workingToColorSpace(renderer.outputColorSpace).rgb;
  let result = shown;
  if (grade) {
    const cover = max(source.a.saturate(), peak(mapped.saturate()));
    const c = mapped.saturate().div(cover.max(1e-6));
    const sat = mix(
      vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))),
      c,
      options.saturation ?? 1,
    ).max(0);
    const contrast = options.contrast ?? 1;
    const graded =
      contrast > 0 ? sat.div(0.18).pow(contrast).mul(0.18).min(1) : vec3(0.18);
    result = graded
      .mul(cover)
      .workingToColorSpace(renderer.outputColorSpace).rgb;
  }
  const frame = uniform(0);
  if (options.grain > 0) {
    // Same PCG3D sequence as postprocess.ts. WebGL counts from the bottom.
    const grainAt =
      wgslFn(`fn filmGrain(pixel:vec2f, rows:f32, frame:f32)->f32 {
      var v=vec3u(u32(pixel.x), u32(rows-pixel.y), u32(frame));
      v=v*1664525u+1013904223u;
      v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y;
      v^=v>>vec3u(16u);
      v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y;
      return (f32(v.x>>8u)+f32(v.y>>8u))/16777216.-1.;
    }`);
    const luma = dot(result.saturate(), vec3(0.2126, 0.7152, 0.0722));
    const cover = max(source.a.saturate(), peak(result).min(1));
    const amount = grainAt(screenCoordinate, float(height), frame)
      .mul(options.grain * 0.16)
      .mul(luma.mul(0.5).oneMinus())
      .mul(cover);
    result = result.add(amount).max(0);
  }
  // Screen titles use Three's sRGB output framebuffer. Keep the final
  // quad in that same buffer or the title pass will resolve over an empty
  // frame. Grain above is defined in display space.
  pass(
    null,
    compositeTitles
      ? result.colorSpaceToWorking(renderer.outputColorSpace).rgb
      : result,
    max(source.a.saturate(), peak(grade ? shown : result)),
  );
  return {
    render(scene, camera, time = 0, previousTime) {
      frame.value = grainFrameAt(time);
      const before = renderer.getRenderTarget();
      const tone = renderer.toneMapping;
      const space = renderer.outputColorSpace;
      if (temporal && camera.coordinateSystem !== renderer.coordinateSystem) {
        // Three normally switches projections on first draw. Save the WebGPU
        // projection so restore() cannot put back WebGL depth coordinates.
        camera.coordinateSystem = renderer.coordinateSystem;
        camera.updateProjectionMatrix();
      }
      temporal?.begin(camera, time, previousTime);
      try {
        renderer.setRenderTarget(hdr);
        renderer.render(scene, camera);
        if (options.aperture) {
          focus.value = focusAt(options, camera, time);
        }
        if (options.waterFog?.[0])
          waterPlaneAt(plane.value, camera, options.waterFog[1]);
        if (hdr.depthTexture)
          inverse.value.copy(camera.projectionMatrixInverse);
        renderer.toneMapping = NoToneMapping;
        renderer.outputColorSpace = LinearSRGBColorSpace;
        for (const { dest, material, enabled = true } of passes) {
          if (!enabled) continue;
          quad.material = material;
          if (!dest && compositeTitles) renderer.outputColorSpace = space;
          renderer.setRenderTarget(dest ?? before);
          quad.render(renderer);
        }
        temporal?.commit(time);
      } finally {
        temporal?.restore(camera);
        renderer.toneMapping = tone;
        renderer.outputColorSpace = space;
        renderer.setRenderTarget(before);
      }
    },
    dispose() {
      for (const { material } of passes) material.dispose();
      for (const t of targets) t.dispose();
    },
  };
}
