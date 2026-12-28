import { deflateRawSync } from "node:zlib";
import { resolve } from "node:path";
import ts from "typescript";
import { defineConfig } from "vite";

// The view's script as ONE file with everything in it — the engine, three and
// the MCP Apps client — for scripts/inline-view.mjs to put inside view.html.
// A host shows the view at an origin of its own, under its own content
// security policy, so a page that fetches nothing needs nothing allowed.
//
// `manifold-3d` stays external: the engine imports it dynamically, only for
// the printable STL and the manifold CSG engine, neither of which the view
// calls. Bundled, it would add its WebAssembly loader to every view.
export default defineConfig({
  // Keep the resource below the host response budget. Three ships GLSL as
  // string literals. Pack the long ones together and restore them verbatim
  // before Three initializes, using the inflater already bundled for fonts.
  plugins: [
    {
      name: "pack-three-shaders",
      transform(code, id) {
        const engine =
          (id.includes("/shapescript/dist/") ||
            id.includes("/@pixiv/three-vrm")) &&
          id.endsWith(".js");
        if (!engine && !id.endsWith("/three/build/three.module.js")) return;
        const chunks: string[] = [];
        let source: string;
        if (engine) {
          const file = ts.createSourceFile(
            id,
            code,
            ts.ScriptTarget.Latest,
            false,
            ts.ScriptKind.JS,
          );
          let offset = 0;
          const parts: string[] = [];
          function pack(node: ts.Node) {
            if (
              (ts.isStringLiteral(node) ||
                ts.isNoSubstitutionTemplateLiteral(node)) &&
              node.text.length > 400 &&
              /(uniform |varying |void main|gl_FragColor|self\.onmessage)/.test(
                node.text,
              )
            ) {
              parts.push(
                code.slice(offset, node.getStart(file)),
                `shaderStrings[${chunks.push(node.text) - 1}]`,
              );
              offset = node.end;
            }
            ts.forEachChild(node, pack);
          }
          pack(file);
          source = parts.join("") + code.slice(offset);
        } else
          source = code.replace(
            /^var (\w+) = ("[^\n]{128,}");$/gm,
            (line, name, literal) => {
              if (!literal.includes("\\n")) return line;
              const index = chunks.push(JSON.parse(literal)) - 1;
              return `var ${name} = shaderStrings[${index}];`;
            },
          );
        if (!chunks.length) return;
        const data = deflateRawSync(JSON.stringify(chunks), {
          level: 9,
        }).toString("base64");
        return `import {inflateSync} from "three/examples/jsm/libs/fflate.module.js";
        const shaderStrings = JSON.parse(new TextDecoder().decode(inflateSync(Uint8Array.from(atob("${data}"), c => c.charCodeAt(0)))));
        ${source}`;
      },
    },
  ],
  define: {
    __GPU_VIEW_URL__: JSON.stringify(process.env.MULMO_GPU_VIEW_URL ?? ""),
    "process.env.NODE_ENV": '"production"',
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    lib: {
      entry: {
        "view-script": resolve(import.meta.dirname, "src/view/view.ts"),
      },
      formats: ["es"],
      fileName: (_format, entry) => `${entry}.js`,
    },
    rollupOptions: {
      external: ["manifold-3d"],
      // The synthesizer a model's music is played with (JingleScript, loaded
      // by the plugin's `./sound`) does not say that its modules only define
      // things, so all of it would be kept: its guide for a language model,
      // its sheet music, its MIDI. They do only that, and what `render` does
      // not reach is left out.
      treeshake: {
        moduleSideEffects: [
          {
            test: /[\\/]node_modules[\\/]jinglescript[\\/]/,
            sideEffects: false,
          },
          // The MCP Apps client is built on the MCP client, of which the view
          // uses the protocol alone. What nothing reaches from there (its
          // JSON Schema validator, its OAuth errors) only defines things too.
          {
            test: /[\\/]node_modules[\\/](@modelcontextprotocol|pkce-challenge)[\\/]/,
            sideEffects: false,
          },
        ],
      },
      output: {
        inlineDynamicImports: true,
        // A library in the es format is left its whitespace by Vite, for
        // whoever bundles it next. Nothing bundles this one: it is put in
        // the page as it is, and the page is sent whole to every host that
        // reads it, so the whitespace goes. (Names and syntax are minified
        // as they were.)
        minify: { compress: true, mangle: true, codegen: true },
      },
    },
  },
});
