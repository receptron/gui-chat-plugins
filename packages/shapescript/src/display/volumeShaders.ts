import { densityNoise } from "./densityNoise";
import { plumeFields } from "./plumeReplay";
import { densityInfo, normalizeDensity } from "../shapescript/glsl";
import type { VolumeSpec } from "../shapescript/types";

export const screenVertex = `
varying vec2 uvScreen;
void main(){uvScreen=uv; gl_Position=vec4(position.xy,0.,1.);}
`;

// A static 3D cache is advected with its parent density field. Store solar
// transmission at two optical scales, open sky and low-frequency fill.
export const bakeLight = `
precision highp sampler3D;
varying vec2 uvScreen;
uniform sampler3D field;
uniform float slice, opacityScale;
uniform vec3 dir;
float mass(vec3 p){
 if(any(greaterThan(abs(p-.5),vec3(.5))))return 0.;
 vec4 sampleValue=textureLod(field,p,0.);
 #ifdef CUSTOM_FIELD
 return dot(sampleValue.rg,vec2(32.,32./255.));
 #else
 return sampleValue.r;
 #endif
}
void main(){
 vec3 q=vec3(uvScreen,slice);
 float depth=0.,ds=.006;
 vec3 p=q;
 for(int i=0;i<16;i++){
   depth+=mass(p+.5*ds*dir)*ds*opacityScale;
   if(depth>42.) break;
   p+=ds*dir; ds*=1.32;
 }
 float cover=0.;
 for(int i=1;i<=6;i++)cover+=mass(q+vec3(0.,.01*float(i*i),0.));
 gl_FragColor=vec4(exp(-depth),exp(-.21*depth),exp(-.46*cover),exp(-.054*depth));
 #ifdef PACK_DENSITY
 gl_FragColor.a=mass(q);
 #endif
}
`;

const cameraCode = `
varying vec2 uvScreen;
uniform mat4 invProjection, eyeWorld;
uniform sampler2D depthMap;
vec3 viewAt(vec2 uv,float depth){
 vec4 q=invProjection*vec4(uv*2.-1.,depth*2.-1.,1.);
 return q.xyz/q.w;
}
float distanceAt(vec2 uv){
 float d=texture2D(depthMap,uv).x;
 return d>=1.?1.e9:length(viewAt(uv,d)-viewAt(uv,0.));
}
`;

const noise = `
float hash31(vec3 p){
 p=fract(p*vec3(.1031,.103,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);
}
float mistNoise(vec3 p){
 vec3 a=floor(p),b=fract(p);b=b*b*(3.-2.*b);
 vec3 e=vec3(1,0,0);
 return mix(mix(mix(hash31(a),hash31(a+e),b.x),mix(hash31(a+e.yxz),hash31(a+e.xxz),b.x),b.y),
 mix(mix(hash31(a+e.zyx),hash31(a+e.xzx),b.x),mix(hash31(a+e.zxx),hash31(a+1.),b.x),b.y),b.z);
}
`;

const metadata = new WeakMap<VolumeSpec, ReturnType<typeof densityInfo>>();
export function densitySignature(v: VolumeSpec) {
  if (!v.glsl) return undefined;
  const found = metadata.get(v);
  if (found) return found;
  const info = densityInfo(v.glsl);
  metadata.set(v, info);
  return info;
}
export const isCloud = (v: VolumeSpec) =>
  !["fog", "steam", "smoke"].includes(v.type) &&
  (!v.glsl || densitySignature(v)?.extended);

function densityFunction(source: string) {
  return normalizeDensity(source).replace("densityAt", "densityAt@");
}

