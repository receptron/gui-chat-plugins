// One point per particle. Only emitter origins need a CPU update for trails.
// The GPU derives motion, colour and opacity from absolute time on each draw.
import { at } from "./at";
import { bakeParticleShadow } from "./particleShadow";
import * as THREE from "three";
import type { Expression } from "./types";
import type { ParticlesDraft } from "./particles";
import { poseMatrixAt, type PoseTrack } from "./pose";

export const MAX_GLOW = 131072;
const MAX_MOTION_NODES = 512;
export interface GlowOptions {
  maxScale?: number;
  brightness?: [number, number];
  noise?: [number, number, number];
  emitter?: "box" | "disk" | "sphere";
  radius?: number;
  vortex?: number;
  attraction?: number;
  morphShadowSamples?: number;
  morphShadow?: [number, number, number, number];
  bakedShadow?: [number, number, number, number];
  curlFlow?: [number, number, number];
  forceField?: {
    x: number;
    y: number;
    z: number;
    radius: number;
    spatial?: boolean;
    pull: number;
    spin: number;
  };
  fade?: number;
  blend?: "normal" | "additive";
  rate?: number;
  follow?: string;
  surface?: string;
  formula?: Expression[];
  morph?: Expression[];
  morphSurface?: { target: string; weight: Expression };
}

// Only emit fixed scalar operations and numeric literals. No script text or
// arbitrary function names enter a shader, and the expression tree is bounded.
export function particleFormula(
  values: Expression[],
  arity: 1 | 3 | 4 = 3,
): string {
  if (arity === 4 && values.length !== 4)
    throw Error("morph needs weight and three target expressions on one line");
  if (arity === 3 && values.length !== 3)
    throw Error("motion position needs three expressions on one line");
  let budget = MAX_MOTION_NODES;
  const scalar = (e: Expression): string => {
    if (--budget < 0)
      throw Error(
        `particle motion exceeds ${MAX_MOTION_NODES} expression nodes across X, Y and Z`,
      );
    if (
      e.type === "number" &&
      Number.isFinite(e.value) &&
      Math.abs(e.value) <= 1e12
    )
      return e.value.toExponential();
    if (e.type === "identifier") {
      if (e.name === "pi") return "3.14159265359";
      if (["i", "time", "age"].includes(e.name)) return e.name;
    }
    if (e.type === "unary" && e.operator === "-")
      return "(-" + scalar(e.operand) + ")";
    if (e.type === "binary" && ["+", "-", "*", "/", "%"].includes(e.operator)) {
      const a = scalar(e.left),
        b = scalar(e.right);
      return e.operator === "%"
        ? "mod(" + a + "," + b + ")"
        : "(" + a + " " + e.operator + " " + b + ")";
    }
    if (
      e.type === "call" &&
      ((e.args.length === 1 &&
        ["sin", "cos", "sqrt", "abs", "floor", "ceil", "exp"].includes(
          e.name,
        )) ||
        (e.args.length === 2 && ["min", "max", "pow"].includes(e.name)))
    )
      return e.name + "(" + e.args.map(scalar).join(",") + ")";
    throw Error(
      "particle motion accepts numbers, i, time, age, pi, arithmetic and scalar math functions",
    );
  };
  if (arity === 1) {
    if (values.length !== 1 || !values[0])
      throw Error("morphSurface needs a weight");
    return scalar(values[0]);
  }
  return "vec" + arity + "(" + values.map(scalar).join(",") + ")";
}

