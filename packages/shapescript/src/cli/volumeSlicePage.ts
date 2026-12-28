import * as T from "three";
import { createVolumeCache } from "../display/volumeCache";
import { screenVertex } from "../display/volumeShaders";
import type { sliceData } from "./volumeSlice";

function element<E extends HTMLElement>(selector: string) {
  const el = document.querySelector<E>(selector);
  if (!el) throw Error("Missing " + selector);
  return el;
}

function open() {
  const { spec, volume, axis, at, time } = JSON.parse(
    element("#data").textContent ?? "",
  ) as ReturnType<typeof sliceData>;
  const canvas = element<HTMLCanvasElement>("canvas");
  const normal = element<HTMLSelectElement>("#axis");
  const slider = element<HTMLInputElement>("#at");
  const channel = element<HTMLSelectElement>("#channel");
  normal.value = axis;
  slider.value = String(at);
  const renderer = new T.WebGLRenderer({ canvas });
  renderer.debug.onShaderError = () => {
    throw Error("Cannot compile volume shader");
  };
  const eye = new T.Camera();
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial());
  quad.frustumCulled = false;
  const cache = createVolumeCache(renderer, (shader, target, z) => {
    quad.material = shader;
    renderer.setRenderTarget(target, z);
    renderer.render(quad, eye);
  });
  cache.begin([spec], time);
  const { field, lightMap } = cache.get(spec);
  renderer.setRenderTarget(null);
  const plane = { value: 0 },
    depth = { value: 0 },
    light = { value: 0 };
  quad.material = new T.ShaderMaterial({
    uniforms: {
      plane,
      depth,
      light,
      field: { value: field },
      lightMap: { value: lightMap },
    },
    vertexShader: screenVertex,
    fragmentShader: `
   precision highp sampler3D;
   varying vec2 uvScreen;
   uniform sampler3D field,lightMap;
   uniform int plane,light;
   uniform float depth;
   void main(){
     vec3 p=vec3(fract(2.*uvScreen.x),uvScreen.y,depth);
     if(plane==0)p=p.zyx;
     if(plane==1)p=p.xzy;
     vec2 sampleRG=texture(field,p).rg;
     float rho=${spec.glsl ? "dot(sampleRG,vec2(32.,32./255.))" : "sampleRG.r"};
     float t=texture(lightMap,p)[light];
     vec3 density=vec3(.55,.87,1.)*${spec.glsl ? "log2(1.+rho)/log2(33.)" : "rho"};
     gl_FragColor=vec4(uvScreen.x<.5?density:vec3(1.,.86,.57)*t,1.);
   }`,
  });
  element("#details").textContent =
    `#${volume} · ${spec.type} · ${spec.quality} · seed ${spec.seed} · density multiplier ${spec.density} · ${spec.glsl ? time + " s" : "static grids"}`;
  element("#status").textContent =
    `Raw density ${spec.glsl ? "0–32 (log scale)" : "0–1"} in blue. Light transmission 0–1 in gold. Black indicates zero. Both grids precede camera shading.`;
  function draw() {
    plane.value = normal.selectedIndex;
    depth.value = slider.valueAsNumber;
    light.value = channel.selectedIndex;
    const [x, y, z] = spec.size;
    const aspect =
      plane.value === 0 ? z / y : plane.value === 1 ? x / z : x / y;
    const width = Math.min(768, Math.max(1, Math.round(768 * aspect)));
    const height = Math.min(768, Math.max(1, Math.round(768 / aspect)));
    renderer.setSize(width * 2, height, false);
    element("section").style.maxWidth = "max(320px, " + 2 * aspect * 65 + "vh)";

    const axes =
      plane.value === 0 ? "Z → Y ↑" : plane.value === 1 ? "X → Z ↑" : "X → Y ↑";
    element("output").textContent = depth.value.toFixed(3) + " · " + axes;
    renderer.render(quad, eye);
  }
  normal.onchange = slider.oninput = channel.onchange = draw;
  draw();
}
try {
  open();
} catch (error) {
  element("#status").textContent =
    "WebGL 2 grid preview failed. " + String(error);
}
