import { turfPatch } from "./turfPatch";
import type { CourseTracks } from "./courseTracks";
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
        (a[0] as number) * (a[1] as number) !== n ||
        !a.every((v) => Math.abs(v) < 1e7) ||
        !Math.abs(
          (a[3] as number) * (a[7] as number) -
            (a[4] as number) * (a[6] as number),
        )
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
      (1 - g) * ((1 - f) * (H[k] as number) + f * (H[k + 1] as number)) +
      g * ((1 - f) * (H[k + w] as number) + f * (H[k + w + 1] as number)) -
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
    ] as number;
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
export const isSurveyTile = (mesh: T.Object3D) => updates.has(mesh);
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

// Narrow-band distance to a locally smoothed class boundary, in mask texels.
// Store the winning style and its positive distance. The shader supplies
// the negative sign for every other style. No per-class full-size grids.
export function surfaceDistances(
  mask: Uint8Array,
  w: number,
  h: number,
  palette: number[],
) {
  const field = new Uint8Array(mask.length * 2);
  const sigma = 1.9;
  const weights = Array.from({ length: 13 }, (_, i) =>
    Math.exp(-((i - 6) ** 2) / (2 * sigma * sigma)),
  );
  const sum = weights.reduce((a, b) => a + b, 0);
  // Near a straight boundary Gaussian coverage changes at 1/(sigma*sqrt(2*pi)).
  const scale = (sigma * Math.sqrt(2 * Math.PI)) / (2 * sum * sum);
  // Roads are often only a few samples wide. A narrower kernel keeps
  // the opposite verge from moving the centre of this edge.
  const verge = weights.map((x) => x ** 2.5);
  const area = verge.reduce((a, b) => a + b, 0) ** 2;
  const roadScale = (scale * sum * sum) / area / Math.sqrt(2.5);
  const votes = new Float64Array(styles.length);
  // Trim a one-sample spur on a broad sand bank only in the display
  // field. Require a solid row of sand behind it and turf on three sides.
  // Read the original mask so the filter cannot erode a chain of pixels.
  const style = (i: number) => palette[mask[i] ?? 0] ?? 0;
  for (let i = 0; i < mask.length; i++) {
    let kind = style(i);
    if (
      kind === 6 &&
      i >= w &&
      i < mask.length - w &&
      i % w > 0 &&
      i % w < w - 1
    ) {
      for (const step of [1, -1, w, -w]) {
        const side = Math.abs(step) === 1 ? w : 1;
        const turf = style(i - step);
        if (
          turf > 0 &&
          turf < 6 &&
          style(i + side) === turf &&
          style(i - side) === turf &&
          style(i + step) === 6 &&
          style(i + step + side) === 6 &&
          style(i + step - side) === 6
        ) {
          kind = turf;
          break;
        }
      }
    }
    field[2 * i] = kind;
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = 2 * (y * w + x),
        kind = field[i] as number;
      const above = y ? i - 2 * w : i,
        below = y < h - 1 ? i + 2 * w : i;
      const l = x ? -2 : 0,
        r = x < w - 1 ? 2 : 0;
      field[i + 1] = 255;
      if (
        field[above + l] === kind &&
        field[above] === kind &&
        field[above + r] === kind &&
        field[i + l] === kind &&
        field[i + r] === kind &&
        field[below + l] === kind &&
        field[below] === kind &&
        field[below + r] === kind
      )
        continue;
      // A sub-kernel-width strip has two opposing edges. Pin the two
      // crossings to halfway between samples so the strip keeps its width.
      const pavedKind = kind === 7 || kind === 8;
      if (
        (field[i + l] !== kind && field[i + r] !== kind) ||
        (field[above] !== kind && field[below] !== kind) ||
        (!pavedKind &&
          ((x >= 2 && field[i - 2] !== kind && field[i - 4] !== field[i - 2]) ||
            (x + 2 < w &&
              field[i + 2] !== kind &&
              field[i + 4] !== field[i + 2]) ||
            (y >= 2 &&
              field[above] !== kind &&
              field[above - 2 * w] !== field[above]) ||
            (y + 2 < h &&
              field[below] !== kind &&
              field[below + 2 * w] !== field[below])))
      ) {
        field[i + 1] = 85;
        continue;
      }
      votes.fill(0);
      let paved = 0,
        vergeSample = false;
      for (let dy = -6; dy <= 6; dy++) {
        const row = Math.min(h - 1, Math.max(0, y + dy)) * w;
        for (let dx = -6; dx <= 6; dx++) {
          const other = field[
            2 * (row + Math.min(w - 1, Math.max(0, x + dx)))
          ] as number;
          if (other === 7 || other === 8) {
            paved += (verge[dy + 6] ?? 0) * (verge[dx + 6] ?? 0);
            if (!pavedKind && Math.abs(dx) <= 1 && Math.abs(dy) <= 1)
              vergeSample = true;
          } else if (pavedKind && Math.abs(dx) <= 1 && Math.abs(dy) <= 1)
            vergeSample = true;
          votes[other] =
            (votes[other] ?? 0) +
            (weights[dy + 6] as number) * (weights[dx + 6] as number);
        }
      }
      const own = votes[kind] as number;
      votes[kind] = 0;
      let rival = 0;
      for (const v of votes) rival = Math.max(rival, v);
      // Keep the filtered class at every sample, including one-pixel paths.
      // Treat all neighbouring turf as one side of the road, even
      // where its classification changes along the verge.
      const distance = vergeSample
        ? (pavedKind ? 1 : -1) * (2 * paved - area) * roadScale
        : (own - rival) * scale;
      field[i + 1] = Math.round(170 * Math.min(1.5, Math.max(0.09, distance)));
    }
  return field;
}

