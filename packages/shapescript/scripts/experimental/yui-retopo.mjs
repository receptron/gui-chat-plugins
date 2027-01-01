// Yui II. The fitted portrait supplies landmarks, pigmentation and rig poses.
// Build a single indexed surface with three open rims for eyes and mouth.
import * as T from "three";
const { smoothstep, clamp } = T.MathUtils;
const lipColumns = 70;
function cubic(t) {
  return [
    (1 - t) ** 3 / 6,
    (4 - 6 * t * t + 3 * t ** 3) / 6,
    (1 + 3 * t + 3 * t * t - 3 * t ** 3) / 6,
    t ** 3 / 6,
  ];
}
// Uniform bicubic cheek/jaw cage. Blend into the fitted nose and temples.
function cage(i, j) {
  const u = i / 5,
    v = j / 5,
    a = cubic(u % 1),
    b = cubic(v % 1);
  const samples = [];
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++)
      samples.push([
        201 * 5 * (Math.floor(v) + y - 1) + 5 * (Math.floor(u) + x - 1),
        a[x] * b[y],
      ]);
  return samples;
}
// Invert the posed landmark grid in the mouth region. The cage has
// no oral recess here, so the new annulus can follow the curved muzzle.
function project(src, x, y) {
  let u = 100 + x / 1.8,
    v = (y + 98) / 1.4;
  for (let step = 0; step < 9; step++) {
    u = clamp(u, 73, 126);
    v = clamp(v, 10, 46);
    const a = Math.floor(u),
      b = Math.floor(v),
      id = b * 201 + a,
      f = u - a,
      g = v - b;
    function read(attr, n) {
      const s = attr.array,
        i = id * attr.itemSize + n,
        d = attr.itemSize;
      const low = s[i],
        right = s[i + d],
        high = s[i + d * 201],
        last = s[i + d * 202];
      return (
        (low * (1 - f) + right * f) * (1 - g) + (high * (1 - f) + last * f) * g
      );
    }
    const pos = src.position;
    if (step === 8) return read;
    const dx = x - read(pos, 0),
      dy = y - read(pos, 1);
    const xx = pos.getX(id + 1) - pos.getX(id),
      xy = pos.getX(id + 201) - pos.getX(id),
      yx = pos.getY(id + 1) - pos.getY(id),
      yy = pos.getY(id + 201) - pos.getY(id);
    const det = xx * yy - xy * yx;
    if (Math.abs(det) < 0.001) return read;
    u += (dx * yy - dy * xy) / det;
    v += clamp((dy * xx - dx * yx) / det, -4, 4);
  }
}
function bind(head, skin, lids, lips) {
  const vertices = [],
    faces = [],
    bridge = [],
    skull = new Map();
  function vertex(mesh, id) {
    vertices.push({ src: mesh.geometry.attributes, id });
    return vertices.length - 1;
  }
  function sk(i, j) {
    const id = j * 201 + (j === 0 || j === 145 ? 0 : i % 200);
    if (!skull.has(id)) {
      const index = vertex(skin, id);
      skull.set(id, index);
      const w =
        smoothstep(Math.abs(i - 100), 12, 24) *
        (1 - smoothstep(Math.abs(i - 100), 44, 60)) *
        smoothstep(j, 5, 17) *
        (1 - smoothstep(j, 53, 65));
      if (w) Object.assign(vertices[index], { w, cage: cage(i, j) });
    }
    return skull.get(id);
  }
  function quad(a, b, c, d, flip = false) {
    if (flip) [b, c] = [c, b];
    if (a !== b && a !== c) faces.push(a, b, c);
    if (d !== b && d !== c) faces.push(c, b, d);
  }
  for (let j = 0; j < 145; j++)
    for (let i = 0; i < 200; i++) {
      const col = Math.abs(i + 0.5 - 100);
      if (col > 5 && col < 29 && Math.abs(j + 0.5 - 70) < 12) continue;
      if (col < 20 && j >= 10 && j < 40) continue;
      quad(sk(i, j), sk(i + 1, j), sk(i, j + 1), sk(i + 1, j + 1));
    }
  // Each half-ring runs from one commissure to the other. Weld the
  // radial seams and use existing skull vertices for the outermost row.
  function rings(width, depth, reverse, make) {
    const seam = [];
    for (const sign of [-1, 1]) {
      let prev;
      for (let v = 0; v <= depth; v++) {
        const row = [];
        for (let k = 0; k <= width; k++) {
          const end = k === 0 || k === width;
          const id = end && sign > 0 ? seam[v][k] : make(k, v, sign, prev?.[k]);
          row.push(id);
          if (k && v)
            quad(prev[k - 1], prev[k], row[k - 1], id, reverse !== sign < 0);
        }
        if (sign < 0) seam.push(row);
        prev = row;
      }
    }
  }
  for (const s of [-1, 1]) {
    rings(48, 14, s < 0, (k, v, sign) =>
      v === 14
        ? sk(
            100 + s * (5 + clamp(k - 12, 0, 24)),
            70 + sign * Math.min(12, k, 48 - k),
          )
        : vertex(lids[s + 1 + Number(sign > 0)], v * 49 + k),
    );
  }
  const count = 8;
  rings(lipColumns, 9 + count, false, (k, v, sign, prev) => {
    if (v <= 9) return vertex(lips[Number(sign > 0)], v * (lipColumns + 1) + k);
    const outer = sk(
      80 + clamp(k - 15, 0, 40),
      25 + sign * Math.min(15, k, 70 - k),
    );
    if (v === 9 + count) return outer;
    const inner = v === 10 ? prev : vertices[prev].inner;
    const index = vertices.length;
    vertices.push({ inner });
    bridge.push({ inner, outer, index, t: (v - 9) / count });
    return index;
  });
  // A narrow relaxation band crosses the original socket boundaries.
  // Leave the lash line fixed, including during asymmetric blinks.
  const band = new Map();
  for (let i = 0; i < vertices.length; i++) {
    const { src, id } = vertices[i];
    if (!src) continue;
    const col = Math.abs((id % 201) - 100),
      row = Math.abs(Math.floor(id / 201) - 70);
    const distance = Math.max(col - 29, 5 - col, row - 12);
    const weight =
      src === skin.geometry.attributes
        ? 1 - smoothstep(distance, 1, 5)
        : lids.some((m) => m.geometry.attributes === src)
          ? smoothstep(Math.floor(id / 49), 6, 13)
          : 0;
    if (weight) band.set(i, { weight, neighbors: new Set() });
  }
  for (let i = 0; i < faces.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const near = band.get(faces[i + k])?.neighbors;
      near?.add(faces[i + ((k + 1) % 3)]);
      near?.add(faces[i + ((k + 2) % 3)]);
    }
  }
  const buffer = new Float32Array(3 * vertices.length);
  function relax(attr, passes, strength) {
    for (let n = 0; n < passes; n++) {
      buffer.set(attr.array);
      for (const [i, { neighbors, weight }] of band) {
        q.setScalar(0);
        for (const j of neighbors) q.add(tmp.fromArray(buffer, j * 3));
        p.fromArray(buffer, i * 3).lerp(
          q.divideScalar(neighbors.size),
          weight * strength,
        );
        if (attr !== pos) p.normalize();
        attr.setXYZ(i, p.x, p.y, p.z);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setIndex(faces);
  function attr(name, n = 3) {
    const a = new T.BufferAttribute(new Float32Array(vertices.length * n), n);
    geo.setAttribute(name, a);
    return a;
  }
  const pos = attr("position"),
    col = attr("color"),
    uv = attr("uv", 2);
  const mesh = new T.Mesh(geo, skin.material);
  mesh.name = "YuiIISkin";
  mesh.userData.diffuseSkin = true;
  head.remove(skin, ...lids, ...lips);
  head.add(mesh);
  const p = new T.Vector3(),
    q = new T.Vector3(),
    tmp = new T.Vector3();
  return ({ smile = 0, open = 0 }) => {
    for (let i = 0; i < vertices.length; i++) {
      const v = vertices[i];
      if (!v.src) continue;
      const { src, id } = v;
      p.fromBufferAttribute(src.position, id);
      if (v.cage) {
        q.setScalar(0);
        for (const [point, w] of v.cage)
          q.addScaledVector(tmp.fromBufferAttribute(src.position, point), w);
        p.lerp(q, v.w);
      }
      pos.setXYZ(i, p.x, p.y, p.z);
      col.copyAt(i, src.color, id);
      if (src.uv) uv.copyAt(i, src.uv, id);
      else uv.setXY(i, 0.5 + p.x / 160, 0.5 + p.y / 210);
    }
    for (const { inner, outer, index, t } of bridge) {
      p.fromBufferAttribute(pos, inner).lerp(
        q.fromBufferAttribute(pos, outer),
        t,
      );
      pos.setXYZ(index, p.x, p.y, p.z);
      const src = skin.geometry.attributes,
        read = project(src, p.x, p.y);
      const f = smoothstep(t, 0, 0.38);
      pos.setZ(index, T.MathUtils.lerp(p.z, read(src.position, 2), f));
      col.setXYZ(
        index,
        read(src.color, 0),
        read(src.color, 1),
        read(src.color, 2),
      );
      uv.setXY(index, read(src.uv, 0), read(src.uv, 1));
      vertices[index].guide ??= new T.Vector3();
      vertices[index].guide
        .set(read(src.normal, 0), read(src.normal, 1), read(src.normal, 2))
        .multiplyScalar(smoothstep(t, 0, 0.27));
    }
    for (const a of [pos, col, uv]) a.needsUpdate = true;
    relax(pos, 4, 0.46);
    geo.computeVertexNormals();
    const normals = geo.attributes.normal;
    for (let i = 0; i < vertices.length; i++) {
      const { src, id, w = 0 } = vertices[i];
      if (!src) {
        q.copy(vertices[i].guide);
        p.fromBufferAttribute(normals, i)
          .lerp(tmp.copy(q).normalize(), 0.92 * q.length())
          .normalize();
        normals.setXYZ(i, p.x, p.y, p.z);
        continue;
      }
      if (src !== skin.geometry.attributes) continue;
      p.fromBufferAttribute(normals, i);
      q.fromBufferAttribute(src.normal, id);
      if (p.dot(q) > 0)
        p.lerp(
          q,
          0.93 *
            (1 -
              w * (1 - smile * open * 0.93 * smoothstep(-pos.getY(i), 38, 70))),
        ).normalize();
      normals.setXYZ(i, p.x, p.y, p.z);
    }
    relax(normals, 5, 0.78);
    geo.computeBoundingSphere();
  };
}
export const secondGeneration = { lipColumns, bind };
