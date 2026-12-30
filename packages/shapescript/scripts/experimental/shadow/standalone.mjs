import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
process.stdout.write(
  read("index.html").replace(
    /import\s*\{\s*\w+\s*\}\s*from\s*"\.\/(\w+\.mjs)";/g,
    (_, file) => read(file),
  ),
);
