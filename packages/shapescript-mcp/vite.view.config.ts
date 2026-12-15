import { resolve } from "node:path";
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
  define: { "process.env.NODE_ENV": '"production"' },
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
