# Offline CityGML tile conversion

From this package in the full Yarn workspace, use Node 24 with the workspace installation of Three.js, fast-xml-parser 5 and sharp 0.35. These scripts run locally, outside the distributed CLI. The image and XML tools are dev dependencies.

```sh
node scripts/citygml.mjs bldg.gml out --origin 35.6904,139.6934 --lod 2 --side 1024 --binary
node scripts/citygml.mjs dem.gml ground --origin 35.6904,139.6934 --ground ortho.png --bounds=-500,-500,500,500 --tiles
node --test scripts/citygml.test.mjs
```

Supply one trusted, locally extracted, neighbourhood-sized tile per output directory. Use an empty directory. Add source credits and verify redistribution rights for geometry and imagery before publishing. No automatic publication or downloading occurs.

- Without an origin, coordinates are east, north, elevation in metres. With an origin, use latitude, longitude in degrees followed by elevation in metres. Conversion uses a local tangent-plane approximation. Use the same origin across tiles. East maps to X, elevation to Y and north to negative Z.
- The supported PLATEAU subset is inline Polygon or Triangle geometry, closed LinearRing XYZ posList or repeated pos, interior rings and ParameterizedTexture with TexCoordList referencing ring IDs. Use local images under the GML directory. Select one source LOD, default 2. Unlabelled polygons are always included. No XLink resolution, CRS detection, wrapping UVs or appearance theme selection. Unmatched faces get a solid colour. Check the image count and output before use.
- The atlas allocates one square cell per image, with two pixels of edge padding. UVs are bottom-left origin. Alpha is flattened against grey. The default side is 1536 pixels. Reduce it for noisy imagery exceeding the 4 MB PNG budget.
- For terrain, supply a north-up orthophoto registered to the local axes. Bounds are west, south, east, north in local metres. The image overrides existing textures and must cover the entire tile. No automatic reprojection is performed.
- The output is `tile.shape` with at most two meshes. By default vertex and face rows are inline. With `--binary`, supply each referenced file via `--geometry wall.bin=out/wall.bin` or `--geometry base.bin=out/base.bin` and use `--texture texture.png=out/texture.png` if textured.
- `--tiles` enables binary geometry and emits a static `tiles.json`. For textured tiles the three levels use full resolution below 800 units, at most 512 pixels per axis below 1800 and a representative average colour beyond. They share geometry to preserve silhouettes. Untextured tiles have a single level.

## Existing wall decals

After building this package, run the following on a directory containing only cached PLATEAU building part JSON files. Each file must include name, ref, block and a PNG data URL in texture.

```sh
node scripts/compact-walls.mjs cache/parts/snakajima district --tiles
```

This migration example targets the Shinjuku exports with an opaque texture, static geometry, one solid backing colour and one fully covering planar decal per wall. It reads the projection matrices from the built engine and batches converted triangles by material. It is unsuitable for layered, transparent, partially covered or animated surfaces. The far level of each building uses a convex hull. It fills concave areas and is only suitable for individual buildings. The district camera and attribution comments are specific to this sample. The output includes `district.shape`, named maps and individual tiles. Use `--binary` for a district without tiles, or omit both flags for inline geometry.