// Sample a named mesh or group in its opening pose, proportional to triangle
// area after scaling. Store cumulative areas rather than copies of vertices.
function surfaceSampler(
  root: THREE.Object3D,
  target: THREE.Object3D,
  random: () => number,
) {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const areas: number[] = [];
  const parts: { mesh: THREE.Mesh; matrix: THREE.Matrix4; first: number }[] =
    [];
  const tri = new THREE.Triangle();
  const read = (part: (typeof parts)[number], face: number) => {
    const { geometry } = part.mesh;
    const vertex = (out: THREE.Vector3, n: number) => {
      const i = geometry.index ? geometry.index.getX(n) : n;
      out
        .fromBufferAttribute(geometry.getAttribute("position"), i)
        .applyMatrix4(part.matrix);
    };
    vertex(tri.a, face * 3);
    vertex(tri.b, face * 3 + 1);
    vertex(tri.c, face * 3 + 2);
  };
  let total = 0;
  target.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry.getAttribute("position")) return;
    const part = {
      mesh,
      matrix: inverse.clone().multiply(mesh.matrixWorld),
      first: areas.length,
    };
    const count = Math.floor(
      (mesh.geometry.index ?? mesh.geometry.getAttribute("position")).count / 3,
    );
    if (!count) return;
    if (areas.length + count > 500000)
      throw Error("particle surface exceeds 500000 triangles");
    parts.push(part);
    for (let i = 0; i < count; i++) {
      read(part, i);
      total += tri.getArea();
      areas.push(total);
    }
  });
  if (!(total > 0 && Number.isFinite(total)))
    throw Error("particle surface needs a mesh with nonzero area");
  return (out: THREE.Vector3) => {
    const pick = random() * total;
    let lo = 0,
      hi = areas.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((areas[mid] as number) > pick) hi = mid;
      else lo = mid + 1;
    }
    let first = 0,
      last = parts.length - 1;
    while (first < last) {
      const mid = (first + last + 1) >>> 1;
      if ((parts[mid] as (typeof parts)[number]).first <= lo) first = mid;
      else last = mid - 1;
    }
    const part = parts[first] as (typeof parts)[number];
    read(part, lo - part.first);
    const u = Math.sqrt(random()),
      v = random() * u;
    out
      .copy(tri.a)
      .multiplyScalar(1 - u)
      .addScaledVector(tri.b, u - v)
      .addScaledVector(tri.c, v);
  };
}

// Sample only the emitter's ancestry. Seeking the entire model at a birth
// time would recurse into the effect and disturb the displayed pose.
function originAt(
  root: THREE.Object3D,
  target: THREE.Object3D,
  tracks: readonly PoseTrack[],
) {
  const path: (THREE.Matrix4 | PoseTrack)[] = [];
  for (let o: THREE.Object3D | null = target; o && o !== root; o = o.parent) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    path.unshift(tracks.find((t) => t.target === o) ?? o.matrix.clone());
  }
  const matrix = new THREE.Matrix4();
  return (t: number, out: THREE.Vector3) => {
    matrix.identity();
    for (const item of path)
      matrix.multiply("target" in item ? poseMatrixAt(item, t) : item);
    return out.setFromMatrixPosition(matrix);
  };
}

// Trilinear value noise on a smoothly interpolated grid. The vector field is
// shared by neighbours. Drift is absolute time so seeking never accumulates error.
const fieldShader = `
uniform vec3 field;
vec3 lattice(vec3 p){
  p = fract(p * vec3(.1031,.1030,.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx)*p.zyx)*2.-1.;
}
vec3 turbulence(vec3 p){
  vec3 base=floor(p), u=fract(p);
  u=u*u*(3.-2.*u);
  vec3 x=vec3(1,0,0),y=vec3(0,1,0),z=vec3(0,0,1);
  return mix(
    mix(mix(lattice(base),lattice(base+x),u.x),mix(lattice(base+y),lattice(base+y+x),u.x),u.y),
    mix(mix(lattice(base+z),lattice(base+z+x),u.x),mix(lattice(base+z+y),lattice(base+z+y+x),u.x),u.y),
    u.z);
}`;

