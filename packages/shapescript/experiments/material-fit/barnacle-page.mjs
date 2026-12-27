import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
const { outputFiles } = await build({
  entryPoints: ["barnacles.mjs"],
  bundle: true,
  write: false,
  minify: true,
});
const template = await readFile("barnacles.html", "utf8");
await writeFile(
  process.argv[2],
  template.replace(
    '<script type="module" src="./barnacles.mjs"></script>',
    () =>
      "<script>" +
      outputFiles[0].text.replaceAll("</script", "<\\/script") +
      "</script>",
  ),
);
