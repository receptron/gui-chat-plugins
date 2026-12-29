// WGSL equivalents of display/densityNoise.ts. Keep the lattice's integer
// arithmetic and octave rotation identical to the WebGL density functions.
export const volumeNoise = `
fn cell3(p:vec3f)->vec3f {
 var k=vec3u(p-65536.*floor(p/65536.))*1664525u+vec3u(1013904223u,747796405u,2891336453u);
 k+=k.yzx*k.zxy;
 k^=k>>vec3u(16);
 k+=k.yzx*k.zxy;
 return vec3f(k>>vec3u(8))/16777216.;
}
fn potentials(p:vec3f)->vec4f{
 let i=floor(p);
 let f=fract(p);
 let t=f*f*(3.-2.*f);
 let dt=6.*f*(1.-f);
 let a=cell3(i);let b=cell3(i+vec3f(1,0,0));
 let c=cell3(i+vec3f(0,1,0));let d=cell3(i+vec3f(1,1,0));
 let e=cell3(i+vec3f(0,0,1));let g=cell3(i+vec3f(1,0,1));
 let h=cell3(i+vec3f(0,1,1));let j=cell3(i+1.);
 let ab=mix(a,b,t.x);let cd=mix(c,d,t.x);
 let eg=mix(e,g,t.x);let hj=mix(h,j,t.x);
 let front=mix(ab,cd,t.y);let back=mix(eg,hj,t.y);
 let dx=dt.x*mix(mix(b-a,d-c,t.y),mix(g-e,j-h,t.y),t.z);
 let dy=dt.y*mix(cd-ab,hj-eg,t.z);
 let dz=dt.z*(back-front);
 return vec4f(mix(front,back,t.z).x,vec3f(dy.z-dz.y,dz.x-dx.z,dx.y-dy.x)/3.);
}
fn curlNoise(p:vec3f)->vec3f{return potentials(p).yzw;}
fn noise3D(p:vec3f)->f32{return potentials(p).x;}
fn worley3D(p:vec3f)->f32{
 var best=1.;
 for(var z=-1;z<=1;z++){for(var y=-1;y<=1;y++){for(var x=-1;x<=1;x++){
  let s=vec3f(vec3i(x,y,z));
  let d=s+cell3(floor(p)+s)-fract(p);
  best=min(best,dot(d,d));
 }}}
 return sqrt(best);
}
fn octaves(q:vec3f,kind:i32)->f32{
 var p=q;var sum=0.;var w=8./15.;
 for(var i=0;i<4;i++){
 let v=noise3D(p); let r=abs(2.*v-1.);
 sum+=w*select(select(r,1.-r,kind==1),v,kind==0);
 w*=.5;
 p=2.03*(mat3x3f(.8,.6,0.,-.48,.64,.6,.36,-.48,.8)*p)+vec3f(7,31,19);
 }
 return saturate(sum);
}
fn fbm(p:vec3f)->f32{return octaves(p,0);}
fn ridgeNoise(p:vec3f)->f32{return octaves(p,1);}
fn turbulence(p:vec3f)->f32{return octaves(p,2);}
`;
