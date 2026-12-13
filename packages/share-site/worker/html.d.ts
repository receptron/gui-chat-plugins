// An .html file imported by the worker is its text (wrangler.toml's rule).
declare module "*.html" {
  const text: string;
  export default text;
}
