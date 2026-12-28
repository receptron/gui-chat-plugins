// Cumulative order shared by the browser stage and the offline report.
export const layers = [
  "Base colour",
  "Lighting",
  "Shadows",
  "Global illumination",
  "Reflection",
  "Refraction",
  "Wave optics",
  "Caustics",
  "Foam",
  "Postprocess",
] as const;
export type Layer = (typeof layers)[number];

export function enabled(step: Layer) {
  const through = (name: Layer) => layers.indexOf(step) >= layers.indexOf(name);
  return {
    lighting: through("Lighting"),
    shadows: through("Shadows"),
    gi: through("Global illumination"),
    reflection: through("Reflection"),
    refraction: through("Refraction"),
    waves: through("Wave optics"),
    caustics: through("Caustics"),
    foam: through("Foam"),
    postprocess: through("Postprocess"),
  };
}
