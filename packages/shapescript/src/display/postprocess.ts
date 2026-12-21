// Scene-linear HDR. Extract highlights before downsampling so small stars
// survive. Blur at four resolutions, then tone map the combined light once.
import * as THREE from "three";

export interface Postprocess {
  ao?: number;
  bounce?: number;
  samples?: number;
  reach?: number;
  focus?: number;
  rackFocus?: [number, number, number];
  aperture?: number;
  fog?: number;
  fogColor?: [number, number, number];
  rays?: number;
  rayOrigin?: [number, number];
  bloom: number;
  threshold: number;
  radius: number;
  exposure: number;
  tone: "aces" | "reinhard" | "linear";
}

const vertexShader = `
varying vec2 coord;
void main(){
  coord=uv;
  gl_Position=vec4(position.xy,0.,1.);
}`;
// Threshold the four source texels individually. Filtering first would
// hide isolated highlights as the camera moves by a fraction of a pixel.
const extractShader = `
varying vec2 coord;
uniform sampler2D src;
uniform float cutoff;
vec3 highlight(ivec2 p){
  ivec2 limit=textureSize(src,0)-1;
  vec3 c=clamp(texelFetch(src,min(p,limit),0).rgb,0.,65504.);
  float peak=max(c.r,max(c.g,c.b));
  return c*(1.-min(1.,cutoff/max(peak,1.e-6)));
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy)*2;
  vec3 sum=highlight(p)+highlight(p+ivec2(1,0))+highlight(p+ivec2(0,1))+highlight(p+ivec2(1,1));
  gl_FragColor=vec4(sum*.25,1.);
}`;
const blurShader = `
varying vec2 coord;
uniform sampler2D src;
uniform vec2 stepUV;
vec3 sampleAt(float shift){
  return texture2D(src,coord+shift*stepUV).rgb;
}
void main(){
  vec3 light=0.227027*sampleAt(0.);
  light+=0.316216*(sampleAt(1.384615)+sampleAt(-1.384615));
  light+=0.070270*(sampleAt(3.230769)+sampleAt(-3.230769));
  gl_FragColor=vec4(light,1.);
}`;

// Integrate contiguous texels on each axis in linear HDR. A source spreads
// over its own footprint even when the destination is perfectly focused.
// Farther colours fill the partial coverage of a blurred foreground edge.
const lensShader = `
varying vec2 coord;
uniform sampler2D src;
uniform highp sampler2D depthMap;
uniform mat4 inverseProjection;
uniform float focus,aperture;
#ifdef HORIZONTAL
layout(location=1) out vec4 spread;
const ivec2 axis=ivec2(1,0);
#else
const ivec2 axis=ivec2(0,1);
#endif
float defocus(ivec2 p){
  float depth=texelFetch(depthMap,p,0).r;
#ifndef HORIZONTAL
  return depth;
#else
  vec4 view=inverseProjection*vec4(0.,0.,depth*2.-1.,1.);
  return aperture*clamp(1.+focus*view.w/view.z,-1.,1.);
#endif
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),limit=textureSize(src,0)-1;
  float center=defocus(p);
  vec4 sum=vec4(0.);
  float total=0.,nearest=center;
  int radius=int(ceil(aperture));
  for(int i=-radius;i<=radius;i++){
    ivec2 q=clamp(p+i*axis,ivec2(0),limit);
    float other=defocus(q);
    float reach=abs(min(center,other));
    float t=float(i)/(reach+1.);
    float w=max(0.,1.-t*t);
    w=w*w/(reach+1.);
    sum+=w*texelFetch(src,q,0);
    total+=w;
    if(w>.0002) nearest=min(nearest,other);
  }
  gl_FragColor=sum/total;
#ifdef HORIZONTAL
  // Carry the depth of the spread colour. Reusing the untouched depth
  // would turn edge pixels into long vertical streaks in the second pass.
  spread=vec4(nearest);
#endif
}`;

