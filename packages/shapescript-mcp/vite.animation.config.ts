import { resolve } from "node:path";
import { defineConfig } from "vite";
import view from "./vite.view.config.ts";

// The animation renderer's script, built as the view's is, beside it. (Its
// entry replaces the view's: merged, there would be two.)
export default defineConfig({
  ...view,
  build: {
    ...view.build,
    emptyOutDir: false,
    lib: {
      entry: {
        "animation-script": resolve(
          import.meta.dirname,
          "src/view/animation.ts",
        ),
      },
      formats: ["es"],
      fileName: (_format, entry) => `${entry}.js`,
    },
  },
});
