import * as T from "three";

// Six cosine-weighted hemispheres per cell in +X,-X,+Y,-Y,+Z,-Z order.
// Grid centres are half a cell inside the bounds. Keep one texel per direction.
export interface ProbeGrid {
  dims: number[];
  min: number[];
  size: number[];
  rgb: Uint8Array;
}
export function decodeGrid(text: string): ProbeGrid {
  const fail = () => {
    throw Error("Invalid irradiance grid. Rebuild with mulmo3d gi.");
  };
  if (text.length > 100000 || !text.startsWith("GI1:")) return fail();
  const [, header, encoded, ...other] = text.split(":");
  if (!header || header.length > 256 || !encoded || other.length) return fail();
  if (header.split(",").some((x) => !x.trim())) return fail();
  const fields = header.split(",").map(Number);
  const dims = fields.slice(0, 3),
    min = fields.slice(3, 6),
    size = fields.slice(6);
  if (
    fields.length !== 9 ||
    fields.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e8) ||
    size.some((x) => x < 1e-5) ||
    dims.some((x) => !Number.isInteger(x) || x < 2 || x > 16)
  )
    return fail();
  const count = dims.reduce((a, b) => a * b, 18);
  if (encoded.length !== (count / 3) * 4 || !/^[a-zA-Z0-9+/]+$/.test(encoded))
    return fail();
  return {
    dims,
    min,
    size,
    rgb: Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)),
  };
}

const helpers = `
uniform highp sampler3D mulmoGrid;
uniform vec3 gridDims, gridMin, gridSize;
uniform mat4 gridFrame;
uniform float gridGain;
vec3 probeSide(vec3 uv, float side) {
 vec3 encoded = texture(mulmoGrid,vec3(uv.xy,(uv.z+side)/6.)).rgb;
 return encoded*encoded*8.;
}
vec3 probeLight(vec3 eye, vec3 viewNormal) {
 vec3 world = cameraPosition - eye * mat3(viewMatrix);
 vec3 local = (gridFrame*vec4(world,1.)).xyz;
 vec3 dir = normalize(mat3(gridFrame)*(viewNormal*mat3(viewMatrix)));
 vec3 f = (local-gridMin)/gridSize;
 vec3 margin = .5/gridDims;
 vec3 uv = clamp(f+.45*dir/gridDims,margin,1.-margin);
 vec3 weight=dir*dir;
 vec3 light = weight.x*probeSide(uv,dir.x>=0.?0.:1.)+
              weight.y*probeSide(uv,dir.y>=0.?2.:3.)+
              weight.z*probeSide(uv,dir.z>=0.?4.:5.);
 vec3 edge = max(-f, f-1.)*gridDims;
 return light*gridGain*(1.-smoothstep(0.,1.,max(edge.x,max(edge.y,edge.z))));
}
`;
export function applyGrid(root: T.Group, g: ProbeGrid, gain: number) {
  const rgba = new Uint8Array((g.rgb.length / 3) * 4);
  for (let i = 0; i < g.rgb.length; i += 3)
    rgba.set(g.rgb.subarray(i, i + 3), (i / 3) * 4);
  const grid = new T.Data3DTexture(
    rgba,
    g.dims[0],
    g.dims[1],
    6 * (g.dims[2] ?? 0),
  );
  grid.format = T.RGBAFormat;
  grid.minFilter = grid.magFilter = T.LinearFilter;
  grid.unpackAlignment = 1;
  grid.needsUpdate = true;
  const frame = new T.Matrix4();
  const uniforms = {
    mulmoGrid: { value: grid },
    gridFrame: { value: frame },
    gridGain: { value: gain * Math.PI },
    gridDims: { value: new T.Vector3().fromArray(g.dims) },
    gridMin: { value: new T.Vector3().fromArray(g.min) },
    gridSize: { value: new T.Vector3().fromArray(g.size) },
  };
  const done = new Set<T.Material>();
  root.traverse((obj) => {
    if (!(obj instanceof T.Mesh)) return;
    for (const mat of Array.isArray(obj.material)
      ? obj.material
      : [obj.material]) {
      if (!(mat instanceof T.MeshStandardMaterial) || done.has(mat)) continue;
      done.add(mat);
      Object.assign(mat, { mulmoGrid: grid }); // disposed alongside other texture slots
      const key = mat.customProgramCacheKey(),
        compile = mat.onBeforeCompile,
        before = mat.onBeforeRender;
      // Read by the optional WebGPU module, which may have its own module
      // graph. Keep the root out of material enumeration and serialization.
      Object.defineProperty(mat, "mulmoProbe", {
        configurable: true,
        value: {
          root,
          uniforms,
          key,
          custom: Object.hasOwn(mat, "onBeforeCompile"),
        },
      });
      mat.customProgramCacheKey = () => key + "/probe-1";
      mat.onBeforeRender = function (...args) {
        before.apply(this, args);
        frame.copy(root.matrixWorld).invert();
      };
      mat.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        const hook = "#include <lights_fragment_maps>";
        shader.fragmentShader =
          helpers +
          shader.fragmentShader.replace(
            hook,
            hook + "\nirradiance += probeLight(vViewPosition, normal);",
          );
      };
    }
  });
}