// Gather nearby visible surfaces in view space, before lens blur and bloom.
// A short radius limits bleeding across silhouettes and unrelated objects.
const indirectShader = `
varying vec2 coord;
uniform sampler2D src;
uniform highp sampler2D depthMap;
uniform mat4 inverseProjection;
uniform float reach,ao,bounce;
vec3 pointAt(vec2 uv){
 float depth=texture2D(depthMap,uv).r;
 vec4 p=inverseProjection*vec4(uv*2.-1.,depth*2.-1.,1.);
 return p.xyz/p.w;
}
void main(){
 vec3 p=pointAt(coord);
 vec3 normal=normalize(cross(dFdx(p),dFdy(p)));
 if(texture2D(depthMap,coord).r>=1.){gl_FragColor=vec4(0.,0.,0.,1.);return;}
 vec2 radius=min(vec2(.28),.5*reach/(-p.z*vec2(inverseProjection[0].x,inverseProjection[1].y)));
 float occ=0.;
 vec3 fill=vec3(0.);
 float phase=6.283185*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 for(int i=0;i<24;i++){
   float t=(float(i)+.5)/24.;
   float a=phase+float(i)*2.399963;
   vec2 uv=coord+radius*vec2(cos(a),sin(a))*t*t;
   if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;
   vec3 v=pointAt(uv)-p;
   float dist=length(v);
   float w=max(0.,(dot(normal,v)-.003*reach)/max(.00001,dist)-.065)*(1.-smoothstep(.1,1.,dist/reach));
   occ+=w;
   if(bounce>0.)fill+=w*min(vec3(3.),texture2D(src,uv).rgb);
 }
 gl_FragColor=vec4(bounce*fill*.08,exp(-ao*occ*.22));
}`;
const combineIndirect = `
varying vec2 coord;
uniform sampler2D src,base;
uniform highp sampler2D depthMap;
uniform mat4 inverseProjection;
float depthAt(vec2 uv){
 vec4 p=inverseProjection*vec4(uv*2.-1.,texture2D(depthMap,uv).r*2.-1.,1.);
 return p.z/p.w;
}
void main(){
 vec4 c=texture2D(base,coord);
 vec2 stepUV=1./vec2(textureSize(src,0));
 float z=depthAt(coord);
 float total=0.;
 vec4 sum=vec4(0.);
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
   vec2 uv=coord+vec2(x,y)*stepUV;
   float w=1.-smoothstep(.002,.016,abs(depthAt(uv)/z-1.));
   sum+=texture2D(src,uv)*w;
   total+=w;
 }
 sum/=max(1.,total);
 gl_FragColor=vec4(c.rgb*sum.a+sum.rgb*sqrt(max(c.rgb,vec3(0.))),c.a);
}`;
const outputShader = `
varying vec2 coord;
uniform sampler2D src;
#ifdef SHAFTS
uniform float rays,cutoff;
uniform vec2 rayOrigin;
#endif
#ifdef BLOOM
uniform sampler2D nearGlow,midGlow,farGlow,haze;
uniform float strength,radius;
#endif
void main(){
  vec4 c=texture2D(src,coord);
  #ifdef SHAFTS
    // Screen-space scattering from visible highlights toward the light.
    vec3 scatter=vec3(0.);
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    for(int i=0;i<32;i++){
      float t=(float(i)+jitter)/32.;
      vec2 uv=mix(coord,rayOrigin,t*.96);
      vec3 l=texture2D(src,uv).rgb;
      float source=1.-smoothstep(.04,.18,length(uv-rayOrigin));
      scatter+=max(l-vec3(cutoff),vec3(0.))*source*(1.-t);
    }
    c.rgb+=scatter*(rays/16.);
  #endif
  #ifdef BLOOM
    vec4 weights=mix(vec4(.63,.25,.09,.03),vec4(.06,.14,.3,.5),radius);
    c.rgb+=strength*(weights.x*texture2D(nearGlow,coord).rgb+
      weights.y*texture2D(midGlow,coord).rgb+
      weights.z*texture2D(farGlow,coord).rgb+
      weights.w*texture2D(haze,coord).rgb);
  #endif
  gl_FragColor=vec4(clamp(c.rgb,0.,65504.),clamp(c.a,0.,1.));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Preserve additive light even over a transparent canvas.
  gl_FragColor.a=max(gl_FragColor.a,max(max(gl_FragColor.r,gl_FragColor.g),gl_FragColor.b));
}`;

