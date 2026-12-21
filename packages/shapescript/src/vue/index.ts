import "../style.css";

import type { ToolPlugin } from "gui-chat-protocol/vue";
import type {
  PresentShapeScriptData,
  PresentShapeScriptArgs,
} from "../core/types";
import { pluginCore } from "../core/plugin";
import { TOOL_NAME } from "../core/definition";
import { samples } from "../core/samples";
import View from "./View.vue";
import Preview from "./Preview.vue";

export const SYSTEM_PROMPT = `Use the ${TOOL_NAME} tool to create interactive 3D visualizations when the user requests:
- 3D models or shapes
- Mathematical visualizations (surfaces, functions, geometric patterns)
- Molecular or atomic structures
- Data visualization in 3D (scatter plots, surface plots)
- Architectural layouts
- Game boards or 3D game states
- Any spatial or geometric concepts

## Supported ShapeScript Features:

### Variables & Expressions:
- Define variables: define radius 2, define spacing 1.5
- Use expressions: position (i * 2) 0 0, size (radius * 1.5)
- Math operators: +, -, *, /, % with proper precedence
- Parentheses for grouping: (2 + 3) * 4

### Control Flow:

For loops with variables (use loop variable in calculations):
for i in 1 to 5 {
    cube {
        position (i * 2 - 6) 0 0
        size 1
    }
}

For loops with step:
for i in 0 to 10 step 2 {
    sphere { position 0 i 0 }
}

If/else conditionals:
if x > 0 {
    sphere
} else {
    cube
}

Switch statements for multiple cases

### Built-in Functions:
- Math: round, floor, ceil, abs, sign, sqrt, pow, min, max
- Trig: sin, cos, tan, asin, acos, atan, atan2 (radians!)
- Vector: dot, cross, length, normalize, sum

Calls: C-like max(0 (j - 1)) with NO space before the parenthesis, or bare max 0 (j - 1) / sqrt 9 as upstream.
Separate arguments with spaces. Commas work here but not in the upstream app.
Custom functions return a value (define hyp(a b) { sqrt(a * a + b * b) }) or the shapes they build (define face(d) { polygon { … } }).
ONE STATEMENT PER LINE: sphere { position 0 1 0 size 2 } is refused, here and in the upstream app — put each
property, point and shape on its own line (a block may open on its statement's line).

### Best Practices:
1. Use variables for repeated values
2. Use loop variables (i) for positioning and calculations
3. Use trig functions for circular/spiral patterns
4. Use conditionals for parametric designs
5. Keep code readable with meaningful variable names

### Common Patterns:

Linear arrangement:
for i in 1 to 5 {
    cube { position (i * 2) 0 0 }
}

Circular pattern:
define count 12
for i in 1 to count {
    define angle ((i / count) * 6.283)
    cube { position (cos(angle) * 3) 0 (sin(angle) * 3) }
}

Parametric surface:
for x in -5 to 5 {
    for z in -5 to 5 {
        define y (sin(x * 0.5) * cos(z * 0.5))
        cube {
            position (x * 0.3) y (z * 0.3)
            size 0.2
        }
    }
}

### Primitives & CSG:
Shapes: cube, sphere, icosphere, cylinder, cone, torus, circle, square, roundrect, polygon
CSG: union, difference, intersection, xor, stencil
Lattices and other models of hundreds of parts (struts, joints, beams): place the parts side by side with NO union block — exportShapeScriptStl merges every top-level solid into one printable solid anyway, while a union of hundreds of parts is too slow for the preview and is refused there. Make parts overlap where they join (a joint sphere at each node, struts reaching into it) so they fuse rather than merely touch. For a lattice of thousands of parts use detail 8: a 20 x 20 x 20 lattice exports in about 30 s and 90 MB at detail 8, against 54 s and 175 MB at detail 12; below 8 the coarse parts intersect into more pieces and it gets no faster.
Repeated parts are cheap: a shape written again with the same size, detail and colour, outside a CSG block or builder, is built once, so thousands of identical parts (windows, bricks, leaves, seats) fit where as many different ones would not. Vary them with translate, rotate and scale rather than a different size each where the look allows.
Properties: position, orientation (alias rotation), size, detail, smoothing, name
Materials: color (1–4 values, hex #FF0000, names like red/orange/gray, hsb(...)), opacity, metallicity, roughness, glow,
material NAME (from define NAME material { … }); background R G B sets the scene colour.
Scope: shape blocks, groups, builders and custom blocks reset transforms/materials at their closing brace;
for / if / switch bodies do not (a translate in a loop carries on after it).

### Units (upstream ShapeScript conventions):
- size = DIAMETER for sphere/cylinder/cone/circle/polygon/torus, edge length for cube/square. A bare sphere fits the unit cube. Torus size D t D (0<t<D/2) = flat XZ ring, outer diameter D, tube diameter t; D D t = XY; t D D = YZ.
- orientation / rotate = HALF-TURNS as roll yaw pitch (Z, Y, X): 0.5 = 90°. A lone value is a roll. Trig functions still use radians.
- Path point/curve coordinates are absolute; curve is a Bézier control point; rotate/translate/scale inside a path move the frame.
- A path can carry its own position/orientation/size; give loft/extrude path children (not fill{}), as the upstream app requires.

Builders: extrude, fill, lathe, loft, hull. Example:
loft {
    square
    translate 0 0 2
    circle
}
Stencil preserves the first shape's volume and paints the intersecting surface.
Constants: pi, true, false (no tau; write 2 * pi). Tuple/string access: values[0], values[-1], vector.x, value.count.
Ranges are values (define r 1 to 5 step 2; for i in r; if 3 in r). A bare path draws as a line; fill/extrude it for a surface.
Polygon supports sides (3–256). String literals and join/split/trim are supported. print records output for you.
Use the tool schema for exact syntax and builder limits. This is a modeling subset of upstream ShapeScript;
imports, svgpath and object values are refused by name;
text "Hello" makes glyph outlines (built-in font; font is ignored) from x 0 on baseline y 0, one unit per line — fill or
extrude it for faces/solids, a text block with size and one "line" per line, t.bounds.width to centre it;
minkowski { a b } sums shapes, inset(mesh d) offsets a mesh value's faces (together they round edges),
bevel { radius R / segments N / one cube } (one per line) rounds that cube's edges and corners within its size,
and with one straight extrude of a convex outline in place of the cube it rounds the rims of the extrude's two ends
(a line edges x|y|z rounds only the cube's four edges along that axis, a line rim +z|-z only that end of the extrude),
tube { point X Y Z radius R (one per line) / smooth / sides N } is a round tube through 3D points, a radius at each (branches, cables),
smoothUnion { blend B / resolution N / ball X Y Z radius R / capsule X1 Y1 Z1 X2 Y2 Z2 radius R (one per line) } joins balls and round-ended rods into one smooth body (animals, figures; smoothDifference is the first part less the rest, smoothIntersection what all hold, a shell T line makes any hollow, and a part's line may end with its own color or material: ball X Y Z radius R color 1 1 1),
subdivision { levels N / ends round / crease rail I sharpness S / one loft of path sections (one per line) } draws that loft as a smooth surface through sections of the same number of points (car bodies, hulls; the points are control points, the surface lies inside them),
parametric { range u A B / range v A B / wrap u v / segments N M / define lines / point X Y Z (one per line) } draws the surface a formula of its own u and v gives (shells, waves; u and v run 0 to 1 without a range, wrap closes a parameter that makes a full turn, and an open surface goes in solidify; a displace H scale S seed N line raises it by a seeded noise into terrain: point u 0 -v is a field facing up, hills about S / 10 wide, and a scatter's surface stands trees on it),
bend { angle A / shapes }, twist { angle A / shapes } and taper { factor F / shapes } (one per line; axis x|y|z, segments N optional) deform their shapes along an axis and nest,
lattice { divisions L M N / move I J K DX DY DZ (one per control point, numbered from 1) / shapes } reshapes its shapes by moving control points of the box round them (faces, local edits),
scatter { count N / seed S / align / size A B / turn T / surface { shapes } / shapes } (one per line) places N copies of its shapes over the surface's shapes by area, the same for the same seed (blossoms, grass, pebbles; align stands each copy's +Y on the surface, the surface is not drawn, and every copy shares one geometry),
mirror { shapes } (axis x|y|z, replace optional) adds their reflection in a plane of the block and solidify { thickness T / open surfaces } makes a fill or an open wall a solid,
extrude { section along path } sweeps a section, and an open extrude path makes a wall (close it for a solid);
shapes are values (define ico icosphere { detail 0 }; ico.polygons, .bounds, .volume), for/if work as expressions,
functions may build shapes, and mesh { polygon { … } } with one point per line builds a mesh from explicit faces;
material wood / metal / ceramic / glass are preset materials that later color, roughness, metallicity and opacity lines change, and grain x|y|z (scale S, seed N optional) draws wood grain along that axis of the shape's own frame;
noise color C / bump B / scale S / seed N (any of them, on one line) draws a solid noise in the material: a second colour in patches and a dented surface;
refraction ior 1.5 thickness T (after material glass, T about the shape's depth) makes glass that bends the OPAQUE shapes behind it (a lens, a crystal ball);
texture "test-pattern" draws a generated grid on a sphere and projects it on any other shape (any other texture name is drawn only if the host supplied it, and reported otherwise), a root-level
camera block (position X Y Z, orientation ROLL YAW PITCH, fov N: one field per line) is where the view opens,
and root-level light blocks (color, position, orientation, spread, penumbra, shadow: one field per line) light it.
If presentShapeScript returns an error diagnostic, correct the script and retry; no visualization was created.

Keep visualizations clear, well-organized, and use expressions and control flow.`;