export function surveyMesh(
  data: Survey,
  fields: SceneField[],
  course?: CourseTracks,
  paint?: T.Material,
  warn?: (message: string) => void,
) {
  let selected = 0;
  const seen = new Set<string>(),
    palette = Array.from({ length: 256 }, (_, i) =>
      i === 2 ? 1 : i < 10 ? i : 0,
    );
  let bunkerDepth = 0.32,
    stripe = 4,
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
    if (name === "turfclass") {
      selected = styles.indexOf(String(v));
      if (!paint || selected < 1 || selected > 5)
        throw Error(
          "terrain turfClass needs turfShader and rough, firstcut, fairway, green or tee",
        );
    } else if (
      name === "bunkerdepth" &&
      typeof v === "number" &&
      v >= 0 &&
      v <= 2
    )
      bunkerDepth = v;
    else if (name === "stripe" && typeof v === "number" && v > 0 && v <= 1000)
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
  // Blend the extra sand depression inside the lip. Sample
  // in metres so a rotated or non-square mask doesn't stretch the falloff.
  function ground(x: number, z: number) {
    const y = data.elevation(x, z);
    if (!bunkerDepth || palette[data.surface(x, z)] !== 6) return y;
    let inside = 0;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      for (const radius of [0.45, 1.05, 1.65])
        if (
          palette[
            data.surface(
              x + radius * Math.cos(angle),
              z + radius * Math.sin(angle),
            )
          ] === 6
        )
          inside++;
    }
    return y - bunkerDepth * T.MathUtils.smoothstep(inside, 12, 24);
  }
  // CPU-only checks and thumbnails never compile a GPU material.
  let texture: T.DataTexture | undefined;
  const material = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.97,
  });
  material.addEventListener("dispose", () => {
    texture?.dispose();
  });
  material.onBeforeCompile = (s) => {
    if (!texture) {
      texture = new T.DataTexture(
        surfaceDistances(data.mask, w, h, palette),
        w,
        h,
        T.RGFormat,
      );
      texture.needsUpdate = true;
    }
    const params = {
      surveyMap: texture,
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
  if (course) {
    course.width = width;
    course.depth = depth;
    course.elevation = (x, z) => {
      const style = palette[data.surface(x, z)] ?? 0;
      return style >= 1 && style <= 5 ? ground(x, z) : NaN;
    };
    course.bind(
      material,
      "survey",
      `
      vec3 contactPoint=vec3(groundXZ,1.);
      float surfaceCode=texture2D(surveyMap,vec2(dot(gridX,contactPoint),dot(gridZ,contactPoint))).r*255.;
      if(surfaceCode>.5 && surfaceCode<5.5) diffuseColor.rgb*=1.-.52*pressureAt(groundXZ);`,
    );
  }
  const cols = Math.min(16, Math.ceil(width / 128)),
    rows = Math.min(16, Math.ceil(depth / 128));
  const dx = width / cols,
    dz = depth / rows;
  // Instanced shells and their fixed roots must stay on the same geometry.
  // Small patches pin their mesh. Broad surveys keep adaptive ground LOD.
  const fixed = !!paint?.userData.glslShells && cols * rows <= 4;
  if (paint?.userData.glslShells && !fixed) {
    delete paint.userData.glslShells;
    warn?.(
      "terrain turfShader: more than four survey tiles, using base shader without shells or strands",
    );
  }
  function patch(g: T.BufferGeometry) {
    const vertices = g.getAttribute("position");
    const col = (i: number) =>
      T.MathUtils.clamp(
        Math.round(c + a * vertices.getX(i) + b * vertices.getZ(i)),
        0,
        w - 1,
      );
    const row = (i: number) =>
      T.MathUtils.clamp(
        Math.round(r + d * vertices.getX(i) + e * vertices.getZ(i)),
        0,
        h - 1,
      );
    return turfPatch(g, (i, j, k) => {
      const x = col(i),
        y = col(j),
        z = col(k),
        u = row(i),
        v = row(j),
        t = row(k);
      const x0 = Math.min(x, y, z),
        x1 = Math.max(x, y, z),
        y0 = Math.min(u, v, t),
        y1 = Math.max(u, v, t);
      // Bound reads for extreme survey transforms. Retain original ground
      // for unresolved triangles rather than growing turf across a road.
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 256) return false;
      for (let row = y0; row <= y1; row++)
        for (let col = x0; col <= x1; col++) {
          const kind = palette[data.mask[row * w + col] ?? 0] ?? 0;
          if (kind < 1 || kind > 5 || (selected && kind !== selected))
            return false;
        }
      return true;
    });
  }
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
          let y = ground(x, z);
          // All neighbours share the same edge samples, even at different detail.
          if (n > 16 && (u === 0 || v === 0 || u === n || v === n)) {
            const step = n / 16,
              t = ((u + v) % step) / step;
            if (t) {
              const sx = u % step ? dx / 16 : 0,
                sz = v % step ? dz / 16 : 0;
              y = T.MathUtils.lerp(
                ground(x - t * sx, z - t * sz),
                ground(x + (1 - t) * sx, z + (1 - t) * sz),
                t,
              );
            }
          }
          p.setXYZ(k, x, y, z);
          const color = colors[palette[data.surface(x, z)] ?? 0] as T.Color;
          rgb.setXYZ(k, color.r, color.g, color.b);
        }
        geo.setAttribute("color", rgb);
        geo.computeVertexNormals();
        geo.computeBoundingBox();
        return geo;
      }
      let level = fixed ? 64 : 16;
      const mesh = new T.Mesh(tile(level), material);
      const custom = paint
        ? new T.Mesh(patch(mesh.geometry), paint)
        : undefined;
      if (custom) {
        custom.onBeforeRender = () => {};
        custom.castShadow = custom.receiveShadow = true;
        mesh.add(custom);
      }
      const box = (mesh.geometry.boundingBox as T.Box3).clone();
      const local = new T.Vector3();
      // Keep the tile identity when other scene objects are instanced.
      mesh.onBeforeRender = () => {};
      updates.set(mesh, (eye) => {
        if (fixed) return;
        const dist = box.distanceToPoint(mesh.worldToLocal(local.copy(eye)));
        const next = dist < 75 ? 128 : dist < 240 ? 64 : dist < 500 ? 32 : 16;
        if (next !== level) {
          mesh.geometry.dispose();
          mesh.geometry = tile(next);
          if (custom) {
            custom.geometry.dispose();
            custom.geometry = patch(mesh.geometry);
          }
          level = next;
        }
      });
      group.add(mesh);
    }
  return group;
}

