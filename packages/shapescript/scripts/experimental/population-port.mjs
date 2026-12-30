// One compute dispatch per animated plant mesh or swarm part. Geometry,
// shadow and reflection passes consume the same buffers without a readback.
import { Vector4 } from "three";
import {
  Fn,
  attributeArray,
  instancedArray,
  instanceIndex,
  uniform,
  wgslFn,
} from "three/tsl";
import { windDraftOf } from "../../src/shapescript/vegetation.ts";
import { swarmDraftOf } from "../../src/shapescript/swarmView.ts";

const breeze = wgslFn(`
fn bendPlant(rest:vec4f, terms:vec4f, root:vec4f, freq:vec4f, flow:vec4f, world:mat4x4f)->vec3f {
 let sway=(rest.w+dot(terms,freq))*(1.-flow.x);
 var delta=vec2f(sway,.31*sway);
 if (root.w!=0.) {
   let q=(world*vec4f(root.xyz,1.)).xz;
   let a=6.283185307*(flow.y-q.x/flow.z)+.52*sin(.91*q.y)+.28*sin(1.7*q.y+.55*q.x);
   let v=.5+.5*cos(a);
   let speed=.88*(.14+.92*v*v*v*v*v+.07*sin(4.*a+2.*q.y));
   delta+=root.w*speed*normalize(vec2f(1.,.35*sin(2.*a+q.y)));
 }
 return rest.xyz+vec3f(delta.x,0.,delta.y);
}`);

function vegetation(node, d, count) {
  const { terms, stride, levels, roots, peak, period, wavelength, gustMix } = d;
  const pos = levels[0].attributes.position;
  const rest = attributeArray(count, "vec4").toReadOnly(),
    terms4 = attributeArray(count, "vec4").toReadOnly(),
    root = attributeArray(count, "vec4").toReadOnly();
  let r = 0;
  for (let i = 0, j = 0; i < count; i++, j += stride) {
    rest.value.setXYZW(
      i,
      terms[j],
      pos.getY(i),
      terms[j + 1],
      stride === 3 ? 0 : terms[j + 2],
    );
    if (stride !== 3)
      terms4.value.setXYZW(
        i,
        terms[j + 3],
        terms[j + 4],
        terms[j + 5],
        terms[j + 6],
      );
    if (gustMix) {
      while (roots[r + 1]?.start <= i) r++;
      const p = roots[r].point;
      root.value.setXYZW(i, p.x, p.y, p.z, terms[j + stride - 1]);
    }
  }
  const output = attributeArray(count, "vec3");
  const flow = uniform(new Vector4(gustMix, 0, wavelength, 0)),
    freq = uniform(new Vector4()),
    world = uniform(node.matrixWorld.clone());
  const kernel = Fn(() => {
    const i = instanceIndex;
    output
      .element(i)
      .assign(
        breeze(
          rest.element(i),
          terms4.element(i),
          root.element(i),
          freq,
          flow,
          world,
        ),
      );
  })().compute(count);
  levels[0].computeBoundingSphere();
  const sphere = levels[0].boundingSphere.clone();
  sphere.radius += 3.36 * peak;
  for (const geometry of levels) {
    geometry.boundingSphere = sphere;
    geometry.boundingBox = null;
    geometry.setAttribute("position", output.value);
  }
  d.time = 0;
  let previous;
  return {
    update(jobs) {
      const t = d.time;
      if (gustMix) node.updateWorldMatrix(true, false);
      if (previous === t && (!gustMix || world.value.equals(node.matrixWorld)))
        return;
      previous = t;
      world.value.copy(node.matrixWorld);
      flow.value.y = (t % period) / period;
      freq.value.set(
        Math.sin(2.8 * t),
        Math.cos(2.8 * t),
        Math.sin(4 * t),
        Math.cos(4 * t),
      );
      jobs.push(kernel);
    },
    dispose() {
      delete d.time;
      kernel.dispose();
      for (const a of [rest, terms4, root, output]) a.value.dispose();
      for (const g of levels) g.setAttribute("position", pos);
    },
  };
}

const body = wgslFn(`
fn member(p0:vec4f,p1:vec4f,h0:vec4f,h1:vec4f,f:f32)->mat4x4f{
 let p=mix(p0.xyz,p1.xyz,f);
 var x=mix(h0.xyz,h1.xyz,f);
 if(length(x)<.000001){x=h0.xyz;}
 if(length(x)<.000001){x=vec3f(1.,0.,0.);}
 x=normalize(x);
 let up=select(vec3f(0.,1.,0.),vec3f(1.,0.,0.),abs(x.y)>.995);
 let z=normalize(cross(x,up));
 return mat4x4f(vec4f(x,0.),vec4f(cross(z,x),0.),vec4f(z,0.),vec4f(p,1.));
}`);