// Use the identical advected input and box fade for cache and camera.
const customSample = `
float customDensity@(vec3 p){
 vec3 local=p-speed@*clock@;
 float rho=densityAt@(local,local/extent@+.5,extent@,controls@,clock@,seed@);
 if(isnan(rho)||isinf(rho))return 0.;
 vec3 d=abs(p/extent@);
 return clamp(rho,0.,32.)*(1.-smoothstep(.425,.5,max(max(d.x,d.y),d.z)));
}
`;
export function bakeDensity(source: string) {
  return `
 varying vec2 uvScreen;
 uniform float slice,clock0,seed0;
 uniform vec3 extent0,speed0;
 uniform vec4 controls0;
 ${densityNoise(source)}
 ${(densityFunction(source) + customSample).replaceAll("@", "0")}
 void main(){
 float r=customDensity0((vec3(uvScreen,slice)-.5)*extent0)/32.;
 // Linear two-channel encoding retains thin mist on RGBA8 targets.
 gl_FragColor=vec4(floor(r*255.)/255.,fract(r*255.),0.,1.);
 }`;
}

function medium(v: VolumeSpec, compact: boolean) {
  const baked = plumeFields.has(v);
  const extended = densitySignature(v)?.extended;
  const custom = v.glsl ? densityFunction(v.glsl) : "";
  const packed = compact && !custom;
  const sample = isCloud(v)
    ? `
 vec3 q=coord@(p);
 if(any(greaterThan(abs(q-.5),vec3(.5))))return;
 float rho=${custom ? "customDensity@(p)" : packed ? "textureLod(lightMap@,q,0.).a" : "textureLod(field@,q,0.).r"};
 if(rho<.0001)return;
 vec4 light=textureLod(lightMap@,q,0.);
 ${packed ? "light.a=pow(light.g,.054/.21);" : ""}
 float closeUp=1.-smoothstep(.2,1.5,length(point-eyeWorld[3].xyz)/extent@.y);
 vec3 flowUV=q-speed@*clock@/extent@*.5;
 ${
   custom
     ? ""
     : `if(rho<.98){
   vec3 f=textureLod(flowNoise,flowUV*8.,0.).rgb;
   rho=clamp(rho+turbulence@*rho*(1.-rho)*3.*(dot(f,vec3(.5,.3,.2))-.5),0.,1.);
 }`
 }
 float grain=closeUp*(textureLod(flowNoise,flowUV*19.,0.).r-.5)*turbulence@;
 ${custom ? "" : "rho*=1.+.28*grain;"}
 // Broad transport survives in the core. Restrict the forward lobe
 // to illuminated rims and suppress it in optically thin samples.
 float powder=1.-exp(-2.*rho);
 float rim=pow(max(0.,dot(sunDir,rayDir)),8.)*max(g@,0.);
 vec3 ambient=mix(vec3(.10,.14,.22),vec3(.48,.64,.91),light.b)*(.35+.65*light.a);
 vec3 direct=sunColor*(light.r*(.65+phase@*(.85+.42*powder)+rim*(1.-powder))+.51*light.g+.23*light.a);
 vec3 diffuse=sunColor*.22*powder*light.a*(1.-light.r);
 vec3 radiance=(ambient+direct+diffuse)*(1.+.19*grain);
 `
    : `
 vec3 q=p/extent@+.5;
 float edge=max(max(abs(q.x-.5),abs(q.y-.5)),abs(q.z-.5));
 ${
   baked
     ? "float rho=3.*textureLod(plume@,q,0.).r;"
     : custom
       ? extended
         ? "float rho=customDensity@(p);"
         : `float rho=densityAt@(p-speed@*clock@,controls@,clock@);
 if(isnan(rho)||isinf(rho))return;
 rho=clamp(rho,0.,32.);`
       : v.advection
         ? `
 // Backtrace the source footprint through a divergence-free lateral
 // velocity field. Integrate a fixed number of steps at any seek time.
 float rise=motion@.y+speed@.y;
 float age=min(12.,q.y*extent@.y/max(.001,rise));
 float dt=age*.25;
 float scale=max(.001,detail@.x);
 vec2 root=p.xz;
 for(int j=0;j<4;j++){
   float past=(float(j)+.5)*dt;
   float h=q.y*extent@.y-rise*past;
   float phase=(h-.7*rise*(clock@-past))/scale+detail@.z;
   vec2 curl=sin(root.yx/scale+vec2(phase,-1.37*phase));
   root-=dt*(speed@.xz+vec2(motion@.x*h,0.)+motion@.z*advection@*curl);
 }
 vec2 radial=root/extent@.xz;
 vec3 z=vec3(root.x,p.y-rise*clock@,root.y)/scale+detail@.z;
 float f=.68*mistNoise(z)+.24*mistNoise(z*2.2)+.08*mistNoise(z*5.3);
 float width=mix(1.,.45+.9*f,advection@);
 float rho=(.09+1.6*smoothstep(.2,.74,f))*exp(-q.y*detail@.y)*exp(-dot(radial,radial)*mix(150.,12.,q.y)/width);
 `
         : `
 vec3 local=p-speed@*clock@;
 local.y-=motion@.y*clock@;
 local.x+=motion@.x*p.y+motion@.z*sin(local.y+clock@);
 vec3 z=local/max(.001,detail@.x)+detail@.z;
 float f=.68*mistNoise(z)+.24*mistNoise(z*2.2)+.08*mistNoise(z*5.3);
 float rho=${v.type === "fog" ? "exp(-detail@.y*q.y*4.)*(.32+1.36*f)" : `(.12+1.32*smoothstep(.16,.74,f))*exp(-q.y*detail@.y)*exp(-dot(q.xz-.5,q.xz-.5)*mix(85.,8.,q.y))`};
 `
 }
 ${extended || baked ? "" : "rho*=1.-smoothstep(.425,.5,edge);"}
 if(rho<.0001)return;
 vec3 radiance=vec3(.60,.69,.80)+sunColor*(.45+phase@)*lightVisibility(point,extent@.y);
 ${v.localLights ? "radiance+=localGain@*pointRadiance(point,rayDir,g@,rho*sigma@);" : ""}
 `;
  return `
 uniform vec3 centre@,extent@,speed@,motion@,tint@,detail@;
 uniform float clock@,sigma@,scatter@,g@;
 ${baked ? "uniform sampler3D plume@;" : ""}
 ${v.advection ? "uniform float advection@;" : ""}
 ${v.localLights ? "uniform float localGain@;" : ""}
 uniform vec4 controls@;
 float phase@;
 ${custom}
 ${extended ? "uniform float seed@;" + customSample : ""}
 ${
   isCloud(v)
     ? `
 uniform float turbulence@;
 uniform sampler3D lightMap@;
 ${
   custom
     ? "vec3 coord@(vec3 p){return p/extent@+.5;}"
     : `
 ${packed ? "" : "uniform sampler3D field@;"}
 vec3 coord@(vec3 p){
  vec3 r=p/extent@;
  float t=clock@;
  vec3 offset=speed@*t/extent@;
  // Advect the detail within a fixed formation, preserving its silhouette.
  vec3 a=r*6.-offset*4.;
  vec3 curl=sin(a.zxy+sin(a.yzx*2.4+t*.19));
  vec3 flow=textureLod(flowNoise,a*.49+.08*curl+detail@.z,0.).rgb-.5;
  r+=turbulence@*.082*flow;
  r+=.021*curl+.009*sin(2.9*a.yzx+curl*2.);
  r.xz+=motion@.z*.19*vec2(r.z,-r.x)*sin(t*.37+r.y*5.);
  r.x-=motion@.x*r.y*.23;
  r.y-=.035*sin(motion@.y*t+a.x*.5);
  return r+.5;
 }
 `
 }
 float shadow@(vec3 p){
   vec2 h=intersectBox(p,sunDir,centre@,extent@);
   if(h.x>=h.y)return 1.;
   vec3 q=coord@(p+sunDir*(h.x+.02*(h.y-h.x))-centre@);
   return mix(1.,textureLod(lightMap@,clamp(q,.0,1.),0.).r,.36*smoothstep(.01,.18,(h.y-h.x)/extent@.y));
 }
 `
     : ""
 }
 void add@(vec3 point,inout vec3 source,inout float extinction){
 vec3 p=point-centre@;
 ${sample}
 float s=sigma@*rho;
 extinction+=s;
 source+=s*scatter@*tint@*radiance;
 }
 `;
}

