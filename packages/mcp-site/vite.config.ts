import { resolve } from "node:path";
import { defineConfig } from "vite";

// Two entries, no DOM: what a site stands on, and what its tests stand on.
// The second needs Node (node:sqlite) and is never part of a deployment.
export default defineConfig({
  build: {
    lib: {
      entry: {
        index: resolve(import.meta.dirname, "src/index.ts"),
        testing: resolve(import.meta.dirname, "src/testing.ts"),
      },
      formats: ["es"],
      fileName: (_format, entry) => `${entry}.js`,
    },
    rollupOptions: {
      external: [/^node:/],
      output: { exports: "named" },
    },
  },
});
