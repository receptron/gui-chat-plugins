import * as THREE from "three";
import type { GroundOptions } from "./groundTracks";

type Contacts = GroundOptions["events"];
const maxRegions = 16;

// Split sparse tracks at gaps rather than spending texels on empty ground.
// Keep contact order in each child so seeking can stop at the first future hit.
function region(events: Contacts) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity,
    area = 0,
    minRadius = Infinity;
  for (const { x, z, radius: r } of events) {
    left = Math.min(left, x - r);
    right = Math.max(right, x + r);
    top = Math.min(top, z - r);
    bottom = Math.max(bottom, z + r);
    area += 4 * r * r;
    minRadius = Math.min(minRadius, r);
  }
  const width = right - left,
    depth = bottom - top;
  return {
    events,
    left,
    top,
    width,
    depth,
    area,
    minRadius,
    ratio: Math.max(width, depth) / minRadius,
  };
}

function partition(events: Contacts) {
  const regions = events.length ? [region(events)] : [];
  while (regions.length && regions.length < maxRegions) {
    const worst = regions.reduce((best, r) =>
      r.ratio > best.ratio ? r : best,
    );
    if (worst.ratio < 160) break;
    const key = worst.width >= worst.depth ? "x" : "z";
    const sorted = worst.events.map((e) => e[key]).sort((a, b) => a - b);
    let gap = 0,
      cut = 0;
    for (let i = 1; i < sorted.length; i++) {
      const lo = sorted[i - 1] as number,
        hi = sorted[i] as number;
      const delta = hi - lo;
      if (
        delta > gap ||
        (delta === gap &&
          Math.abs(i - sorted.length / 2) < Math.abs(cut - sorted.length / 2))
      ) {
        gap = delta;
        cut = i;
      }
    }
    if (!gap) {
      worst.ratio = 0;
      continue;
    }
    const split = sorted[cut] as number;
    regions.splice(
      regions.indexOf(worst),
      1,
      region(worst.events.filter((e) => e[key] < split)),
      region(worst.events.filter((e) => e[key] >= split)),
    );
  }
  return regions;
}

