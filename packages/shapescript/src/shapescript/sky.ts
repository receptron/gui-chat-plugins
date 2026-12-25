import * as THREE from "three";
import type { Expression, SceneField } from "./types";
import { scatterRandom } from "./scatter";

export type SkyKind = "sky" | "clouds" | "rainbow";
const skies = new WeakMap<THREE.Object3D, Atmosphere>();
const forms = ["cumulus", "cirrus", "cirrocumulus"];
interface Layer {
  center: THREE.Vector3;
  span: THREE.Vector3;
  wind: THREE.Vector3;
  offset: THREE.Vector3;
  settings: THREE.Vector4;
}
export class Atmosphere {
  sun = new THREE.Vector3(-0.45, 0.35, -1).normalize();
  ibl = 0;
  aurora = new THREE.Vector2();
  curtain = new THREE.Vector4();
  shimmer = new THREE.Vector4();
  folds = [0, 0, 0, 0, 0];
  night = new THREE.Vector4();
  starOffset = new THREE.Vector3();
  bow = new THREE.Vector2();
  /** `horizon` and `zenith`: the script's own colours for the sky. `mid` is
   *  a third colour and how far up it stands (0 the horizon, 1 overhead);
   *  without one it is the halfway colour at .5, which is a straight line. */
  gradient?: {
    horizon: THREE.Vector3;
    zenith: THREE.Vector3;
    mid: THREE.Vector4;
  };
  layers: Layer[] = [];
  private seen = new Set<string>();
  attach(group: THREE.Object3D) {
    if (this.seen.has("rainbow") && !this.seen.has("sun"))
      this.sun.set(0, 0.24, 1).normalize();
    skies.set(group, this);
  }
  add(
    kind: SkyKind,
    fields: SceneField[],
    read: (name: string, value: Expression, count: number) => number[],
  ) {
    if (kind !== "clouds" && this.seen.has(kind))
      throw Error("Only one " + kind + " block");
    this.seen.add(kind);
    const values = new Map<string, Expression>();
    for (const { name, value } of fields) {
      if (values.has(name)) throw Error(kind + " duplicate " + name);
      values.set(name, value);
    }
    function take(name: string) {
      const field = values.get(name);
      values.delete(name);
      return field;
    }
    function done() {
      if (values.size)
        throw Error(kind + " unknown field " + values.keys().next().value);
    }
    function numbers(name: string, ...defaults: number[]) {
      const field = take(name);
      const v = field ? read(name, field, defaults.length) : defaults;
      if (
        v.length !== defaults.length ||
        v.some((n) => !Number.isFinite(n) || Math.abs(n) > 10000)
      )
        throw Error(kind + " invalid " + name);
      return v;
    }
    const vector = (name: string, x: number, y: number, z: number) =>
      new THREE.Vector3().fromArray(numbers(name, x, y, z));
    function scalar(name: string, fallback: number, min = 0, max = 1) {
      const n = Number(numbers(name, fallback)[0]);
      if (n < min || n > max) throw Error(kind + " invalid " + name);
      return n;
    }
    function colour(name: string) {
      const field = take(name);
      if (!field) return;
      const expected =
        kind + " " + name + " takes three finite numbers R G B from 0 to 4";
      let v: number[];
      try {
        v = read(name, field, 3);
      } catch (error) {
        throw Error(
          expected + (error instanceof Error ? ": " + error.message : ""),
          { cause: error },
        );
      }
      if (
        v.length !== 3 ||
        v.some((n) => !Number.isFinite(n) || n < 0 || n > 4)
      )
        throw Error(expected);
      return new THREE.Vector3().fromArray(v);
    }
    if (kind === "sky") {
      const horizon = colour("horizon");
      const zenith = colour("zenith");
      const mid = colour("mid");
      if (horizon || zenith || mid || values.has("midheight")) {
        if (!horizon || !zenith)
          throw Error("sky gradient needs both horizon and zenith");
        if (!mid && values.has("midheight"))
          throw Error("sky midHeight needs a mid colour");
        const at = mid ? scalar("midheight", 0.35, 0.02, 0.98) : 0.5;
        const stop = mid ?? horizon.clone().lerp(zenith, 0.5);
        this.gradient = {
          horizon,
          zenith,
          mid: new THREE.Vector4(stop.x, stop.y, stop.z, at),
        };
      }
      this.ibl = scalar("ibl", 0, 0, 8);
      // The parser flattens aurora { … } into "aurora." names after a marker.
      const block = take("aurora.");
      if (block && values.has("aurora")) throw Error("sky duplicate aurora");
      this.aurora.x = block
        ? scalar("aurora.intensity", 1, 0, 3)
        : scalar("aurora", 0, 0, 3);
      const curtains = scalar("aurora.curtains", 3, 1, 5);
      if (!Number.isInteger(curtains))
        throw Error("sky aurora.curtains must be an integer");
      this.curtain.set(
        curtains,
        scalar("aurora.altitude", 0.3, 0.05, 1),
        scalar("aurora.spread", 1, 0.2, 3),
        scalar("aurora.turbulence", 0.5, 0, 2),
      );
      const dark =
        this.aurora.x > 0 || values.has("stars") || values.has("milkyway");
      // A sky of the script's own colours has no stars it did not ask for,
      // wherever its sun is.
      const plain = !!this.gradient && !dark;
      const band = scalar(
        "milkyway",
        values.has("stars") || plain ? 0 : 1,
        0,
        4,
      );
      if (values.has("sun") || dark) this.seen.add("sun");
      const sun = vector("sun", -0.45, dark ? -0.55 : 0.35, -1);
      const seed = scalar("seed", 42, -10000, 10000);
      if (!Number.isInteger(seed)) throw Error("sky seed must be an integer");
      const rng = scatterRandom(seed);
      this.starOffset.set(rng() * 48, rng() * 48, rng() * 48);
      const fold = scalar("aurora.seed", seed, -10000, 10000);
      if (!Number.isInteger(fold))
        throw Error("sky aurora.seed must be an integer");
      this.shimmer.set(
        scalar("aurora.rays", 0.7, 0, 2),
        scalar("aurora.speed", 1, 0, 4),
        Math.PI * scalar("aurora.azimuth", 0, -2, 2),
        scatterRandom(fold)() * 48,
      );
      this.folds = curtainFolds(this.shimmer.w);
      this.night.set(
        scalar("stars", plain ? 0 : 1, 0, 4),
        band,
        Math.PI * scalar("tilt", 0.22, -2, 2),
        Math.PI * scalar("azimuth", 0, -2, 2),
      );
      if (!sun.lengthSq()) throw Error("sky sun needs a direction");
      this.sun = sun.normalize();
      const end = this.aurora.x ? scalar("duration", 12, 0.001, 300) : 0;
      done();
      if (end)
        return {
          end,
          seek: (t: number) => {
            this.aurora.y = Math.min(t, end);
          },
        };
      return;
    }
    if (kind === "rainbow") {
      this.bow.set(scalar("intensity", 0.75, 0, 3), scalar("secondary", 0));
      done();
      return;
    }
    if (this.layers.length >= 3) throw Error("Use up to three clouds blocks");
    const type = take("type");
    const form = type
      ? forms.indexOf(
          type.type === "identifier"
            ? type.name
            : type.type === "string"
              ? type.value
              : "",
        )
      : 0;
    if (form < 0) throw Error("clouds type cumulus, cirrus or cirrocumulus");
    const seed = scalar("seed", 42, -10000, 10000);
    if (!Number.isInteger(seed)) throw Error("clouds seed must be an integer");
    const random = scatterRandom(seed);
    const span = vector("size", 40, form === 0 ? 7 : 2, 22);
    if (Math.min(...span.toArray()) <= 0)
      throw Error("clouds size must be positive");
    const offset = new THREE.Vector3();
    const origin = new THREE.Vector3(
      random() * 48,
      random() * 48,
      random() * 48,
    );
    const wind = vector("wind", 0.28, 0, 0.04);
    const end = scalar("duration", 12, 0.001, 300);
    const layer = {
      center: vector("position", 0, form === 0 ? 6 : 10, -14),
      span,
      wind,
      offset,
      settings: new THREE.Vector4(
        form,
        scalar("coverage", 0.54),
        scalar("density", 0.75, 0, 3),
        0,
      ),
    };
    done();
    this.layers.push(layer);
    const seek = (t: number) => {
      offset.copy(origin).addScaledVector(wind, -Math.min(t, end));
      layer.settings.w = Math.min(t, end) * 0.035;
    };
    seek(0);
    return { end, seek };
  }
}

