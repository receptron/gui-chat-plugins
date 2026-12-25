import { unzlibSync } from "three/examples/jsm/libs/fflate.module.js";

export type Faces = Record<string, Record<string, { ha: number; o?: string }>>;
export type FontFetch = (url: string) => Promise<Response>;

// Only these versioned assets, never a user-supplied URL. The Worker reads
// through its binding and the embedded and standalone players use HTTPS.
// The page tables below are copied in shapescript's src/render/fonts.ts
// (the offline still): change both together.
export async function loadFonts(
  script: string,
  read: FontFetch = (url) => fetch(url),
): Promise<Faces> {
  const faces: Faces = Object.create(null);
  const jobs: Array<() => Promise<void>> = [];
  if (!/\bfont\b/.test(script)) return faces;
  const pages = new Set([0]);
  for (const match of script.matchAll(/"([^"\n]*)"/g)) {
    for (const c of match[1] ?? "") pages.add(c.charCodeAt(0) >> 9);
  }
  for (const name of [
    "Great Vibes",
    "Noto Sans JP",
    "Noto Serif JP",
    "Zen Maru Gothic",
  ]) {
    if (!script.includes('"' + name + '"')) continue;
    const family = name.toLowerCase().replaceAll(" ", "");
    // Bold for a `weight` statement anywhere (any Noto family), or for 700
    // right after this family on its line (`font "Noto Serif JP" 700`). The
    // same rule as shapescript's src/render/fonts.ts: change both together.
    const bold =
      family.startsWith("noto") &&
      (/\bweight\b/.test(script) ||
        [...script.matchAll(/"([^"\n]*)"[ \t]+700(?![\w.])/g)].some(
          (match) => match[1] === name,
        ));
    for (const weight of bold ? [400, 700] : [400]) {
      const face: Faces[string] = Object.create(null);
      faces[name + (weight === 700 ? " 700" : "")] = face;
      for (const page of pages) {
        if (
          family === "greatvibes"
            ? ![
                0, 1, 2, 7, 14, 15, 16, 17, 18, 19, 22, 83, 85, 123, 124, 125,
              ].includes(page)
            : family === "zenmarugothic"
              ? ![0, 1, 2, 15, 16, 17, 18, 19, 24, 25, 124, 125, 127].includes(
                  page,
                ) &&
                (page < 39 || page > 79)
              : ![0, 1, 2, 124, 125, 127].includes(page) &&
                (page < 15 || page > 79 || page === 22)
        )
          continue;
        jobs.push(async () => {
          const url =
            "https://share.mulmocast.com/fonts/v1/" +
            family +
            "-" +
            weight +
            "-" +
            page +
            ".bin";
          const response = await read(url);

          if (!response.ok) throw Error("Cannot load " + name);
          const data = unzlibSync(new Uint8Array(await response.arrayBuffer()));
          const table = JSON.parse(new TextDecoder().decode(data));
          for (const char in table)
            if (
              (page === 0 && char.charCodeAt(0) < 128) ||
              script.includes(char)
            )
              face[char] = table[char];
        });
      }
    }
  }
  if (jobs.length > 48) throw Error("Too many font pages in this scene");
  await Promise.all(
    Array.from({ length: Math.min(4, jobs.length) }, async () => {
      while (jobs.length) await jobs.pop()?.();
    }),
  );
  return faces;
}
