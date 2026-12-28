# Marks that fade on a surface

A reusable shader declares how its material reacts. Each shape supplies its own timeline of local events. See [the animated soil demo](demos/materials/Imprints.shape).

```shapescript
export define SoftSoil shader {
 color .42 .21 .085
 response .055 .7 .11 5
 glsl "Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
   return Surface(base,0.0,vec3(0.0),.83,.0,1.0);
 }"
}
cube {
 size 4 .15 2.6
 material SoftSoil
 imprints {
  stamp .3 -1.2 .4 .31 1
  stamp .95 -.58 -.1 .31 1
  wet 2 .1 -.7 .48 .88
 }
}
```

Publish the shader definition with its `response` line. The receiving scene can import the pinned shader, write `material Alias` and provide different `imprints` for each shape.

- `response depth darkening roughness seconds` sets the maximum depression in local scene units (−10 to 10, negative for a raised mark), the fraction of colour removed (0–1), the target roughness (0–1), and the lifetime (0.001–3600 seconds).
- `stamp seconds x z radius strength` darkens, changes roughness and presses into the surface. `wet` changes colour and roughness while retaining the original height. Time is the start on the scene clock (0–3600 seconds), radius is at least 0.00001, and strength is 0–1. All five values can be numeric expressions.
- Place one to 32 events on a shape. The centre is in the same scaled, local XZ coordinates as the shader's `p`. Marks follow rigid transforms. They affect upward-facing surfaces and fade out on slopes as the local normal's Y component decreases from 0.85 to 0.35.
- A mark is strongest at onset. Its smooth footprint fades to zero at the radius. Recovery follows a smooth curve to the end of its lifetime. Overlapping marks combine as one minus the product of remaining fractions, so total change stays bounded. The timeline includes the last recovery. Seeking computes the state directly from the clock and the immutable event list.
- A five-argument `Surface` shader provides the base channels. Use one material without overlays, textures, vertex colours, shells, scatter or cutout. Optional `displacement` moves vertices and shadows within the shader's combined height limit. Use continuous geometry for this. Animated marks use regular refinement because the active area changes with time.

The GPU evaluates the bounded event list on each draw. No texture or simulation history is uploaded per frame. Marks are authored visual events. They do not change collisions, trigger automatically on contact, or simulate hydrology. Still exports without the shader lose the reaction.
