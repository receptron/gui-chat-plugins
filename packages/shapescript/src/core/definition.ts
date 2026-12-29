export const TOOL_NAME = "presentShapeScript";

export const TOOL_DEFINITION = {
  type: "function" as const,
  name: TOOL_NAME,
  description:
    "Use this local tool for the MulmoTerminal Canvas. Display interactive 3D visualizations using Mulmo3DScript with expressions, variables, control flow, and functions. A new `script` is saved to `artifacts/shapes/` and the returned `filePath` names it; pass `path` instead to present a source that already exists.",
  parameters: {
    type: "object" as const,
    properties: {
      title: {
        type: "string",
        description: "Title for the 3D visualization",
      },
      script: {
        type: "string",
        description: `Mulmo3DScript code defining the 3D scene. Supported features and syntax are listed below. Syntax, evaluation, geometry and resource-limit errors are returned as diagnostics; correct the script and retry.

## SYNTAX OVERVIEW:

### Expressions & Operators:
- Arithmetic: +, -, *, /, % with proper precedence
- Comparison: =, <>, <, <=, >, >=
- Boolean: and, or, not
- Parentheses for grouping: (2 + 3) * 4

### Variables:
define radius 2
define red (1 0 0)
sphere {
    size radius
    color red
}

### Control Flow:

For loops with variables:
for i in 1 to 5 {
    cube {
        position (i * 2) 0 0
        size 1
    }
}

For loops with step:
for i in 0 to 10 step 2 {
    sphere { position 0 i 0 }
}

If/else conditionals:
define showSphere 1
if showSphere {
    sphere { size 2 }
} else {
    cube { size 2 }
}

Switch statements:
define shape 2
switch shape {
case 1
    cube
case 2
    sphere
else
    cone
}

### Built-in Functions:

Math: round, floor, ceil, abs, sign, sqrt, pow, min, max
Trig: sin, cos, tan, asin, acos, atan, atan2 (uses radians)
Vector: dot, cross, length, normalize, sum
Colour: rgb(r g b [a]), hsb(h s b [a]); strings: join, split, trim

Two call spellings, both as upstream: C-like max(0 (j - 1)) with NO space before the parenthesis, or the
bare form max 0 (j - 1) / sqrt 9 / sin pi / 2, where the function takes every value after it. Separate
arguments with spaces; commas also work here (max(0, j - 1)) but NOT in the upstream ShapeScript app.
Inside a larger expression parenthesise a bare call: (sqrt 9) + (sqrt 16).
Custom functions: define hyp(a b) { sqrt(a * a + b * b) } — parameters, optional defines, then the result
expression. A function may also build shapes: define face(data) { polygon { … } } returns what it built.
Write ONE statement per line: "define a 1 define b 2" on one line is a parse error here, as in the upstream
app, where "size 2 1 radius 0.5" reads radius as a fourth size component.

Examples:
for i in 1 to 8 {
    define angle (i * 0.785)  // 45 degrees in radians
    cube { position (cos(angle) * 3) 0 (sin(angle) * 3) }
}

### Primitives & Properties:

Shapes: cube, sphere, icosphere, cylinder, cone, torus, circle, square, roundrect (radius 0–0.5 of the smaller side), polygon (sides 3–256)
Properties: position X Y Z, orientation ROLL YAW PITCH (alias: rotation), size X Y Z, detail N, smoothing N, name "label"
Materials (as properties or as scoped commands): color, opacity, metallicity, roughness, glow, material NAME
- color takes 1–4 values: luminance, luminance+alpha, RGB, RGBA. Also hex #F00 / #FF0000 / #FF000080, the names
  black blue green cyan red magenta purple yellow white orange gray/grey, hsb(...), and "color red 0.5" to set alpha.
- opacity multiplies through nested scopes (opacity 0.5 twice = 0.25); glow is an emissive colour; smoothing 0 = flat shading.
- define shiny material { color blue metallicity 1 roughness 0.1 } bundles properties; apply with material shiny.
- material wood, material metal, material ceramic and material glass are presets (not upstream's): each sets a whole material (colour, metallicity, roughness, opacity), and the color, roughness, metallicity, opacity and glow lines after it change it (material metal then color 0.8 0.6 0.2 is brass; material glass then color 0.4 0.8 0.5 is green glass). A script that defines one of the names itself keeps its own.
- grain AXIS draws wood grain over the colour, along the x, y or z of the shape's OWN frame: give each board the axis of its length (cube { size 0.1 1 0.1 / material wood / grain y }). material wood is grain y. Optional on the same line: scale S (1 draws a growth ring about 0.05 wide; use about a tenth of the board's width / 0.05) and seed N (which piece of wood: same seed, same piece; it is not the script's seed and draws no rnd). grain none ends it. Exports and thumbnails show the wood's plain colour.
- noise draws a solid procedural noise in the material (stone, hammered or brushed metal, frosted glass, rough plaster), with at least one of, on the same line and in any order: color C (a second colour the shape's own color is blended towards in patches), bump B (0 to 4: shades the surface as if dented; 0.3 is shallow, 1 is rough; no geometry changes), scale S (1 draws patches about 0.1 wide) and seed N (which noise: same seed, same noise; it is not the script's seed and draws no rnd). pattern cells draws cell edges in place of patches (ice cracks, stone joints, veins): color is the edges', bump cuts them in. Example: color 0.8 0.78 0.74 / noise color 0.45 0.43 0.4 scale 2.5 bump 0.3. noise bump 0.5 alone keeps the colour (frosted glass after material glass). noise none ends it; a noise and a grain replace each other; a preset ends it. Exports and thumbnails show the shape's own colour and opacity, without the second colour or the bump.
- glsl "vec3 shade(vec3 p, vec3 n, vec3 base) { float v = sin(p.x * 6.0); return base * (0.5 + 0.5 * v); }" gives a surface's colour as ONE GLSL function, for a pattern grain and noise do not draw. The name and signature are exactly these: p is the point in the shape's own frame, n the unit normal there in the same frame, base the material's diffuse colour in linear RGB, and it returns the colour drawn in place of base. The source is a double-quoted string and may run over several lines. It is a pure function of those three values and a static colour, not a shader program: no time, no pictures, no values of the script, and a text that is not such a function is an error at its line. With two more arguments, always both (8.29.0), it is given four numbers and the time: glsl "vec4 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) { float h = params.y * sin(6.2831853 * (p.x / params.x - time / params.z)); return vec4(base, h); }" with the material line params .28 .004 6 0 (exactly four numbers, 0 0 0 0 without it: a shader's defaults, and written after material Name on a shape, that shape's own four). time is the scene's seconds, the same for every surface, and stays 0 in a scene with no motion: a function gives a scene no length. A vec3 or a vec4 may take the five. Written vec4 shade (8.28.0), the same function adds relief: glsl "vec4 shade(vec3 p, vec3 n, vec3 base) { float h = 0.002 * sin(120.0 * p.x); return vec4(base, h); }". rgb is the colour as before and w the surface's signed height in p's units, lit by its slope as a noise bump is: w is not an opacity. Height changes shading by default. With 8.47+ add displacement .01 in a material for vertex and shadow displacement bounded in scene units. Stack up to four overlay Name lines on a shape. Surface overlays with coverageMode mask mix colour and reflectance, adding masked height. Publish export define Name material as part.kind material. File exports keep the original geometry. A glsl, a noise and a grain replace each other. A material line, so define Name shader { … } may hold one and export define makes it a reusable part. glsl none ends it.
- refraction makes realistic glass that bends what is behind it, where material glass alone only blends (a lens, a crystal ball, a thick bottle, water): material glass then refraction ior 1.5 thickness 0.9. All optional, on the same line in any order: ior (1 to 2.5, default 1.5; water 1.33, diamond 2.42), thickness (how far light goes inside, default 0.5, in the shape's units: about the shape's own depth) and transmission (0 to 1, default 1). color tints it, roughness frosts it. Only OPAQUE shapes are seen through it: put opaque details close behind the glass, never an opacity below 1 or a second refracting shape, and set a background. It needs metallicity 0. refraction none ends it, as does a preset. A shape kept with define loses it: write the line where the value is placed. GLB keeps it; USDZ is see-through without the bending.
- texture "NAME" draws a picture on a shape in place of its colour, until a later color or texture "". On a sphere it lies as a map of the Earth (north up, the picture's centre facing +X); on an indexed mesh it follows the supplied UVs; on any other shape (a cube, an extrusion, a bevel's or a boolean's result) it is projected along the three axes of the shape's own frame, one picture per unit whatever the shape's size, tiled, turning with the shape (so rotate a shape to turn its grain). NAME is an asset the host supplied, never a file or a URL the script can load: texture "test-pattern" (a generated grid) is always there, and any other name the host has no asset for is reported and drawn in the shape's colour. Exports carry no texture. background "file.png" is accepted with a warning (not drawn); background R G B sets the scene colour.
- When the host supplies a GLB, model "file.glb" places its default scene. Optional block fields (one per line) are position, orientation, size (scale multiplier) and name. Wrap in animate for movement.
- A camera { … } block with the fields position X Y Z, orientation ROLL YAW PITCH and fov HALF-TURNS (each optional, one per line; at the root of the script, the first one only) is where the view opens and resets to, unless the user turned it: unturned it looks down -Z, positive yaw turns it toward +X, positive pitch tips it down; position alone looks at the model, orientation alone fits the model, roll is not shown; fov is the vertical angle (60° without it; 0 or less, an orthographic view, is not drawn and is reported). Other camera fields (width, height, …) are reported and unused. A camera is optional: without one the view fits the model.
- A light { … } block at the root of the script, before any translate/rotate/scale, lights the view (one field per line, each optional): color (any colour; its alpha is the brightness, default white at 1), position X Y Z, orientation ROLL YAW PITCH (unturned it shines down -Z, as a camera looks), and for a spotlight spread (the whole cone in half-turns, 0 to 1, default 0.25) and penumbra (0 to 1). Neither position nor orientation = ambient, added to the default lights; orientation alone = directional; position alone = point; both = spotlight. Any light that is not ambient replaces the default lights, so add an ambient one (light { color 0.3 }) to keep the far sides from going black. At most 8 lights that are not ambient; add shadow true on its own line inside a directional, point or spot light for moving cast shadows between opaque meshes (e.g. an eclipse). Default shadow false. Use one shadow light when possible, keep the scene compact and ambient light low. A glowing surface stays bright in shadow. Lights are optional, change only how the view is lit (not the model or its exports), and the user's Studio Lighting toggle turns them off.
- Directed camera and stage lights (not upstream's), for a performance: in a camera or light block, key T WORD VALUES … lines say what it is at T, on the model's own timeline: T in seconds, or bar N / beat N counted from the jingle's start at its tempo (a bar is 4 beats), each key later than the one before. Camera words: position, orientation, target, fov; light words: color (alpha = brightness), intensity, position, orientation, target, spread, penumbra; each once a key, any in a key. Between keys each word moves by the block's ease line: linear (default), smooth, hold or curve (a smooth path through the keys, for a camera that flies round). key T cut … jumps there: the key before holds until T, and a cut may share its time. The block's own lines are its values at 0 s. target "lead" looks at (a light: aims a spotlight at, from its position) what has name "lead" wherever it moves: a shape, an animate, a rig or skeleton (followed by its hips; name "lead" is one of its lines), or a bone in it as "lead/head"; target X Y Z is a point. Keys play with the model's motion (a rig's dance or clip, an animate) and go round with it, so end where you began or cut back. The user's own turn of the view stops it following, until Reset. Example: camera { fov 0.22 / ease smooth / key 0 position 0 1.6 7 target "lead" / key bar 2 position 3 2.2 5 / key bar 4 cut position -1.5 1.4 2.4 target "lead/head" fov 0.12 }.
- Dancers that travel (not upstream's): a formation { … } block at the root, ABOVE the rigs, of lines at T "name" X Y Z [face front|path] (T in seconds or bar N / beat N) says where the rig with that name and a dance stands at T (leave out the rig's position). It steps from mark to mark on the beat, its feet held where they land, easing in and out; face path turns it the way it goes (face path as a line sets all). Two marks at one place are a wait; end on the first mark so it loops. A step over 1.6 legs is refused (give it more beats); dancers that come too close are warned of. In a camera, follow "name" (a line or a key word) stands it at its position FROM that dancer's place on the floor; target "a" "b" "c" and follow "a" "b" "c" use the middle of several. particles confetti { … } / particles stars { … } at the root throw seeded pieces, the same every play: burst T (one line each; bar N), count, seed, position, area (start box), velocity, speed, gravity, wind, drag, spin, life, scale, floor, color lines; 4096 pieces in all, drawn beside the model, not exported. Example: formation { face path / at bar 0 "a" -1 0 0 / at bar 2 "a" 1 0 0.5 / at bar 4 "a" -1 0 0 } and particles confetti { seed 7 / burst bar 3 / position 0 4 0 }.
- After the physics block, define hit impactTime("ball" "bell") for the first collision between uniquely named bodies. Use hit as a particle burst time or key time, (hit + 0.3) for later keys. impactSpeed("ball" "bell") gives speed. position impactPosition("ball" "bell") places an effect at the contact in physics coordinates. Third argument selects occurrence 1,2,... . Missing hits are errors. impactCount("ball" "bell") counts recorded hits. Moving box with mass can have hinge 0 0 1, optional pivot 0 .5 0 (local fixed point) and motor 2 (rad/s), OR anchor 0 2 0 (initial local offset to fixed point) and spring 40 4 1 (stiffness damping rest length). Each field on its own line.
- For viewing-angle colour use vec3 shade(vec3 p, vec3 n, vec3 base, vec4 params, float time, vec3 viewDir). viewDir is the unit direction toward the camera in n's local frame. Try 1.0-abs(dot(n,viewDir)) as an edge factor. Only vec3 colour functions accept it. Avoid displacement on that stack.
- Solid materials (8.54.0+). A Surface shade can take a sixth argument vec4 stock. Set stock X Y Z seed on the shader or shape. Sample p + stock.xyz to preserve the original coordinates on separated pieces. stock.w is the seed. Keep params independent.
- A five-argument Surface shader can declare response depth darkening roughness lifetime. Apply imprints { stamp 1 0 0 .2 1 } to its shape for local XZ impacts. Use wet for moisture only. Each entry gives seconds, X, Z, radius and strength. Up to 32 events.
- For polished jewellery use material gold or material silver. Nearby surfaces are captured at the initial pose for the two largest eligible mesh materials. Custom metals can use finish { reflections 1 } (0..1). Include a floor and side lighting. Avoid heavy bloom or clearcoat.
- Terrain ZIP for LiDAR or a DEM: call upload_model once, pass model_id on check, present, render and share. One terrain block at the root. Provide heightMap "height.f32" (little-endian Float32 metres) and surfaceMap "surface.u8" (Uint8 classes), row major. The ZIP contains these two files and terrain.json at the root. The original Kukio ZIP with its README also works. In terrain.json, size is [width,depth] in metres and datum is subtracted from elevations. height and surface each specify [columns,rows,c,a,b,r,d,e] where column=c+a*X+b*Z and row=r+d*X+e*Z. Origin at centre, X east, Z south. Edges clamp. Use surface ID STYLE to override a class (0..255). Defaults 0 other, 1 and 2 rough, 3 fairway, 4 green, 5 tee, 6 bunker, 7 path, 8 road, 9 water. firstcut is optional. Use mowing stripes|checker|none, stripe in metres and direction in degrees. Turf automatically gains fine blades up close. Sand has an extra sculpted depression (bunkerDepth in metres, 0..2, default .32). Use bunkerDepth 0 to preserve measured elevations. This draws a classified surface with camera-dependent geometry detail. No ball physics. For GLB meshes see grass. Sharing publishes every file in the ZIP.
- Surveyed golf terrain (LiDAR): use grass with type and either surface { ... } or target "Course". The selected static triangles supply the ground and blade heights. No generated plane. Example with an attached GLB (pass model_id):
  model "model.glb" {
    name "Course"
  }
  grass {
    type fairway
    target "Course"
    node "Fairway"
    mowing checker
    stripe 4
  }
  target names a unique earlier root model. Optional node selects one named GLB node or group. Omit node for the whole terrain. For a standalone patch use surface { model "model.glb" } instead of target, or put mesh, parametric or a horizontal fill inside surface. Only the turf is drawn for surface.
  Optional boundary clips to a simple polygon with 3..512 point X Z lines (world XZ for target, local XZ for surface). Example inside grass:
  boundary {
    point 0 0
    point 10 0
    point 8 6
    point 0 4
  }
  Use non-overlapping patches and select terrain only, as all nonvertical layers are covered. Set count 0 for distant grass. Place and scale the source itself. size, position, slope, undulation, cup, putt, resistance, start and embedded green/bunker fields require generated ground.
- Golf turf is a root grass block WITH type. One field per line. grass { type fairway / size 30 24 / green 5 4 / bunker 6 -3 2 2 / mowing checker / stripe 2 / direction 30 / cup 0 0 }. Includes its own terrain. Types green, fairway, firstcut, rough, bunker. Mowing none, stripes or checker, stripe width in metres, direction in degrees. Optional green radii X Z add a central green and collar. Bunker takes centre X Z and radii X Z. For a breaking putt use grass { type green / size 4 6 / slope .025 0 / putt .2 1.5 0 -1.32 / resistance .55 / cup 0 0 / duration 4 }. All X Z relative to patch centre. Slope is rise per horizontal unit X Z, undulation is height in metres. Putt takes X Z then velocity X Z in m/s. Optional start seconds, rolling resistance in m/s². Use a close camera for the 43 mm ball. Count 0..40000 controls blade tufts. No separate physics block.
- In a definition: grass and terrain may also stand directly in a definition placed at the root (define, export define, or an import alias), so a hole or a course is a part: export define Hole { grass { type fairway / surface { mesh { … } } / boundary { … } } } then Hole { position 40 0 0 / orientation 0 .5 0 }. The surface and boundary stay in the definition's own coordinates; the call's position, orientation and size place the turf. A call's color or material does not tint it; no decal. Not inside a group, loop, condition, CSG, animate, a value or a function, and not in a definition placed there. target inside a definition names a model of that same definition only, never the scene's. Still one terrain per scene (the scene supplies the ZIP) and 16 natural effects, counted per placement. Other root blocks (tree, water, sky, overlay, particles, camera, light) stay at the script's root.
- Plant root blocks tree { type oak / position 0 0 0 / height 4 / seed 7 } or tree { type pine / count 12 / size 18 6 / wind .3 }, grass { size 6 4 / count 10000 / height .22 / wind .6 / duration 12 }. Replace slashes with newlines. Tree types oak, birch, pine, kiawe. For spreading dryland trees use type kiawe with a different seed per position. Up to 320 individual kiawe blocks without count are separate from the 16 natural effects. Count is trees (1..40) or blades (1..40000), size is planting width and depth on XZ, position is base centre. Both take RGB color, integer seed and wind 0..1 (default still). Add ground separately.
- Winter root blocks snowfield, cottage, snowpine and ridge build a snowbound alpine scene. Each counts among the 16 natural effects, goes at the root, and takes numbers only, one field per line (replace slashes with newlines). snowfield { position 0 0 0 / size 40 30 / seed 7 / depth .4 / path 1.2 / tracks 1 / wind .6 .2 / detail 1 } is drifted snow centred on position: size is X and Z, depth the snow's thickness (.05..3), path the width of a trodden path that runs along Z near y = 0, tracks 0 or 1 footprints, wind the X Z direction drifts lean (length up to 3), and its detail is .25..2. cottage { position 0 0 0 / width 5 / depth 4 / height 3 / pitch 40 / floors 1 / seed 3 / snow .35 / lit 1 / yaw 0 / detail 1 } is a timber cottage on its base centre, its door facing +Z: height is the walls' total over all floors (2.4..12, at least 2.4 a floor), floors 1..3, pitch the roof's slope in degrees (15..60), snow 0..1 the depth on its roof, lit 0..1 how warmly its windows glow (0 by day, 1 at night), yaw half-turns. snowpine { position 0 0 0 / height 5 / seed 2 / snow .8 } is one snow-laden fir on its base centre; add count 9 and size 16 8 for a stand over that X Z area (count up to 120 at detail 0, 16 at detail 1, 4 at detail 2); snow 0..1. ridge { position 0 0 -70 / size 200 40 / height 24 / seed 4 / snow .8 } is a distant mountain ridge, snow 0..1. All take seed and detail 0..2 (snowfield from .25). Stand cottages and firs at the path's level and light them separately: at night a low blue ambient, one cool directional moonlight with shadow true, and a warm point light just outside each lit window so it falls on the snow.
- Lighting (use one field per line): sky { ibl .6 } captures a static environment for reflections and fill. A rectangular softbox light { area 2 1 / position -2 4 2 / target 0 0 0 / color 1 .9 .8 10 } lights one side, with no cast shadows. Add a shadow directional light for cast shadows: shadow true fits its map to the whole model, and shadow { center 0 0 0 / radius 4 / size 2048 } (any of the three) frames a square of that half-side about that point for sharp shadows in a large scene, size being a power of two from 256 to 4096. A point light or spotlight fades with falloff 2 8 (exponent 0..4, then an optional range where it ends), and is the same at any distance without it. postprocess { ao 1 / reach .4 / bounce .5 / samples 4 } adds screen-space occlusion, radius in scene units, approximate bounced colour and 4x MSAA (1 or 4).
- Put finish { clearcoat .8 / coatRoughness .12 / anisotropy .45 / angle .2 } on a shape. Add translucency .4 for thin leaves lit from behind by point, spot or directional lights. On UV meshes finish accepts normalMap, roughnessMap (green), metalnessMap (blue), displacementMap (red, relief .05) with quoted texture names. One uploaded texture.png can pack the last three data channels. Use fine geometry for displacement.
- Add aurora 1 and duration 12 to a night sky, or shape it with sky { aurora { intensity .8 / curtains 3 / altitude .3 / spread 1 / turbulence .5 / rays .7 / speed 1 / azimuth 0 / seed 43 } / duration 12 } (slashes are newlines, all optional): 1..5 layered curtains, altitude .05..1 is the top curtain's lower edge as rise over distance (.3 is about 17° up), spread .2..3 its width along the horizon, turbulence 0..2 the folds, rays 0..2 their length, speed 0..4, azimuth in half turns from -Z toward +X. Aim the camera slightly up at it. Add rain .4 and foam .7 to water (0..1), or spacing .3, altitude 0 4 and slope .25 to scatter (minimum distance, local Y limits, maximum normal angle from up in half turns). Allow enough room for count.
- Night backgrounds: sky { stars 1 } for stars alone or sky { stars 1 / milkyWay 1 / tilt .22 / azimuth 0 / seed 42 } for a star field with a luminous dust band. Replace slashes with newlines. Both brightness values range from 0 to 4. Angles in half turns (-2 to 2) set the band slope and its compass direction. Aim slightly up toward -Z at azimuth 0. An explicit sun overrides automatic night, so keep it below the horizon (e.g. sun 0 -.5 -1). Light the foreground separately.
- Sky in chosen colours: sky { horizon 1 .78 .6 / mid 1 .62 .74 / midHeight .3 / zenith .34 .36 .72 } (slashes are newlines) paints a gradient from the horizon colour up to the zenith colour instead of the automatic sky, for a pink cherry-blossom dusk, a teal alien sky or a flat studio backdrop. horizon and zenith are both required, each R G B 0..4; mid is an optional third colour and midHeight (.02..0.98, default .35) how far up it stands, 0 the horizon, 1 overhead. The colours do not change with the sun, which still draws its disc and glow: use sun 0 -1 0 for the colours alone. stars, milkyWay, aurora, clouds and rainbow draw over the gradient as usual, and it shows no stars unless asked. Light objects separately.
- Outdoor backgrounds: sky { sun -.45 .35 -1 } sets the direction towards the sun for the sky and clouds. Light objects separately. Use volume for clouds. A rainbow enables the sky automatically. For a double rainbow use rainbow { intensity .75 / secondary .55 } with camera { position 0 1 6 / target 0 2.25 0 / fov .34 }. Omit sky to put the sun behind this camera, or set sun 0 .24 1. The bow appears opposite the sun. Water reflects the sky.
- Reusable rules (8.89+). Publish one typed definition at a time with matching kind. Use export define Grove scatter { count 12 } and pattern Grove inside scatter with a surface and model. Use export define Rise motion { ... } containing keys or duration, steps and a motion formula, then motion Rise inside animate with geometry. Use export define Flock behavior { cohesion .9 } then behavior Flock in swarm. Import pinned rules under an alias exactly as other parts. Rule bodies are independent of geometry and other definitions.
- Volumetric effects (8.51.0+). Place bounded volumes at the scene root, including in for loops. Keep boxes tight to reduce overlapping samples. The View draws them against scene depth, so a flight can enter a cloud. Put each field on a separate line. For clouds, set the sun in sky and choose a volume type of cumulus, cumulonimbus, cirrus, lenticular, mammatus, stratocumulus, supercell or sea. The default volume type is fog. Use clouds only for playback of existing scenes.
sky { sun -.45 .35 -1 }
volume {
 type cumulonimbus
 position 0 6 -14
 size 28 14 24
 density 1.2
 wind .3 0 .05
 seed 42
 quality medium
}
For mist, smoke and steam use volume. Built-in smoke and steam support advection 1 for rising plumes carried by wind from the bottom center. Set positive lift plus vertical wind and tune swirl. Omit advection with custom glsl. A volume can also take a volumetric cloud type. Example with reusable defaults:
export define MorningMist volume {
 type fog
 color #ddeeff
 density .15
 falloff .8
 noiseScale 4
 wind .2 0 0
}
volume MorningMist {
 position 0 1 0
 size 20 4 20
}
position is the box center, size its full positive XYZ dimensions. Wind is in scene units per second. Set duration in seconds (default 12), integer seed, scattering, anisotropy (-.99 to .99), coverage and erosion (0 to 1), shear, lift and swirl. The renderer culls offscreen volumes and adapts detail to projected size. More than twelve overlapping volumes use approximate depth ordering. Choose low, medium (default), high or cinematic.
To replace the built-in density field, supply a literal pure function and optionally four numeric params. Example lines inside volume:
 params .5 1 0 0
 glsl "float densityAt(vec3 p, vec4 params, float time) { return params.x + 0.2 * sin(p.x * params.y + time); }"
p is relative to the volume center in scene units with wind times time subtracted. time is in seconds. Keep the same restricted expression rules as for material GLSL. From 8.53.0 also accept float densityAt(vec3 p, vec3 uvw, vec3 size, vec4 params, float time, float seed). size is the full box dimensions, uvw = p / size + .5 drifts with wind, and seed is the volume seed. Both signatures accept noise3D, worley3D, fbm, ridgeNoise and turbulence (vec3 to float in 0–1), plus curlNoise (vec3 to signed vec3). Choose the six-argument form and a cloud type for cached solar self-shadowing. Density remains per scene unit. For cache reuse set wind 0 0 0 and keep time out of the result. Both wind and direct time dependence can require cache updates. Default fog evaluates density directly. Publish a volume as a shader part and use volume Alias { } after importing an exact version.
- Optical planes (8.52.0+). At the root, surface { size 6 4 / reflection .025 / refraction .9 / ior 1.333 / absorption .6 .12 .04 / depth 10 } draws an XZ plane facing +Y. Replace slashes with newlines. Give it a position and orientation in half turns (roll, yaw, pitch). Use orientation 0 0 -.5 to face +Z. Use reflection 1 for a mirror. Reflection at normal incidence and screen-space refraction mix are each 0–1, default 0. Set ior 1–2.5, absorption RGB per scene unit (0–100), depth > 0 for maximum travel, roughness 0–1 (default .22). Other sheets are excluded. Water fields work here too. The default is flat and gray. Set amplitude for waves, rain for fine ripples or drops for seeded expanding rings. drops (0–100 per square unit per second), radius (.01–10), lifetime (.1–10 seconds) and impact (0–1) default to 0, .22, 1.2 and .5. Keep drops * radius * radius * lifetime <= 1. For k = sqrt(drops * lifetime), ceil(width * k) * ceil(height * k) must fit 16384 cells. Publish export define Pool surface { reflection .04 } as a shader and use surface Pool { }.
- Root water, cloth and smoke blocks (up to 16 total) draw a reflective XZ water surface, a waving XY flag pinned at left, or a rising soft plume. Example cloth { position 0 1 0 / size 2 1 / amplitude .2 / speed 1 / duration 8 / color .9 .1 .05 / opacity 1 }. Replace slashes with newlines. Procedural visuals only. Water reflects the sky background and objects above it. For dusk use sky { sun -.4 .07 -1 }, view from low down and use amplitude .04 and speed .6 for calm waves. amplitude 0 gives a mirror-flat surface. Inside water, seed 37 (integer -10000..10000) chooses a reproducible random wave pattern. More material presets: marble, snow, rust, ice, pearl, iridescent, hologram, lava.
- In postprocess add focus 5 (camera distance) and aperture 4 (max blur radius 0..32 pixels, start at 2..5 for fine detail), optional rackFocus 1 3 9 (shift from focus to distance 9 over seconds 1..3 of an animation). focus "hero" follows a named object as it or the camera moves, and rackFocus 1 3 "rival" racks to another name. fog 0.06 and fogColor .3 .4 .55 add exponential fog. rays .6 and rayOrigin .5 .8 add screen-space shafts from bright pixels above threshold (origin normalized from bottom left). Each field on a separate line. Film grade in the same block: vignette 0..1 (default 0) darkens corners, contrast 0..2 (default 1), saturation 0..2 (default 1, 0 is monochrome), grain 0..1 (default 0) adds film grain that is a fixed function of pixel and animation time, so renders repeat exactly. look cinematic, noir, vintage, dream, vivid or neutral presets bloom, contrast, saturation, vignette and grain; a field written in the block overrides the look. motionBlur 0..1 (default 0, off) in the same block blurs what moves in an animation: the fraction of a 1/24 s frame the shutter is open (0.5 is a film look). It costs up to 8 scene draws a frame, so add it only when asked for motion blur or for fast motion that strobes. It never blurs across a camera cut, and overlay text stays sharp.
- Optional root postprocess { tone aces / exposure 0.85 / bloom 0.4 / threshold 0.8 / radius 0.45 } uses HDR for the whole scene. Optional exposureKey 2 .5 sets exposure at 2 seconds. Repeat with increasing times for deterministic ramps in stops. One field per line, no slashes. tone aces (default), reinhard or linear. exposure 0.01..16, bloom strength 0..5 (default 0), threshold 0..64 before exposure, radius 0..1. Use a dark background. For glow or trail, scale 0.01 0.06 randomizes diameters, brightness 0.1 2 randomizes linear light intensity (one number for fixed); noise 0.15 2 0.3 adds smooth spatial displacement (amount, frequency, drift per second). Start with low brightness for dense clouds. Give galaxies a faint broad disk between the arms and a few bright stars.
- For luminous particles use root-level particles glow { … } or particles trail { follow "comet" / rate 300 / life 2 / scale 0.05 }. One line per field. Use a dark background and an explicit camera framing the effect. glow: count pieces per burst (default burst 0), or rate per second instead of count and burst. trail needs follow "name" of a moving animate block and uses rate (default 120). Each particle stays at its emission point plus its own motion. life seconds (also duration when nothing else moves), seed, position, scale (diameter), color lines, blend additive (default) or normal, fade 0 to 1 (fraction of life to fade out), velocity, speed (random radial push), drag, gravity, wind. emitter disk (XZ) or sphere with radius, or area X Y Z for a box, or surface "name" samples a named mesh/group in its initial pose. vortex radians/sec about Y, attraction per second contracts toward the emitter (negative expands). Glow bursts support bakedShadow X Y Z STRENGTH toward a light, computed from initial offsets only. Glow and trail support morph WEIGHT X Y Z with the same scalar expressions as motion position. curlFlow AMPLITUDE FREQUENCY SPEED adds a seeded swirl. For vertical pull too use forceField3D X Y Z radius pull spin. All particle kinds accept forceField X Y Z radius pull spin for a localized horizontal swirl about a fixed world point. Positive pull draws inward, negative outward, spin in radians/sec. motion position X Y Z adds a GPU offset on ONE line: i is the zero-based particle index, time and age in seconds, pi, numeric literals, + - * / %, sin cos sqrt abs floor ceil exp min max pow. Example: particles glow { count 10000 / life 12 / motion position cos(i) * sqrt(i) * 0.02 sin(i) * sqrt(i) * 0.02 sin(time + i) * 0.1 / color #55CCFF / scale 0.04 }. 131072 glow and trail particles together (each follow block at most 32768) (rate times life or count times bursts). All particle kinds share a limit of 64 blocks per script. Each glow or trail motion position allows 512 expression nodes total across X, Y and Z. Particles show in playback, not mesh exports or four-view sheets.
- Reuse an effect's settings: define Spray particles glow { count 300 }, define Surf water { foam .4 }, define Mist volume { seed 7 } draw nothing. Use: particles Spray { }, water Surf { }, volume Mist { seed 9 }; braces required, may be empty; caller's lines override by name. Define above uses, max 64 lines, no define from a define; usual limits apply. export define Spray particles glow { … } shares it; an import alias works alike.


UNITS (same as upstream ShapeScript — https://shapescript.info/mac/):
- size is the DIAMETER of sphere/icosphere/cylinder/cone/circle/polygon/torus (a bare sphere fits the unit cube); for cube/square it is the edge length. size 1 2 means 1 2 1 (the third value repeats the first). A torus sized D t D (0 < t < D/2) is a flat ring in XZ with outer diameter D and tube diameter t; D D t stands in XY, t D D in YZ (orientation turns it).
- orientation / rotate use HALF-TURNS in roll (Z), yaw (Y), pitch (X) order: 0.5 = 90°, 1 = 180°. Positive is clockwise. A lone value is a roll: orientation 0.25 = 45° about Z. Angle-axis also works: orientation 0.5 0 1 0.
- rotate / translate / scale as commands are relative and accumulate; orientation as a command is absolute within its block: a second one replaces the first, and a block inside a turned block turns with it.
- SCOPE: a shape block, group, builder or custom block resets transforms and materials at its closing brace.
  for / if / switch bodies do NOT: a translate inside a loop carries on after it (upstream's rule). Symbols
  (define) are scoped by every block.
- Trig FUNCTIONS (sin, cos, …) still take radians. Convert with pi: a half-turn value h is h * pi radians.

### CSG Operations:
union, difference, intersection, xor, stencil

Lattices and other models of hundreds of parts (struts, joints, beams): place the parts side by side with NO union block — exportShapeScriptStl merges every top-level solid into one printable solid anyway, while a union of hundreds of parts is too slow for the preview and is refused there. Make parts overlap where they join (a joint sphere at each node, struts reaching into it) so they fuse rather than merely touch. For a lattice of thousands of parts use detail 8: a 20 x 20 x 20 lattice exports in about 30 s and 90 MB at detail 8, against 54 s and 175 MB at detail 12; below 8 the coarse parts intersect into more pieces and it gets no faster.

Repeated parts are cheap: a shape written again with the same size, detail and colour, outside a CSG block or builder, is built once, so thousands of identical parts (windows, bricks, leaves, seats) fit where as many different ones would not. Vary them with translate, rotate and scale rather than a different size each where the look allows.

Example:
difference {
    sphere {
        size 2
        color (1 0.5 0)
    }
    cube { size 1.5 }
}

### Paths:
path { point X Y … } — coordinates are ABSOLUTE in the path's frame. Close a path by repeating the first point.
A bare path draws as a LINE (stroke), as upstream; use fill / extrude / lathe / loft to make a surface or solid.
- arc { angle A } inside a path: A half-turns clockwise from +Y, radius size/2 (default 0.5), with optional
  position / orientation / size — e.g. two quarter arcs and two points make a rounded slab.
- curve X Y is a quadratic Bézier CONTROL point: the outline passes through the point commands on either side, not through it. Two curves in a row get an implicit on-curve midpoint, so eight curves in an octagon draw a circle.
- A path may carry position / orientation / size of its own (path { position 0 0 2 … } with orientation and points on their own lines); that is how a loft section is placed in 3D. Give loft and extrude PATH children, not fill{} meshes — the upstream app rejects a mesh there.
- rotate (half-turns) / translate / scale inside a path move the frame for later points:
  path {
      for 0 to 8 {
          curve 0 1
          rotate 1 / 8
      }
  }  // semicircle

### Builders:
- extrude: extrude polygon { sides 3 } / extrude { … } or an inline path (size X Y scale the profile, size Z = depth, default 1):
  extrude path {
      point 0 0
      point 1 0
      point 0 1
      point 0 0
  }
- fill: fill { square } or fill path { ... }
- lathe (revolves the XY profile about Y):
  lathe path {
      point 0 0
      point 1 0
      curve 1.5 1
      point 1 2
      point 0 2
  }
- loft (closed planar sections joined with caps):
  loft {
      square
      translate 0 0 2
      circle
  }
- hull (convex envelope):
  hull {
      cube { position -1 0 0 }
      cube { position 1 0 0 }
  }
- stencil preserves the first shape and paints its surface with later shapes' materials.
- minkowski (the Minkowski sum; with inset it rounds edges, as upstream's Fillet example does):
  define fillet(source radius) {
      minkowski {
          inset(source radius)
          sphere { size radius * 2 }
      }
  }
  fillet(cone { color red } 0.1)
- bevel (not upstream's: rounds the edges and corners of the one cube its block builds, inside the cube's
  own size; radius is more than 0 and at most half the cube's shortest side; segments, optional, is the
  steps in a quarter turn, 1 for a chamfer; the result is a solid for CSG and printing):
  bevel {
      radius 0.1
      segments 6
      cube {
          size 2 1 1
          color red
      }
  }
- bevel of an extrude (rounds the rims of its two ends, where the flat ends meet the walls; the edges along
  the extrusion stay as the outline has them. One straight extrude of one closed convex outline with no
  hole: a square, circle, polygon, roundrect or a convex path; not along, not concave, not an open path.
  radius is at most half the depth, the extrude's third size, and less than the inset at which a side of
  the outline closes up, half the width for a square; cut holes afterwards with difference):
  bevel {
      radius 0.1
      extrude {
          size 2 2 0.5
          polygon { sides 6 }
      }
  }
- bevel of some edges only (one more line in the block; without it every edge of a cube and both rims of an
  extrude are rounded). For a cube, edges x, edges y or edges z rounds the four edges along that axis of the
  cube's own and leaves the rest sharp, so its two ends stay flat and full size: a leg, a rail, a link;
  radius is then at most half the shorter side across those edges. For an extrude, rim +z or rim -z rounds
  the rim of that end of the extrude's own z and leaves the other sharp: a case rounded on top and flat
  underneath; radius is then at most the whole depth. One axis or one end, not two; edges is refused with an
  extrude and rim with a cube:
  bevel {
      radius 0.02
      edges y
      cube {
          size 0.1 0.9 0.1
      }
  }
- tube (not upstream's: a round tube through points in 3D with a radius at each, for branches, cables, pipes
  and horns; capped at both ends, a solid for CSG and printing. Each line is point x y z radius r: a radius,
  not a diameter. A radius line of the block's own serves the points that name none; a first or last radius
  of 0 ends the tube in a point. smooth draws a curve through the points; without it the pieces are straight
  and each bend is mitred. sides, optional, is the sides round. Points may come from a for loop. Keep every
  bend wider than the tube is thick and no turn at one point over 0.75 half-turns: a tighter one is refused,
  naming the points):
  tube {
      smooth
      color (0.45 0.3 0.18)
      point 0 0 0 radius 0.3
      point 0.1 1 0 radius 0.2
      point 0.6 1.8 0.3 radius 0.1
      point 0.8 2.6 0.2 radius 0
  }
- smoothUnion (not upstream's: balls and capsules joined into ONE closed body with a fillet where they meet in
  place of a crease, for organic shapes: an animal, a figure, a toy, a blob. ball x y z radius r is a ball;
  capsule x1 y1 z1 x2 y2 z2 radius r is a rod with round ends between two points (no "to" between them). A
  radius is not a diameter; a radius line of the block's own serves the parts that name none. blend, required,
  is the fillet's size (about a quarter of the smaller part's radius; 0 is a plain union with a crease) and
  joins only parts that touch or nearly do. resolution, optional (default 48, 4 to 256), is how fine the surface
  is drawn: 64 to 96 for a finished model. A part with a radius under the longest side / resolution may be lost,
  and is reported. Parts may come from a for loop. Only ball and capsule lines go in the block: draw eyes
  and noses as ordinary shapes placed on the body, and cut it with difference. A part's line may end with a
  material of its own after its radius (color, material, opacity, metallicity, roughness, glow, texture):
  ball 0 0.9 0.2 radius 0.5 color 1 1 1 is a white belly on the same closed body, drawn wherever that part
  is the nearest; in a smoothDifference a cut's material is the wall it leaves. Write the parts about the
  block's origin and place the block with position):
  smoothUnion {
      blend 0.15
      resolution 64
      color (0.68 0.46 0.26)
      ball 0 1.8 0 radius 0.56
      capsule 0 0.62 0 0 0.92 0 radius 0.66
      for side in (-1 1) {
          ball side * 0.42 2.28 0 radius 0.2
          capsule side * 0.58 1.25 0.1 side * 0.98 0.72 0.42 radius 0.19
      }
  }
- smoothDifference, smoothIntersection, shell (not upstream's: the same block and lines as smoothUnion.
  smoothDifference is its FIRST part less every part after it, with the rim rounded by blend: a bowl, a
  socket, a groove. smoothIntersection is what every part holds, its edges rounded: a lens, a pebble; every
  two parts must overlap. A shell t line in any of the three makes the body hollow with a sealed wall at
  least t thick: keep t over the longest side / resolution, and cut the body with difference to open it):
  smoothDifference {
      blend 0.08
      resolution 64
      ball 0 0 0 radius 0.6
      ball 0 0.25 0 radius 0.5
  }
- subdivision (not upstream's: the ONE loft in its block drawn as a smooth surface, for a car body, a hull, a
  bottle, a helmet from a few sections. Every section is a path of the SAME number of points, written in
  the same order; they are control points, joined one to one to the next section's, and the surface is drawn
  toward them and inside them, not through them, so write sections a little larger than the body. Where a
  path starts and which way it runs does not twist it. levels, optional (default 2, 0 to 5), is how finely it
  is drawn: 3 for a finished model. ends round rounds the two ends into a nose and a tail; without it they
  are flat with a sharp rim. crease rail i is a sharp line along the loft through point i of every section
  and crease section k one round section k, both from 1, with sharpness s after the numbers for a soft edge
  (1) or a firmer one (2). Give color and position to the loft. The result is a solid for CSG and printing):
  subdivision {
      levels 3
      ends round
      crease rail 1 2 sharpness 2
      loft {
          color 0.8 0.05 0.07
          for z in (2 0 -2) {
              path {
                  position 0 0 z
                  point -0.8 0.15
                  point 0.8 0.15
                  point 0.95 0.6
                  point 0 0.9 - 0.1 * abs(z)
                  point -0.95 0.6
                  point -0.8 0.15
              }
          }
      }
  }
- parametric (not upstream's: the surface a formula draws, for a shell, a wave, a knot's tube, a petal — what
  no primitive or builder is. point x y z is the place of the surface, three expressions in the block's own u
  and v, which each run 0 to 1 unless range u a b / range v a b says otherwise. define lines in the block are
  read at every point, so name the parts of the formula. segments n m, optional (default 32), is the parts
  along u and v. wrap u / wrap v / wrap u v says a parameter comes back to where it started (a full turn):
  give its range one whole period. Wrapped both ways, or wrapped one way and ending in a point at both ends
  of the other, it is a closed solid for CSG and printing; otherwise it is an open surface seen from one
  side, so put it in solidify { thickness t … } for a wall. sin and cos take radians):
  parametric {
      range u 0 2 * pi
      range v 0 2 * pi
      wrap u v
      segments 64 24
      define out 1 + 0.35 * cos(v)
      point out * cos(u) 0.35 * sin(v) out * sin(u)
  }
  A displace h line in the block makes it terrain: every point is raised along the surface's normal by a
  seeded noise, 0 to h, so a flat field becomes hills and a ball a rock. scale s is how wide the hills are
  (about s / 10 units; default 1) and seed n which hills (default 0): the same seed is the same hills every
  time. Write the field as point u 0 -v so that it faces up, shape the land in the formula (a bowl for a
  lake) and let displace roughen it. Name the block (define land { … }) to draw it and to scatter trees
  over it in a scatter's surface { land }; solidify it for an underside:
  parametric {
      range u -6 6
      range v -6 6
      segments 64
      displace 1.5 scale 30 seed 7
      point u 0 -v
  }
- bend, twist, taper (not upstream's: each deforms the shapes its block builds along an axis, y unless an
  axis x / axis z line says another, through the block's own origin. The low end stays as it is. angle is the
  whole turn in half-turns, as a rotate's: a bend curls the far end over toward x (toward z, toward -x … for
  another side), a twist turns it about the axis. factor is what a taper scales the far end by, above 0.
  segments, optional, is the parts the shapes are cut in along the axis, so a cube bends too. position,
  orientation and size place the result. Blocks nest, the inner done first. A bend cannot curl tighter than
  the shapes are wide: keep them thin and long, or lower the angle):
  bend {
      angle 0.5
      twist {
          angle 1
          taper {
              factor 0.5
              cube {
                  position 0 1.5 0
                  size 0.6 3 0.6
              }
          }
      }
  }
- lattice (not upstream's: reshapes whatever its block builds, to edit a face or a body part by part without
  rebuilding it. A box of control points stands round the block's shapes, divisions parts along x, y and z
  (one number or three, each 1 to 8, default 2), so divisions 2 3 2 has 3 by 4 by 3 control points, numbered
  from 1 at the low end of each axis. move i j k dx dy dz pulls control point i j k by dx dy dz, in the
  block's units, and the shapes follow smoothly: most near it, less farther off. One move a control point.
  Keep each number in a define, so an edit is one number; move a left and a right control point by opposite
  x for a symmetric change. A move past the neighbouring control points folds the shape and is refused.
  segments n, optional, first cuts coarse shapes such as a cube in n parts along each axis):
  define cheek 0.2
  lattice {
      divisions 2 3 2
      move 1 2 3 -cheek 0 0
      move 3 2 3 cheek 0 0
      smoothUnion {
          blend 0.2
          ball 0 1.3 0 radius 0.8
          ball 0 0.8 0.2 radius 0.6
      }
  }
- scatter (not upstream's: many copies of the shapes its block builds — blossoms, leaves, grass, pebbles, trees
  on a hill — over the shapes in its surface { … }, which are not drawn: place them as well to see them.
  count is how many. Places are chosen by area, and the same seed gives the same places every time; seed is
  the scatter's own, not the script's. align turns each copy's +Y to the surface's normal, so build the copy
  standing on the origin along +Y; without it copies stand as built. size a b scales each copy between a and
  b, and turn t turns each about its own +Y by up to t half-turns either way (turn 1 is any way round).
  Every copy draws with one geometry, so a detailed copy costs little. A scatter may stand in another's
  surface or block. Give the surface and the copy by name (define a block) to draw the surface too):
  scatter {
      count 200
      seed 7
      align
      size 0.7 1.3
      turn 1
      surface {
          sphere { size 4 }
      }
      cone {
          color 1 0.75 0.85
          position 0 0.15 0
          size 0.1 0.3 0.1
      }
  }
- animate (not upstream's: a group that moves. Each key line gives a time in seconds and what the block's
  position, orientation (roll yaw pitch, half-turns) or size is then; between keys it moves evenly.
  visible 0 or visible 1 immediately after the key time hides or shows the group until the next visibility key.
  ease smooth eases out of one and into the next (ease hold stays at each until the next). The block's shapes are built about its
  own origin, the point it turns about: translate to a joint, then open the block. An animate inside another
  is carried by it — an arm, then a forearm. The model stands as at time 0 wherever it is not played and no time is asked for
  (the tools that take a model take an optional time in seconds), and ends at its latest key; make the last keys the first ones for a motion that repeats):
  animate {
      ease smooth
      key 0 orientation -0.1
      key 2 orientation 0.1
      key 4 orientation -0.1
      cylinder {
          position 0 0.5 0
          size 0.1 1 0.1
      }
      translate 0 1 0
      animate {
          key 0 orientation 0.3
          key 4 orientation 0.5
          cube {
              position 0 0.5 0
              size 0.1 1 0.1
          }
      }
  }
  For a motion a formula gives (a wheel, a crank, an orbit, a wave), write motion lines in place of keys:
  duration D (seconds, required) and motion position X Y Z, motion orientation ROLL YAW PITCH or motion size S,
  each an expression of time, the seconds from 0 to D (sin and cos take radians; an orientation is half-turns).
  The formula is read at even steps (60 a second, or steps N, 1023 at most) and the block moves evenly between
  them. A block has keys or motion lines, not both, and no ease with motion; define name(t) { … } keeps a
  formula short. End where time 0 is for a motion that repeats:
  animate {
      duration 4
      motion position 2 * cos(pi * time / 2) 0 2 * sin(pi * time / 2) orientation 0 time / 2
      sphere
  }
- rig (not upstream's: a ready-made skeleton with a body — reach for it FIRST for a person, a child or doll (chibi),
  a robot, a cat or dog (quadruped) or a bird that walks, runs or jumps. rig KIND { … }, KIND one of humanoid, chibi,
  robot, quadruped, bird. It faces +x and stands on y 0 at its position. Lines, all optional: height H (how tall
  it stands; 1.8, 1.2, 1.6, 1, 0.7 by kind); proportions against the kind's own, 0.4 to 2.5: head, neck, body,
  legs, width, and arms (the three two-legged kinds), ears and tail (quadruped), tail and wings (bird; spread 0-1
  opens its wings at rest); color or material lines colour the body; accent R G B a second colour (trousers,
  paws and muzzle, breast, a robot's trim); skin R G B a person's face and hands; bare leaves out its own shapes,
  bare "head" those of one bone, to draw your own. One clip line: clip walk|run|jump, then any of repeat N (whole
  cycles, up to 64; it loops from the end), speed S (2 is twice as quick) or duration SECONDS (of all of it, 300 at
  most), stride S (step length against its own, 0 steps on the spot, up to 1.4), around R (round a circle of
  radius R whose centre is the rig's position, on its left; with no repeat, as many cycles as close it). Feet are
  held still on the ground by ik while down, at any proportions; write no keys. attach "bone" { … } adds your own
  shapes to a bone (a hat on "head", a tool on "hand right", a collar on "neck"), and a cloth { … } in it is a
  scarf or ribbon that trails behind the bone (cloth inside attach, below); ik and skinned work as in a
  skeleton. Bones: hips, spine, chest, neck, head, then "upper arm left", "forearm left", "hand left", "thigh
  left", "shin left", "foot left" and the right ones; a quadruped's legs are "thigh front left" … "foot back
  right" and its tail "tail 1" to "tail 4"; a bird has no spine and has "wing left", "forewing left", "wingtip
  left" and "tail". The result lists the bones and how far the clip goes. For several, place each rig with
  position and orientation; give the same duration to all that should loop together. To dance, or to go from
  one clip to another, write a dance block in place of the clip (below)):
  rig quadruped {
      height 0.9
      legs 0.8
      color 0.3 0.3 0.32
      accent 1 1 1
      clip walk repeat 4 speed 1.2
      attach "neck" {
          torus {
              position 0.03 0.015 0
              orientation 0.2 0 0
              size 0.2
              color 0.86 0.2 0.28
          }
      }
  }
- rig anime (not upstream's: a cel-shaded anime character for dance and close-ups, 1.58 tall, about six and a half
  heads — reach for it for an idol, a singer or a girl drawn in a Japanese animated film's manner. It is a rig: height,
  the person proportions, clip, dance, formation, attach, bare and the bones above all work; its own geometry is drawn
  with toon shading and ink outlines: a face drawn on a real head (gradient irises with highlights, lashes, brows,
  blush), a parted fringe, twin tails and a pleated skirt that swing by themselves (sways on its own bones "twin tail
  left 1" … "twin tail left tip" and "skirt 1" … "skirt 10 tip": no dance moves them; they hang still for a clip or
  dance that ends away from where it began), an off-shoulder frilled concert dress with a corset and buckle, choker,
  gloves with fingers, safety shorts and over-the-knee boots. Colours: hair,
  eyes, skin, color (the outfit), accent (buckle and eyelets); unset it has lavender hair, teal eyes, a navy dress and
  silver. outfit "concert" (default) or "casual" (a plain top, bare arms and hands, the same skirt and bones) and
  hairLength 0.4 to 2.5 (twin tails, bob, long, shoulder) change what it wears and its hair, never its skin or swing. Each hand
  has five fingers of two bones ("index right 1", "index right 2", thumb, middle, ring, little).
  face { … } (anime only) plays its face on the shared timeline: blink every S (about; 4 by default, 0.5 to 60) or
  blink none; key [bar|beat] T then any of expression calm|smile|happy|grin|surprised|sad|angry, mouth
  rest|n|a|i|u|e|o (vowels, ready for speech), wink left|right, blink, hands relaxed|open|fist|peace|point
  [left|right|both]. Each holds until the next key that says it. A rig with a face and no dance moves for its face
  (6 s, or 2 s past its last key). gaze camera duration D (anime only, one line; or gaze target "name" | target x y z;
  then [start S] [blend B] [weight W] [lag L], as a vrm's gaze) turns its head, neck and drawn irises toward the
  script's camera position (through its keys and cuts) or the target. Light a toon softly: script lights add up, and
  about 1 in all shows its colours):
  rig anime {
      orientation 0 0.5 0
      hair 1 0.72 0.3
      eyes 0.08 0.3 0.95
      color 0.03 0.03 0.035
      accent 0.9 0.62 0.18
      dance { step bars 2 with clap }
      face {
          key 0 expression smile
          key bar 1 expression grin wink right hands peace right
          key bar 1.5 mouth a
          key bar 1.75 mouth o
          key bar 2 mouth rest hands relaxed
      }
  }
- animeHead (not upstream's: one block in a rig anime that shapes ITS head, and draws a character from pictures; the
  head stays one continuous mesh, with the eyes, brows, ears and hair fitted to it). One line each, in "head units"
  (chin 0, crown 1): width W and depth D (0.6 to 1.6, 1 is the figure's own), chin C (-1 to 1; positive is a longer,
  pointed chin), profile H F H F … (the side outline: from the chin 0 to the crown 1, pairs of height and how far
  forward the face is there, 0.02 to 0.6, 2 to 24 pairs; the ends are closed for you), eyes x X y Y size S tilt T,
  nose y Y size S length L, mouth y Y width W height H lips L spread S (lips 0 to 2.5 is how far the lips stand out
  of the face, corners included, so a smile shows from the side; spread 0.4 to 2.5 is how wide that falls off to the
  left and right; both independent of the nose), ears size S y Y point P tilt T (ears are drawn only if there
  is an ears line), hair twintails|bob|long|shoulder (four different styles; twintails is the figure's own;
  shoulder is a smooth lob to just past the shoulders with curved ends, clear of the face, with its own locks
  at the temples, its length set by the rig's hairLength — the whole cut is made for you, so add no hair lofts or
  other hair shapes of your own; best with illustrated), teeth
  auto|none|always|smile|grin|happy|surprised… (which expressions show teeth: by expression, never by the angle you look
  from), paint eyes brows mouth nose blush (the features a picture draws, so they are not drawn twice; default all when
  there is a front picture), rest calm|smile|… (the expression the pictures show), blend B (0.02 to 1) and seam S (0.2
  to 0.9) for the feathered join of the two pictures. Pictures are TextureAssets the host supplies by name, laid by a
  FIXED unwrap (no camera, nothing switches): front "front.png" [crop L T R B] [eyes LX LY RX RY] [mouth X Y] (every
  number a share of the picture, 0 to 1 from its top left corner; the picture is seen from the front, so its left is
  the character's right; crop picks the part of the picture that is the face, eyes and mouth tell where its eyes and mouth are, so
  the picture is stretched to land them where the head's are), and side "side.png" [crop …] [facing left|right]
  [eyes X Y] [mouth X Y] (a profile, mirrored for the other side, fed in by height and depth only; needs a front).
  A missing or unreadable picture is a warning and the face is drawn from its own features instead; blinks, winks,
  expressions and vowels still work over the pictures (the painted eyes and mouth are taken out of the head's picture
  and shown as separate pieces at rest, so a blink or a mouth shape draws on clean skin; at most 4 heads a model draw
  their pictures). Without a picture it still shapes the head. An optional line of its own, illustrated (no
  values; needs a front picture, else it is warned of and ignored), draws the HAIR from the front picture too, for a
  character whose picture already has detailed bangs: ONE smooth cap over the scalp (the picture's own hair and parted
  fringe projected on it by the head's fixed texture coordinates; the side picture, where given, shows on its sides) and
  a long tapering lock at each temple, smoother broad twin tails with a dark tie and no bow, and a smoother head
  (elliptical sections from chin to neck; a given profile is followed at the middle of the face only; sunken eye
  orbits; the mouth's corners fall away). It REPLACES the generic hair (cap, fringe, side and back locks, shine), so
  never add a second fringe; hair, ears, eyes and the rest keep working (with hair shoulder its locks replace
  the temple locks). A profile is for when the side outline of the reference matters: give one then, else leave it out. Unlit and flat like the face. Leave it
  out for the default look. Write the
  pictures' names exactly as the host tells you; make the front picture a flat, front-on face and the profile the
  same face from its right side (facing right):
  rig anime {
      animeHead {
          width 1.05
          chin 0.3
          eyes x 0.16 y 0.44 size 1.1
          hair bob
          teeth smile grin
          front "front.png" crop 0.1 0 0.9 1 eyes 0.38 0.42 0.62 0.42 mouth 0.5 0.7
          side "side.png" facing right eyes 0.8 0.42 mouth 0.9 0.7
      }
  }
  For a front picture that already has its hair drawn (opt-in; add one line):
  rig anime {
      animeHead {
          front "front.png" eyes 0.38 0.42 0.62 0.42 mouth 0.5 0.7
          side "side.png" facing right
          illustrated
      }
  }
- toon (not upstream's: cel shading for any shape, a material line: toon, or toon with any of shade R G B (the colour
  its shadowed side is multiplied by, 0.66 0.6 0.74), outline W (ink outline width, 0 to 8; 1 a fine line drawn by
  the viewer beside the model, in no export), ink R G B (its colour), gloss G (a hard highlight, 0 to 4). toon none
  turns it off inside a block that has it)
- dialogue (not upstream's: characters that speak, with captions and moving mouths; with or without a jingle). One
  dialogue { … } at the root, ABOVE the rigs that speak, of lines: line "name" at [bar|beat] T [for S] "words"
  [reading "かな"] [vowels "a i u - o n"] [lang ja|en] [audio "BASE64" [sound at "part" [near N] [far F]]
  [volume L | volume T L T L …]]. "name" is a rig's name; a rig anime's mouth
  moves with the words by itself (kana a mora each; English by simple rules; kanji need a reading in kana, or it is
  guessed and warned of; vowels gives the shapes outright, n shut, - a pause), its own face keys kept outside the
  lines. Without for, a line lasts as long as its words take at an easy pace. A rig anime with no dance moves for
  its lines (until 1 s after the last). Captions show in both viewers (and download as WebVTT). Sound is off until
  the user presses the sound button: speech device makes the lines with no audio be said by the device's own voice
  (on-device voices only; captions where there is none); audio "…" is the line's own recording, 16 kHz mono 8-bit
  mu-law in base64 (at most 12 s a line, 40 s in all), which also times its mouth (shut where it is silent).
  Spatial sound, on a line with audio only, after its words, in any order: sound at "part" has the recording heard
  from that named part as it moves (a name a camera's target takes: a shape, an animate, a rig, "lead/head" for a
  bone), by the script's camera, which needs a position: panned left or right and quieter with distance, at its own
  level within near N (1) and no quieter past far F (none; more than near), in the script's units. volume L (0 to 2)
  is the line's level; volume T L T L … keys it at seconds from the line's start, for a fade (up to 32 keys, even
  between them); it works with or without sound at, and the two multiply. E.g. line "bird" at 1 "chirp" audio "…"
  sound at "bird" near 2 far 30 volume 0 1 1.5 0.2. Level and pan only; the listener is the script's camera, not a
  view the user turned;
  yomi "ja /<a:…>…/" (legacy plans also have ids and steps, incompatible with audio, for or speech device) is a speech plan
  a server wrote, made into sound when the sound button is pressed: keep it as it is, never write one yourself. duck D
  (0 to 1, 0.35) is the music's level while a line is said. Example:
  dialogue {
      speech device
      line "idol" at bar 1 "こんにちは!"
      line "idol" at bar 2 for 1.5 "Thank you for coming!"
  }
  rig anime { name "idol" }
- skeleton (not upstream's: a character, an animal or a machine with joints. Each bone "name" is a joint and what it
  carries; a bone inside another hangs from it and goes where it goes, so write hips, then in it chest and the
  thighs, in a thigh its shin, in the shin its foot. position (and orientation) is where the joint rests in the bone
  around it, and the bone's shapes are built about that joint: a thigh's cylinder is at position 0 -0.25 0. key and
  motion lines are an animate's, but turn and move the bone FROM its rest, so orientation 0 is the rest itself. A
  skeleton's own duration (for motion), steps and ease (for key) are for every bone that names none. A bone takes no
  size; size the skeleton. Names are for one bone each and may be put together: bone "shin " called. attach "name"
  { … } gives a bone more shapes from outside its block: a hat, a tool, a costume. Put a limb in a define with
  options and use it for both sides. For a figure facing +x a leg swings by roll: a NEGATIVE roll swings a hanging
  leg's foot forward (+x), and a knee bends by a positive one. Overlap round parts at the joints (a ball at a knee)
  so that no gap opens: parts are rigid. The result lists the bones. To see the motion, draw it at a few times
  locally (mulmo3d render scene.shape --times 0,0.5,1 -o frames, where Puppeteer is installed) or ask the user what
  the View shows):
  define run 2
  define swing(t) { 0.12 * sin(2 * pi * t / run) }
  define bend(t side) { 0.1 - side * 0.1 * cos(2 * pi * t / run) }
  define leg {
      option called "left"
      option side 1
      bone "thigh " called {
          position 0 0 side * 0.15
          motion orientation side * swing(time)
          cylinder {
              position 0 -0.25 0
              size 0.14 0.5 0.14
          }
          bone "shin " called {
              position 0 -0.5 0
              motion orientation bend(time side)
              sphere { size 0.16 }
              cylinder {
                  position 0 -0.25 0
                  size 0.12 0.5 0.12
              }
          }
      }
  }
  skeleton {
      duration run
      bone "hips" {
          position 0 1.05 0
          cube { size 0.2 0.2 0.45 }
          leg
          leg {
              called "right"
              side -1
          }
          bone "head" {
              position 0 0.5 0
              key 0 orientation 0 -0.1
              key run / 2 orientation 0 0.1
              key run orientation 0 -0.1
              sphere { size 0.35 }
          }
      }
      attach "head" {
          cone {
              position 0 0.3 0
              size 0.3
          }
      }
  }
- ik (in a skeleton: feet that do not slide and hands that hold on. ik "foot left" { … } turns the two bones above the
  named one — thigh and shin, upper arm and forearm — so that its joint is where you say; write no angles for them.
  Use it whenever a figure walks, climbs or holds something. pole x y z (required) is the way the knee or elbow
  bends, in the axes of the bone the limb hangs from: 1 0 0 for a knee of a figure facing +x, -1 0 0 for an elbow.
  Lines in order of time, with time between them for the bone to go from one to the next:
  lock FROM TO position X Y Z holds it in one place, in the skeleton's own space (the ground); lock FROM TO
  on "bone" position X Y Z holds it on another bone that moves (a lift, a pedal, a rail) in that bone's axes;
  lock FROM TO with no position holds it where its bones' own lines have it at FROM. key T position X Y Z passes a
  place. fk FROM TO lets the bones' own key and motion lines move the limb (an arm that swings, then holds).
  lift H raises the bone by H between one lock and the next; ease linear goes evenly (smooth without it). lock and
  key also take orientation: the turn from how the bone rests (none: a foot stays level). Lines may be in for loops.
  Move the figure by its hips bone (motion position … in the skeleton, not an animate around it), hips a little
  lower than the leg is long so knees stay bent, over the standing foot. The position is the ankle's, above the
  sole. Out of reach, the limb is held straight and a warning says when and by how much: fix it. The result says
  how still each lock held. A locked limb whose bones stand still is solved once however long it stands, so only
  limbs that move count toward a model's 16384 ik solutions):
  define foothold(n) { 0.3 * n 0.1 + 0.2 * n }
  define climbed(t) { max(0 min(4.5 2 * t - 1.4)) }
  define leg {
      option called "left"
      option side -1
      bone "thigh " called {
          position 0 0 side * 0.12
          sphere { size 0.16 }
          cylinder {
              position 0 -0.25 0
              size 0.13 0.5 0.13
          }
          bone "shin " called {
              position 0 -0.5 0
              sphere { size 0.14 }
              cylinder {
                  position 0 -0.25 0
                  size 0.11 0.5 0.11
              }
              bone "foot " called {
                  position 0 -0.5 0
                  cube {
                      position 0.05 -0.05 0
                      size 0.26 0.1 0.12
                  }
              }
          }
      }
  }
  define steps {
      option called "left"
      option side -1
      option first 2
      ik "foot " called {
          pole 1 0 0
          lift 0.2
          lock 0 first / 2 position foothold(0) side * 0.12
          for n in first to 5 step 2 {
              lock n / 2 + 0.4 n / 2 + 1 position foothold(n) side * 0.12
          }
      }
  }
  skeleton {
      duration 3.5
      bone "hips" {
          motion position 0.3 * climbed(time) 0.92 + 0.2 * climbed(time) 0
          cube { size 0.2 0.2 0.36 }
          leg
          leg {
              called "right"
              side 1
          }
      }
      steps
      steps {
          called "right"
          side 1
          first 1
      }
  }
  for n in 1 to 5 {
      cube {
          position n * 0.3 + 0.02 0.2 * n - 0.1 0
          size 0.3 0.2 1
      }
  }
- skinned (in a skeleton: one seamless mesh that bends over the bones — a soft arm, a tail, a trunk, an animal's
  whole body — in place of rigid parts that overlap. Build the shape where the bones REST, in the skeleton's own
  space, not in a bone: a smoothUnion whose capsules run from joint to joint, or a tube along them. Each part follows
  the bones it lies along by itself; no weights are needed. Bones may carry rigid shapes too (eyes, a hat). Lines,
  only when the result needs them: bones "a" "b" follows only these and those between them (one arm's mesh, not the
  hip beside it); blend 0.2 is how far each side of a joint the bend is spread, blend "knee" 0.2 for one joint (none:
  as far as the mesh is thick there; 0: a hard fold); weight "head" position X Y Z radius R makes what is in that ball
  follow one bone (amount 0.5 for half). Rest the limbs apart from one another and from the body, or a part
  follows the limb beside it. Keep a joint's turn under a right angle or so, and spread more over several bones. A
  thing that spins goes in an animate in a bone, not in a bone of its own. The result lists where it bends):
  skeleton {
      duration 2
      bone "upper" {
          position 0 2 0
          motion orientation 0.08 * sin(pi * time)
          bone "lower" {
              position 0 -0.8 0
              motion orientation -0.2 + 0.15 * sin(pi * time)
              bone "hand" {
                  position 0 -0.7 0
                  motion orientation 0.1 * sin(pi * time)
              }
          }
      }
      skinned {
          smoothUnion {
              blend 0.08
              resolution 64
              color 0.9 0.6 0.4
              capsule 0 2 0 0 1.2 0 radius 0.17
              capsule 0 1.2 0 0 0.5 0 radius 0.14
              ball 0 0.4 0 radius 0.18
          }
      }
  }
- physics (not upstream's: balls that fall, roll, bounce and knock into each other and into boxes.
  Boxes stay fixed unless given mass. For dominoes and stacks use physics with moving boxes, never scripted falls.
  A box with mass 1 (0.001 to 10000) falls and turns, accepts velocity x y z and angularvelocity x y z
  (radians/sec about X Y Z). Balls have unit density. With moving boxes all contacts are discrete at 240 Hz;
  avoid high speeds through thin walls. For 16 dominoes on a fixed floor (top y=0, friction 0.55), set block
  restitution 0.3 and friction 0.01. Loop i in 0 to 15: box with mass 1, size 0.04 0.452 0.21,
  position (i * 0.145) 0.226 0, velocity ((i = 0) * 1.5) 0 0, angularvelocity 0 0 ((i = 0) * -7).
  One block a script; write no keys, the motion is worked out once as the
  model is built. Optional start is seconds from the beginning of the animation (default 0).
  With start 25 and duration 10, bodies stay visible and still until 25 s, move until 35 s, then hold.
  Impact times and sounds use the animation clock. duration is required. Start at or after 0 and
  end by 300 seconds. Long runs need fewer bodies
  to fit the simulation budget. gravity is how much downward (9.8; or x y z),
  friction (0.5) and restitution (0.5: 0 does not bounce, 1 bounces back as fast as it came) are for every body
  that names none, and two that meet use the geometric mean of theirs. A ball takes a radius (0.5), position,
  velocity x y z (units a second) and orientation; a box takes a size (full widths), position and orientation
  (roll yaw pitch, half-turns: a positive roll goes down toward +x). Both take name, friction and restitution. A
  body is drawn as what its block builds about its own centre, and with no shape in it as the ball or the box it
  is, in the color of its block; put a stripe or a spot on a ball so that its rolling is seen. Only
  balls and boxes are hit: every other shape in the block is scenery. Bodies may be in loops, groups and your own
  blocks, but not in an animate, scaled, or in a boolean or a builder; moving bodies must start clear of everything (a
  ball on a floor is its radius above the floor's top). Give balls a floor or a tray with walls to end in: one
  that falls away makes the view zoom out. 32 balls and 64 boxes at most. The result lists the impacts: when,
  what struck what and how fast; check them against what you meant. To see a moment, draw it locally
  (mulmo3d render scene.shape --time 1 -o frame.png, where Puppeteer is installed) or ask the user what the View
  shows):
  physics {
      duration 4
      restitution 0.7
      box {
          name "floor"
          position 0 -0.1 0
          size 6 0.2 3
          color 0.5 0.35 0.2
      }
      for side in -1 to 1 step 2 {
          box {
              name "wall"
              position (side * 3) 0.4 0
              size 0.1 0.8 3
          }
      }
      box {
          position -1.5 1 0
          orientation 0.1
          size 2 0.1 1
      }
      for i in 0 to 2 {
          ball {
              name "ball " (i + 1)
              radius 0.2
              position (-2.2 + i * 0.5) (2 + i * 0.5) 0
              sphere {
                  size 0.39
                  color 1 (0.3 * i) 0.2
              }
              cylinder {
                  size 0.4 0.08 0.4
              }
          }
      }
  }
- Reusable sound parts (8.106+). Use export define Tap sound { score "..." } with a self-contained JingleScript JSON score
  encoded as a string (escape the JSON quotes). Publish with part.kind "sound". Import an exact version on its own line,
  e.g. import "author/tap@1.0" as Tap, then place sound Tap { time 0 } at the root. Time is in seconds.
  Optional fields on separate lines are gain (0–1), pitch (speed multiplier 0.25–4) and seed (nonnegative safe integer).
  The View plays these events when the user enables sound. Use at most 256 events and finish within 300 seconds.
- jingle (not upstream's: music for a model that moves, one block at the root. It starts and repeats with the motion
  and the view plays it once the user turns sound on. Each line is an instrument, its melody in quotes and
  optionally how loud, 0 to 1; the lines sound together. In a melody a note is a letter and an octave (C5, F#4,
  Bb3) and lasts one beat, C5:2 two beats, C5:0.5 half a beat; C4+E4+G4 is a chord, - a rest, | a bar line that
  only helps you read. tempo is beats a minute (120), start the second of the motion the first beat is at (0),
  reverb "none", "room" or "hall". Instruments: musicbox, glockenspiel, vibraphone, marimba, xylophone, electricpiano,
  organ, ukulele. Every note must end within the motion, 300 s at most; 6 lines and 3200 notes at most (a note held 8 s at most). Use the same defines for the music and the motion, and write music only where the user would want it):
  define beat 0.5
  jingle {
      tempo 60 / beat
      musicbox "C5 E5 G5 E5 | F5:2 D5:2"
      vibraphone "C4+G4:4 | B3+G4:4" 0.4
  }
  animate {
      key 0 orientation 0
      key 8 * beat orientation 0 2
      cube
  }
- sound (not upstream's: one line of a box or a ball of the physics, which makes the model an instrument: a marble
  run that plays a tune, balls dropped on chimes. sound marimba "C5" 0.8 plays that note each time the body is
  struck, at the moment of the impact: a jingle's instrument, a note or a chord (C4+E4, with no length), and how
  loud the fastest impact is, above 0 and up to 1 (0.8). The others are as loud as they are fast. Write no times:
  where the bodies are, the gravity and the restitution decide when a note sounds, so for a tune place the bars
  where the ball lands, one after another, and read the notes and their times in the result. Give each bar its
  own note, and not the floor or the rails, which are struck often; C D E G A sound well in any order. The last
  small bounces, and two impacts on one body within 0.05 s, are one note or none. Balls that bounce little
  (restitution 0.2 to 0.4) play clean notes. A jingle beside it is optional: its lines play with the impacts, and
  one with only a reverb sets the room. Both together have 6 lines (one for each instrument), 3200 notes and a
  motion of 300 s at most; past that the fastest impacts are kept and the result says how many are not. A recorded
  voice heard from a part of the model is another thing: sound at "part" and volume, under dialogue):
  define notes "C5" "E5" "G5"
  jingle {
      reverb "hall"
      vibraphone "C3+G3:4" 0.3
  }
  physics {
      duration 3
      restitution 0.3
      for i in 0 to 2 {
          box {
              name "bar " (i + 1)
              position i 0 0
              size 0.8 0.1 0.5
              sound glockenspiel notes[i]
          }
          ball {
              radius 0.15
              position i (1.5 + i) 0
          }
      }
  }
- dance (not upstream's: in a rig, in place of its clip, moves one after another on the beat of the jingle — for a
  character that dances, or goes from one clip to another. Up to 300 s and 64 moves. Split long passages into
  moves of at most 256 beats each. One move a line, each beats N or bars N long (4 beats
  a bar; 1 bar without either), each blending into the next over half a beat (blend B beats, for the dance or a
  line; 0 cuts). Moves: step (knees up on the spot), tap (toe tap ahead and back, two sounds a beat), heel (heel
  dug in ahead, toe up), kick, sidestep left|right (a step and a close every 2 beats, beats in 2s, stride S),
  spin left|right (turns N, 1 without it; half a turn a beat at most), hold (stands on the beat), and walk, run,
  jump (2 beats a cycle, stride S). left|right on step, tap, heel and kick says which foot leads; tap, heel and
  kick are for two legs. End a line with "with wave|jazz|clap|point|hips|cheer|cheek [left|right|both]" (arms:
  humanoid, chibi, robot, anime; hips: hands on the hips, cheer: both up in a V, cheek: a hand up by the cheek, for a
  wink and a peace sign in a close-up) or "with nod" to turn only those bones over the move: waving while it
  sidesteps; give every move arms so none stands with them out level. The beat is the
  jingle's tempo from its start — write the jingle ABOVE the rigs — or the dance's own tempo line, or 120. Feet
  stay planted through every move and blend; a dance whose sidesteps come back and whose spins are whole turns
  loops without a jump; give rigs that dance together the same number of beats, and the music as many):
  jingle {
      tempo 132
      marimba "C3 E3 G3 E3 | F3 A3 C4 A3 | G3 B3 D4 B3 | C4:4"
  }
  rig robot {
      dance {
          tap bars 1
          sidestep beats 4 left with wave right
          sidestep beats 4 right
          spin bars 1 left
      }
  }
- cloth inside attach (not upstream's: a scarf, ribbon, cape or pennant pinned to a bone by one end, trailing behind
  as the bone moves. Write cloth { … } in the attach "bone" { … } of a rig or a skeleton, and no keys. One field a
  line, all optional: size WIDTH LENGTH (0.12 0.8), position X Y Z (the pinned end, about the bone's joint),
  direction X Y Z (0 -1 0: the way it runs at rest, in the bone's axes), segments 2 to 48 (16), lag 0 to 2 (0.3:
  seconds the tip is behind the bone), droop 0 to 1 (0.5; 1 hangs straight down), taper 0 to 1 (1 ends in a point),
  amplitude (0.03) and speed (1) of its flutter, color R G B (its own: the scope's is not read) and opacity. It
  follows a clip, a dance, keys, ik and sway, is the same at any seek and loops where the motion does. It collides
  with nothing: keep lag and the length modest, or pin it clear of the body. 16 in a model at most; a downloaded
  file has it as it hangs at the time exported. A cloth at the root is still the waving flag, and takes none of
  direction, segments, lag, droop or taper):
  rig humanoid {
      clip walk around 1.6
      attach "neck" {
          cloth {
              position 0 0.02 0.08
              size 0.13 0.75
              lag 0.45
              droop 0.7
              color 0.86 0.16 0.2
          }
      }
  }
- sway (not upstream's: in a skeleton or a rig, hair, a skirt, a ribbon, ears or a tail that swing as the figure
  moves — write no keys. sway "first" { … } swings the named bone and the line of bones below it (one child each,
  down to a bone with none, the tip). Each joint is pulled back where the bone above would carry it (stiffness,
  40), its swinging dies away (damping, 4), both over its mass (1); gravity 9.8 downward (or x y z); radius R
  is the line's thickness; limit L (0.75 half-turns) the most a bone turns from rest. collide "bone" radius R
  keeps it out of a ball about that bone's joint, position X Y Z moving it in the bone's axes, to X Y Z or to
  "other bone" making it a capsule: a ball for a head, capsules for the back and the legs (start a thigh's a
  little down it, position 0 -0.12 0 to "shin left", so a skirt rides over a kick). On a rig hang the bones in an
  attach: attach "head" { bone "pony 1" { … } } (the rig's body then follows the rig's bones only). A skirt is a
  line a strand, in for loops round the hips, under one skinned mesh that names them with bones. The swinging is
  worked out after the rig's moves and every ik, through the whole motion, warmed up until it loops without a
  jump; its bones may have no key, motion or ik of their own. The result says how far each line swings and
  whether it settled; a warning says when one stays inside what it collides with):
  rig humanoid {
      clip walk repeat 4
      attach "head" {
          for side in -1 to 1 step 2 {
              bone "pigtail " side {
                  position -0.04 0.2 side * 0.1
                  bone "pigtail " side " 2" {
                      position -0.03 -0.08 side * 0.04
                      sphere { size 0.08 }
                      bone "pigtail " side " 3" {
                          position 0 -0.1 0
                          sphere { size 0.07 }
                          bone "pigtail " side " tip" { position 0 -0.09 0 }
                      }
                  }
              }
          }
      }
      for side in -1 to 1 step 2 {
          sway "pigtail " side {
              stiffness 30
              damping 3
              radius 0.035
              collide "head" radius 0.12 position 0 0.17 0
              collide "neck" radius 0.06 to "head"
          }
      }
  }
- mirror, solidify (not upstream's. mirror draws its block's shapes and their reflection in the plane through
  the block's own origin across x, or axis y / axis z; a replace line draws the reflection alone. Build one
  half beside the plane and mirror it. In a difference, wrap it: union { mirror { … } }. solidify gives the
  open surfaces its block builds — a fill, a circle, the wall an open path extrudes to, an open lathe or mesh
  — a thickness, so they are solids to cut and print: half each way, or offset 1 all in front of the faces,
  offset -1 all behind. Both nest with each other and with bend, twist and taper, the inner done first):
  mirror {
      solidify {
          thickness 0.1
          extrude {
              size 1 1 2
              path {
                  point 0 0
                  point 1 0
                  point 1.5 1
              }
          }
      }
  }
- extrude … along (a section swept along a path, capped at the ends of an open path):
  extrude {
      circle { size 0.1 }
      along path { for i in 0 to 20 { curve 0 1 - i / 20 rotate 0.2 } }
  }
Loft sections must each have one perimeter and enclose an area; extrude/fill primitive profiles must lie in XY.
An extrude path is a solid only when it is closed (its last point repeats its first); an open path extrudes
to a wall, as upstream. inset(mesh distance) moves a mesh value's faces inward (outward when negative).
A material command inside a builder block (extrude { color red … }) colours the result; size on a builder or
group scales it. Not supported: extrude twist, svgpath.
- text "Hello" / text { size 0.5 … } with wrapwidth, linespacing and each "line" on its own line: glyph outlines in the built-in
  Helvetica-like font, left margin at x 0 and first baseline at y 0, one unit per line (size scales it). Bare text draws
  outlines; fill text "Hi" makes faces and extrude { size 1 1 0.3 text "Hi" } solids. Values interpolate:
  text "Bob has " apples " apples", text i. Centre it with its bounds: define t text "Hi" then
  translate -t.bounds.width/2 -t.bounds.height/2 before fill t. In MCP View, text blocks with font "Noto Sans JP" or "Noto Serif JP"
  (weight 400 or 700, or font "Noto Serif JP" 700), "Zen Maru Gothic" or Latin script "Great Vibes" (400) draw solid faces. Use one field per line,
  depth 0.12 and optional bevel 0.003 for 3D. Use an explicit Japanese font for Japanese.
- overlay { text "Title" } draws camera-independent titles in the View and movie. Same font and weight options.
  One field per line. size in pixels at 1080 high, color, align left/center/right, x and y in 0..1 from top left
  (defaults 0.5, 0.85), start and end in seconds, fadeIn and fadeOut durations (fadeOut needs end).
  Kinetic text: by grapheme/word/line (Japanese words are cut for you) with stagger seconds, order forward/reverse/center,
  and rise, slide (pixels) or pop (starting scale); fadeIn is each unit's entrance. In place of text: shape rect/ellipse
  (width, height, radius) or shape line (to x y, thickness, drawn on over fadeIn); chart bars/line (values 3 5 8, width,
  height, max, gap, thickness); counter 1200 (from, decimals, duration, separator ",", text "{} km"). safe auto (or
  margins 0.05, or left top right bottom) measures x and y inside a safe area per aspect and keeps the overlay in it;
  portraitY, portraitSize, squareX, landscapeSafe … replace x, y, size or safe in a tall, square or wide frame.
  anchor "part name" (with offset dx dy pixels, right and up) makes an overlay follow that named part on screen instead of x, y.
  image "name" (width, height) draws a picture the host supplied, where it supplies any.
- lod { near 150 { … } medium 500 { … } far { … } }: draw one group by camera distance from the near geometry centre in scene units at zoom 1. Give each level its own line. Below 150 draw near, from 150 to below 500 draw medium, from 500 draw far. Omit medium for two levels. Positive increasing thresholds. Use far {} to hide distant geometry. All levels are loaded and count toward limits.
- Indexed mesh for an atlas or aerial photo: vertices has one X Y Z U V row per vertex, faces one triangle per row with three distinct zero-based indices in counterclockwise order. Use numeric literals. UVs run from (0,0) bottom left to (1,1) top right. Shared indices smooth normals. Duplicate a vertex at a hard edge or UV seam. Use one mesh per material. Example:
mesh {
 texture "test-pattern"
 vertices {
  0 0 0 0 0
  1 0 0 1 0
  1 1 0 1 1
  0 1 0 0 1
 }
 faces {
  0 1 2
  0 2 3
 }
}
- Instead of both blocks, use geometry "buildings.bin" with CLI --geometry buildings.bin=PATH. Bundle with check --bundle-geometry FILE for reuse. Never combine indexed data and polygons in one mesh.
- mesh { polygon { point x y z … } … }: a mesh from explicit faces; polygon { color red … point a … }
  (one point per line) takes 3D points (a tuple works: point v) and a colour per face. Faces may come from a function: mesh { for f in faces { face f } }.

### Additional Expressions:
- Constants: pi, true, false (there is no tau; write 2 * pi)
- ONE STATEMENT PER LINE, as in the upstream app: sphere { position 0 1 0 size 2 } is refused (upstream reads it as a
  position with five arguments). Put each property, point and shape on its own line; a block may open on its
  statement's line and close on its own.
- A lone position / translate value is X alone (position 1 = 1 0 0); a lone size is uniform; a lone orientation is a roll.
- Scientific notation and unary plus: 1e-3, +2
- Ranges as values: define loops 1 to 5 step 2, then for i in loops { … }, for i in loops step 1, and
  "if 3 in loops"; the in operator also tests tuples (2 in (1 2 3)) and strings.
- Tuple/vector members: .x .y .z, .width .height .depth, .roll .yaw .pitch, .red .green .blue .alpha, .hue .saturation .brightness
- Tuple/string length: value.count; zero-based indexing values[0], negative from the end values[-1], by name values["y"];
  ordinals: v.first v.second … v.last, v.allButFirst, v.allButLast
- String literals, join(...), split(...), trim(...); min/max also accept tuples
- print a b … records output that is returned with the tool result; assert condition stops the script when false
- Custom shapes with options:
define post {
    option height 2
    cylinder { size 0.2 height }
}
post { height 3 }
- Random numbers: rnd (0–1) and seed N (scoped to the enclosing block, same generator as upstream)
- Shapes as values: define ico icosphere { detail 0 } then ico (places it), ico.polygons (faces, each with
  .center .points .bounds), ico.triangles, ico.bounds (.min .max .center .size .width .height .depth), ico.volume.
- for / if as expressions: define scales for i in 1 to 3 { i / 3 }; define c if big { red } else { white }
- Functions may build shapes: define face(data) { polygon { … } } and are called bare as statements: face data

### Compatibility:
This plugin implements the documented modeling subset, not all upstream ShapeScript syntax; units, scoping,
materials and path semantics follow upstream, so a script written against the upstream docs renders the
same here. Not supported (each is refused by name): import, svgpath, extrude twist,
object values and paths as values. Fonts are accepted but not drawn; a texture is drawn (a sphere or indexed mesh by
its own coordinates, any other shape's by projection, which upstream does not do)
when the host supplied an asset of its name (test-pattern always is) and reported otherwise;
a camera's position, orientation and fov are used by the viewer and its other fields are not,
and a light's color, position, orientation, spread, penumbra and shadow are.

### Comments:
// Single-line comment
/* Multi-line
   comment */

## COMPLETE EXAMPLES:

Linear arrangement with expressions:
define spacing 1.5
for i in 1 to 4 {
    cylinder {
        position ((i - 2.5) * spacing) 0 0
        size 0.4 1
    }
}

Circular pattern:
define count 12
for i in 1 to count {
    define angle ((i / count) * 6.283)  // 2 * PI
    cube {
        position (cos(angle) * 3) 0 (sin(angle) * 3)
        color (i / count) 0.5 (1 - i / count)
        size 0.5
    }
}

Conditional geometry:
define makeHollow 1
if makeHollow {
    difference {
        sphere {
            size 2
            color (1 0 0)
        }
        sphere { size 1.7 }
    }
} else {
    sphere {
        size 2
        color (1 0 0)
    }
}

Mathematical visualization:
for x in -5 to 5 {
    for z in -5 to 5 {
        define height (sin(x * 0.5) * cos(z * 0.5) * 2)
        cube {
            position (x * 0.3) height (z * 0.3)
            size 0.25 (abs(height) + 0.1) 0.25
            color (0.5 + height * 0.25) 0.3 (0.5 - height * 0.25)
        }
    }
}`,
      },
      path: {
        type: "string",
        description:
          "Path to an EXISTING Mulmo3DScript source to present in place, instead of `script` — a `.shape` file this tool saved earlier (`artifacts/shapes/…`) or any other on disk. Provide either `script` or `path`, never both. Edits the user makes in the view write back to that same file.",
      },
      time: {
        type: "number",
        description:
          "Optional, for a model that moves (`animate`, `skeleton`, `rig` or `physics`): seconds into its motion (0 to its latest key; a later time is the last pose). The report is then of that pose and the view opens paused there, instead of playing from the start. Leave it out to present the model as usual.",
      },
    },
    required: ["title"],
  },
};
