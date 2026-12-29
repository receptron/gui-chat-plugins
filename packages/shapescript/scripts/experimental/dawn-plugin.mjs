import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
export async function dawnPlugins(root, fromPackage, sky) {
  // `three/webgpu` first, and from the WebGL build only the names it has not
  // (ShaderChunk, UniformsLib, WebGLRenderer…): the two share `three.core.js`,
  // so there is one Mesh and one Material whichever the engine reaches.
  const builds = dirname(fromPackage.resolve("three"));
  const classic = join(builds, "three.module.js");
  const webgpu = join(builds, "three.webgpu.js");
  const inWebGPU = await import(pathToFileURL(webgpu));
  const onlyClassic = Object.keys(await import(pathToFileURL(classic))).filter(
    (name) =>
      name !== "default" && name !== "WebGLRenderer" && !(name in inWebGPU),
  );
  const three =
    `export * from ${JSON.stringify(webgpu)};\n` +
    (sky
      ? 'export { SkyPMREM as PMREMGenerator } from "./scripts/experimental/sky-port.mjs";\n'
      : "") +
    // What the engine asks of "the WebGL renderer" (`display/localReflections`)
    // it asks of this one.
    `export { WebGPURenderer as WebGLRenderer } from ${JSON.stringify(webgpu)};\n` +
    `export { ${onlyClassic.join(", ")} } from ${JSON.stringify(classic)};\n`;
  return [
    {
      name: "three-is-three-webgpu",
      setup(setup) {
        setup.onResolve({ filter: /^three$/ }, () => ({
          path: "three",
          namespace: "dawn",
        }));
        setup.onLoad({ filter: /^three$/, namespace: "dawn" }, () => ({
          contents: three,
          resolveDir: root,
        }));
      },
    },
  ];
}
