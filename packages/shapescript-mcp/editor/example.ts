// The example an exported page may carry (scripts/export-editor.mjs --watch,
// EDITOR-EXPORT.md): a movie and its shapes as text, in a data block the
// browser never runs (`<script type="application/json" id="example">`). The
// page reads it as it reads the files its user picks, and only when asked.

export interface ExampleFile {
  name: string;
  text: string;
}
export interface Example {
  label: string;
  movie: ExampleFile;
  shapes: ExampleFile[];
}

export const EXAMPLE_ID = "example";
export const MOST_EXAMPLE_SHAPES = 16;

const isFile = (value: unknown, ending: RegExp): value is ExampleFile => {
  const file = value as Partial<ExampleFile> | null;
  return (
    typeof file?.name === "string" &&
    typeof file.text === "string" &&
    // A plain file name: no folder, nothing above this one.
    /^[\w][\w .-]*$/.test(file.name) &&
    ending.test(file.name)
  );
};

/** The example a data block's text holds; undefined where there is none, or
 *  where it is not one (the page is then as it would be without it). */
export function parseExample(
  text: string | null | undefined,
): Example | undefined {
  if (!text) return undefined;
  let data: Partial<Example> | null;
  try {
    data = JSON.parse(text) as Partial<Example> | null;
  } catch {
    return undefined;
  }
  if (
    typeof data?.label !== "string" ||
    !isFile(data.movie, /\.json$/i) ||
    !Array.isArray(data.shapes) ||
    data.shapes.length > MOST_EXAMPLE_SHAPES ||
    !data.shapes.every((shape) => isFile(shape, /\.shape$/i))
  )
    return undefined;
  const { label, movie, shapes } = data;
  return { label, movie, shapes };
}

/** The example as files, as a file dialog would have given them. */
export const exampleFiles = (
  example: Example,
): { movie: File; shapes: File[] } => ({
  movie: new File([example.movie.text], example.movie.name, {
    type: "application/json",
  }),
  shapes: example.shapes.map((shape) => new File([shape.text], shape.name)),
});
