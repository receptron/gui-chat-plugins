import { filteredSurface } from "./filtered-surface.mjs";
import * as T from "three";
import { applyGlsl } from "../../src/shapescript/glslMaterial.ts";
import { validateGlsl } from "../../src/shapescript/glsl.ts";
import { shader } from "./bark.mjs";

// Take a 100 by 50 mm crop, assuming the fitted patch spans one metre.
const width = 0.1,
  height = 0.05,
  depth = 0.012,
  nx = 640,
  ny = 320;
const renderer = new T.WebGLRenderer({
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(1000, 600);
renderer.debug.onShaderError = (gl, program, v, f) => {
  throw Error(
    gl.getProgramInfoLog(program) +
      gl.getShaderInfoLog(v) +
      gl.getShaderInfoLog(f),
  );
};
const camera = new T.OrthographicCamera(-0.055, 0.055, 0.033, -0.033, 0.01, 2);
const world = new T.Scene();
const key = new T.DirectionalLight(0xffefcf, 2.55);
key.position.set(-1, -0.35, 0.64);
world.add(key, new T.AmbientLight(0xe0efff, 0.88));

// The two catalog shaders take three arguments, use only p and base and
// return vec4. Keep both stages in the undeformed reference frame.
function at(mat, xy) {
  return mat.tatami
    ? `vec3(-(${xy}).y,(${xy}).x,0.)`
    : `vec3(${xy},0.)+vec3(0.,.07,0.)`;
}
function heights(mat) {
  const { color, params } = mat;
  if (!renderer.extensions.has("EXT_color_buffer_float"))
    throw Error("Float targets required");
  const target = new T.WebGLRenderTarget(nx + 1, ny + 1, {
    type: T.FloatType,
    depthBuffer: false,
  });
  const material = new T.ShaderMaterial({
    uniforms: {
      tint: { value: new T.Color(...color) },
      controls: { value: new T.Vector4(...(params ?? [0, 0, 0, 0])) },
    },
    vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `uniform vec3 tint; uniform vec4 controls;
 struct Surface {vec3 dye; float height; vec3 glow; float rough; float metal; float cover;};
 ${mat.source ? validateGlsl(mat.source) : shader}
 void main(){
 vec2 xy=((gl_FragCoord.xy-.5)/vec2(${nx}.,${ny}.)-.5)*vec2(${width},-${height});
 gl_FragColor=${mat.source ? `shade(${at(mat, "xy")},vec3(0.,0.,1.),tint).wxyz` : "vec4(shade(vec3(xy,0.),vec3(0.,0.,1.),tint,controls,0.).height,0.,0.,1.)"};
 }`,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  renderer.setRenderTarget(target);
  renderer.render(quad, camera);
  const data = new Float32Array(4 * (nx + 1) * (ny + 1));
  renderer.readRenderTargetPixels(target, 0, 0, nx + 1, ny + 1, data);
  renderer.setRenderTarget(null);
  target.dispose();
  quad.geometry.dispose();
  material.dispose();
  if (mat.filtered)
    mat.skin = filteredSurface(mat, data, nx, ny, width, height);
  return data;
}

function catalogSkin(mat, displaced) {
  const skin = new T.MeshPhysicalMaterial({
    color: new T.Color(...mat.color),
    roughness: mat.roughness,
    clearcoat: mat.coat,
    clearcoatRoughness: mat.coatRoughness,
  });
  applyGlsl(skin, mat.source);
  const compile = skin.onBeforeCompile;
  const key = skin.customProgramCacheKey();
  skin.customProgramCacheKey = () => key + ":" + mat.tatami + ":" + displaced;
  skin.onBeforeCompile = (program, r) => {
    compile.call(skin, program, r);
    const vary = "varying float meshHeight;\n";
    program.vertexShader =
      vary +
      program.vertexShader.replace(
        "vGlslPosition = position * glslFrame;",
        `meshHeight=position.z; vGlslPosition=${at(mat, "position.xy")};`,
      );
    // Let the original bump cover detail left over from the grid.
    program.fragmentShader =
      vary +
      program.fragmentShader.replace(
        "glslH(glslShaded.w);",
        "glslH(glslShaded.w)-meshHeight;",
      );
    if (
      !program.fragmentShader.includes("-meshHeight;") ||
      !program.vertexShader.includes("meshHeight=position.z")
    )
      throw Error("Unexpected GLSL layout");
  };
  return skin;
}
function slab(mat, data, stride = 1) {
  const group = new T.Group();
  const cols = data ? nx / stride : 1,
    rows = data ? ny / stride : 1;
  const face = new T.PlaneGeometry(width, height, cols, rows);
  const pos = face.attributes.position;
  if (data) {
    for (let i = 0; i < pos.count; i++)
      pos.setZ(
        i,
        data[
          4 *
            stride *
            (Math.floor(i / (cols + 1)) * (nx + 1) + (i % (cols + 1)))
        ],
      );
    if (!mat.filtered) face.computeVertexNormals();
  }
  if (data && mat.filtered) group.add(new T.Mesh(face, mat.skin));
  else if (mat.source) group.add(new T.Mesh(face, catalogSkin(mat, !!data)));
  else {
    const skin = new T.MeshStandardMaterial({
      color: new T.Color(...mat.color),
    });
    // Avoid applying the same height a second time to the displaced mesh.
    const flat = shader.replace(".035*relief/params.x", "0.0");
    if (flat === shader) throw Error("Missing height expression");
    applyGlsl(skin, data ? flat : shader, mat.params);
    group.add(new T.Mesh(face, skin));
  }
  // The camera turns about X. Only the negative-Y cut edge faces it.
  const side = new T.PlaneGeometry(width, depth, cols, 1);
  for (let i = 0; i <= cols; i++) {
    const edge = rows * (cols + 1) + i;
    side.attributes.position.setXYZ(
      i,
      pos.getX(edge),
      -height / 2,
      pos.getZ(edge),
    );
    side.attributes.position.setXYZ(
      i + cols + 1,
      pos.getX(edge),
      -height / 2,
      -depth,
    );
  }
  side.computeVertexNormals();
  group.add(
    new T.Mesh(
      side,
      new T.MeshStandardMaterial({
        color: mat.tatami ? 0x998452 : mat.source ? 0x68371e : 0x80583c,
        roughness: 0.92,
      }),
    ),
  );
  return group;
}

window.profile = (mat, angles, stride = 4) => {
  const data = heights(mat);
  const models = [
    slab(mat, null),
    slab(mat, data, stride),
    ...(mat.source ? [slab(mat, data, 4)] : []),
    slab(mat, data),
  ];
  const result = [];
  for (const angle of angles) {
    const a = (angle * Math.PI) / 180;
    const mid = -depth * 0.5 * Math.sin(a);
    camera.top = 0.033 + mid;
    camera.bottom = -0.033 + mid;
    camera.updateProjectionMatrix();
    camera.position.set(0, -Math.sin(a), angle === 90 ? 0 : Math.cos(a));
    camera.up.set(0, Math.cos(a), Math.sin(a));
    camera.lookAt(0, 0, 0);
    for (const model of models) {
      world.add(model);
      renderer.render(world, camera);
      const canvas = renderer.domElement;
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      const ctx = copy.getContext("2d");
      ctx.drawImage(canvas, 0, 0);
      const pixels = ctx.getImageData(0, 0, copy.width, copy.height).data;
      const top = [];
      for (let x = 60; x < 940; x++) {
        let y = 0;
        while (y < copy.height && pixels[4 * (y * copy.width + x) + 3] < 128)
          y++;
        if (y === copy.height) throw Error("Missing silhouette");
        top.push(y);
      }
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#c4d5d2";
      ctx.fillRect(0, 0, copy.width, copy.height);
      result.push({
        angle,
        top,
        span: Math.max(...top) - Math.min(...top),
        image: (mat.source
          ? copy.toDataURL("image/png")
          : copy.toDataURL("image/jpeg", 0.96)
        ).split(",")[1],
      });
      world.remove(model);
    }
  }
  return result;
};

// Only for the local profile benchmark.
export { T, world, camera, renderer, heights, slab };
