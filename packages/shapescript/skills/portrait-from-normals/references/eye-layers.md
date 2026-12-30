# Eye construction

Choose one neutral eye and annotate its inner and outer canthi, upper and lower curves, pupil center and iris diameter in a common normalized frame. Record which edge faces the nose. Give the same reference and anchors to each independent generation. Preserve an existing rig's measured contours.

## Example prompts

- **Globe.** Render one centered, front-facing, complete ivory eyeball with an unclipped circular iris, dark limbal ring, fine radial fibers, pupil and subtle warm lower pigment. Match the reference hue. Use diffuse light without glints. Omit eyelids, lashes, skin and shadows. Transparent background.
- **Lashes.** Render only the dark upper lash band following the supplied upper arc, fine tapered outer clusters and separate sparse lower hairs. Transparent between hairs. No iris, skin, brows, liner or shadow.
- **Lids.** Render eyelid skin, crease, tear duct, waterline and brow surrounding the supplied opening. Empty transparent aperture. Match complexion and fine texture. No eyeball, iris, lashes or makeup.

Inspect alpha on light and dark backgrounds. Model outputs can shift, contain painted shadows or fill the opening. Register by landmarks. Use the lid curve as the actual aperture. When the alpha is unreliable, keep only valid local pigment samples. Never make geometry depend on a guessed transparent hole.

## Rig

- Place a convex eye behind the lid margin. For a spherical proxy of radius R with coordinates relative to its center, z = sqrt(max(0,R²−x²−y²)). Restrict samples to the visible domain. Transform the vector by the inverse gaze rotation before looking up iris pigment. Keep left and right centers calibrated separately.
- Remove baked reflections from the lookup by sampling nearby pigment at the same radius. A small frontal glint can be approximated by a specular lobe around normalize(L + V), with L and V pointing from the surface toward the light and camera in one frame. Transform into head coordinates. Guard against opposite directions. Occlude by the lids. For physical refraction use a separate corneal surface and a recessed iris.
- Sample each column along the registered upper lash band. Use opacity peaks for roots and the strand envelope for length. Reject missing or noisy columns. Grow curved tapered ribbons along the lid with stable strand IDs. Vary length and curl subtly. Rotate roots and tips with the blink. Avoid a single flat image card.
- Move both lids toward one continuous closure curve with common endpoints. Let upper lids follow vertical gaze more than lower lids. Check that the inner wall hides the globe at full closure. Preserve deliberate asymmetry and separate control of winks.
- Keep fine lash and iris detail outside any skin diffusion pass. In a studio renderer test under multiple lights. In a static GLB export verify what is actually retained. Vertex colors capture one pose and lighting state unless the target runtime provides a live rig.
