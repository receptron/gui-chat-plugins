import * as THREE from "three";

// Store plain data until scene finalization so material copies survive placement.
export interface Decal {
  name: string;
  matrix: number[];
  width: number;
  height: number;
  crop: number[];
}

export function projectDecal(
  root: THREE.Object3D,
  frame: THREE.Matrix4,
  name: string,
  position: THREE.Vector3,
  width: number,
  height: number,
  crop: number[],
) {
  const axis = position.clone().normalize();
  const up =
    Math.abs(axis.y) > 0.999
      ? new THREE.Vector3(0, 0, -Math.sign(axis.y))
      : new THREE.Vector3(0, 1, 0);
  const right = up.cross(axis).normalize();
  const inverse = frame
    .clone()
    .multiply(
      new THREE.Matrix4().makeBasis(
        right,
        new THREE.Vector3().crossVectors(axis, right),
        axis,
      ),
    )
    .invert();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const matrix = inverse.clone().multiply(o.matrixWorld).toArray();
    const mark = (source: THREE.Material) => {
      if (
        !(source instanceof THREE.MeshStandardMaterial) ||
        !o.geometry.hasAttribute("normal")
      )
        throw Error("decal needs a solid surface");
      if (source.userData.decal?.length >= 8)
        throw Error("Up to eight decals per surface");
      const material = source.clone();
      (material.userData.decal ??= []).push({
        name,
        matrix,
        width,
        height,
        crop,
      } satisfies Decal);
      return material;
    };
    o.material = Array.isArray(o.material)
      ? o.material.map(mark)
      : mark(o.material);
  });
}

export function drawDecals(
  material: THREE.Material,
  layers: Decal[],
  maps: Map<string, THREE.Texture | null>,
) {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-decal" + layers.length;
  layers.forEach(({ name }, i) =>
    Object.assign(material, { ["decalMap" + i]: maps.get(name) }),
  );
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    const varying = "varying vec3 decalPoint, decalNormal;\n";
    shader.vertexShader =
      varying +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      decalPoint=position;
      decalNormal=normal;`,
      );
    let uniforms = varying,
      paint = "";
    layers.forEach((layer, i) => {
      const frame = new THREE.Matrix4().fromArray(layer.matrix);
      const suffix = i || "";
      const fields = {
        decalImage: maps.get(layer.name),
        decalSize: new THREE.Vector2(layer.width, layer.height),
        decalFrame: frame,
        decalNormals: new THREE.Matrix3().getNormalMatrix(frame),
        decalCrop: new THREE.Vector4().fromArray(layer.crop),
      };
      for (const [name, value] of Object.entries(fields))
        shader.uniforms[name + suffix] = { value };
      uniforms += `uniform sampler2D decalImage${suffix};
        uniform vec2 decalSize${suffix};
        uniform mat4 decalFrame${suffix};
        uniform mat3 decalNormals${suffix};
        uniform vec4 decalCrop${suffix};\n`;
      paint += `{
        vec3 p=(decalFrame${suffix}*vec4(decalPoint,1.)).xyz;
        vec2 uvPrint=p.xy/decalSize${suffix}+0.5;
        vec4 crop=decalCrop${suffix};
        vec4 ink=texture2D(decalImage${suffix},crop.xy+uvPrint*crop.zw);
        if(p.z>=0. && (decalNormals${suffix}*decalNormal).z>0. && all(lessThanEqual(abs(uvPrint-0.5),vec2(0.5))))
          diffuseColor.rgb=mix(diffuseColor.rgb,ink.rgb,ink.a);
      }\n`;
    });
    shader.fragmentShader =
      uniforms +
      shader.fragmentShader.replace(
        "#include <alphamap_fragment>",
        paint + "#include <alphamap_fragment>",
      );
  };
}
