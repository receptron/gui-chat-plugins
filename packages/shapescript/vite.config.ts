import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// Six entries (with the browser `./vrm`, the VRM loader): the server-facing `.`/core (tool definition + execute, which
// only type-imports gui-chat-protocol), the browser `./vue` (View/Preview +
// the Three.js renderer), the browser `./sound` (a model's music, which the
// View and the MCP view share) and the SERVER-only `./render`. `vue` and
// `gui-chat-protocol/vue` are externalised so the plugin and host share ONE
// instance (the injected PLUGIN_RUNTIME_KEY Symbol must match). `three` itself
// is external for the same reason: a host that draws the model with its own
// three (mulmoserver's scene and exporters) must share ONE copy. Only the bare
// `three` — the `three/examples/jsm/*` modules and the CSG helpers stay bundled
// and import it from here. Leaving them external splits three in Node:
// `three-bvh-csg` has no `exports`, so Node loads its UMD build, which
// `require`s three.cjs next to our three.module.js. `@gui-chat-plugin/common` is
// a dependency, imported rather than copied.
export default defineConfig({
  plugins: [
    vue(),
    tailwindcss(),
    {
      // The full Three LTC tables exceed the MCP response limit. Keep every
      // fourth sample plus both endpoints and reconstruct the 64² lookup grid.
      name: "compact-area-light",
      transform(code, id) {
        if (!id.endsWith("/lights/RectAreaLightTexturesLib.js")) return;
        let count = 0;
        const packed = code.replace(
          /const LTC_MAT_([12]) = \[(.*?)\];/g,
          (_, i, body: string) => {
            const values = body
              .split(",")
              .map((v) => Number(v.replaceAll(" ", "")));
            if (values.length !== 64 * 64 * 4 || !values.every(Number.isFinite))
              throw Error("Unexpected LTC data");
            const grid = Array.from({ length: 17 }, (_, j) =>
              Math.min(63, j * 4),
            );
            const samples = grid.flatMap((y) =>
              grid.flatMap((x) =>
                values.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 4),
              ),
            );
            const data = deflateRawSync(
              new Uint8Array(new Float32Array(samples).buffer),
            ).toString("base64");
            count++;
            return `const LTC_MAT_${i}=expand("${data}");`;
          },
        );
        if (count !== 2) throw Error("Missing Three LTC data");
        return `import {inflateSync} from "three/examples/jsm/libs/fflate.module.js";
        function expand(data){
          const source=new Float32Array(inflateSync(Uint8Array.from(atob(data),c=>c.charCodeAt(0))).buffer);
          return Array.from({length:16384},(_,i)=>{
            const x=(i>>2)%64,y=i>>8;
            const index=((y>>2)*17+(x>>2))*4+(i%4);
            const t=x%4/(x>=60?3:4),u=y%4/(y>=60?3:4);
            const line=k=>source[k]*(1-t)+source[k+4]*t;
            return line(index)*(1-u)+line(index+68)*u;
          });
        }
        ${packed}`;
      },
    },
    {
      // The MCP view ships as uncompressed HTML inside JSON. Keep the font
      // inline and lossless without spending 60 kB on outline coordinates.
      name: "pack-helvetiker",
      enforce: "pre",
      resolveId(source) {
        if (source === "./fonts/helvetiker_regular.typeface.json")
          return "\0packed-helvetiker";
      },
      load(id) {
        if (id !== "\0packed-helvetiker") return;
        const file = resolve(
          __dirname,
          "src/shapescript/fonts/helvetiker_regular.typeface.json",
        );
        this.addWatchFile(file);
        const bytes = deflateRawSync(readFileSync(file), { level: 9 }).toString(
          "base64",
        );
        return `import {inflateSync} from "three/examples/jsm/libs/fflate.module.js";
      export default JSON.parse(new TextDecoder().decode(inflateSync(Uint8Array.from(atob("${bytes}"), c=>c.charCodeAt(0)))));`;
      },
    },
  ],
  build: {
    lib: {
      entry: {
        index: resolve(__dirname, "src/index.ts"),
        core: resolve(__dirname, "src/core/index.ts"),
        vue: resolve(__dirname, "src/vue/index.ts"),
        render: resolve(__dirname, "src/render/index.ts"),
        sound: resolve(__dirname, "src/sound/index.ts"),
        vrm: resolve(__dirname, "src/vrm/index.ts"),
      },
      name: "GuiChatPluginShapeScript",
      formats: ["es", "cjs"],
      fileName: (format, entry) => `${entry}.${format === "es" ? "js" : "cjs"}`,
    },
    rollupOptions: {
      // `puppeteer` and the node built-ins belong to the SERVER-only `./render`
      // entry: external so a browser driver is never bundled, and so the host's
      // own hoisted copy is the one that runs.
      external: [
        "@gui-chat-plugin/common",
        // ESM-only, with its WebAssembly beside it: imported dynamically by
        // the printable STL export and resolved by the host, never bundled.
        "manifold-3d",
        // The synthesizer, imported dynamically by `./sound` when the user
        // turns a model's music on: a host's bundler makes it a chunk of its
        // own, and nothing else here names it.
        "jinglescript/browser",
        "vue",
        "gui-chat-protocol",
        "gui-chat-protocol/vue",
        "puppeteer",
        "three",
        // A dependency of the `./vrm` entry alone, resolved by the host.
        "@pixiv/three-vrm",
        "node:fs/promises",
        "node:module",
        "node:path",
        "node:url",
      ],
      output: {
        exports: "named",
        globals: { vue: "Vue" },
        assetFileNames: "style.[ext]",
      },
    },
    cssCodeSplit: false,
  },
});
