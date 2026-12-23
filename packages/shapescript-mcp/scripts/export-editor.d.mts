// (For the test, which is TypeScript: export-editor.mjs runs as it is.)
export interface ExportedExample {
  label: string;
  movie: { name: string; text: string };
  shapes: { name: string; text: string }[];
}
export function bundleScript(entry: string): Promise<string>;
export function dataBlock(value: unknown): string;
export function readExample(dir: string, movie: string): ExportedExample;
export function exportPage(parts: {
  page: string;
  script: string;
  example?: unknown;
}): string;
export function parseArgs(args: string[]): {
  watch: boolean;
  force: boolean;
  out: string;
};
export function writeExport(out: string, html: string, force?: boolean): void;
