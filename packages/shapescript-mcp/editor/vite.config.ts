import { defineConfig } from "vite";

// The movie editor: a page of its own, served from this machine alone. It
// fetches nothing but itself; a movie and its shapes are files its user picks.
export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  server: { host: "127.0.0.1", port: 8792 },
  preview: { host: "127.0.0.1", port: 8792 },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 4096 },
});
