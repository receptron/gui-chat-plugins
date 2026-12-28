// WebGPU equivalent of shapescript/survey.ts. The hook produces the same
// two-channel class/distance field, registration and mowing controls as WebGL.
// Class IDs are fetched as nearest texels. Only the coverage is filtered.
import { isSurveyTile } from "../../src/shapescript/survey";
import { positionLocal, texture, uniform, wgslFn } from "three/tsl";

const paint = wgslFn(`
fn surveyPaint(ground:vec2f, mask:texture_2d<f32>, gx:vec3f,gz:vec3f,cuts:vec4f,
 c0:vec3f,c1:vec3f,c2:vec3f,c3:vec3f,c4:vec3f,c5:vec3f,c6:vec3f,c7:vec3f,c8:vec3f,c9:vec3f)->vec3f {
 let palette=array<vec3f,10>(c0,c1,c2,c3,c4,c5,c6,c7,c8,c9);
 let strength=array<f32,10>(0.,.001,.001,.19,.08,.08,-1.,0.,0.,0.);
 let p=vec3f(ground,1.);
 let size=vec2i(textureDimensions(mask));
 let st=vec2f(dot(gx,p),dot(gz,p))*vec2f(size)-.5;
 let px=length(fwidth(ground));
 let footprint=length(fwidth(st));
 let base=vec2i(floor(st));
 let f=fract(st);
 let hi=size-vec2i(1);
 var id=vec4i(0);
 for(var i=0;i<4;i++){
  let pos=clamp(base+vec2i(i%2,i/2),vec2i(0),hi);
  id[i]=i32(textureLoad(mask,pos,0).r*255.+.5);
 }
 var w=vec4f(1.-f.x,f.x,1.-f.x,f.x)*vec4f(1.-f.y,1.-f.y,f.y,f.y);
 var lip=1.;
 if(footprint<1.5 && (any(id!=id.xxxx)||id.x==6)){
  let wx=basis(f.x); let wy=basis(f.y);
  var dist=vec4f(0.);var verge=0.;var sand=0.;
  for(var y=0;y<4;y++){
   for(var x=0;x<4;x++){
    let pos=clamp(base+vec2i(x-1,y-1),vec2i(0),hi);
    let rg=textureLoad(mask,pos,0).rg;
    let k=i32(rg.r*255.+.5);
    let gain=wx[x]*wy[y]*rg.g*1.5;
    dist+=select(vec4f(0.),vec4f(gain),id==vec4i(k));
    verge+=select(-gain,gain,k==7||k==8);
    sand+=select(-gain,gain,k==6);
   }
  }
  if(any(id==vec4i(6))){
   lip-=.35*smoothstep(-.1,.12,sand)*(1.-smoothstep(.12,.58,sand))*(1.-smoothstep(.3,1.,footprint));
  }
  for(var i=1;i<4;i++){
   for(var j=0;j<i;j++){
    if(id[i]==id[j]){
     dist[i]=0.;w[j]+=w[i];w[i]=0.;break;
    }
   }
  }
  let aa=max(.09,footprint*.65);
  let hard=select(vec4f(0.),dist,(id==vec4i(7))|(id==vec4i(8)));
  let soft=dist-hard;
  let road=dot(hard,vec4f(1.));
  let both=road>0. && dot(soft,vec4f(1.))>0.;
  let scores=select(dist,soft,both);
  let top=max(max(scores.x,scores.y),max(scores.z,scores.w));
  if(top>0.){
   var coverage=1.-smoothstep(vec4f(0.),vec4f(min(top,aa)),top-scores);
   coverage/=dot(coverage,vec4f(1.));
   if(both){coverage=mix(coverage,hard/road,smoothstep(-aa,aa,verge));}
   w=mix(coverage,w,smoothstep(.42,1.5,footprint));
  }
 }
 var color=vec4f(0.);
 for(var i=0;i<4;i++){
  color+=w[i]*vec4f(palette[id[i]],strength[id[i]]);
 }
 let uv=mat2x2f(cuts.x,-cuts.y,cuts.y,cuts.x)*ground;
 var grain=noiseTurf(ground*.55)*.08*(1.-smoothstep(.7,3.,px));
 if(px<.3){grain+=noiseTurf(uv*vec2f(8.,5.))*.17*(1.-smoothstep(.04,.3,px));}
 if(px<.035){
  grain+=noiseTurf(uv*vec2f(97.,61.))*.35*(1.-smoothstep(.006,.035,px));
  if(color.a>0.){
   let blades=uv*select(vec2f(110.,55.),vec2f(58.,24.),color.a<.01);
   grain+=.48*(leaf(blades,px*35.)+leaf(mat2x2f(.8,.6,-.6,.8)*blades+12.,px*35.)-.12)*(1.-smoothstep(.003,.014,px));
  }
 }
 if(cuts.w>.5 && color.a>.01){
  let bands=smoothstep(vec2f(-.22),vec2f(.22),sin(uv*3.14159/cuts.z))-.5;
  grain+=(bands.x+select(0.,bands.y,cuts.w>1.5))*color.a*(1.-smoothstep(.3,1.2,px/cuts.z));
 }
 return color.rgb*lip*(1.+grain);
}
fn basis(x:f32)->vec4f{
 let y=1.-x;
 return vec4f(y*y*y,4.-6.*x*x+3.*x*x*x,4.-6.*y*y+3.*y*y*y,x*x*x)/6.;
}
fn fleck(p:vec2f)->f32{
 var q=fract(p.xyx*.1031);
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z)-.5;
}
fn noiseTurf(p:vec2f)->f32{
 let i=floor(p);
 let f=smoothstep(vec2f(0.),vec2f(1.),fract(p));
 return mix(mix(fleck(i),fleck(i+vec2f(1,0)),f.x),
  mix(fleck(i+vec2f(0,1)),fleck(i+1.),f.x),f.y);
}
fn leaf(p:vec2f,pixel:f32)->f32{
 let cell=floor(p);
 var q=fract(p)-.5;
 let tilt=fleck(cell);
 q.x+=tilt*.4+q.y*tilt*.6;
 q.y+=fleck(cell+37.)*.22;
 let px=max(.0001,pixel);
 let width=.095-.19*q.y;
 return (1.-smoothstep(width-px,width+px,abs(q.x)))*(1.-smoothstep(.26,.4,abs(q.y)))*(.5+q.y+tilt);
}
`);

export function prepareSurvey(object, material, gap) {
  if (!isSurveyTile(object)) return false;
  if (material.colorNode) return true;
  const shader = {
    uniforms: {},
    vertexShader: "#include <begin_vertex>",
    fragmentShader: "#include <color_fragment>",
  };
  material.onBeforeCompile(shader);
  const { surveyMap, gridX, gridZ, cuts, paints } = shader.uniforms;
  if (!surveyMap || paints?.value.length !== 10)
    throw Error("Unrecognized survey material");
  if (shader.fragmentShader.includes("pressureAt("))
    gap("WebGPU survey omits turf contact pressure");
  material.vertexColors = false;
  material.colorNode = paint(
    positionLocal.xz,
    texture(surveyMap.value),
    uniform(gridX.value),
    uniform(gridZ.value),
    uniform(cuts.value),
    ...paints.value.map((color) => uniform(color)),
  );
  return true;
}
