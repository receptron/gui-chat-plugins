import * as T from "three";
import type { SceneField } from "./types";

// Coordinates are in metres from the centre of the survey. The two affine
// transforms map (east, south) to (column, row) in independent source grids.
export interface Registration {
  height: number[];
  surface: number[];
  size: number[];
  datum: number;
}

export class Survey extends T.Group {
  constructor(
    readonly heights: Float32Array,
    readonly mask: Uint8Array,
    readonly grid: Registration,
  ) {
    super();
    const { height: h, surface: s, size, datum } = grid;
    for (const [a, n] of [
      [h, heights.length],
      [s, mask.length],
    ] as const) {
      if (
        !Array.isArray(a) ||
        a.length !== 8 ||
        !a.every(Number.isFinite) ||
        !a
          .slice(0, 2)
          .every((v) => Number.isInteger(v) && v >= 2 && v <= 8192) ||
        a[0]! * a[1]! !== n ||
        !a.every((v) => Math.abs(v) < 1e7) ||
        !Math.abs(a[3]! * a[7]! - a[4]! * a[6]!)
      )
        throw Error("Invalid terrain grid dimensions or registration");
    }
    if (
      !Array.isArray(size) ||
      size.length !== 2 ||
      !size.every((v) => Number.isFinite(v) && v > 0 && v <= 10000) ||
      !Number.isFinite(datum) ||
      Math.abs(datum) > 20000 ||
      !heights.every((v) => Number.isFinite(v) && Math.abs(v) < 20000)
    )
      throw Error("Invalid terrain size or elevation");
  }
  elevation(x: number, z: number) {
    const [w, h, c, a, b, r, d, e] = this.grid.height as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const u = T.MathUtils.clamp(c + a * x + b * z, 0, w - 1),
      v = T.MathUtils.clamp(r + d * x + e * z, 0, h - 1);
    const i = Math.min(w - 2, Math.floor(u)),
      j = Math.min(h - 2, Math.floor(v)),
      k = j * w + i;
    const f = u - i,
      g = v - j,
      H = this.heights;
    return (
      (1 - g) * ((1 - f) * H[k]! + f * H[k + 1]!) +
      g * ((1 - f) * H[k + w]! + f * H[k + w + 1]!) -
      this.grid.datum
    );
  }
  surface(x: number, z: number) {
    const [w, h, c, a, b, r, d, e] = this.grid.surface as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    return this.mask[
      T.MathUtils.clamp(Math.round(c + a * x + b * z), 0, w - 1) +
        w * T.MathUtils.clamp(Math.round(r + d * x + e * z), 0, h - 1)
    ]!;
  }
}

const styles = [
  "other",
  "rough",
  "firstcut",
  "fairway",
  "green",
  "tee",
  "bunker",
  "path",
  "road",
  "water",
];
const colors = [
  0x736449, 0x425e25, 0x589133, 0x70a43c, 0x98bf56, 0x79ae42, 0xedd69f,
  0x978d79, 0x5e5c57, 0x246786,
].map((c) => new T.Color(c));
const updates = new WeakMap<T.Object3D, (eye: T.Vector3) => void>();
export function surveyLOD(root: T.Object3D) {
  const list: Array<(eye: T.Vector3) => void> = [];
  root.traverse((o) => {
    const update = updates.get(o);
    if (update) list.push(update);
  });
  return (eye: T.Vector3) => {
    for (const update of list) update(eye);
  };
}

