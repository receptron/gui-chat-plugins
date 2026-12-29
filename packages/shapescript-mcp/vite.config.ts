import { resolve } from "node:path";
import { defineConfig } from "vite";

// The server: one entry, no DOM. The engine, the protocol and three stay
// external, so a deployment that also draws with three has one copy. Built
// after the view (vite.view.config.ts), into the same dist, which it must not
// empty.
export default defineConfig({
  define: {
    __GPU_VIEW_URL__: JSON.stringify(process.env.MULMO_GPU_VIEW_URL ?? ""),
  },
  build: {
    emptyOutDir: false,
    lib: {
      entry: { index: resolve(import.meta.dirname, "src/index.ts") },
      formats: ["es"],
      fileName: (_format, entry) => `${entry}.js`,
    },
    rollupOptions: {
      external: [
        "@gui-chat-plugin/mcp-site",
        "@gui-chat-plugin/shapescript",
        "gui-chat-protocol",
        "three",
      ],
      output: { exports: "named" },
    },
  },
});