// Ground and blades share a pressure atlas, allocated only at shader compile.
export class CourseTracks {
  width = 0;
  depth = 0;
  elevation!: (x: number, z: number) => number;
  putt?: { start: number; hz: number; points: THREE.Vector3[] };
  private regions: ReturnType<typeof partition> = [];
  private readonly rects = Array.from(
    { length: maxRegions },
    () => new THREE.Vector4(),
  );
  private grid = 1;
  private map: THREE.DataTexture | undefined;
  private time = 0;
  private drawn = -1;
  constructor(private readonly options: GroundOptions) {}
  // The clipped grass mesh consists of independent triangles. Sample the
  // uppermost surface, indexing only when a named trajectory needs a lookup.
  mapSurface(geometry: THREE.BufferGeometry) {
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    if (!bounds) throw Error("Missing grass surface bounds");
    const { min, max } = bounds;
    this.width = 2 * Math.max(Math.abs(min.x), Math.abs(max.x));
    this.depth = 2 * Math.max(Math.abs(min.z), Math.abs(max.z));
    const pos = geometry.getAttribute("position");
    const cell = (v: number, a: number, b: number) =>
      Math.min(63, Math.floor(((v - a) * 64) / (b - a)));
    const col = (x: number) => cell(x, min.x, max.x),
      row = (z: number) => cell(z, min.z, max.z);
    const bins = new Map<number, number[]>();
    let budget = 4000000;
    function index() {
      let remaining = 1000000;
      for (let i = 0; i < pos.count; i += 3) {
        const ax = col(pos.getX(i)),
          bx = col(pos.getX(i + 1)),
          cx = col(pos.getX(i + 2));
        const az = row(pos.getZ(i)),
          bz = row(pos.getZ(i + 1)),
          cz = row(pos.getZ(i + 2));
        for (let j = Math.min(az, bz, cz); j <= Math.max(az, bz, cz); j++)
          for (let k = Math.min(ax, bx, cx); k <= Math.max(ax, bx, cx); k++) {
            if (--remaining < 0)
              throw Error("Simplify or split the grass contact mesh");
            const key = j * 64 + k;
            const bin = bins.get(key);
            if (bin) bin.push(i);
            else bins.set(key, [i]);
          }
      }
    }
    const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
    const a = new THREE.Vector3(),
      b = a.clone(),
      c = a.clone(),
      hit = a.clone();
    this.elevation = (x, z) => {
      if (x < min.x || x > max.x || z < min.z || z > max.z) return NaN;
      if (!bins.size) index();
      ray.origin.set(x, max.y + 1, z);
      let y = -Infinity;
      for (const i of bins.get(row(z) * 64 + col(x)) ?? []) {
        if (--budget < 0) throw Error("Too many grass contact triangle tests");
        if (
          ray.intersectTriangle(
            a.fromBufferAttribute(pos, i),
            b.fromBufferAttribute(pos, i + 1),
            c.fromBufferAttribute(pos, i + 2),
            false,
            hit,
          )
        )
          y = Math.max(y, hit.y);
      }
      return y;
    };
  }
  seek(time: number) {
    this.time = time;
    if (this.map) this.paint(this.map);
  }
  bind(material: THREE.Material, key: string, code: string, vertex = false) {
    const previous = material.onBeforeCompile;
    material.customProgramCacheKey = () => "course-pressure-v2-" + key;
    material.onBeforeCompile = (shader, renderer) => {
      previous.call(material, shader, renderer);
      const map = (this.map ??= this.allocate());
      this.paint(map);
      shader.uniforms.contactMap = { value: map };
      shader.uniforms.contactRect = { value: this.rects };
      shader.uniforms.contactGrid = { value: this.grid };
      shader.uniforms.contactCount = { value: this.regions.length };
      const stage = vertex ? "vertexShader" : "fragmentShader";
      const anchor = vertex
        ? "#include <project_vertex>"
        : "#include <alphamap_fragment>";
      shader[stage] =
        `
        uniform sampler2D contactMap;
        uniform vec4 contactRect[${maxRegions}];
        uniform float contactGrid;
        uniform int contactCount;
        float pressureAt(vec2 p){
          float pressure=0.;
          for(int i=0;i<${maxRegions};i++){
            if(i>=contactCount)break;
            vec4 rect=contactRect[i];
            vec2 uv=(p-rect.xy)/rect.zw;
            if(all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.)))){
              vec2 tile=vec2(mod(float(i),contactGrid),floor(float(i)/contactGrid));
              pressure=max(pressure,texture2D(contactMap,(tile+uv)/contactGrid).r);
            }
          }
          return pressure;
        }
      ` + shader[stage].replace(anchor, code + "\n" + anchor);
    };
    material.addEventListener("dispose", () => {
      this.map?.dispose();
      this.map = undefined;
      this.drawn = -1;
    });
  }
  private allocate() {
    this.regions = partition(this.options.events);
    this.grid = Math.max(1, Math.ceil(Math.sqrt(this.regions.length)));
    const available = Math.floor(512 / this.grid) - 4;
    // Bound the sum of stamp areas even when thousands of contacts coincide.
    const budget = 2000000 / Math.max(1, this.regions.length);
    let w = 1,
      h = 1;
    const scales = this.regions.map((r) => {
      const scale = Math.min(
        // Tiny isolated marks do not need a whole tile each.
        32 / r.minRadius,
        available / Math.max(r.width, r.depth),
        Math.sqrt(budget / r.area),
      );
      w = Math.max(w, Math.min(available, Math.ceil(r.width * scale)));
      h = Math.max(h, Math.min(available, Math.ceil(r.depth * scale)));
      return scale;
    });
    const nx = (w + 4) * this.grid,
      ny = (h + 4) * this.grid;
    this.regions.forEach((r, i) => {
      const scale = scales[i] as number;
      this.rects[i]?.set(
        r.left - 2 / scale,
        r.top - 2 / scale,
        (w + 4) / scale,
        (h + 4) / scale,
      );
    });
    const map = new THREE.DataTexture(
      new Uint8Array(nx * ny),
      nx,
      ny,
      THREE.RedFormat,
    );
    map.magFilter = map.minFilter = THREE.LinearFilter;
    return map;
  }
  private paint(map: THREE.DataTexture) {
    const { events, recovery } = this.options;
    if (this.time === this.drawn) return;
    // Persistent pressure is a max, so forward playback can append just
    // the new marks. Rebuild on reverse seeks or while a stamp is fading.
    const append = !recovery && this.drawn >= 0 && this.time > this.drawn;
    if (
      this.drawn >= 0 &&
      !events.some(({ time }) => {
        if (recovery)
          return (
            (time <= this.time && this.time - time < recovery) ||
            (time <= this.drawn && this.drawn - time < recovery)
          );
        return (
          time > Math.min(this.drawn, this.time) &&
          time <= Math.max(this.drawn, this.time)
        );
      })
    )
      return;
    const { data, width, height } = map.image;
    if (!data) return;
    if (!append) data.fill(0);
    const tileW = width / this.grid,
      tileH = height / this.grid;
    this.regions.forEach(({ events }, index) => {
      const { x, y, z } = this.rects[index] as THREE.Vector4;
      const scale = tileW / z;
      const startX = (index % this.grid) * tileW,
        startY = Math.floor(index / this.grid) * tileH;
      for (const hit of events) {
        const age = this.time - hit.time;
        if (age < 0) break;
        if (append && hit.time <= this.drawn) continue;
        if (recovery && age >= recovery) continue;
        const weight =
          255 *
          hit.strength *
          (recovery ? 1 - THREE.MathUtils.smoothstep(age, 0, recovery) : 1);
        const u = (hit.x - x) * scale - 0.5,
          v = (hit.z - y) * scale - 0.5,
          r = hit.radius * scale;
        for (
          let j = Math.max(0, Math.ceil(v - r));
          j <= Math.min(tileH - 1, v + r);
          j++
        )
          for (
            let i = Math.max(0, Math.ceil(u - r));
            i <= Math.min(tileW - 1, u + r);
            i++
          ) {
            const f = 1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r);
            const k = (startY + j) * width + startX + i;
            if (f > 0)
              data[k] = Math.max(data[k] ?? 0, Math.round(weight * f * f));
          }
      }
    });
    this.drawn = this.time;
    map.needsUpdate = true;
  }
}
