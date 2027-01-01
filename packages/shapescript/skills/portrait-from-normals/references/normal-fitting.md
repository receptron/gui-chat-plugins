# Recovering local form

For an original frontal neutral view, a useful image-generation request is:

> Preserve the exact crop, pose, silhouette and facial landmarks. Produce a camera-space RGB surface normal map of the visible skin. X points right, Y up, Z toward the camera. Encode signed components as 0.5 + 0.5 N. A forward-facing plane is (128,128,255). No skin color, painted eyes, shadows, highlights, outlines, captions or ambient occlusion. Preserve lid folds and nose wings. Supply a separate foreground mask if supported.

Use existing calibrated normals when available. Generated normals are estimates. Inspect the map over the original. Register correspondence at eye corners, nose and mouth before sampling. Treat RGB as data, bypass sRGB linearization, average vectors in a small consistent neighborhood and renormalize. Check the green sign on a known slope. Convert tangent-space normals through the tangent frame before use. A misaligned or untrustworthy patch should receive a low confidence mask. Avoid mirroring across the nose unless the reference supports symmetry.

## Portable solver

From the skill folder, run:

    node scripts/fit-depth.mjs --self-test
    node scripts/fit-depth.mjs samples.json > fitted.json

The input is a registered square-pixel grid. Rasterize the front-facing base surface on that grid and read the corresponding normal samples. Use a modest grid such as 128 × 128 for the first pass. The solver takes numeric arrays, not image filenames.

    {
      "width": 2, "height": 2,
      "normals": [127.5,127.5,255, 127.5,127.5,255,
                  127.5,127.5,255, 127.5,127.5,255],
      "base": [3,3,3,3],
      "mask": [1,1,1,1],
      "spacing": 1, "screen": 0.04, "iterations": 100
    }

Flatten rows top to bottom and columns left to right. Each RGB triplet is in [0,255]. Base Z increases toward the camera. Spacing is the length of one pixel in base units. Mask is optional in [0,1]. Zero pins a sample to the sculpt. Feather over several grid cells near the boundary. Screen and iterations are optional. Increase screening to suppress drift.

For a local height field, the desired change per column is −spacing × Nx/Nz. Per downward row it is +spacing × Ny/Nz. The helper rejects grazing and backward samples, subtracts base differences, attenuates the desired correction by confidence, then solves a screened Poisson system. Check the signs with a plane before fitting. This approximation assumes orthographic projection. For a perspective source use a calibrated local reprojection first.

Output contains width, height, depth and residual arrays. Bilinearly sample residual at each visible skin vertex. Add the residual once to the base Z, starting at reduced strength. Alternatively use depth directly at full strength. Transform the displacement from camera coordinates to the model's bind space. Recompute normals and bounds. Keep socket boundaries shared with lid geometry, and leave the rear surface untouched. Reject an apparent improvement if it creates a profile dent or destroys the original expression.
