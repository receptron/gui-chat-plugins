// Keep only the parser and synthesizer. The mixer imports this file
// when a score is first rendered. Imported there directly, every export of
// JingleScript's would be reachable, and a page that bundles it would carry
// its sheet music, its MIDI and its guide too.
export { parseScore, render } from "jinglescript/browser";
