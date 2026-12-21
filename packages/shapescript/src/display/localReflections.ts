import * as THREE from "three";

// A light tent outside the model. Give unlit directions structure even
// when the script's only light is a softbox or the backdrop is black.
function tent() {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 ray;
 void main(){ray=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}`,
      fragmentShader: `varying vec3 ray;
 float panel(vec2 p,vec2 extent,float feather){
  vec2 d=abs(p)-extent;
  return 1.-smoothstep(-feather,feather,max(d.x,d.y));
 }
 void main(){
  vec3 d=normalize(ray);
  float x=atan(d.x,d.z),y=d.y;
  float value=.025+.23*smoothstep(.02,.93,y)+.17*smoothstep(.0,.9,-y);
  value+=2.6*panel(vec2(x+.85,y-.52),vec2(.52,.34),.048)*(.68+.32*y);
  value+=4.2*panel(vec2(x-1.23,y-.25),vec2(.105,.57),.024);
  value+=1.4*panel(vec2(x-2.5,y-.34),vec2(.31,.55),.08);
  value+=.84*panel(vec2(x+2.23,y-.09),vec2(.28,.63),.11);
  gl_FragColor=vec4(vec3(value),1.);
 }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -9999;
  return mesh;
}

// A first-pose probe at each of the two largest polished materials.
// A shared material has one probe, centred on its largest mesh.
export function localReflections(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  root: THREE.Object3D,
  sky: boolean,
) {
  if (!(renderer instanceof THREE.WebGLRenderer)) return;
  const chosen = new Map<
    THREE.MeshStandardMaterial,
    { mesh: THREE.Mesh; box: THREE.Box3; area: number }
  >();
  root.updateWorldMatrix(true, true);
  root.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh) return;
    for (const mat of [o.material].flat()) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const amount =
        mat.userData.localReflection ??
        (sky && mat.metalness >= 0.9 && mat.roughness <= 0.32 ? 1 : 0);
      if (!amount) continue;
      const geom = o.geometry;
      if (!geom.boundingBox) geom.computeBoundingBox();
      const box = geom.boundingBox.clone().applyMatrix4(o.matrixWorld);
      const area = box.getSize(new THREE.Vector3()).lengthSq();
      if (area > (chosen.get(mat)?.area ?? 0))
        chosen.set(mat, { mesh: o, box, area });
    }
  });
  if (!chosen.size) return;
  const generator = new THREE.PMREMGenerator(renderer);
  const room = sky ? null : tent();
  const undo: (() => void)[] = [];
  const release = () =>
    undo
      .splice(0)
      .reverse()
      .forEach((fn) => fn());
  const background = scene.background;
  const disabled: THREE.Object3D[] = [];
  try {
    if (room) {
      // Light every polished part before capturing its neighbours.
      const studio = new THREE.Scene();
      studio.add(room);
      const fill = generator.fromScene(studio, 0, 0.01, 10, { size: 64 });
      undo.push(() => fill.dispose());
      for (const mat of chosen.keys()) {
        const previous = mat.envMap,
          intensity = mat.envMapIntensity;
        undo.push(() => {
          mat.envMap = previous;
          mat.envMapIntensity = intensity;
          mat.needsUpdate = true;
        });
        mat.envMap = fill.texture;
        mat.envMapIntensity = mat.userData.localReflection ?? 1;
        mat.needsUpdate = true;
      }
      scene.add(room);
    } else scene.background = scene.environment;
    root.traverseVisible((o) => {
      if (o.userData.skipProbe) disabled.push(o);
    });
    for (const o of disabled) o.visible = false;
    const probes = [...chosen]
      .sort((a, b) => b[1].area - a[1].area)
      .slice(0, 2);

    for (const [mat, { mesh, box, area }] of probes) {
      const position = box.getCenter(new THREE.Vector3());
      const previous = mat.envMap,
        intensity = mat.envMapIntensity;
      mesh.visible = false;
      try {
        const map = generator.fromScene(
          scene,
          0,
          Math.max(0.0001, Math.sqrt(area) * 0.001),
          Math.max(100, Math.sqrt(area) * 100),
          { position, size: 128 },
        );
        undo.push(() => {
          mat.envMap = previous;
          mat.envMapIntensity = intensity;
          mat.needsUpdate = true;
          map.dispose();
        });
        mat.envMap = map.texture;
        mat.envMapIntensity = mat.userData.localReflection ?? 1;
        mat.needsUpdate = true;
      } finally {
        mesh.visible = true;
      }
    }
    return release;
  } catch (error) {
    release();
    throw error;
  } finally {
    generator.dispose();
    scene.background = background;
    for (const o of disabled) o.visible = true;
    if (room) {
      room.removeFromParent();
      room.geometry.dispose();
      room.material.dispose();
    }
  }
}
