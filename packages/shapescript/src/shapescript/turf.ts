import { turfPatch } from "./turfPatch";
import type { CourseTracks } from "./courseTracks";
import * as THREE from "three";
import type { Expression, SceneField } from "./types";
import type { PoseEffect } from "./pose";
import { scatterRandom } from "./scatter";

// Dimensions in metres. Rolling deceleration is a visual approximation in m/s².
const cuts = [
  { name: "green", height: 0.004, drag: 0.55, color: 0x689c40 },
  { name: "fairway", height: 0.015, drag: 1.25, color: 0x549433 },
  { name: "firstcut", height: 0.032, drag: 2.15, color: 0x438332 },
  { name: "rough", height: 0.085, drag: 3.6, color: 0x306324 },
  { name: "bunker", height: 0, drag: 7, color: 0xecd299 },
] as const;
const radius = 0.02135;
const clamp = THREE.MathUtils.clamp;
const V = THREE.Vector3;

export function turf(
  fields: SceneField[],
  read: (name: string, value: Expression, n: number) => number[],
  terrain?: ReturnType<typeof import("./terrain").terrainSurface>,
  course?: CourseTracks,
  paint?: THREE.Material,
) {
  const vals = new Map<string, number[]>();
  let type = "",
    mow = "";
  for (const { name, value } of fields) {
    if (
      terrain &&
      [
        "size",
        "position",
        "slope",
        "undulation",
        "putt",
        "start",
        "resistance",
        "cup",
        "green",
        "bunker",
      ].includes(name)
    )
      throw Error("grass " + name + " requires generated terrain");
    if (vals.has(name)) throw Error("grass duplicate " + name);
    if (name === "type" || name === "mowing") {
      const word =
        value.type === "identifier"
          ? value.name
          : value.type === "string"
            ? value.value
            : "";
      if (!word) throw Error("grass invalid " + name);
      if (name === "type") type = word.toLowerCase();
      else mow = word;
      vals.set(name, []);
      continue;
    }
    const n = ["putt", "bunker"].includes(name)
      ? 4
      : ["position", "color"].includes(name)
        ? 3
        : ["size", "slope", "green", "cup"].includes(name)
          ? 2
          : [
                "height",
                "direction",
                "stripe",
                "wind",
                "duration",
                "seed",
                "count",
                "undulation",
                "resistance",
                "start",
              ].includes(name)
            ? 1
            : 0;
    if (!n) throw Error("grass unknown field " + name);
    const a = read(name, value, n);
    if (
      a.length !== n ||
      a.some(
        (x) =>
          !Number.isFinite(x) ||
          Math.abs(x) > (name === "count" ? 40000 : 10000),
      )
    )
      throw Error("grass invalid " + name);
    vals.set(name, a);
  }
  const cut = cuts.find((c) => c.name === type);
  if (!cut)
    throw Error("grass type needs green, fairway, firstcut, rough or bunker");
  const scalar = (k: string, v: number) => vals.get(k)?.[0] ?? v;
  const [w = 12, d = 10] = vals.get("size") ?? [],
    [sx = 0, sz = 0] = vals.get("slope") ?? [];
  const seed = scalar("seed", 37),
    end = scalar("duration", 8),
    start = scalar("start", 0),
    wind = scalar("wind", 0),
    count = scalar("count", type === "bunker" ? 0 : 12000);
  const wave = scalar("undulation", 0),
    height = scalar("height", cut.height),
    drag = scalar("resistance", cut.drag);
  const stripe = scalar("stripe", type === "green" ? 1.2 : 2.2),
    a = (scalar("direction", 0) * Math.PI) / 180;
  const pattern = ["none", "stripes", "checker"].indexOf(
    mow || (["green", "fairway"].includes(type) ? "stripes" : "none"),
  );
  const tint = vals.get("color"),
    grass = new THREE.Color(cut.color);
  if (tint) grass.fromArray(tint);
  const green = vals.get("green"),
    sand = vals.get("bunker"),
    cup = vals.get("cup"),
    putt = vals.get("putt");
  const [gx = 0, gz = 0] = green ?? [],
    [bx = 0, bz = 0, rx = 0, rz = 0] = sand ?? [];
  const [cx = 0, cz = 0] = cup ?? [],
    [x0 = 0, z0 = 0, vx0 = 0, vz0 = 0] = putt ?? [];
  const inside = (x: number, z: number, r: number) =>
    Math.abs(x) + r <= w / 2 && Math.abs(z) + r <= d / 2;
  if (
    pattern < 0 ||
    Math.min(w, d) < 0.2 ||
    stripe <= 0 ||
    height < 0 ||
    height > 1 ||
    drag <= 0 ||
    drag > 20 ||
    !Number.isInteger(seed) ||
    !Number.isInteger(count) ||
    count < 0 ||
    wind < 0 ||
    wind > 1 ||
    wave < 0 ||
    wave > Math.min(w, d) * 0.15 ||
    Math.hypot(sx, sz) > 0.5 ||
    end <= 0 ||
    end > 60 ||
    start < 0 ||
    start >= end ||
    tint?.some((c) => c < 0 || c > 1) ||
    (green && Math.min(gx, gz) <= 0) ||
    (sand && Math.min(rx, rz) <= 0) ||
    (cup && !inside(cx, cz, 0.054)) ||
    (putt && (!inside(x0, z0, radius) || Math.hypot(vx0, vz0) > 12)) ||
    (vals.has("start") && !putt)
  )
    throw Error("grass values out of range");
  const random = scatterRandom(seed),
    phase = random() * 6.28;
  const ellipse = (x: number, z: number, u: number, v: number) => {
    const t = Math.atan2(z / v, x / u);
    return (
      (Math.hypot(x / u, z / v) -
        1 +
        0.063 * Math.sin(t * 3 + phase) +
        0.045 * Math.cos(t * 5 - phase)) *
      Math.min(u, v)
    );
  };
  const zone = (x: number, z: number) => (green ? ellipse(x, z, gx, gz) : 1e5);
  const pit = (x: number, z: number) =>
    sand ? ellipse(x - bx, z - bz, rx, rz) : 1e5;
  const surface = (x: number, z: number) =>
    pit(x, z) < 0
      ? cuts[4]
      : zone(x, z) < 0
        ? cuts[0]
        : zone(x, z) < 0.32
          ? cuts[2]
          : cut;
  const ground =
    terrain?.ground ??
    new THREE.PlaneGeometry(w, d, 128, 128).rotateX(-Math.PI / 2);
  const p = ground.getAttribute("position"),
    distances = [];
  if (!terrain) {
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getZ(i),
        b = pit(x, z);
      const y =
        x * sx +
        z * sz +
        wave *
          (0.66 * Math.sin((x * 6) / w + phase) * Math.cos((z * 7) / d) +
            0.34 * Math.sin((z * 9) / d + (x * 3) / w + phase));
      p.setY(
        i,
        y -
          (sand
            ? Math.min(rx, rz) *
              0.24 *
              (1 - THREE.MathUtils.smoothstep(b, -Math.min(rx, rz) * 0.72, 0.1))
            : 0),
      );
      distances.push(zone(x, z), b);
    }
    ground.setAttribute(
      "edges",
      new THREE.Float32BufferAttribute(distances, 2),
    );
    ground.computeVertexNormals();
  }
  // Match the two triangles of PlaneGeometry, including along the diagonal.
  function elevation(x: number, z: number) {
    const u = clamp((x / w + 0.5) * 128, 0, 128),
      v = clamp((z / d + 0.5) * 128, 0, 128);
    const col = Math.min(127, Math.floor(u)),
      row = Math.min(127, Math.floor(v)),
      i = row * 129 + col;
    const f = u - col,
      g = v - row;
    return f + g <= 1
      ? p.getY(i) * (1 - f - g) + p.getY(i + 1) * f + p.getY(i + 129) * g
      : p.getY(i + 130) * (f + g - 1) +
          p.getY(i + 1) * (1 - g) +
          p.getY(i + 129) * (1 - f);
  }
  const mat = new THREE.MeshStandardMaterial({ color: grass, roughness: 0.94 });
  if (terrain) {
    // Keep the original surface visible outside the polygon.
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -1;
  }
  mat.onBeforeCompile = (shader) => {
    const params = {
      cutInfo: new THREE.Vector4(Math.cos(a), Math.sin(a), stripe, pattern),
      hole: new V(cx, cz, cup ? 1 : 0),
      sandBase: type === "bunker" ? 1 : 0,
      grainSeed: phase,
    };
    for (const [key, value] of Object.entries(params))
      shader.uniforms[key] = { value };
    shader.vertexShader =
      "attribute vec2 edges; varying vec4 lawn;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n lawn=vec4(position.xz,edges);",
      );
    shader.fragmentShader =
      turfShader +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n diffuseColor.rgb=turfColour(diffuseColor.rgb);",
      );
  };
  if (course) {
    course.width = w;
    course.depth = d;
    course.elevation = (x, z) =>
      type === "bunker" ||
      pit(x, z) < 0 ||
      (cup && Math.hypot(x - cx, z - cz) < 0.054)
        ? NaN
        : elevation(x, z);
    if (terrain && type !== "bunker") course.mapSurface(ground);
    course.bind(
      mat,
      "lawn",
      "if(sandBase<.5 && lawn.w>0.) diffuseColor.rgb*=1.-.52*pressureAt(lawn.xy);",
    );
  }
  const object = new THREE.Mesh(ground, mat);
  object.position.fromArray(vals.get("position") ?? [0, 0, 0]);
  if (paint) {
    if (type === "bunker") throw Error("turfShader requires a grass surface");
    const edge = ground.getAttribute("edges");
    const patch = turfPatch(ground, (i, j, k) => {
      if (sand && Math.min(edge.getY(i), edge.getY(j), edge.getY(k)) <= 0)
        return false;
      if (!cup) return true;
      const x = clamp(
        cx,
        Math.min(p.getX(i), p.getX(j), p.getX(k)),
        Math.max(p.getX(i), p.getX(j), p.getX(k)),
      );
      const z = clamp(
        cz,
        Math.min(p.getZ(i), p.getZ(j), p.getZ(k)),
        Math.max(p.getZ(i), p.getZ(j), p.getZ(k)),
      );
      return Math.hypot(x - cx, z - cz) > 0.056;
    });
    if (terrain) {
      paint.polygonOffset = true;
      paint.polygonOffsetFactor = -1;
      paint.polygonOffsetUnits = -1;
    }
    const surface = new THREE.Mesh(patch, paint);
    surface.castShadow = surface.receiveShadow = true;
    object.add(surface);
  }
  if (cup) {
    // Follow the local lip even on a sloping green.
    const lining = new THREE.CylinderGeometry(0.054, 0.054, 0.13, 64, 12, true);
    const vertices = lining.getAttribute("position"),
      colours = [];
    for (let i = 0; i < vertices.count; i++) {
      const depth = 0.065 - vertices.getY(i);
      vertices.setY(
        i,
        elevation(cx + vertices.getX(i), cz + vertices.getZ(i)) - depth,
      );
      const shade = depth < 0.01 ? 0.72 : 0.12 * Math.exp(-depth * 42);
      colours.push(shade, shade, shade);
    }
    lining.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
    const liner = new THREE.Mesh(
      lining,
      new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true }),
    );
    liner.position.set(cx, 0, cz);
    object.add(liner);
    const bottom = new THREE.Mesh(
      new THREE.CircleGeometry(0.055, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x050402 }),
    );
    bottom.position.set(cx, elevation(cx, cz) - 0.12, cz);
    object.add(bottom);
  }
  const points: number[] = [],
    colors: number[] = [],
    weights: number[] = [],
    roots: number[] = [],
    indices: number[] = [];
  for (let i = 0; !paint && i < count; i++) {
    const anchor = terrain?.sample(random);
    const x = anchor?.x ?? (random() - 0.5) * w,
      z = anchor?.z ?? (random() - 0.5) * d,
      c = surface(x, z);
    if (c.name === "bunker" || (cup && Math.hypot(x - cx, z - cz) < 0.056))
      continue;
    const h = (c === cut ? height : c.height) * (0.6 + random() * 0.65);
    if (!h) continue;
    const y = anchor?.y ?? elevation(x, z),
      leaf = c === cut ? grass : new THREE.Color(c.color);
    const breadth = Math.min(0.003, h * 0.09),
      angle = random() * Math.PI * 2,
      dx = Math.cos(angle),
      dz = Math.sin(angle);
    // Keep all three blade bases tangent to the sampled face, even on a bank.
    const normal = terrain?.normal;
    const slope =
      normal && normal.y > 1e-6
        ? -(normal.x * dx + normal.z * dz) / normal.y
        : 0;
    const tangent = 1 / Math.hypot(1, slope);
    const intensity = 0.74 + random() * 0.56,
      lean = 0.12 + random() * 0.51;
    for (let j = 0; j < 3; j++) {
      const offset = (j - 1) * breadth * 2;
      const k = points.length / 3;
      for (const [side, t] of [
        [-1, 0],
        [1, 0],
        [-0.7, 0.59],
        [0.7, 0.59],
        [0, 1],
      ] as const) {
        const s = (offset + side * breadth) * tangent,
          l = h * (lean * t * t + j * 0.13 * t);
        points.push(
          x + s * dx + l * dz,
          y + slope * s + t * h * (1 - 0.11 * j),
          z + s * dz - l * dx,
        );
        roots.push(y + slope * s);
        const b = (0.7 + t * 0.52) * intensity;
        colors.push(leaf.r * b, leaf.g * b, leaf.b * b);
        if (wind) weights.push(t * t * h * wind * 0.45);
      }
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4);
    }
  }
  let sway: ((time: number) => void) | undefined;
  if (points.length) {
    const geo = new THREE.BufferGeometry(),
      pos = new THREE.Float32BufferAttribute(points, 3);
    geo.setAttribute("position", pos);
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute("rootY", new THREE.Float32BufferAttribute(roots, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const blades = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.95,
    });
    blades.onBeforeCompile = (s) => {
      // Short blades share the turf normal to avoid dark speckling.
      s.fragmentShader = s.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        "#include <normal_fragment_begin>\n normal=normalize(normal*.3+mat3(viewMatrix)*vec3(0.,1.,0.));",
      );
      s.vertexShader =
        "attribute float rootY;\n" +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n transformed.y=mix(position.y,rootY-.005,smoothstep(5.,18.,distance(cameraPosition,(modelMatrix*vec4(position,1.)).xyz)));",
        );
    };
    course?.bind(
      blades,
      "blade",
      "transformed.y=mix(transformed.y,rootY,.88*pressureAt(position.xz));",
      true,
    );
    const tufts = new THREE.Mesh(geo, blades);
    if (terrain) {
      // Beyond the shader fade, skip drawing all blade triangles. Restore the
      // range for exports and other cameras immediately after the draw.
      geo.computeBoundingSphere();
      const world = new THREE.Sphere(),
        eye = new THREE.Vector3();
      tufts.onBeforeRender = (_renderer, _scene, camera) => {
        world
          .copy(geo.boundingSphere as THREE.Sphere)
          .applyMatrix4(tufts.matrixWorld);
        eye.setFromMatrixPosition(camera.matrixWorld);
        geo.setDrawRange(
          0,
          world.distanceToPoint(eye) > 18 + height ? 0 : Infinity,
        );
      };
      tufts.onAfterRender = () => geo.setDrawRange(0, Infinity);
    }
    object.add(tufts);
    if (wind) {
      const rest = pos.clone();
      sway = (time) => {
        for (let i = 0; i < pos.count; i++)
          pos.setX(
            i,
            rest.getX(i) +
              (weights[i] ?? 0) *
                Math.sin(time * 3 + rest.getZ(i) * 2 - rest.getX(i) * 4),
          );
        pos.needsUpdate = true;
      };
    }
  }
  let roll: ((time: number) => void) | undefined;
  if (putt) {
    // Stagger rows of recessed dimples on the actual rotating surface.
    const skin = new THREE.SphereGeometry(radius, 144, 84);
    const vertices = skin.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
      const v = new V().fromBufferAttribute(vertices, i);
      const latitude = Math.acos(clamp(v.y / radius, -1, 1)),
        row = Math.round((latitude * 17) / Math.PI);
      const ring = (row * Math.PI) / 17,
        n = Math.max(1, Math.round(34 * Math.sin(ring)));
      const angle = (Math.atan2(v.x, v.z) * n) / (2 * Math.PI) + row * 0.5;
      const distance = Math.hypot(
        latitude - ring,
        ((angle - Math.round(angle)) * 2 * Math.PI * Math.sin(ring)) / n,
      );
      v.setLength(radius - 0.00024 * Math.max(0, 1 - (distance / 0.079) ** 2));
      vertices.setXYZ(i, v.x, v.y, v.z);
    }
    skin.computeVertexNormals();
    const ball = new THREE.Mesh(
      skin,
      new THREE.MeshStandardMaterial({ roughness: 0.42, color: 0xeaeaea }),
    );
    ball.name = "putt";
    ball.add(
      new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.00055, 6, 48),
        new THREE.MeshStandardMaterial({ color: 0x103367 }),
      ),
    );
    object.add(ball);
    const hz = 120,
      track: THREE.Vector3[] = [],
      rotations: THREE.Quaternion[] = [];
    let x = x0,
      z = z0,
      vx = vx0,
      vz = vz0,
      drop = -1;
    const q = new THREE.Quaternion();
    for (let step = 0; step <= Math.ceil((end - start) * hz); step++) {
      const y = elevation(x, z);
      if (
        drop < 0 &&
        cup &&
        Math.hypot(x - cx, z - cz) < 0.054 - radius &&
        Math.hypot(vx, vz) < 1.7
      )
        drop = step;
      const fall = drop < 0 ? 0 : (step - drop) / hz;
      const pull = clamp(fall * 7, 0, 1);
      track.push(
        new V(
          x + (cx - x) * pull,
          y + radius - Math.min(0.12, 4.9 * fall ** 2),
          z + (cz - z) * pull,
        ),
      );
      rotations.push(q.clone());
      if (drop >= 0) {
        if (fall > 0.2) break;
        continue;
      }
      const dx = (elevation(x + 0.005, z) - elevation(x - 0.005, z)) * 100,
        dz = (elevation(x, z + 0.005) - elevation(x, z - 0.005)) * 100;
      const acceleration = 7 / (1 + dx * dx + dz * dz);
      vx -= (acceleration * dx) / hz;
      vz -= (acceleration * dz) / hz;
      const speed = Math.hypot(vx, vz),
        s = surface(x, z),
        loss = (s === cut ? drag : s.drag) / hz;
      if (speed <= loss) {
        if (Math.hypot(dx, dz) * acceleration <= loss * hz) break;
        vx = 0;
        vz = 0;
        continue;
      }
      vx *= 1 - loss / speed;
      vz *= 1 - loss / speed;
      const nx = x + vx / hz,
        nz = z + vz / hz;
      if (!inside(nx, nz, radius)) break;
      const axis = new V(vz, 0, -vx).normalize();
      q.premultiply(
        new THREE.Quaternion().setFromAxisAngle(
          axis,
          Math.hypot(vx / hz, vz / hz, elevation(nx, nz) - y) / radius,
        ),
      );
      x = nx;
      z = nz;
    }
    if (course) course.putt = { start, hz, points: track };
    roll = (time) => {
      const frame = clamp((time - start) * hz, 0, track.length - 1),
        i = Math.floor(frame);
      const current = track[i],
        rotation = rotations[i];
      if (current && rotation) {
        ball.position.copy(current).lerp(track[i + 1] ?? current, frame - i);
        ball.quaternion
          .copy(rotation)
          .slerp(rotations[i + 1] ?? rotation, frame - i);
      }
    };
  }
  const effect: PoseEffect | undefined =
    sway || roll || (paint && vals.has("duration"))
      ? {
          end,
          seek(time) {
            sway?.(time);
            roll?.(time);
          },
        }
      : undefined;
  effect?.seek(0, end);
  return { object, effect };
}