// Match equal ranks along normalized Morton curves. Keep source order intact
// so per-particle color, index, velocity and random draws remain unchanged.
// Two bounded sorts at construction. Neither renderer searches at seek time.
function surfaceOrder(attr: THREE.BufferAttribute) {
  const bounds = new THREE.Box3().setFromBufferAttribute(attr);
  const span = bounds.getSize(new THREE.Vector3());
  const spread = (v: number) => {
    let n = Math.min(1023, Math.max(0, Math.floor(v * 1024)));
    n = (n | (n << 16)) & 0x030000ff;
    n = (n | (n << 8)) & 0x0300f00f;
    n = (n | (n << 4)) & 0x030c30c3;
    return (n | (n << 2)) & 0x09249249;
  };
  const keys = new Uint32Array(attr.count);
  for (let i = 0; i < attr.count; i++) {
    const x = spread((attr.getX(i) - bounds.min.x) / (span.x || 1));
    const y = spread((attr.getY(i) - bounds.min.y) / (span.y || 1));
    const z = spread((attr.getZ(i) - bounds.min.z) / (span.z || 1));
    keys[i] = x | (y << 1) | (z << 2);
  }
  return Uint32Array.from(keys, (_, i) => i).sort(
    (a, b) => (keys[a] as number) - (keys[b] as number),
  );
}

