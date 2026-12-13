// What `manifold-3d` is in the worker (wrangler.toml's alias). The engine
// imports it dynamically, only for the printable STL and the manifold CSG
// engine, and the server calls neither: bundled, its WebAssembly would be in
// every start of the worker.
export default function Module(): never {
  throw new Error("manifold-3d is not part of this worker");
}