// The atmosphere lives beside the display, outside the model's bounds and exports.
// One number per curtain, from the phase the shader also derives. A GPU's sin
// of a large argument differs between drivers and this hash magnifies that, so
// it is made here, in the single precision the shader would have used.
export function curtainFolds(phase: number) {
  const f = Math.fround;
  return Array.from({ length: 5 }, (_, k) => {
    const id = f(f(phase) + f(k * 7.31));
    const x = f(f(Math.sin(f(id * f(12.99)))) * f(43758.5));
    return f(x - Math.floor(x));
  });
}

/** Where a built scene's aurora stands, as its `azimuth` came to after the
 *  script was evaluated: radians from -Z toward +X. Undefined without a sky
 *  that draws one. Reads the numbers only: nothing is made for a GPU. */
export function auroraAzimuthOf(source: THREE.Object3D): number | undefined {
  const air = skies.get(source);
  return air && air.aurora.x > 0 ? air.shimmer.z : undefined;
}

export function skyOf(source: THREE.Object3D) {
  const air = skies.get(source);
  if (!air) return;
  const random = scatterRandom(3821);
  const volume = new THREE.Data3DTexture(
    Uint8Array.from({ length: 64 ** 3 }, () => random() * 256),
    64,
    64,
    64,
  );
  volume.format = THREE.RedFormat;
  volume.wrapS = volume.wrapT = volume.wrapR = THREE.RepeatWrapping;
  volume.minFilter = volume.magFilter = THREE.LinearFilter;
  volume.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NoBlending,
    // (Without a gradient the shader and its uniforms are what they were.)
    defines: {
      LAYERS: air.layers.length,
      ...(air.gradient ? { GRADIENT: 1 } : {}),
    },
    uniforms: {
      ...(air.gradient
        ? {
            gradHorizon: { value: air.gradient.horizon },
            gradZenith: { value: air.gradient.zenith },
            gradMid: { value: air.gradient.mid },
          }
        : {}),
      sun: { value: air.sun },
      aurora: { value: air.aurora },
      curtain: { value: air.curtain },
      shimmer: { value: air.shimmer },
      folds: { value: air.folds },
      night: { value: air.night },
      starOffset: { value: air.starOffset },
      bow: { value: air.bow },
      layers: { value: air.layers },
      volume: { value: volume },
    },
    vertexShader: `
      varying vec3 ray;
      void main(){
        vec2 p=position.xy;
        // Oblique clipping of the sea's mirrored camera changes only row 3.
        vec2 slope=(p+vec2(projectionMatrix[2]))/vec2(projectionMatrix[0].x,projectionMatrix[1].y);
        ray=vec3(slope,-1.)*mat3(viewMatrix);
        gl_Position=vec4(p,1.,1.);
      }`,
    fragmentShader: skyShader,
  });
  const object = new THREE.Mesh(geometry, material);
  object.userData.skipProbe = true;
  object.frustumCulled = false;
  object.renderOrder = -10000;
  return {
    object,
    dispose() {
      material.dispose();
      volume.dispose();
      geometry.dispose();
    },
  };
}

