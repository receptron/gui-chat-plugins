import { runBake } from "../src/cli/bake-glb";
export { bakeGlb, bakeUsdz } from "../src/cli/bake-glb";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
if (
  process.argv[1] &&
  pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url
)
  runBake(process.argv.slice(2), process.cwd())
    .then(console.log)
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
