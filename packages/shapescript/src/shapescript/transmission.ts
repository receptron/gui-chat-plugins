import { mirrorVolumes } from "../display/volumeMirror";
import * as THREE from "three";

// Read the opaque background in linear space. Reconstruct axial depth with
// the actual projection (perspective or orthographic), then estimate the
// refracted ray's screen intersection. Reject foreground or offscreen hits.
export const transmissionShader = `
uniform sampler2D sheetColor, sheetDepth;
uniform mat4 sheetProjection;
uniform vec3 sheetAbsorption;
uniform vec3 sheetOptics;
uniform float sheetUnderwater;
float sheetDistance(vec2 uv) {
 float z=texture2D(sheetDepth,uv).x*2.-1.;
 return (sheetProjection[3][2]-z*sheetProjection[3][3])/
        (sheetProjection[2][2]-z*sheetProjection[2][3]);
}
vec3 transmittedColor(vec3 eyeDir,vec3 surfaceNormal,vec3 tint,vec3 bulkTint,vec3 sheetPosition,vec3 reflected) {
 vec4 projected=sheetProjection*vec4(-sheetPosition,1.);
 vec2 uv=.5+.5*projected.xy/projected.w;
 bool below=seaAbove<.5 && sheetUnderwater>.5;
 vec3 ray=refract(-eyeDir,surfaceNormal,below?sheetOptics.y:1./sheetOptics.y);
 // Outside Snell's window there is no transmitted ray.
 bool internalReflection=below && dot(ray,ray)<.5;
 // Scatter toward the bulk water tint, independent of back-face lighting.
 vec3 waterTint=below?bulkTint:tint;
 float path=clamp((sheetDistance(uv)-sheetPosition.z)/max(.001,-ray.z),0.,sheetOptics.z);
 vec4 hit=sheetProjection*vec4(-sheetPosition+path*ray,1.);
 vec2 at=.5+.5*hit.xy/max(.001,hit.w);
 float edge=max(abs(at.x-.5),abs(at.y-.5));
 float depth=sheetDistance(clamp(at,0.,1.))-sheetPosition.z;
 float valid=(1.-smoothstep(.45,.5,edge))*step(.0001,depth)*step(.001,hit.w);
 uv=mix(uv,at,valid);
 path=mix(path,clamp(depth/max(.001,-ray.z),0.,sheetOptics.z),valid);
 // Looking up, the absorbing path ends at the interface.
 float waterPath=below?min(length(sheetPosition),sheetOptics.z):path;
 vec3 transmittance=exp(-sheetAbsorption*waterPath);
 vec3 bed=texture2D(sheetColor,uv).rgb;
 #ifdef WAVE_LIGHTING
 if(!below && waveEffects.x>0.){
   vec2 ground=seaPoint+path*vec2(dot(ray,sheetX),dot(ray,sheetZ));
   float bedDepth=path*max(0.,-dot(ray,cross(sheetZ,sheetX)));
   float travel=bedDepth*(1.-1./sheetOptics.y);
   vec2 gradient=waveGradient(ground);
   float concentration=waveFocus(ground,gradient,travel);
   float fine=waveWeb(ground+seaOrigin,gradient)*smoothstep(0.,.08,travel);
   float submerged=smoothstep(0.,.05,bedDepth)*(1.-step(1.,texture2D(sheetDepth,uv).x));
   bed*=1.+waveEffects.x*submerged*(.62*concentration+.72*fine);
 }
 #endif
 if(internalReflection){
   if(sheetUnderwater<1.5 || mirrorVisible<.5) return waterTint;
   bed=reflected;
 }
 return mix(waterTint,bed,transmittance);
}
`;

export function transmission(
  amount: number,
  ior: number,
  depth: number,
  absorption: [number, number, number],
  underwater = 0,
) {
  const target = new THREE.WebGLRenderTarget(512, 512, {
    type: THREE.HalfFloatType,
    depthTexture: new THREE.DepthTexture(512, 512),
  });
  const matrix = new THREE.Matrix4();
  const sheetColor: { value: THREE.Texture } = { value: target.texture };
  const plane = new THREE.Plane();
  return {
    uniforms: {
      sheetUnderwater: { value: underwater },
      sheetProjection: { value: matrix },
      sheetColor,
      sheetDepth: { value: target.depthTexture },
      sheetOptics: { value: new THREE.Vector3(amount, ior, depth) },
      sheetAbsorption: { value: new THREE.Vector3(...absorption) },
    },
    dispose: () => target.dispose(),
    capture(
      renderer: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.Camera,
      floatColor: boolean,
      transform: THREE.Matrix4,
      below = false,
    ) {
      if (!floatColor) target.texture.type = THREE.UnsignedByteType;
      matrix.copy(camera.projectionMatrix);
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      const volumes = mirrorVolumes.get(scene);
      sheetColor.value = volumes
        ? volumes(
            camera,
            target,
            plane
              .setComponents(0, below ? -1 : 1, 0, 0)
              .applyMatrix4(transform),
          )
        : target.texture;
    },
  };
}
