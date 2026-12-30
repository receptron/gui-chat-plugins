export const kernel = `
struct Node{lo:vec3f,skip:f32,hi:vec3f,leaf:f32}
struct Triangle{
 a:vec3f, metal:f32,e:vec3f,rough:f32,f:vec3f,glass:f32,
 u:vec3f,ior:f32,v:vec4f,w:vec4f,base:vec4f,glow:vec4f
}
struct Light{p:vec3f,kind:f32,rgb:vec4f,x:vec4f,y:vec4f}
struct Params{eye:vec4f,x:vec4f,y:vec4f,z:vec4f,bg:vec4f,ambient:vec4f,dims:vec4u}
struct Hit{t:f32,id:u32,u:f32,v:f32}
@group(0) @binding(0) var<storage,read> nodes:array<Node>;
@group(0) @binding(1) var<storage,read> tris:array<Triangle>;
@group(0) @binding(2) var<storage,read> lights:array<Light>;
@group(0) @binding(3) var<storage,read_write> pixels:array<vec4f>;
@group(0) @binding(4) var<uniform> cfg:Params;
var<private> seed:u32;
fn rnd()->f32{
 seed=seed*747796405u+2891336453u;
 let w=((seed>>((seed>>28u)+4u))^seed)*277803737u;
 return f32(((w>>22u)^w)>>8u)/16777216.;
}
fn intersectScene(o:vec3f,d:vec3f,far:f32,shadow:bool)->Hit{
 var hit=Hit(far,0xffffffffu,0.,0.);
 let inv=1./select(d,vec3f(1e-20),abs(d)<vec3f(1e-20));
 var i=0u;
 while(i<arrayLength(&nodes)){
   let node=nodes[i];
   let a=(node.lo-o)*inv;let b=(node.hi-o)*inv;
   let l=min(a,b);let h=max(a,b);
   if(max(max(l.x,l.y),max(l.z,0.))>min(min(h.x,h.y),min(h.z,hit.t))){
      i=u32(node.skip);continue;
   }
   i++;
   let packed=u32(node.leaf);
   for(var k=0u;k<packed%8u;k++){
     let id=packed/8u+k;
     let tri=tris[id];
     let p=cross(d,tri.f);let det=dot(tri.e,p);
     if(abs(det)<1e-10){continue;}
     let s=o-tri.a;let u=dot(s,p)/det;
     if(u<0.||u>1.){continue;}
     let q=cross(s,tri.e); let v=dot(d,q)/det;
     if(v<0.||u+v>1.){continue;}
     let t=dot(tri.f,q)/det;
     if(t>1e-5&&t<hit.t){hit=Hit(t,id,u,v);if(shadow){return hit;}}
   }
 }
 return hit;
}
fn hemisphere(n:vec3f)->vec3f{
 let a=rnd()*6.2831853;let r=rnd();
 let x=normalize(cross(n,select(vec3f(0,1,0),vec3f(1,0,0),abs(n.y)>.9)));
 return sqrt(r)*(x*cos(a)+cross(n,x)*sin(a))+sqrt(1.-r)*n;
}
fn direct(o:vec3f,n:vec3f)->vec3f{
 let count=cfg.dims.z;
 if(count==0u){return vec3f(0);}
 let light=lights[min(u32(rnd()*f32(count)),count-1u)];
 let area=cross(light.x.xyz,light.y.xyz);
 var dir=light.p;var dist=1e20;var power=f32(count);
 if(light.kind>0.){
   dir=dir+(rnd()-.5)*light.x.xyz+(rnd()-.5)*light.y.xyz-o;
   dist=max(1e-4,length(dir));dir/=dist;
   power/=dist*dist;
   if(light.kind==2.){power*=max(0.,dot(dir,area));}
 }
 let c=power*dot(n,dir)/3.14159265;
 if(c<=0.||intersectScene(o,dir,dist-1e-4,true).id!=0xffffffffu){return vec3f(0);}
 return light.rgb.xyz*c;
}
fn samplePath(pixel:vec2u)->vec3f{
 let uv=2.*(vec2f(pixel)+vec2f(rnd(),rnd()))/vec2f(cfg.dims.xy)-1.;
 var dir=normalize(cfg.z.xyz+cfg.x.xyz*uv.x-cfg.y.xyz*uv.y);
 var o=cfg.eye.xyz;
 var weight=vec3f(1.);var sum=vec3f(0);var spec=false;
 for(var depth=0u;depth<6u;depth++){
   let hit=intersectScene(o,dir,1e20,false);
   if(spec){
     // Reflections and refractions may see a rectangular emitter directly.
     var nearest=hit.t;var emission=vec3f(0);
     for(var i=0u;i<cfg.dims.z;i++){
       let l=lights[i];if(l.kind!=2.){continue;}
       let x=l.x.xyz;let y=l.y.xyz;let norm=cross(x,y);
       let den=dot(norm,dir);if(den<=0.){continue;}
       let t=dot(norm,l.p-o)/den;let r=o+dir*t-l.p;
       if(t>0.&&t<nearest&&abs(dot(r,x))<.5*dot(x,x)&&abs(dot(r,y))<.5*dot(y,y)){nearest=t;emission=l.rgb.xyz;}
     }
     if(nearest<hit.t){sum+=weight*emission;break;}
   }
   if(hit.id==0xffffffffu){
     sum+=weight*select(cfg.ambient.xyz,cfg.bg.xyz,depth==0u);break;
   }
   let m=tris[hit.id];
   let smoothN=normalize(m.u*(1.-hit.u-hit.v)+m.v.xyz*hit.u+m.w.xyz*hit.v);
   let face=normalize(cross(m.e,m.f));
   let outward=select(-face,face,dot(face,smoothN)>0.);
   let inside=dot(dir,outward)>0.;
   let g=select(outward,-outward,inside);
   let n=select(smoothN,-smoothN,inside);
   let p=o+dir*hit.t;let eps=max(.00004,length(p)*.00001);
   o=p+g*eps;
   sum+=weight*m.glow.xyz;
   spec=true;
   if(m.glass>0.&&rnd()<m.glass){
     let f=(1.-m.ior)/(1.+m.ior);
     let fres=f*f+(1.-f*f)*pow(clamp(1.+dot(dir,n),0.,1.),5.);
     let through=refract(dir,n,select(1./m.ior,m.ior,inside));
     if(dot(through,through)>.1&&rnd()>fres){
       dir=through;o=p-g*eps;if(!inside){weight*=m.base.xyz;}
     }else{dir=reflect(dir,n);}
   }else if(m.metal>0.&&rnd()<m.metal){
     let reflected=reflect(dir,n);
     dir=normalize(mix(reflected,hemisphere(n),m.rough*m.rough));
     if(dot(dir,g)<0.){break;}
     weight*=m.base.xyz;
   }else{
     weight*=m.base.xyz;
     sum+=weight*direct(o,n);
     spec=false;dir=hemisphere(n);
     if(dot(dir,g)<0.){break;}
   }
   if(depth>=2u){
      let chance=clamp(max(weight.x,max(weight.y,weight.z)),.1,.95);
      if(rnd()>=chance){break;}weight/=chance;
   }
 }
 return sum;
}
@compute @workgroup_size(8,8)
fn run(@builtin(global_invocation_id) gid:vec3u){
 let p=gid.xy+vec2u(u32(cfg.eye.w),u32(cfg.x.w));
 if(any(p>=cfg.dims.xy)){return;}
 let idx=p.y*cfg.dims.x+p.x;
 var rgb=pixels[idx].xyz;
 for(var j=0u;j<u32(cfg.y.w);j++){
  seed=idx*3266489917u+(cfg.dims.w+j)*668265263u+1u;
  rgb+=samplePath(p);
 }
 pixels[idx]=vec4f(rgb,1.);
}
`;
