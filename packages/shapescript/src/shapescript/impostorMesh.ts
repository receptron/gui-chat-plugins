import * as THREE from "three";

// Work in units of the bake sphere's radius. The frame at the pole must
// match the baker's, including its choice of which way is up.
const shared = `
uniform vec3 impCenter;
uniform float impRadius, impViews, impResolution;
varying vec3 impPlane, impRay;
varying vec4 impClip;
flat varying vec2 impGrid;
flat varying mat3 impNormal;
mat3 impFrame(vec3 d) {
  vec3 axis = abs(d.y) > .999 ? vec3(0.,0.,1.) : vec3(0.,1.,0.);
  vec3 right = normalize(cross(axis,d));
  return mat3(right,cross(d,right),d);
}
`;

const billboard = `
mat4 impMV = modelViewMatrix;
#ifdef USE_INSTANCING
  impMV *= instanceMatrix;
#endif
mat4 impInverse = inverse(impMV);
impNormal = transpose(mat3(impInverse));
vec3 impEye = isOrthographic ? impInverse[2].xyz :
  (impInverse[3].xyz - impCenter)/impRadius;
vec3 impView = normalize(impEye);
impPlane = impFrame(impView)*vec3(uv*2.-1.,0.);
impRay = isOrthographic ? impView : impEye - impPlane;
vec3 transformed = impCenter + impRadius*impPlane;
// Invert the hemi-octahedral encoding. Below the horizon, use the rim.
float impSum = abs(impView.x) + abs(impView.z) + max(0.,impView.y);
vec2 impUV = vec2(impView.x + impView.z,impView.x - impView.z);
impGrid = (.5 + .5*impUV/max(impSum,1e-6))*(impViews-1.);
#include <project_vertex>
// Clip z,w along this ray are affine in the local displacement. Passing
// only these four components also works for orthographic shadow cameras.
impClip = vec4(gl_Position.zw,(projectionMatrix*impMV*vec4(impRadius*impRay,0.)).zw);
`;

const atlas = `
uniform sampler2D impColor, impNormalDepth;
vec2 impTexel(vec2 node, vec2 xy) {
  float pad = .5/impResolution;
  return (node+clamp(.5+.5*xy,pad,1.-pad))/impViews;
}
void impSample(vec2 node, float weight, vec3 ray, inout vec4 rgba, inout vec4 nd) {
  if (weight <= 0.) return;
  vec2 t = 2.*node/(impViews-1.)-1.;
  vec3 d = normalize(vec3(.5*(t.x+t.y),1.-max(abs(t.x),abs(t.y)),.5*(t.x-t.y)));
  mat3 basis = impFrame(d);
  vec3 p = impPlane*basis;
  vec3 stepDir = ray*basis;
  // Intersect the view ray with the depth found on this atlas plane.
  // Retain the first sample if the correction exits the silhouette.
  vec2 first = impTexel(node,p.xy);
  vec4 raw = textureLod(impNormalDepth,first,0.);
  // Outside the two-texel padding zero is missing depth, not the far
  // side of the sphere. Projecting it can duplicate an entire silhouette.
  if (dot(raw.rgb,raw.rgb) < 1e-5) return;
  float denom = max(.15,stepDir.z);
  float offset = clamp((raw.a*2.-1.-p.z)/denom,-1.,1.);
  vec2 xy = p.xy + offset*stepDir.xy;
  vec2 uv = impTexel(node,xy);
  vec4 paint = textureLod(impColor,uv,0.);
  if (paint.a <= .01 || any(greaterThan(abs(xy),vec2(1.)))) {
    if (any(greaterThan(abs(p.xy),vec2(1.)))) return;
    paint = textureLod(impColor,first,0.);
  } else {
    raw = textureLod(impNormalDepth,uv,0.);
    offset = clamp((raw.a*2.-1.-p.z)/denom,-1.,1.);
  }
  float w = weight*paint.a;
  rgba += vec4(paint.rgb,1.)*w;
  nd += vec4(raw.rgb*2.-1.,offset)*w;
}
`;