export function createPostprocess(
  renderer: THREE.WebGLRenderer,
  options: Postprocess,
) {
  if (
    !renderer.extensions.has("EXT_color_buffer_float") &&
    !renderer.extensions.has("EXT_color_buffer_half_float")
  )
    throw new Error("postprocess requires WebGL floating-point colour buffers");
  const target = (depthBuffer = false) =>
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer,
    });
  const hdr = target(true);
  hdr.samples = options.samples === 4 ? 4 : 0;
  const indirect = Boolean(options.ao || options.bounce);
  const depth = Boolean(options.aperture || indirect);
  const focus = { value: options.focus ?? 1 };
  const fog = options.fog
    ? new THREE.FogExp2(
        new THREE.Color(...(options.fogColor ?? ([0.65, 0.75, 0.85] as const))),
        options.fog,
      )
    : null;
  if (depth) hdr.depthTexture = new THREE.DepthTexture(1, 1);
  const inverseProjection = new THREE.Matrix4();
  const highlights = options.bloom > 0 ? target() : undefined;
  const levels = Array.from({ length: options.bloom > 0 ? 4 : 0 }, () => ({
    horizontal: target(),
    vertical: target(),
  }));
  const src = { value: hdr.texture };
  const stepUV = new THREE.Vector2();
  const extract = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: extractShader,
    uniforms: { src, cutoff: { value: options.threshold } },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const blur = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: blurShader,
    uniforms: { src, stepUV: { value: stepUV } },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  function makeLens(depthMap: THREE.DepthTexture) {
    const horizontal = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      count: 2,
    });
    const vertical = target();
    const pass = (
      to: THREE.WebGLRenderTarget,
      depthTexture: THREE.Texture,
    ) => ({
      to,
      shader: new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader: lensShader,
        defines: to === horizontal ? { HORIZONTAL: 1 } : {},
        uniforms: {
          src,
          inverseProjection: { value: inverseProjection },
          depthMap: { value: depthTexture },
          focus,
          aperture: { value: options.aperture },
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    });
    return [
      pass(horizontal, depthMap),
      pass(vertical, horizontal.textures[1] as THREE.Texture),
    ];
  }
  const dof =
    options.aperture && hdr.depthTexture ? makeLens(hdr.depthTexture) : [];
  if (indirect)
    dof.unshift(
      {
        to: target(),
        shader: new THREE.ShaderMaterial({
          vertexShader,
          fragmentShader: indirectShader,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          uniforms: {
            src,
            depthMap: { value: hdr.depthTexture },
            inverseProjection: { value: inverseProjection },
            reach: { value: options.reach ?? 0.4 },
            ao: { value: options.ao ?? 0 },
            bounce: { value: options.bounce ?? 0 },
          },
        }),
      },
      {
        to: target(),
        shader: new THREE.ShaderMaterial({
          vertexShader,
          fragmentShader: combineIndirect,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          uniforms: {
            src,
            base: { value: hdr.texture },
            depthMap: { value: hdr.depthTexture },
            inverseProjection: { value: inverseProjection },
          },
        }),
      },
    );
  const output = new THREE.ShaderMaterial({
    defines: {
      ...(levels.length ? { BLOOM: 1 } : {}),

      ...(options.rays ? { SHAFTS: 1 } : {}),
    },
    vertexShader,
    fragmentShader: outputShader,
    uniforms: {
      src,
      rays: { value: options.rays ?? 0 },
      cutoff: { value: options.threshold },
      rayOrigin: {
        value: new THREE.Vector2(
          ...(options.rayOrigin ?? ([0.5, 0.8] as const)),
        ),
      },
      nearGlow: { value: levels[0]?.vertical.texture },
      midGlow: { value: levels[1]?.vertical.texture },
      farGlow: { value: levels[2]?.vertical.texture },
      haze: { value: levels[3]?.vertical.texture },
      strength: { value: options.bloom },
      radius: { value: options.radius },
    },
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur);
  quad.frustumCulled = false;
  const lens = new THREE.OrthographicCamera();
  const size = new THREE.Vector2();
  return {
    render(scene: THREE.Scene, camera: THREE.Camera, time = 0) {
      const previousFog = scene.fog;
      if (options.rackFocus) {
        const [from, to, end] = options.rackFocus;
        focus.value = THREE.MathUtils.lerp(
          options.focus ?? 1,
          end,
          THREE.MathUtils.smoothstep(time, from, to),
        );
      }
      const original = renderer.getRenderTarget();
      const tone = renderer.toneMapping,
        exposure = renderer.toneMappingExposure;
      renderer.getDrawingBufferSize(size);
      if (!size.x || !size.y) return;
      try {
        inverseProjection.copy(camera.projectionMatrixInverse);
        hdr.setSize(size.x, size.y);
        renderer.setRenderTarget(hdr);
        if (fog) scene.fog = fog;
        renderer.render(scene, camera);
        let image = hdr;
        for (const { to, shader } of dof) {
          quad.material = shader;
          to.setSize(size.x, size.y);
          src.value = image.texture;
          renderer.setRenderTarget(to);
          renderer.render(quad, lens);
          image = to;
        }
        let input = image;
        if (highlights) {
          highlights.setSize(Math.ceil(size.x / 2), Math.ceil(size.y / 2));
          quad.material = extract;
          src.value = image.texture;
          renderer.setRenderTarget(highlights);
          renderer.render(quad, lens);
          input = highlights;
        }
        quad.material = blur;
        for (const { horizontal, vertical } of levels) {
          const divisor = input === highlights ? 1 : 2;
          const w = Math.ceil(input.width / divisor),
            h = Math.ceil(input.height / divisor);
          horizontal.setSize(w, h);
          vertical.setSize(w, h);
          src.value = input.texture;
          stepUV.set(1 / w, 0);
          renderer.setRenderTarget(horizontal);
          renderer.render(quad, lens);
          src.value = horizontal.texture;
          stepUV.set(0, 1 / h);
          renderer.setRenderTarget(vertical);
          renderer.render(quad, lens);
          input = vertical;
        }
        src.value = image.texture;
        renderer.setRenderTarget(original);
        renderer.toneMapping = {
          aces: THREE.ACESFilmicToneMapping,
          reinhard: THREE.ReinhardToneMapping,
          linear: THREE.LinearToneMapping,
        }[options.tone];
        renderer.toneMappingExposure = options.exposure;
        quad.material = output;
        renderer.render(quad, lens);
      } finally {
        scene.fog = previousFog;
        renderer.setRenderTarget(original);
        renderer.toneMapping = tone;
        renderer.toneMappingExposure = exposure;
      }
    },
    dispose() {
      hdr.dispose();
      for (const { to, shader } of dof) {
        to.dispose();
        shader.dispose();
      }
      extract.dispose();
      highlights?.dispose();
      for (const { horizontal, vertical } of levels) {
        horizontal.dispose();
        vertical.dispose();
      }
      quad.geometry.dispose();
      blur.dispose();
      output.dispose();
    },
  };
}