const swing = wgslFn(`
fn tailTurn(a:vec4f,b:vec4f,h:vec4f,t:f32,f:f32)->mat4x4f{
 let phase=h.w+6.283185307*(.5*t+2.*mix(a.w,b.w,f));
 let angle=(.14+.3*min(1.,60.*(b.w-a.w)))*sin(phase);
 let c=cos(angle);let s=sin(angle);
 return mat4x4f(vec4f(c,0.,-s,0.),vec4f(0.,1.,0.,0.),vec4f(s,0.,c,0.),vec4f(0.,0.,0.,1.));
}`);

// Keep the deterministic CPU neighbourhood simulation. Only upload the two
// adjacent samples; the GPU interpolates, orients, swings and composes parts.
function swarm(d) {
  const { poses, distances, parts, pivot, swarm } = d;
  const n = swarm.count;
  const samples = attributeArray(n * 4, "vec4").toReadOnly();
  const blend = uniform(0),
    time = uniform(0);
  const tasks = parts.map(({ mesh, local, swings }) => {
    const output = instancedArray(n, "mat4");
    const matrix = uniform(local);
    const turn = swings ? uniform(pivot) : null;
    const kernel = Fn(() => {
      const j = instanceIndex.mul(4);
      const a = samples.element(j),
        b = samples.element(j.add(1)),
        x = samples.element(j.add(2)),
        y = samples.element(j.add(3));
      let m = body(a, b, x, y, blend);
      if (turn) m = m.mul(turn).mul(swing(a, b, x, time, blend));
      output.element(instanceIndex).assign(m.mul(matrix));
    })().compute(n);
    const old = mesh.instanceMatrix;
    mesh.instanceMatrix = output.value;
    return {
      kernel,
      dispose() {
        mesh.instanceMatrix = old;
        kernel.dispose();
        output.value.dispose();
      },
    };
  });
  let last = -1,
    dirty = false;
  d.compute = (step, f, t) => {
    blend.value = f;
    time.value = t;
    dirty = true;
    if (step === last) return;
    last = step;
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 2; k++) {
        const j = (step + k) * n + i,
          r = j * 6;
        samples.value.setXYZW(
          i * 4 + k,
          poses[r],
          poses[r + 1],
          poses[r + 2],
          distances[j],
        );
        samples.value.setXYZW(
          i * 4 + k + 2,
          poses[r + 3],
          poses[r + 4],
          poses[r + 5],
          swarm.initialPhase[i],
        );
      }
    samples.value.needsUpdate = true;
  };
  d.compute(0, 0, 0);
  return {
    update(jobs) {
      if (dirty) for (const t of tasks) jobs.push(t.kernel);
      dirty = false;
    },
    dispose() {
      delete d.compute;
      for (const t of tasks) t.dispose();
      samples.value.dispose();
    },
  };
}

export function computePopulation(model, display, renderer, limits) {
  const blocks = [],
    stats = { vertices: 0, members: 0 };
  if (limits.maxStorageBuffersPerShaderStage < 4) return null;
  const max = Math.min(
    limits.maxBufferSize,
    limits.maxStorageBufferBindingSize,
  );
  let budget = 64 * 1024 * 1024;
  model.traverse((node) => {
    const d = windDraftOf(node);
    if (d) {
      const n = d.levels[0].attributes.position.count;
      if (
        n >= 4096 &&
        n * 16 <= max &&
        n * 64 <= budget &&
        Math.ceil(n / 64) <= limits.maxComputeWorkgroupsPerDimension
      ) {
        blocks.push(vegetation(node, d, n));
        stats.vertices += n;
        budget -= n * 64;
      }
    }
    const view = swarmDraftOf(node);
    if (!view) return;
    const count = view.swarm.count;
    const bytes = count * 64 * (1 + view.parts.length);
    if (
      count >= 128 &&
      count * 64 <= max &&
      bytes <= budget &&
      Math.ceil(count / 64) <= limits.maxComputeWorkgroupsPerDimension
    ) {
      blocks.push(swarm(view));
      stats.members += count;
      budget -= bytes;
      // Cover every possible heading, including tail rotations. The initial
      // box and maximum speed bound the root without a GPU readback.
      const reach = Math.hypot(...view.spec.spawn) / 2 + 2 * view.spec.duration;
      for (const { mesh, local, swings } of view.parts) {
        const origin = mesh.position.clone();
        const sphere = mesh.geometry.boundingSphere.clone().applyMatrix4(local);
        let radius = sphere.center.length() + sphere.radius;
        if (swings) {
          radius =
            origin.setFromMatrixPosition(view.pivot).length() +
            radius * view.pivot.getMaxScaleOnAxis();
        }
        mesh.boundingSphere.center.set(0, 0, 0);
        mesh.boundingSphere.radius = reach + radius;
      }
    }
  });
  if (!blocks.length) return null;
  display.sync();
  return {
    stats,
    update() {
      const jobs = [];
      for (const block of blocks) block.update(jobs);
      if (jobs.length) renderer.compute(jobs);
    },
    dispose() {
      for (const block of blocks) block.dispose();
    },
  };
}
