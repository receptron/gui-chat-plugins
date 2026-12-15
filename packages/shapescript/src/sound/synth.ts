// The synthesizer, by the one name used of it: `./index.ts` imports this file
// when a score is first rendered. Imported there directly, every export of
// JingleScript's would be reachable, and a page that bundles it would carry
// its sheet music, its MIDI and its guide too.
export { render } from "jinglescript/browser";