export function surveyMesh(data: Survey, fields: SceneField[]) {
  const seen = new Set<string>(),
    palette = Array.from({ length: 256 }, (_, i) =>
      i === 2 ? 1 : i < 10 ? i : 0,
    );
  let stripe = 4,
    angle = 0,
    pattern = 1;
  for (const { name, value } of fields) {
    if (seen.has(name)) throw Error("Duplicate terrain " + name);
    seen.add(name);
    const v =
      value.type === "identifier"
        ? value.name
        : value.type === "string" || value.type === "number"
          ? value.value
          : undefined;
    if (
      (name === "heightmap" && v === "height.f32") ||
      (name === "surfacemap" && v === "surface.u8")
    )
      continue;
    if (name === "stripe" && typeof v === "number" && v > 0 && v <= 1000)
      stripe = v;
    else if (
      name === "direction" &&
      typeof v === "number" &&
      Number.isFinite(v)
    )
      angle = (v * Math.PI) / 180;
    else if (
      name === "mowing" &&
      ["none", "stripes", "checker"].includes(String(v))
    )
      pattern = ["none", "stripes", "checker"].indexOf(String(v));
    else if (
      /^surface\d+$/.test(name) &&
      Number(name.slice(7)) < 256 &&
      styles.includes(String(v))
    )
      palette[Number(name.slice(7))] = styles.indexOf(String(v));
    else throw Error("Invalid terrain " + name);
  }
  if (!seen.has("heightmap") || !seen.has("surfacemap"))
    throw Error(
      'Use heightMap "height.f32" and surfaceMap "surface.u8" in terrain',
    );
  const [w, h, c, a, b, r, d, e] = data.grid.surface as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const texture = new T.DataTexture(data.mask, w, h, T.RedFormat);
  texture.needsUpdate = true;
  const lut = new T.DataTexture(Uint8Array.from(palette), 256, 1, T.RedFormat);
  lut.needsUpdate = true;
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.97,
  });
  material.addEventListener("dispose", () => {
    texture.dispose();
    lut.dispose();
  });
  material.onBeforeCompile = (s) => {
    const params = {
      surveyMap: texture,
      classes: lut,
      paints: colors,
      gridX: new T.Vector3(a / w, b / w, (c + 0.5) / w),
      gridZ: new T.Vector3(d / h, e / h, (r + 0.5) / h),
      cuts: new T.Vector4(Math.cos(angle), Math.sin(angle), stripe, pattern),
    };
    for (const [key, value] of Object.entries(params))
      s.uniforms[key] = { value };
    s.vertexShader =
      "varying vec2 groundXZ;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n groundXZ=position.xz;",
      );
    s.fragmentShader =
      surveyShader +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        "diffuseColor.rgb=surveyPaint();",
      );
  };
  const group = new T.Group(),
    [width, depth] = data.grid.size as [number, number];
  const cols = Math.min(16, Math.ceil(width / 128)),
    rows = Math.min(16, Math.ceil(depth / 128));
  const dx = width / cols,
    dz = depth / rows;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x0 = i * dx - width / 2,
        z0 = j * dz - depth / 2;
      function tile(n: number) {
        const geo = new T.PlaneGeometry(dx, dz, n, n).rotateX(-Math.PI / 2);
        const p = geo.getAttribute("position"),
          rgb = new T.BufferAttribute(new Float32Array(p.count * 3), 3);
        for (let k = 0; k < p.count; k++) {
          const u = k % (n + 1),
            v = Math.floor(k / (n + 1)),
            x = x0 + (u * dx) / n,
            z = z0 + (v * dz) / n;
          let y = data.elevation(x, z);
          // All neighbours share the same edge samples, even at different detail.
          if (n > 16 && (u === 0 || v === 0 || u === n || v === n)) {
            const step = n / 16,
              t = ((u + v) % step) / step;
            if (t) {
              const sx = u % step ? dx / 16 : 0,
                sz = v % step ? dz / 16 : 0;
              y = T.MathUtils.lerp(
                data.elevation(x - t * sx, z - t * sz),
                data.elevation(x + (1 - t) * sx, z + (1 - t) * sz),
                t,
              );
            }
          }
          p.setXYZ(k, x, y, z);
          const color = colors[palette[data.surface(x, z)]!]!;
          rgb.setXYZ(k, color.r, color.g, color.b);
        }
        geo.setAttribute("color", rgb);
        geo.computeVertexNormals();
        geo.computeBoundingBox();
        return geo;
      }
      let level = 16;
      const mesh = new T.Mesh(tile(level), material);
      const box = mesh.geometry.boundingBox!.clone();
      const local = new T.Vector3();
      // Keep the tile identity when other scene objects are instanced.
      mesh.onBeforeRender = () => {};
      updates.set(mesh, (eye) => {
        const dist = box.distanceToPoint(mesh.worldToLocal(local.copy(eye)));
        const next = dist < 75 ? 128 : dist < 240 ? 64 : dist < 500 ? 32 : 16;
        if (next !== level) {
          mesh.geometry.dispose();
          mesh.geometry = tile(next);
          level = next;
        }
      });
      group.add(mesh);
    }
  return group;
}

const surveyShader = `
varying vec2 groundXZ;
uniform sampler2D surveyMap,classes;
uniform vec3 paints[10],gridX,gridZ;
uniform vec4 cuts;
float fleck(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z)-.5;
}
vec4 surfaceColor(vec2 st){
  float id=texture2D(surveyMap,st).r*255.;
  int kind=int(texture2D(classes,vec2((id+.5)/256.,.5)).r*255.+.5);
  return vec4(paints[kind],kind==3?.19:(kind==4||kind==5?.08:0.));
}
vec3 surveyPaint(){
  vec3 p=vec3(groundXZ,1.);
  vec2 st=vec2(dot(gridX,p),dot(gridZ,p));
  // Interpolate paints, never categorical IDs.
  vec2 texel=1./vec2(textureSize(surveyMap,0));
  vec2 f=fract(st/texel-.5);
  vec2 base=st-f*texel;
  vec4 paint=mix(mix(surfaceColor(base),surfaceColor(base+vec2(texel.x,0.)),f.x),
                 mix(surfaceColor(base+vec2(0.,texel.y)),surfaceColor(base+texel),f.x),f.y);
  vec2 uv=mat2(cuts.x,-cuts.y,cuts.y,cuts.x)*groundXZ;
  float px=length(fwidth(groundXZ));
  float grain=fleck(floor(p.xy*.55))*.08+fleck(floor(p.xy*7.))*.19*(1.-smoothstep(.04,.3,px));
  grain+=fleck(floor(uv*vec2(150.,60.)))*.45*(1.-smoothstep(.005,.03,px));
  if(cuts.w>.5){
    vec2 bands=smoothstep(vec2(-.22),vec2(.22),sin(uv*3.14159/cuts.z))-.5;
    grain+=(bands.x+(cuts.w>1.5?bands.y:0.))*paint.a*(1.-smoothstep(.3,1.2,px/cuts.z));
  }
  return paint.rgb*(1.+grain);
}
`;