export function drawGlow(
  root: THREE.Object3D,
  d: ParticlesDraft,
  tracks: readonly PoseTrack[],
  random: () => number,
) {
  const named = (name: string) => {
    const obj = root.getObjectByName(name);
    if (!obj)
      throw Error("particles " + d.kind + ' cannot find "' + name + '"');
    return obj;
  };
  const surface = d.surface
    ? surfaceSampler(root, named(d.surface), random)
    : undefined;
  const follow = d.follow ? originAt(root, named(d.follow), tracks) : undefined;
  const count = d.count * d.bursts.length;
  const geometry = new THREE.BufferGeometry();
  const attr = (name: string, n: number) => {
    const a = new THREE.BufferAttribute(new Float32Array(n * count), n);
    geometry.setAttribute(name, a);
    return a;
  };
  const pos = attr("position", 3),
    sizes = attr("pointDiameter", 1),
    push = attr("push", 3),
    tint = attr("tint", 3),
    birth = attr("birth", 1),
    offset = attr("origin", 3);
  const p = new THREE.Vector3();
  const rate = d.rate;
  const [dim, bright] = d.brightness ?? [1, 1];
  // Independent of the initial positions, even when the range changes.
  let state = d.seed >>> 0;
  function variation() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  for (let n = 0; n < count; n++) {
    const a = random() * 2 * Math.PI;
    const y = 2 * random() - 1;
    const radius = d.radius ?? 1;
    if (surface) surface(p);
    else if (d.emitter === "disk") {
      const r = radius * Math.sqrt(random());
      p.set(r * Math.cos(a), 0, r * Math.sin(a));
    } else if (d.emitter === "sphere") {
      const r = radius * Math.sqrt(1 - y * y);
      p.set(r * Math.cos(a), radius * y, r * Math.sin(a));
    } else
      p.set(
        d.area[0] * (random() - 0.5),
        d.area[1] * (random() - 0.5),
        d.area[2] * (random() - 0.5),
      );
    pos.setXYZ(n, p.x, p.y, p.z);
    const speed = d.speed * Math.cbrt(random()),
      z = 2 * random() - 1,
      angle = random() * Math.PI * 2;
    const ring = speed * Math.sqrt(1 - z * z);
    push.setXYZ(
      n,
      d.velocity[0] + ring * Math.cos(angle),
      d.velocity[1] + speed * z,
      d.velocity[2] + ring * Math.sin(angle),
    );
    sizes.setX(n, d.scale + ((d.maxScale ?? d.scale) - d.scale) * variation());
    const intensity = dim + (bright - dim) * variation();
    const [r, g, b] = d.colors[n % d.colors.length] as THREE.Vector3Tuple;
    tint.setXYZ(n, r * intensity, g * intensity, b * intensity);
    const t = rate ? n / rate : (d.bursts[Math.floor(n / d.count)] ?? 0);
    birth.setX(n, t);
    if (follow && !rate) {
      follow(t, p);
      offset.setXYZ(n, p.x, p.y, p.z);
    }
  }
  const intervals = (d.morphShadowSamples ?? 4) - 1;
  if (d.morphSurface) {
    const sample = surfaceSampler(root, named(d.morphSurface.target), random);
    const dest = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) {
      sample(p);
      dest.setXYZ(i, p.x, p.y, p.z);
    }
    const a = surfaceOrder(pos),
      b = surfaceOrder(dest);
    const target = attr("morphEnd", 3);
    for (let i = 0; i < count; i++)
      target.copyAt(a[i] as number, dest, b[i] as number);
    if (d.morphShadow) {
      // Reuse the temporary sampling buffer. Independent projections
      // avoid per-frame sorting, GPU readback and history on seek.
      // Spare components stay zero and have zero weight. Keep the
      // second vertex attribute off the common four-sample path.
      const first = attr("shadowKeys", 4);
      const last = intervals >= 4 ? attr("shadowTail", 4) : first;
      const white = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
      for (let k = 0; k <= intervals; k++) {
        const gains = k < 4 ? first : last;
        for (let j = 0; j < pos.array.length; j++)
          dest.array[j] =
            ((intervals - k) * at(pos.array, j) + k * at(target.array, j)) /
            intervals;
        white.array.fill(1);
        bakeParticleShadow(dest, sizes, white, d.count, d.morphShadow);
        for (let j = 0; j < count; j++)
          gains.setComponent(j, k % 4, white.getX(j));
      }
    }
  }
  if (d.bakedShadow)
    bakeParticleShadow(pos, sizes, tint, d.count, d.bakedShadow);
  const clock = { value: 0 },
    period = { value: 0 },
    height = { value: 1 };
  const terminal = new THREE.Vector3(...d.wind);
  terminal.y -= d.gravity / d.drag;
  const f = d.forceField;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending:
      d.blend === "normal" ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      time: clock,
      period,
      viewportHeight: height,
      life: { value: d.life },
      fade: { value: d.fade ?? 0 },
      centre: { value: new THREE.Vector3(...d.position) },
      terminal: { value: terminal },
      drag: { value: d.drag },
      field: { value: new THREE.Vector3(...(d.noise ?? [0, 1, 0])) },
      salt: { value: (d.seed % 4096) * 0.137 },
      vortex: { value: d.vortex ?? 0 },
      attraction: { value: d.attraction ?? 0 },
      ...(d.curlFlow && {
        curlFlow: { value: new THREE.Vector3(...d.curlFlow) },
      }),
      ...(f && {
        fieldCentre: { value: new THREE.Vector3(f.x, f.y, f.z) },
        fieldRates: { value: new THREE.Vector3(f.radius, f.pull, f.spin) },
      }),
    },
    vertexShader: `
      attribute vec3 tint,push,origin;
      ${d.morphShadow ? "attribute vec4 shadowKeys;" : ""}
      ${d.morphShadow && intervals >= 4 ? "attribute vec4 shadowTail;" : ""}
      ${d.morphSurface ? "attribute vec3 morphEnd;" : ""}
      ${d.curlFlow || d.noise ? "uniform float salt;" : ""}
      ${d.noise ? fieldShader : ""}
      attribute float birth,pointDiameter;
      uniform float time,period,life,fade,drag,viewportHeight,vortex,attraction;
      uniform vec3 centre,terminal;
      ${d.curlFlow ? "uniform vec3 curlFlow;" : ""}
      ${f ? "uniform vec3 fieldCentre,fieldRates;" : ""}
      varying vec4 shade;
      void main(){
        float age=time-birth;
        if(period>0.0)age=mod(age,period);
        if(age<0.0 || age>=life){ gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return; }
        float i=float(gl_VertexID);
        vec3 p=position+${d.formula ? particleFormula(d.formula) : "vec3(0.)"};
        ${
          d.morph
            ? `vec4 targetPoint=${particleFormula(d.morph, 4)};
        p=mix(p,targetPoint.yzw,clamp(targetPoint.x,0.,1.));`
            : ""
        }
        ${
          d.morphSurface
            ? `float morphAmount=clamp(${particleFormula([d.morphSurface.weight], 1)},0.,1.);
        p=mix(p,morphEnd,morphAmount);`
            : ""
        }
        p+=terminal*age+(push-terminal)*((1.-exp(-drag*age))/drag);
        ${
          d.curlFlow
            ? `
        // Arnold-Beltrami-Childress field. Each component is independent
        // of its own axis. Ramp from zero displacement at birth.
        vec3 coord=(p+origin)*curlFlow.y+vec3(salt,time*curlFlow.z,0.);
        p+=(sin(coord.zxy)+cos(coord.yzx))*(.5*curlFlow.x*age/(1.+age));
        `
            : ""
        }
        ${d.noise ? "p+=field.x*turbulence((p+origin)*field.y+vec3(salt,time*field.z,0.));" : ""}
        float angle=vortex*age;
        p.xz=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p.xz;
        p*=exp(clamp(-attraction*age,-20.,20.));
        vec3 world=centre+origin+p;
        ${
          f
            ? `
          vec3 delta=world-fieldCentre;
          float w=max(0.,1.-dot(delta,delta)/(fieldRates.x*fieldRates.x));
          float a=fieldRates.z*age*w*w;
          float q=fieldRates.y*age;
          float gain=1.-w*w*q/(1.+abs(q));
          ${f.spatial ? "world.y+=(gain-1.)*delta.y;" : ""}
          world.xz+=gain*(mat2(cos(a),sin(a),-sin(a),cos(a))*delta.xz)-delta.xz;
        `
            : ""
        }
        vec4 eye=modelViewMatrix*vec4(world,1.);
        gl_Position=projectionMatrix*eye;
        float size=pointDiameter*viewportHeight*projectionMatrix[1][1]*0.5/max(gl_Position.w,0.00001);
        gl_PointSize=clamp(size,1.,128.);
        float alpha=fade>0.?min(1.,(life-age)/(fade*life)):1.;
        shade=vec4(tint,alpha*min(1.,size));
        ${
          d.morphShadow
            ? `
        float keyIndex=${intervals}.*morphAmount;
        vec4 weights=max(vec4(0.),1.-abs(vec4(0.,1.,2.,3.)-keyIndex));
        float visibility=dot(shadowKeys,weights);
        ${intervals >= 4 ? "visibility+=dot(shadowTail,max(vec4(0.),1.-abs(vec4(4.,5.,6.,7.)-keyIndex)));" : ""}
        shade.rgb*=visibility;`
            : ""
        }
      }`,
    fragmentShader: `
      varying vec4 shade;
      void main(){
        vec2 uv=gl_PointCoord*2.-1.;
        float r=dot(uv,uv);
        if(r>=1.)discard;
        gl_FragColor=vec4(shade.rgb,shade.a*(0.72*exp(-12.*r)+0.28*(1.-r)*(1.-r)));
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Points(geometry, material);
  drafts.set(mesh, d);
  mesh.name = "shapescript-particles-" + d.kind;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  const viewport = new THREE.Vector4();
  mesh.onBeforeRender = (renderer) => {
    height.value = renderer.getCurrentViewport(viewport).w;
  };
  // Only the last ceil(rate * life) births can still be visible.
  let previous = -1;
  return {
    mesh,
    count,
    seek(time: number, duration: number) {
      clock.value = time;
      period.value = rate ? 0 : duration;
      if (!rate) return;
      const latest = Math.floor(time * rate);
      if (!Number.isSafeInteger(latest) || latest === previous) return;
      const first = Math.max(0, latest - count + 1);
      // On a backward seek, reset slots which have not yet been emitted.
      const reset = latest < previous;
      for (
        let k = reset ? first : Math.max(previous + 1, first);
        k <= (reset ? Math.max(latest, count - 1) : latest);
        k++
      ) {
        const slot = k % count,
          t = k / rate;
        birth.setX(slot, t);
        if (follow) {
          if (k <= latest) follow(t, p);
          else p.set(0, 0, 0);
          offset.setXYZ(slot, p.x, p.y, p.z);
        }
      }
      previous = latest;
      birth.needsUpdate = true;
      if (follow) offset.needsUpdate = true;
    },
  };
}

// Node WebGPU builds a node material from the original particle expressions.
const drafts = new WeakMap<THREE.Object3D, ParticlesDraft>();
export const glowDraftOf = (mesh: THREE.Object3D) => drafts.get(mesh);
