// Material hooks for the procedural lawn and tuft meshes in turf.ts.
// A terrain ZIP can carry separate greens with their own cup and stripe axes.
import {
  attribute,
  cameraPosition,
  cameraViewMatrix,
  materialColor,
  mix,
  normalView,
  positionLocal,
  modelWorldMatrix,
  smoothstep,
  uniform,
  vec3,
  vec4,
  wgslFn,
} from "three/tsl";

const turf = wgslFn(`
fn turfColour(base:vec3f,p:vec2f,edges:vec2f,cut:vec4f,hole:vec3f,seed:f32,sandBase:f32)->vec3f{
 let uv=mat2x2f(cut.x,-cut.y,cut.y,cut.x)*p;
 let pixel=max(length(fwidth(p)),.00001);
 var grain=tuft(p*2.2+seed)*.17+tuft(p*19.)*.12*(1.-smoothstep(.015,.06,pixel));
 grain+=tuft(uv*vec2f(330.,112.)+seed)*.48*(1.-smoothstep(.002,.012,pixel));
 grain+=tuft(uv*vec2f(610.,310.)+seed)*.6*(1.-smoothstep(.001,.005,pixel));
 let edge=max(.006,pixel*.48);
 let green=1.-smoothstep(-edge,edge,edges.x);
 let collar=1.-smoothstep(.32-edge,.32+edge,edges.x);
 var col=mix(mix(base,vec3f(.056,.225,.032),collar),vec3f(.14,.34,.05),green);
 let bands=smoothstep(vec2f(-.12),vec2f(.12),sin(uv*3.14159/cut.z+grain*.42))-.5;
 let lines=select(bands.x*.25,(bands.x+bands.y)*.16,cut.w>1.5);
 col*=1.+grain+lines*step(.5,cut.w)*(1.-smoothstep(.2,1.,pixel/cut.z));
 let sand=max(sandBase,1.-smoothstep(-edge,edge,edges.y));
 let rake=sin((uv.x+.05*sin(uv.y*3.))*180.)*(1.-smoothstep(.008,.035,pixel));
 if(hole.z>.5 && length(p-hole.xy)<.054){discard;}
 return mix(col,mix(vec3f(.84,.645,.32),base,sandBase)*(1.+grain*.72+rake*.085),sand);
}
fn speck(p:vec2f)->f32{
 var q=fract(p.xyx*.1031);
 q+=vec3f(dot(q,q.yzx+33.33));
 return fract((q.x+q.y)*q.z);
}
fn tuft(p:vec2f)->f32{
 let i=floor(p);
 let f=smoothstep(vec2f(0.),vec2f(1.),fract(p));
 return mix(mix(speck(i),speck(i+vec2f(1,0)),f.x),mix(speck(i+vec2f(0,1)),speck(i+1.),f.x),f.y)-.5;
}
`);

export function prepareTurf(object, mat, gap) {
  const attrs = object.geometry?.attributes;
  if (
    !attrs ||
    !(attrs.rootY || attrs.edges) ||
    !Object.hasOwn(mat, "onBeforeCompile")
  )
    return false;
  if (mat.colorNode || mat.positionNode) return true;
  const shader = {
    uniforms: {},
    vertexShader: "#include <begin_vertex>",
    fragmentShader: "#include <color_fragment>",
  };
  mat.onBeforeCompile(shader);
  if ((shader.vertexShader + shader.fragmentShader).includes("pressureAt("))
    gap("WebGPU turf omits contact pressure");
  if (attrs.rootY && shader.vertexShader.includes("attribute float rootY")) {
    const world = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz;
    const fade = smoothstep(5, 18, cameraPosition.distance(world));
    const y = mix(
      positionLocal.y,
      attribute("rootY", "float").sub(0.005),
      fade,
    );
    mat.positionNode = vec3(positionLocal.x, y, positionLocal.z);
    mat.normalNode = normalView
      .mul(0.3)
      .add(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz)
      .normalize();
  } else if (attrs.edges && shader.uniforms.cutInfo) {
    const { cutInfo, hole, grainSeed, sandBase } = shader.uniforms;
    mat.colorNode = turf(
      materialColor.rgb,
      positionLocal.xz,
      attribute("edges", "vec2"),
      uniform(cutInfo.value),
      uniform(hole.value),
      uniform(grainSeed.value),
      uniform(sandBase.value),
    );
  } else return false;
  mat.customProgramCacheKey = () => "wgsl-turf-" + mat.id;
  return true;
}
