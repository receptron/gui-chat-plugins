import * as THREE from "three";
import type { GroundOptions } from "./groundTracks";

// A single local pressure map shared by the ground and blades. Allocate only
// on first shader compilation, after all contacts have been collected.
export class CourseTracks {
  width = 0;
  depth = 0;
  elevation!: (x: number, z: number) => number;
  putt?: { start: number; hz: number; points: THREE.Vector3[] };
  private rect = new THREE.Vector4();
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
    material.customProgramCacheKey = () => "course-pressure-v1-" + key;
    material.onBeforeCompile = (shader, renderer) => {
      previous.call(material, shader, renderer);
      const map = (this.map ??= this.allocate());
      this.paint(map);
      shader.uniforms.contactMap = { value: map };
      shader.uniforms.contactRect = { value: this.rect };
      const stage = vertex ? "vertexShader" : "fragmentShader";
      const anchor = vertex
        ? "#include <project_vertex>"
        : "#include <alphamap_fragment>";
      shader[stage] =
        `
        uniform sampler2D contactMap;
        uniform vec4 contactRect;
        float pressureAt(vec2 p){
          vec2 uv=(p-contactRect.xy)/contactRect.zw;
          return texture2D(contactMap,uv).r;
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
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity,
      area = 0;
    for (const { x, z, radius: r } of this.options.events) {
      left = Math.min(left, x - r);
      right = Math.max(right, x + r);
      top = Math.min(top, z - r);
      bottom = Math.max(bottom, z + r);
      area += 4 * r * r;
    }
    if (!area) {
      left = top = 0;
      right = bottom = 1;
    }
    // Bound both storage and work even for thousands of overlapping stamps.
    const w = right - left,
      d = bottom - top;
    const scale = Math.min(508 / Math.max(w, d), Math.sqrt(2000000 / area));
    const nx = Math.ceil(w * scale) + 4,
      ny = Math.ceil(d * scale) + 4;
    this.rect.set(left - 2 / scale, top - 2 / scale, nx / scale, ny / scale);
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
    if (
      this.drawn >= 0 &&
      !recovery &&
      !events.some((e) => e.time <= this.time !== e.time <= this.drawn)
    )
      return;
    const { data, width, height } = map.image;
    const { x, z, y } = this.rect,
      scale = width / z;
    if (!data) return;
    data.fill(0);
    for (const hit of events) {
      const age = this.time - hit.time;
      if (age < 0) break;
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
        j <= Math.min(height - 1, v + r);
        j++
      )
        for (
          let i = Math.max(0, Math.ceil(u - r));
          i <= Math.min(width - 1, u + r);
          i++
        ) {
          const f = 1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r);
          const k = j * width + i;
          if (f > 0)
            data[k] = Math.max(data[k] ?? 0, Math.round(weight * f * f));
        }
    }
    this.drawn = this.time;
    map.needsUpdate = true;
  }
}