const turfShader = `
varying vec4 lawn;
uniform vec4 cutInfo;
uniform vec3 hole;
uniform float grainSeed,sandBase;
float speck(vec2 p){
 vec3 q=fract(vec3(p.xyx)*.1031);
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float tuft(vec2 p){
 vec2 i=floor(p),f=smoothstep(vec2(0.),vec2(1.),fract(p));
 return mix(mix(speck(i),speck(i+vec2(1,0)),f.x),mix(speck(i+vec2(0,1)),speck(i+1.),f.x),f.y)-.5;
}
vec3 turfColour(vec3 base){
 vec2 p=lawn.xy,uv=mat2(cutInfo.x,-cutInfo.y,cutInfo.y,cutInfo.x)*p;
 float pixel=max(length(fwidth(p)),.00001);
 float grain=tuft(p*2.2+grainSeed)*.17+tuft(p*19.)*.12*(1.-smoothstep(.015,.06,pixel));
 grain+=tuft(uv*vec2(330.,112.)+grainSeed)*.48*(1.-smoothstep(.002,.012,pixel));
 grain+=tuft(uv*vec2(610.,310.)+grainSeed)*.6*(1.-smoothstep(.001,.005,pixel));
 float edge=max(.006,pixel*.48);
 float green=1.-smoothstep(-edge,edge,lawn.z);
 float collar=1.-smoothstep(.32-edge,.32+edge,lawn.z);
 vec3 col=mix(mix(base,vec3(.056,.225,.032),collar),vec3(.14,.34,.05),green);
 vec2 bands=smoothstep(vec2(-.12),vec2(.12),sin(uv*3.14159/cutInfo.z+grain*.42))-.5;
 float lines=cutInfo.w>1.5?(bands.x+bands.y)*.16:bands.x*.25;
 col*=1.+grain+lines*step(.5,cutInfo.w)*(1.-smoothstep(.2,1.,pixel/cutInfo.z));
 float sand=max(sandBase,1.-smoothstep(-edge,edge,lawn.w));
 float rake=sin((uv.x+.05*sin(uv.y*3.))*180.)*(1.-smoothstep(.008,.035,pixel));
 col=mix(col,mix(vec3(.84,.645,.32),base,sandBase)*(1.+grain*.72+rake*.085),sand);
 float r=length(p-hole.xy);
 if(hole.z>.5 && r<.054) discard;
 return col;
}
`;