const blend = `
// Split the grid square along its diagonal, mirroring the weights
// in the opposite triangle. Clamp the cell index at the outermost node.
vec2 cell = clamp(floor(impGrid),vec2(0.),vec2(impViews-2.));
vec2 f = impGrid-cell;
float signStep = 1.;
if (f.x+f.y>1.) {
  cell += 1.;
  f = 1.-f;
  signStep = -1.;
}
vec4 impPaint = vec4(0.), impND = vec4(0.);
vec3 ray = normalize(impRay);
impSample(cell,1.-f.x-f.y,ray,impPaint,impND);
impSample(cell+vec2(signStep,0.),f.x,ray,impPaint,impND);
impSample(cell+vec2(0.,signStep),f.y,ray,impPaint,impND);
if (impPaint.a < .42) discard;
diffuseColor.rgb *= impPaint.rgb/impPaint.a;
float impTravel = impND.w/(impPaint.a*length(impRay));
vec2 impZW = impClip.xy + impTravel*impClip.zw;
#ifndef USE_LOGARITHMIC_DEPTH_BUFFER
  #ifdef USE_REVERSED_DEPTH_BUFFER
    gl_FragDepth = impZW.x/impZW.y;
  #else
    gl_FragDepth = .5+.5*impZW.x/impZW.y;
  #endif
#endif
`;

// Object3D.copy normally leaves custom shadow materials behind.
class Impostor extends THREE.Mesh {
  override copy(source: this, recursive = true) {
    super.copy(source, recursive);
    this.customDepthMaterial = source.customDepthMaterial;
    this.customDistanceMaterial = source.customDistanceMaterial;
    return this;
  }
}

export function impostorMesh(
  center: THREE.Vector3,
  radius: number,
  resolution: number,
  views: number,
  color: THREE.DataTexture,
  normalDepth: THREE.DataTexture,
): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(2 * radius, 2 * radius);
  geometry.translate(center.x, center.y, center.z);
  // The shader can rotate this quad to any orientation.
  geometry.boundingSphere = new THREE.Sphere(
    center.clone(),
    Math.SQRT2 * radius,
  );
  geometry.boundingBox = geometry.boundingSphere.getBoundingBox(
    new THREE.Box3(),
  );
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.82,
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
  });
  material.userData.impostor = true;
  // disposeObject3D discovers textures in the material's own properties.
  Object.assign(material, {
    impostorColor: color,
    impostorNormalDepth: normalDepth,
  });
  const uniforms = {
    impCenter: { value: center.clone() },
    impRadius: { value: radius },
    impResolution: { value: resolution },
    impViews: { value: views },
    impColor: { value: color },
    impNormalDepth: { value: normalDepth },
  };
  const depth = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  const distance = new THREE.MeshDistanceMaterial();
  for (const pass of [material, depth, distance]) {
    pass.customProgramCacheKey = () => "hemi-impostor-v1";
    pass.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader =
        shared +
        shader.vertexShader
          .replace("#include <begin_vertex>", "")
          .replace("#include <project_vertex>", billboard);
      shader.fragmentShader =
        shared +
        atlas +
        shader.fragmentShader
          .replace("#include <map_fragment>", blend)
          .replace(
            "#include <normal_fragment_begin>",
            `#include <normal_fragment_begin>
normal = normalize(impNormal*impND.xyz);
nonPerturbedNormal = normal;`,
          )
          .replaceAll(
            "vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ]",
            "impZW.x/impZW.y",
          )
          .replace(
            "length( vWorldPosition - referencePosition )",
            "length( vWorldPosition - referencePosition )*(1.-impTravel)",
          );
    };
  }
  material.addEventListener("dispose", () => {
    depth.dispose();
    distance.dispose();
  });
  const mesh = new Impostor(geometry, material);
  mesh.customDepthMaterial = depth;
  mesh.customDistanceMaterial = distance;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
