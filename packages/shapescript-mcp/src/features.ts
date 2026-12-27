import { features } from "./catalog";

export const FEATURE_TOOL = "search_features";
export const LIST_FEATURES_TOOL = "list_features";
export const GET_FEATURE_TOOL = "get_feature";

const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();
export const categories = [...new Set(features.map((f) => f.category))];
const grouped = (detail: boolean, category?: string) =>
  categories
    .filter((c) => !category || c === category)
    .map((c) => {
      const entries = features.filter((f) => f.category === c);
      return detail
        ? "## " +
            c +
            "\n" +
            entries
              .map(
                (f) =>
                  `- ${f.name} — ${f.description}${f.keywords.length ? " (" + f.keywords[0] + ")" : ""}`,
              )
              .join("\n")
        : "- " + c + ": " + entries.map((f) => f.name).join(", ");
    })
    .join("\n");

export const listFeatures = (category?: string) => grouped(true, category);
const index = grouped(false);
const environmentHints = features
  .filter((f) => f.category === "Environment")
  .map((f) => f.keywords[0] + " → " + f.name)
  .join(", ");
export const letteringHint =
  'For visible words, choose a font explicitly. Use get_feature({name:"text"}) for 3D lettering (立体文字, signs) or get_feature({name:"overlay"}) for screen titles and subtitles (字幕).';
const fontGuide =
  'Use font "Noto Sans JP" or "Noto Serif JP" (weight 400 or 700), "Zen Maru Gothic" (400) for rounded lettering, or "Great Vibes" (400) for Latin script. For Japanese choose a JP face or Zen Maru Gothic.';
const letteringNotes = {
  text: 'For solid 3D letters put font, weight, depth and optional bevel on separate lines inside text. Keep bevel below half the depth. Bare text "..." uses the default outlines unless a font is in scope. A text value in define or extrude supplies paths only. For depth and bevel draw the text block directly inside a group or animate.',
  overlay:
    'For words that stay fixed on screen, put overlay at the scene root. Set start and end in seconds and allow time for fades. Use text for letters that move with the scene, or anchor "part name" in an overlay for a screen label that follows a named part. To see whether overlay text stays in the frame and clear of other text, draw its times with the local Mulmo3D CLI (mulmo3d render, where Puppeteer is installed) or ask the user how it looks in the View.',
};

export const discovery =
  "Before building effects by hand, check list_features() for built-ins, search_features({query}) for Japanese or English keywords, or get_feature({name}) for syntax and an example.\n" +
  letteringHint +
  "\n" +
  environmentHints +
  "\n" +
  index;

export const overview = `# Mulmo3DScript quick guide
Use list_features() for descriptions, search_features({query}) for Japanese or English keywords and get_feature({name}) for syntax and an example. get_shapescript_guide({topic:"full"}) returns the complete long reference.

${letteringHint}
${fontGuide}

## Writing a scene
One statement per line, // comments, Y up. Put each property on its own line.
size is diameter for spheres and cylinders, edge length for cubes. position is XYZ.
orientation is roll (Z), yaw (Y), pitch (X) in half-turns (0.5 = 90 degrees). Trig uses radians.
translate, rotate and scale accumulate, including across loop iterations. Use group { ... } to isolate transforms. Use parentheses around expressions. Colour channels are 0..1 or use hex.

camera {
  position 0 2 6
  target 0 0 0
  fov 0.2
}
define spacing 1.2
for i in -1 to 1 {
  sphere {
    position (i * spacing) 0 0
    size 1
    color #3584da
  }
}

## Built-in index
${index}

Check with check_shapescript and inspect its report before present_shapescript. Fix errors and check warnings. A successful check alone does not show a model.`;

const byName = new Map(features.map((f) => [normalize(f.name), f]));
const aliases = features.flatMap((f) =>
  f.keywords.map((alias) => ({
    name: normalize(f.name),
    alias: normalize(alias),
  })),
);

function terms(query: string) {
  const spaced = normalize(query).replace(/\b3d[ -]+titles?\b/g, "3dtext");
  const q = spaced
    .replace(/\bmotion[ -]+blur\b/g, "motionblur")
    .replace(/\bfilm[ -]+grain\b/g, "filmgrain");
  // A two-word name, asked for by name, leads whatever else the query matches.
  const asked = q === spaced ? [] : ["motionblur", "grain"];
  const words = q
    .split(/[^a-z0-9_]+/)
    .filter(
      (w) =>
        w.length > 1 &&
        (w === q ||
          ![
            "for",
            "the",
            "to",
            "with",
            "and",
            "how",
            "in",
            "use",
            "of",
          ].includes(w)),
    );
  if (byName.has(q)) return [q];
  const matches = aliases.filter(({ alias }) =>
    /[a-z]/.test(alias) ? words.includes(alias) : q.includes(alias),
  );
  // Prefer 木目 over 木 and 海面 over 海 without losing distinct features.
  const names = matches
    .filter(
      (m) =>
        !matches.some((n) => n.alias !== m.alias && n.alias.includes(m.alias)),
    )
    .map((m) => normalize(m.name));
  return [
    ...new Set([
      ...asked.filter((name) => words.includes(name) || names.includes(name)),
      ...names,
      ...words.filter(
        (w) => byName.has(w) || !matches.some((m) => m.alias === w),
      ),
    ]),
  ];
}

