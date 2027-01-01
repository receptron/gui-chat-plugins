---
name: portrait-from-normals
description: Build or refine a recognizable 3D portrait from a character sheet, camera-space normal map and separately generated eye layers. Use for portrait likeness, animated eyes, eyelid topology and multiview checks in Mulmo3D, Three.js or similar 3D workflows. 人物の原画と法線から3Dの顔を造形し、目元や視線を調整する。 Skip for simple 2D retouching or generic scene lighting.
---

# Portrait from normals

First identify the requested deliverable, the neutral reference view, the active renderer and any existing rig. Keep the original assets and a reproducible baseline. Use the host's existing animation and export path. These are modeling operations, not new ShapeScript keywords.

## Establish likeness

1. Register the frontal crop to the camera. Save image size, projection, scale, roll and origin. Start with orthographic projection for an orthographic sheet. Match perspective for a photograph. Hold camera and lights fixed between trials.
2. Mark inner and outer corners, lid arcs, iris centers and radii, brow peaks, nose tip and alae, lip corners, upper contour, seal, lower contour and chin. Keep image left and image right explicit. Preserve asymmetry. Use profile or three-quarter evidence for projection of the nose, cornea, lips and chin. Flag inferred depth when only a frontal view exists.
3. Sculpt the base volume and eye openings. Give upper and lower lids shared endpoints, a recessed inner wall, and actual thickness. Use an untextured clay pass to check silhouettes and occlusion before tuning pigment.
4. Read [normal fitting](references/normal-fitting.md) for the generation prompt, signs, masks and input format. Fit a smooth **residual** to the base. The bundled Node helper is optional. Exclude pupils, lashes, occluding hair and lip gaps. Inspect both the corrected clay and the baseline under raking light.
5. Read [eye layers](references/eye-layers.md) when generating or rigging eyes. Use registered, independent sources for iris pigment, lash guides and local skin. Keep moving illumination separate from pigment. Preserve genuine 3D parallax and closure.
6. Compare at the reference resolution and at native resolution. When possible, make independent trials for contour, optics and shading. Keep an improvement only after inspecting the assembled face.

## Acceptance checks

- Compare aligned crops of each eye separately. Measure horizontal and vertical landmark offsets and RGB mean absolute error in fixed regions. A useful diagnostic is the best vertical offset of a 3 × 5 patch over ±4 rows. Report ties and textureless patches as uncertain. A matching row alone does not establish identity. Keep independent angles or points outside the fitting set.
- Render neutral, both three-quarter views, profile, gaze extremes, partial blink, closed eyes and smile as relevant. Check for ghost irises, doubled catchlights, disconnected lashes, creases that kink and lips that intersect. Rotate the light and verify that highlights move while pigment stays attached.
- Preserve a side-by-side review or interactive local HTML with pose controls when useful. Validate exported geometry by reloading in the target viewer. List any baked pose, material approximation, unsupported animation, or missing test. Do not publish assets unless authorized.
