import { resolve } from "node:path";
import { defineConfig } from "vite";

// The page a viewer-quality still is drawn in (`src/render/stillPage.ts`), as
// one file beside the package's entries: `dist/still-page.js`. Built after
// the entries (`emptyOutDir: false`), and by itself because it is not one of
// them: it runs in the headless browser `./render` drives, with the engine
// inside it. The bare `three` is left out, as in the entries, and the page's
// import map names the one copy the driver serves; `manifold-3d` is left out
// because the page never loads it.
export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, "src/render/stillPage.ts"),
      formats: ["es"],
      fileName: () => "still-page.js",
    },
    rollupOptions: {
      external: ["three", "manifold-3d"],
    },
  },
});