// Some feature names are common words in unrelated examples.
const preferredSections: Record<string, RegExp> = {
  overlay: /^- overlay /,
  model: /^- (For an attached GLB|When the host supplies a GLB)/,
  define: /^### Variables|^- Custom shapes with options/,
  postprocess: /^- Optional root postprocess/,
  look: /^- In postprocess add focus/,
  vignette: /^- In postprocess add focus/,
  grain: /^- In postprocess add focus/,
  motionblur: /^- In postprocess add focus/,
  polygon: /^Shapes:/,
  square: /^Shapes:/,
  water: /^- Root water/,
  surface: /^- Optical planes/,
  volume: /^- Volumetric effects/,
  rainbow: /^- Outdoor backgrounds/,
  snowfield: /^- Winter root blocks/,
  cottage: /^- Winter root blocks/,
  snowpine: /^- Winter root blocks/,
  ridge: /^- Winter root blocks/,
  stars: /^- Night backgrounds/,
  milkyway: /^- Night backgrounds/,
  "particles glow": /^- For luminous particles/,
  "particles trail": /^- For luminous particles/,
  physics: /^- physics /,
  ball: /^- physics /,
  box: /^- physics /,
  switch: /^### Control Flow/,
  if: /^### Control Flow/,
  functions: /^### Built-in Functions/,
  units: /^UNITS /,
  shadow: /^- A light /,
  terrain: /^- Terrain ZIP/,
  grass: /^- (Surveyed golf terrain|Golf turf)/,
  sky: /^- Outdoor backgrounds/,
  for: /^### Control Flow/,
  motion: /^- animate /,
  decal: /^- Use search_parts/,
  sphere: /^Shapes:|^- .size. is a DIAMETER/,
  cube: /^Shapes:/,
  key: /^- (animate |Directed camera)/,
};

export function getFeature(
  name: string,
  reference: string,
): string | undefined {
  const key = normalize(name);
  const feature = byName.get(key === "clouds" ? "volume" : key);
  if (!feature) return undefined;
  return searchFeatures(feature.name, reference);
}

export function searchFeatures(query: string, reference: string): string {
  const keys = terms(query);
  const results: string[] = [];
  // Put every matched feature ahead of long excerpts, even in a combined query.
  for (const key of keys) {
    const f = byName.get(key);
    if (!f) continue;
    results.push(
      f.example,
      `${f.category} / ${f.name} — ${f.description}${f.keywords.length ? "\nKeywords: " + f.keywords.join(", ") : ""}`,
    );
  }
  const lettering = keys.filter((key) => key === "text" || key === "overlay");
  if (lettering.length) {
    results.push(fontGuide);
    for (const key of lettering) results.push(letteringNotes[key]);
  }
  const sections = reference.split(
    /\n(?=###? |# |- |UNITS |Shapes: |Properties: |Materials \()/,
  );
  const indexed = sections.map((text) => ({
    text,
    words: normalize(text).split(/[^a-z0-9_]+/),
  }));
  for (const key of keys) {
    // The dedicated notes above cover text. Avoid incidental mentions in dialogue and publishing.
    if (key === "text") continue;
    const preferred = preferredSections[key];
    const ranked = indexed
      .map(({ text, words }) => ({
        text,
        index:
          preferred instanceof RegExp && preferred.test(text)
            ? 0
            : words.indexOf(key),
      }))
      .filter((hit) => hit.index >= 0)
      .sort((a, b) => a.index - b.index);
    for (const hit of ranked
      .filter((hit) => hit.index < 25 || hit === ranked[0])
      // "look" is also a common verb in the reference.
      .slice(0, key === "grass" ? 3 : key === "look" ? 1 : 2)) {
      if (!results.includes(hit.text) && hit.text.length <= 6500)
        results.push(hit.text);
    }
  }
  const selected: string[] = [];
  let left = 8000;
  for (const item of results)
    if (item.length + 2 <= left) {
      selected.push(item.trim());
      left -= item.length + 2;
    }
  return selected.length
    ? selected.join("\n\n")
    : "No matching section. Try one built-in name from list_features() or request topic full.";
}