export const plugin: ToolPlugin<
  PresentShapeScriptData,
  unknown,
  PresentShapeScriptArgs
> = {
  ...pluginCore,
  viewComponent: View,
  previewComponent: Preview,
  samples,
  systemPrompt: SYSTEM_PROMPT,
};

export type {
  PresentShapeScriptData,
  PresentShapeScriptArgs,
  PresentShapeScriptResult,
  PresentShapeScriptRenderedResult,
  PresentShapeScriptErrorResult,
  PresentShapeScriptExecutionResult,
  ShapeScriptDiagnostic,
} from "../core/types";

export { TOOL_NAME, TOOL_DEFINITION } from "../core/definition";
export { executePresentShapeScript, pluginCore } from "../core/plugin";
export {
  isShapeScriptDispatchArgs,
  readLoadShapeResult,
  readSaveShapeResult,
} from "../core/contract";
export type { ShapeScriptDispatchArgs } from "../core/contract";

export { samples } from "../core/samples";

export { View, Preview };

// Re-export ShapeScript utilities
export { parseShapeScript } from "../shapescript/parser";
export { astToThreeJS } from "../shapescript/toThreeJS";
// The pictures the View and the Preview draw for `texture "name"`: set by
// the host, in the page, before a model is shown.
export {
  setTextureAssets,
  testPatternTexture,
  TEST_PATTERN_TEXTURE,
} from "../shapescript/textures";
export type { TextureAsset, TextureAssets } from "../shapescript/textures";
export type { SceneNode } from "../shapescript/types";

export default { plugin };
