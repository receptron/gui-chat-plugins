// (For the test, which is TypeScript: a deployment runs cli-kit.mjs as it is.)
export function writeCliKit(
  out: string,
  engine?: string,
  webgpu?: boolean,
): {
  version: string;
  files: { name: string; bytes: number; sha256: string }[];
};