const localShader = `
 uniform int localCount;
 uniform vec4 localPosition[2], localPower[2];
 vec3 pointRadiance(vec3 point,vec3 ray,float g,float extinction){
   vec3 result=vec3(0.);
   for(int j=0;j<2;j++){
     if(j>=localCount)break;
     vec3 delta=localPosition[j].xyz-point;
     float d=length(delta),reach=localPosition[j].w;
     if(reach>0. && d>=reach)continue;
     float attenuation=1./max(.04,pow(max(.001,d),localPower[j].w));
     if(reach>0.){
       float edge=1.-pow(d/reach,4.);
       attenuation*=edge*edge;
     }
     float mu=dot(ray,delta)/max(.001,d);
     float phase=min(7.,.07957747*(1.-g*g)/pow(max(.001,1.+g*g-2.*g*mu),1.5));
     // Approximate transmittance on the light leg using local extinction.
     result+=localPower[j].rgb*(attenuation*phase*exp(-d*extinction));
   }
   return result;
 }
`;
// Partition the ray at all box boundaries before integrating. Empty gaps
// cost no steps, overlapping media contribute to one extinction coefficient.
export function traceShader(volumes: readonly VolumeSpec[], compact = false) {
  const each = (fn: (v: VolumeSpec) => string) =>
    volumes.map((v, i) => fn(v).replaceAll("@", String(i))).join("\n");
  const count = volumes.length * 2;
  return `
 precision highp sampler3D;
 ${cameraCode}
 ${noise}
 uniform sampler3D flowNoise;
 uniform vec3 sunDir;
 uniform float jitter,feedback;
 uniform sampler2D past;
 uniform mat4 previousClip,currentClip;
 // Short screen-space sun rays. Offscreen blockers remain unknown.
 float lightVisibility(vec3 point,float height){
  float visibility=1.;
  for(int i=1;i<=4;i++){
   vec4 h=currentClip*vec4(point+sunDir*height*(.021*float(i*i)),1.);
   if(h.w<=0.)break;
   vec3 q=.5+.5*h.xyz/h.w;
   if(any(greaterThan(abs(q-.5),vec3(.5))))break;
   float z=texture2D(depthMap,q.xy).r;
   if(z<q.z && length(viewAt(q.xy,z)-viewAt(q.xy,q.z))<height*1.5) visibility*=.36;
  }
  return visibility;
 }
 uniform int budget,volumePass;
 uniform vec4 entryPlane;
 vec3 sunColor;
 vec2 intersectBox(vec3 o,vec3 d,vec3 c,vec3 span){
  vec3 inv=1./mix(vec3(1.e-7),d,greaterThan(abs(d),vec3(1.e-7)));
  vec3 mid=(c-o)*inv,r=.5*span*abs(inv),a=mid-r,b=mid+r;
  return vec2(max(0.,max(a.x,max(a.y,a.z))),min(b.x,min(b.y,b.z)));
 }
 vec3 rayDir;
 ${volumes.some((v) => v.localLights) ? localShader : ""}
 ${densityNoise(volumes.map((v) => v.glsl ?? "").join("\n"))}
 ${each((v) => medium(v, compact))}
 void main(){
 // Oblique mirror projections can put mid-depth past infinity. Form
 // the ray before dividing by w so it still points into the scene.
 vec4 nearH=invProjection*vec4(uvScreen*2.-1.,-1.,1.);
 vec4 delta=invProjection[2];
 vec3 o=(eyeWorld*vec4(nearH.xyz/nearH.w,1.)).xyz;
 vec3 d=mat3(eyeWorld)*normalize(delta.xyz*nearH.w-nearH.xyz*delta.w);
 float stopAt=distanceAt(uvScreen);
 // The main pass already integrates media in front of a refracting sheet.
 float front=dot(entryPlane,vec4(o,1.));
 float approach=-dot(entryPlane.xyz,d);
 float enter=front<=0.?0.:(approach>1.e-6?front/approach:stopAt);
 rayDir=d;
 float mu=dot(sunDir,d);
 sunColor=mix(vec3(1.,.38,.12),vec3(1.,.96,.88),smoothstep(.01,.38,sunDir.y))*smoothstep(-.13,.04,sunDir.y);
 float edges[${count}];
 int k=0;
 float shadow=1.;
 ${each(
   (v) => `
 vec2 hit@=intersectBox(o,d,centre@,extent@);
 hit@.x=max(enter,hit@.x);
 hit@.y=min(stopAt,hit@.y);
 if(hit@.x>=hit@.y)hit@=vec2(0.);
 edges[k++]=hit@.x;edges[k++]=hit@.y;
 phase@=min(7.,.23*(1.-g@*g@)/pow(max(.001,1.+g@*g@-2.*g@*mu),1.5));
 ${isCloud(v) ? "if(volumePass!=2&&stopAt<1.e9&&sunDir.y>0.)shadow*=shadow@(o+d*stopAt);" : ""}
 `,
 )}
 if(volumePass==1){gl_FragColor=vec4(0.,0.,0.,shadow);return;}
 for(int i=1;i<${count};i++)for(int j=i;j>0;j--){
   if(edges[j]>=edges[j-1])break;
   float t=edges[j];edges[j]=edges[j-1];edges[j-1]=t;
 }
 vec3 sum=vec3(0.);float trans=1.,moment=0.;
 float offset=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837)))+jitter);
 for(int j=1;j<${count};j++){
  float lo=edges[j-1],hi=edges[j],mid=.5*(lo+hi);
  if(hi<=lo)continue;
  float stepLen=1.e30;
  ${each(
    () => `bool active@=mid>hit@.x&&mid<hit@.y;
  if(active@)stepLen=min(stepLen,(hit@.y-hit@.x)/float(budget));`,
  )}
  if(stepLen>1.e29)continue;
  float steps=ceil((hi-lo)/max(stepLen,1.e-7));
  float ds=(hi-lo)/max(1.,steps);
  for(int i=0;i<192;i++){
   if(float(i)>=steps||trans<.003)break;
   vec3 point=o+d*(lo+ds*(float(i)+offset));
   vec3 source=vec3(0.); float extinction=0.;
   ${each(() => `if(active@)add@(point,source,extinction);`)}
   if(extinction>0.){
     float a=1.-exp(-ds*extinction);
     moment+=trans*a*dot(point-o,d);sum+=trans*a*(source/extinction);trans*=1.-a;
   }
  }
 }
 // Project the centroid of the scattered light into the previous
 // camera. Reject disocclusions and clamp history in linear HDR.
 vec4 value=vec4(sum,trans*shadow);
 if(feedback>0.&&trans<.999){
  vec4 h=previousClip*vec4(o+d*(moment/(1.-trans)),1.);
  if(h.w>0.&&all(lessThan(abs(h.xy),vec2(h.w)))){
   vec4 old=texture2D(past,.5+.5*h.xy/h.w);
   float w=feedback*(1.-smoothstep(.035,.18,abs(value.a-old.a)));
   vec4 limit=vec4(.07+.12*value.rgb,.06);
   value=mix(value,clamp(old,value-limit,value+limit),w);
  }
 }
 gl_FragColor=value;
 }`;
}

export const compositeShader = `
${cameraCode}
uniform sampler2D sceneColor, atmosphere;
uniform vec2 grid;
void main(){
 vec2 p=uvScreen*grid-.5,f=fract(p);
 float ref=distanceAt(uvScreen);
 vec4 total=vec4(0.);
 float weight=0.;
 for(int i=0;i<4;i++){
  vec2 corner=vec2(i%2,i/2);
  vec2 uv=(floor(p)+corner+.5)/grid;
  vec2 w=mix(1.-f,f,corner);
  float diff=abs(distanceAt(uv)-ref)/max(.001,ref);
  float k=w.x*w.y*exp(-60.*diff);
  total+=texture2D(atmosphere,uv)*k;weight+=k;
 }
 vec4 a=weight>.00001?total/weight:vec4(0.,0.,0.,1.);
 vec4 base=texture2D(sceneColor,uvScreen);
 gl_FragColor=vec4(a.rgb+a.a*base.rgb,1.-(1.-base.a)*a.a);
}
`;
