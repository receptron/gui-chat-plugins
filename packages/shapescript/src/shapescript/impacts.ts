import * as THREE from "three";
import { scatterRandom } from "./scatter";

// A fixed random phase per cell gives one event per period. Move the
// centre on every impact. Both the falling streak and ring use the same
// event, even on a backward seek or the first frame of a shot.
export function impacts(
  width: number,
  height: number,
  seed: number,
  rate: number,
  lifetime: number,
) {
  const cell = 1 / Math.sqrt(rate * lifetime);
  if (!Number.isFinite(Math.fround(cell)))
    throw Error("surface drops rate is too small");
  const columns = Math.ceil(width / cell),
    rows = Math.ceil(height / cell);
  const count = columns * rows;
  if (count > 16384)
    throw Error(
      "surface drops exceed 16384 cells. Reduce size, drops or lifetime.",
    );
  const random = scatterRandom(seed);
  const phases = Array.from(
    { length: count },
    () => [random(), random(), random()] as const,
  );
  // Pack even very long, narrow sheets into a texture at most 128 by 128.
  const stride = Math.min(128, count);
  const lines = Math.ceil(count / stride);
  const data = new Float32Array(stride * lines * 4);
  const texture = new THREE.DataTexture(
    data,
    stride,
    lines,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  const grid = new THREE.Vector3(width / 2, height / 2, cell);
  const dims = new THREE.Vector2(columns, rows);
  const positions = new THREE.BufferAttribute(new Float32Array(count * 6), 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", positions);
  const streaks = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({
      color: 0xe8f5ff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  streaks.frustumCulled = false;
  streaks.userData.skipProbe = true;
  const frac = (x: number) => x - Math.floor(x);
  function update(time: number) {
    let n = 0;
    for (const [i, [phase, u, v]] of phases.entries()) {
      const t = time / lifetime + phase;
      const index = Math.floor(t);
      const age = t - index;
      const x = i % columns,
        z = Math.floor(i / columns);
      const px = (event: number) => (x + frac(u + 0.754877666 * event)) * cell;
      const pz = (event: number) => (z + frac(v + 0.569840291 * event)) * cell;
      const cx = px(index),
        cz = pz(index);
      data[i * 4] = cx;
      data[i * 4 + 1] = cz;
      data[i * 4 + 2] = age;
      data[i * 4 + 3] = cx < width && cz < height ? 1 : 0;
      const y = (1 - age) * lifetime * 6;
      if (y > 1.5) continue;
      const a = px(index + 1),
        b = pz(index + 1);
      if (a >= width || b >= height) continue;
      positions.setXYZ(n++, a - width / 2, y, b - height / 2);
      positions.setXYZ(n++, a - width / 2, y + 0.055, b - height / 2);
    }
    geometry.setDrawRange(0, n);
    positions.needsUpdate = true;
    geometry.boundingBox = null;
    geometry.boundingSphere = null;
    texture.needsUpdate = true;
  }
  return { texture, grid, dims, streaks, update };
}

export const ringShader = `
uniform sampler2D impactData;
uniform vec3 impactGrid;
uniform vec2 impactDims;
uniform vec2 impactParams;
vec2 impactSlope(vec2 position) {
 vec2 p=position+impactGrid.xy;
 ivec2 cell=ivec2(floor(p/impactGrid.z));
 int stride=textureSize(impactData,0).x;
 ivec2 dims=ivec2(impactDims);
 float footprint=length(fwidth(p))/impactParams.x;
 vec2 sum=vec2(0.);
 for(int z=-1;z<=1;z++) for(int x=-1;x<=1;x++){
   ivec2 at=cell+ivec2(x,z);
   if(any(lessThan(at,ivec2(0)))||any(greaterThanEqual(at,dims))) continue;
   int index=at.y*dims.x+at.x;
   vec4 eventData=texelFetch(impactData,ivec2(index%stride,index/stride),0);
   vec2 delta=(p-eventData.xy)/impactParams.x;
   float r=length(delta), age=eventData.z;
   float d=r-age;
   float envelope=exp(-58.*d*d)*smoothstep(0.,.06,age)*(1.-smoothstep(.15,1.,age))*(1.-smoothstep(.84,1.,r));
   sum+=eventData.w*delta/max(.02,r)*sin(49.*d)*envelope;
 }
 return .32*impactParams.y*sum*(1.-smoothstep(.035,.14,footprint));
}
`;