// terrainBlend accumulates one cubic score per class in the cell, with
// duplicate corners counted only once. Interpolate the paved area separately
// so a change of lawn beside a path cannot widen it by splitting the opposing
// vote between rough and fairway. Fade to bilinear coverage at distance.
const surveyShader = `
varying vec2 groundXZ;
uniform sampler2D surveyMap;
uniform vec3 paints[10],gridX,gridZ;
uniform vec4 cuts;
float fleck(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z)-.5;
}
// Cubic B-spline basis. The zero contour of the reconstructed field is
// curved even across cell boundaries. Never interpolate category numbers.
vec4 cubicBasis(float x){
  float y=1.-x;
  return vec4(y*y*y,4.-6.*x*x+3.*x*x*x,4.-6.*y*y+3.*y*y*y,x*x*x)/6.;
}
float noiseTurf(vec2 p){
  vec2 i=floor(p), f=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(fleck(i),fleck(i+vec2(1,0)),f.x),
             mix(fleck(i+vec2(0,1)),fleck(i+1.),f.x),f.y);
}
// One tapered leaf per jittered cell. Derivative filtering fades the
// silhouettes before they become narrower than a pixel.
float leaf(vec2 p,float px){
  vec2 cell=floor(p);
  vec2 q=fract(p)-.5;
  float tilt=fleck(cell);
  q.x+=tilt*.4+q.y*tilt*.6;
  q.y+=fleck(cell+37.)*.22;
  px=max(.0001,px);
  float width=.095-.19*q.y;
  return (1.-smoothstep(width-px,width+px,abs(q.x)))*
    (1.-smoothstep(.26,.4,abs(q.y)))*(.5+q.y+tilt);
}
vec4 surfaceColor(int kind){
  return vec4(paints[kind],kind==6?-1.:(kind==3?.19:(kind==4||kind==5?.08:(kind==1||kind==2?.001:0.))));
}
vec4 terrainBlend(vec2 st){
  vec2 texel=1./vec2(textureSize(surveyMap,0));
  vec2 f=fract(st/texel-.5);
  vec2 base=st-f*texel;
  float footprint=length(fwidth(st/texel));
  vec2 a=texture2D(surveyMap,base).rg;
  vec2 b=texture2D(surveyMap,base+vec2(texel.x,0.)).rg;
  vec2 c=texture2D(surveyMap,base+vec2(0.,texel.y)).rg;
  vec2 d=texture2D(surveyMap,base+texel).rg;
  ivec4 id=ivec4(vec4(a.r,b.r,c.r,d.r)*255.+.5);
  bool uniformCell=all(equal(id,id.xxxx));
  if(uniformCell && id.x!=6) return surfaceColor(id.x);
  vec4 w=vec4(1.-f.x,f.x,1.-f.x,f.x)*vec4(1.-f.y,1.-f.y,f.y,f.y);
  vec4 dist=vec4(0.);
  float lip=1., verge=0.;

  if(footprint<1.5){
    vec4 wx=cubicBasis(f.x),wy=cubicBasis(f.y);
    float sand=0.;
    for(int y=0;y<4;y++) for(int x=0;x<4;x++){
      vec2 rg=texture2D(surveyMap,base+vec2(x-1,y-1)*texel).rg;
      int style=int(rg.r*255.+.5);
      float weight=wx[x]*wy[y];
      float magnitude=rg.g*1.5;
      dist+=vec4(equal(id,ivec4(style)))*weight*magnitude;
      verge+=weight*magnitude*(style==7||style==8?1.:-1.);
      sand+=weight*magnitude*(style==6?1.:-1.);
    }

    if(any(equal(id,ivec4(6))))
      lip-=.35*smoothstep(-.1,.12,sand)*(1.-smoothstep(.12,.58,sand))*(1.-smoothstep(.3,1.,footprint));
  }
  for(int i=1;i<4;i++) for(int j=0;j<i;j++) if(id[i]==id[j]){
    dist[i]=0.;
    w[j]+=w[i]; w[i]=0.;
    break;
  }

  if(footprint<1.5){
    float aa=max(.09,footprint*.65);
    vec4 paved=vec4(equal(id,ivec4(7)))+vec4(equal(id,ivec4(8)));
    vec4 hard=dist*paved, soft=dist-hard;
    vec4 scores=dist;
    float road=dot(hard,vec4(1.)), land=dot(soft,vec4(1.));
    if(road>0. && land>0.) scores=soft;
    float top=max(max(scores.x,scores.y),max(scores.z,scores.w));
    vec4 coverage=1.-smoothstep(vec4(0.),vec4(min(top,aa)),top-scores);
    coverage/=dot(coverage,vec4(1.));
    if(road>0. && land>0.)
      coverage=mix(coverage,hard/road,smoothstep(-aa,aa,verge));
    w=mix(coverage,w,smoothstep(.42,1.5,footprint));
  }
  vec4 paint=w.x*surfaceColor(id.x)+w.y*surfaceColor(id.y)+w.z*surfaceColor(id.z)+w.w*surfaceColor(id.w);
  paint.rgb*=lip;
  return paint;
}
vec3 surveyPaint(){
  vec3 p=vec3(groundXZ,1.);
  vec2 st=vec2(dot(gridX,p),dot(gridZ,p));
  vec4 paint=terrainBlend(st);
  vec2 uv=mat2(cuts.x,-cuts.y,cuts.y,cuts.x)*groundXZ;
  float px=length(fwidth(groundXZ));
  float grain=noiseTurf(p.xy*.55)*.08*(1.-smoothstep(.7,3.,px));
  if(px<.3) grain+=noiseTurf(uv*vec2(8.,5.))*.17*(1.-smoothstep(.04,.3,px));
  if(px<.035){
    grain+=noiseTurf(uv*vec2(97.,61.))*.35*(1.-smoothstep(.006,.035,px));
    if(paint.a>0.){
      vec2 blades=uv*(paint.a<.01?vec2(58.,24.):vec2(110.,55.));
      grain+=.48*(leaf(blades,px*35.)+leaf(mat2(.8,.6,-.6,.8)*blades+12.,px*35.)-.12)
          *(1.-smoothstep(.003,.014,px));
    }
  }
  if(cuts.w>.5 && paint.a>.01){
    vec2 bands=smoothstep(vec2(-.22),vec2(.22),sin(uv*3.14159/cuts.z))-.5;
    grain+=(bands.x+(cuts.w>1.5?bands.y:0.))*paint.a*(1.-smoothstep(.3,1.2,px/cuts.z));
  }
  return paint.rgb*(1.+grain);
}
`;