// Capture once in world space. Water still draws live moving clouds.
export function captureSky(
  source: THREE.Object3D,
  renderer: THREE.WebGLRenderer,
) {
  const strength = skies.get(source)?.ibl;
  if (!strength) return;
  const sky = skyOf(source);
  if (!sky) return;
  const room = new THREE.Scene();
  sky.object.material.defines.PROBE = 1;
  room.add(sky.object);
  const generator = new THREE.PMREMGenerator(renderer);
  try {
    const target = generator.fromScene(room, 0, 0.1, 100, { size: 128 });
    return {
      strength,
      texture: target.texture,
      dispose: () => target.dispose(),
    };
  } finally {
    generator.dispose();
    sky.dispose();
  }
}
const skyShader = `
varying vec3 ray;
uniform vec3 sun;
uniform vec2 bow;
uniform highp sampler3D volume;
float n(vec3 p){
  vec3 f=fract(p);
  return texture(volume,(floor(p)+f*f*(3.-2.*f)+.5)/64.).r;
}

uniform vec2 aurora;
uniform vec4 curtain,shimmer;
uniform float folds[5];
// Every sight line crosses each thin winding sheet once, at a distance known
// in closed form, so a curtain costs five noise reads and no march.
vec3 curtains(vec3 rd,float footprint){
  vec3 light=vec3(0.);
  if(rd.y<.02)return light;
  float t=aurora.y*shimmer.y,T=curtain.w;
  for(int i=0;i<5;i++){
    float k=float(i);
    if(k>=curtain.x)break;
    float id=shimmer.w+k*7.31;
    float hash=folds[i];
    float a=shimmer.z+curtain.z*.8*(hash-.5);
    vec2 dir=vec2(sin(a),-cos(a));
    float f=dot(rd.xz,dir);
    if(f<.02)continue;
    // u runs along the arc, z is the sheet's distance there.
    float u=dot(rd.xz,vec2(-dir.y,dir.x))/f;
    float act=n(vec3(u*1.6-t*.06+id,id+11.,t*.07));
    float m=u+T*(act-.5);
    vec3 wave=vec3(1.1,3.4,8.9)*(.8+.4*hash);
    vec3 ph=wave*m+id*vec3(1.7,2.9,4.3)+t*vec3(.11,-.17,.29);
    vec3 amp=T*vec3(.5,.24,.08);
    float z=max(.35,1.+dot(amp,sin(ph)));
    float dz=dot(amp*wave,cos(ph));
    // A sheet seen along its own surface is brighter: the fold's edge.
    float fold=min(3.5,length(vec2(z+u*dz,dz))*sqrt(1.+u*u)/z);
    float h=curtain.y*pow(.7,k);
    float x=rd.y/f*z/h-1.;
    if(x<-.5)continue;
    // Rays follow field lines that lean and fan a little with height.
    float s=u+h*min(x,1.5)*(.2*sin(u*1.7+id*3.)+.4*T*(act-.5));
    float grain=footprint*(1.+u*u);
    float coarse=n(vec3(s*9.+id,id,t*.12));
    float mid=mix(n(vec3(s*34.-t*.2,id+3.,t*.35)),.5,smoothstep(.2,.8,grain*34.));
    float fine=mix(n(vec3(s*110.+t*.5,id+7.,t*1.3)),.5,smoothstep(.2,.8,grain*110.));
    float ray=mid*(.45+.9*fine);
    float len=(.25+1.1*coarse)*max(shimmer.x,.05);
    float up=max(x,0.);
    float e=exp(min(x,0.)*38.)*(exp(-up*(7.+10.*act))*(.55+.6*mid)+.42*exp(-up/len)*mix(1.,3.*ray*ray,min(shimmer.x,1.)));
    vec3 green=vec3(.16,1.,.3);
    vec3 c=mix(green,vec3(.5,.2,1.05),smoothstep(.15,1.1,x)*(.3+.7*coarse))*e;
    float hem=(x+.04)*40.;
    c+=vec3(1.3,.08,.75)*exp(-hem*hem)*smoothstep(.55,.85,act)*mid;
    c+=green*.05*exp(min(x,0.)*12.-up*2.5);
    light+=c*fold*(.3+1.1*act)*pow(.82,k)*exp(-u*u/(2.6*curtain.z*curtain.z))*smoothstep(.02,.2,f);
  }
  light*=.5*smoothstep(.03,.16,rd.y);
  return light/(1.+.35*max(light.r,max(light.g,light.b)));
}
#ifdef GRADIENT
uniform vec3 gradHorizon,gradZenith;
uniform vec4 gradMid;
// Straight lines between the stops, over elevation as a fraction of the way
// up. Below the horizon is the horizon's colour.
vec3 skyGradient(float y){
  float h=asin(clamp(y,0.,1.))*.63661977;
  return h<gradMid.w?mix(gradHorizon,gradMid.rgb,h/gradMid.w)
    :mix(gradMid.rgb,gradZenith,(h-gradMid.w)/(1.-gradMid.w));
}
#endif
uniform vec4 night;
uniform vec3 starOffset;
// A 3D lattice sampled on the unit sphere avoids seams and pole pinching.
vec3 stars(vec3 rd,float scale,float footprint){
  vec3 p=rd*scale+starOffset;
  vec3 id=floor(p);
  vec3 h=fract(id*vec3(.1031,.1030,.0973));
  h+=dot(h,h.yxz+33.33);
  h=fract((h.xxy+h.yxx)*h.zyx);
  vec3 delta=fract(p)-(.18+.64*h);
  float r2=dot(delta,delta);
  float lum=pow(n(id),14.);
  float radius=.043+.044*lum;
  float w2=radius*radius+min(.04,.23*footprint*footprint*scale*scale);
  float core=exp(-r2/w2)*radius*radius/w2;
  vec3 color=mix(vec3(.48,.7,1.),vec3(1.,.72,.48),h.z);
  return color*((.14+3.4*lum)*core+.23*lum*exp(-r2*29.));
}
float dust(vec3 p){
  return .44*n(p)+.26*n(p*2.1)+.16*n(p*4.3)+.09*n(p*9.)+.05*n(p*21.);
}
vec3 nightSky(vec3 rd,float footprint){
  float y=max(rd.y,0.);
  vec3 sky=vec3(.001,.002,.009)+vec3(.013,.035,.079)*exp(-4.*y)
    +vec3(.085,.031,.012)*exp(-18.*y);
#ifdef GRADIENT
  sky=skyGradient(rd.y);
#endif
  float clearAir=smoothstep(.005,.19,y);
  vec3 d=vec3(cos(night.w)*rd.x+sin(night.w)*rd.z,rd.y,
              -sin(night.w)*rd.x+cos(night.w)*rd.z);
  vec3 core=normalize(vec3(0.,.35,-1.));
  vec3 pole=cross(vec3(1.,0.,0.),core)*cos(night.z)-vec3(1.,0.,0.)*sin(night.z);
  float lat=dot(d,pole);
  vec3 p=d*9.+starOffset;
  float warp=dust(p*.75)-.5;
  float band=lat+.16*warp;
  float bulge=pow(max(0.,dot(core,d)),12.);
  float grain=dust(p*3.+warp*2.);
  float emission=exp(-band*band*44.)*(.2+.8*bulge)*pow(1.85*grain,3.);
  float lane=band+.075*(grain-.5)+.028*sin(d.x*22.);
  float extinction=exp(-lane*lane*480.)*smoothstep(.24,.66,dust(p*1.8+18.));
  vec3 gas=mix(vec3(.09,.12,.27),vec3(.38,.2,.11),bulge*grain*1.4);
  vec3 galaxy=(gas*emission+vec3(.025,.022,.05)*exp(-band*band*12.))*(1.-.96*extinction);
  vec3 points=stars(d,54.,footprint)+.52*stars(d,119.,footprint);
  return sky+clearAir*(night.x*points+night.y*(galaxy+night.x*stars(d,195.,footprint)*(.15+emission)*exp(-band*band*30.)*(1.-extinction)));
}
#if LAYERS > 0
struct Layer {vec3 center,span,wind,offset;vec4 settings;};
uniform Layer layers[LAYERS];
float cloud(Layer l, vec3 p){
  vec3 b=(p-l.center)/l.span;
  float edge=max(abs(b.x),abs(b.z));
  if(abs(b.y)>=.5||edge>=.5||l.settings.y<=0.)return 0.;
  vec3 q=(p+l.offset)/l.span.y;
  float t=l.settings.w;
  float cover=l.settings.y;
  float d;
  if(l.settings.x<.5){
    // Wide, flat bases with billowing towers eroded by smaller eddies.
    q*=vec3(1.85,2.1,1.85);
    q+=.18*(vec3(n(q*2.),n(q*2.3),n(q*2.7))-.5);
    float base=n(q*vec3(.72,.18,.72));
    float billow=.49*n(q)+.28*n(q*2.21+t)+.15*n(q*4.73-t)+.08*n(q*10.3);
    float profile=.21*smoothstep(-.24,.5,b.y)+.15*(1.-smoothstep(-.5,-.36,b.y));
    d=smoothstep(.515,.605,.43*base+.57*billow+(.65*cover-.31)+.06*(n(q*18.)-.5)-profile);
  }else if(l.settings.x<1.5){
    vec2 dir=length(l.wind.xz)>.00001?normalize(l.wind.xz):vec2(1.,0.);
    vec2 u=vec2(dot(q.xz,dir),dot(q.xz,vec2(-dir.y,dir.x)));
    float curl=.8*n(vec3(u*.36,t))+.16*n(vec3(u*1.2,t))+.04*n(q*5.);
    vec3 streak=vec3(u.x*.36,q.y*1.8,(u.y+curl*1.45+b.y*.4)*8.);
    d=.26*smoothstep(.44,.86,.5*n(streak)+.23*n(streak*2.7+t)+.27*curl+cover*.46-.25);
  }else{
    // Rounded cells in staggered rows, with variable spacing and gaps.
    vec2 u=q.xz*vec2(1.4,1.9);
    u+=vec2(n(q*.54),n(q*.45+7.))*1.4;
    u.x+=.45*u.y+1.45*n(q*.31+2.);
    vec2 id=floor(u);
    vec2 jitter=vec2(n(vec3(id,1.)),n(vec3(id,2.)))-.5;
    float puff=length(vec3(fract(u)-.5-.33*jitter,1.9*b.y));
    d=smoothstep(.03,.33,.48-puff+.33*(n(q*6.+t)-.5)+.29*jitter.x+.43*(cover-.5))*
      smoothstep(.29,.63,n(q*.38)+cover*.5-.25);
  }
  return d*(1.-smoothstep(.36,.5,edge))*(1.-smoothstep(.36,.5,abs(b.y)));
}
vec4 march(Layer l,vec3 rd,vec2 hit,vec3 tint){
  float steps=clamp(ceil(20.*(hit.y-hit.x)/l.span.y),20.,56.);
  float ds=(hit.y-hit.x)/steps;
  vec4 acc=vec4(0.);
  float stepSize=ds/l.span.y;
  // Stable screen-space jitter breaks up visible slices on long grazing rays.
  float jitter=texture(volume,vec3(gl_FragCoord.xy,.5)/64.).r;
  for(int i=0;i<56;i++){
    if(float(i)>=steps)break;
    vec3 p=cameraPosition+rd*(hit.x+(float(i)+jitter)*ds);
    float rho=cloud(l,p);
    if(rho<.002)continue;
    vec3 lightStep=sun*l.span.y;
    float shade=exp(-l.settings.z*(1.5*cloud(l,p+.08*lightStep)+2.*cloud(l,p+.24*lightStep)));
    float silver=pow(max(dot(rd,sun),0.),12.);
    vec3 lighting=vec3(.12,.19,.32)*(.65+.6*sun.y+.55*(p.y-l.center.y)/l.span.y)+tint*(1.28+silver*2.)*shade;
    float alpha=1.-exp(-rho*l.settings.z*stepSize*6.);
    acc+=vec4(lighting,1.)*(alpha*(1.-acc.a));
    if(acc.a>.995)break;
  }
  return acc;
}
#endif
void main(){
  vec3 rd=normalize(ray);
  float day=smoothstep(-.1,.32,sun.y);
  float warm=1.-smoothstep(.015,.38,sun.y);
  vec3 tint=mix(vec3(1.,.96,.89),vec3(1.,.38,.11),warm);
  float mu=clamp(dot(rd,sun),-1.,1.);
  float y=max(0.,rd.y);
  vec3 zenith=mix(vec3(.025,.035,.11),vec3(.035,.22,.65),day);
  vec3 horizon=mix(vec3(.85,.27,.12),vec3(.68,.84,1.),day);
  vec3 col=mix(zenith,horizon,exp(-5.*y));
  col+=tint*(.4*pow(max(mu,0.),8.)+.85*pow(max(mu,0.),128.)+8.*smoothstep(.99979,.99986,mu));
  col*=mix(.08,1.,smoothstep(-.23,.04,sun.y));
#ifdef GRADIENT
  // The script's colours stand as given: only the sun's own light dims.
  col=skyGradient(rd.y)+tint*(.4*pow(max(mu,0.),8.)+.85*pow(max(mu,0.),128.)+8.*smoothstep(.99979,.99986,mu))*mix(.08,1.,smoothstep(-.23,.04,sun.y));
#endif
  float darkness=1.-smoothstep(-.28,-.035,sun.y);
  float footprint=max(length(dFdx(rd)),length(dFdy(rd)));
  if(darkness>0.)col=mix(col,nightSky(rd,footprint),darkness);
  if(aurora.x*darkness>0.)col+=aurora.x*darkness*curtains(rd,footprint);
  // Degrees from the antisolar point. The outer bow reverses the spectrum.
  float angle=degrees(acos(-mu));
  vec3 primary=vec3(42.,41.19,40.3);
  vec3 a=(angle-primary)/.72;
  vec3 b=(angle-(51.+(42.-primary)*1.45))/1.04;
  col+=bow.x*(exp(-a*a)+bow.y*.52*exp(-b*b))*smoothstep(0.,.012,y)*smoothstep(0.,.05,sun.y);
#if LAYERS > 0
  vec3 inv=1./mix(vec3(.000001),rd,greaterThan(abs(rd),vec3(.000001)));
  vec4 stack=vec4(0.);
  vec2 hits[LAYERS];
  for(int i=0;i<LAYERS;i++){
    vec3 mid=(layers[i].center-cameraPosition)*inv;
    vec3 r=.5*layers[i].span*abs(inv);
    vec3 lo=mid-r,hi=mid+r;
    hits[i]=vec2(max(0.,max(lo.x,max(lo.y,lo.z))),min(hi.x,min(hi.y,hi.z)));
  }
  for(int j=0;j<LAYERS;j++){
    int k=-1;
    float nearest=1.e10;
    for(int i=0;i<LAYERS;i++){
      if(hits[i].y>hits[i].x&&hits[i].x<nearest){nearest=hits[i].x;k=i;}
    }
    if(k<0)break;
    stack+=(1.-stack.a)*march(layers[k],rd,hits[k],tint);
    hits[k].y=-1.;
    if(stack.a>.995)break;
  }
  stack.rgb*=mix(vec3(1.),vec3(.036,.066,.15),darkness);
  col=stack.rgb+(1.-stack.a)*col;
#endif
  #ifdef PROBE
  col*=mix(.065,1.,smoothstep(-.14,.015,rd.y));
  #endif
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
