// Floor coordinates stay fixed even when drops and waves move. Gradually
// retire octaves that a pixel can no longer resolve, including at grazing angles.
export const wetMaskShader = `
uniform vec2 sheetWetness;
float floorHash(vec2 p) {
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float floorNoise(vec2 p) {
  vec2 cell=floor(p);
  vec2 f=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(floorHash(cell),floorHash(cell+vec2(1.,0.)),f.x),
             mix(floorHash(cell+vec2(0.,1.)),floorHash(cell+1.),f.x),f.y);
}
float wetPatch(vec2 p){
  vec2 q=p/sheetWetness.y+seaOrigin;
  float pixel=max(length(dFdx(q)),length(dFdy(q)));
  float basePixel=pixel;
  float field=0., weight=.54;
  for(int i=0;i<4;i++){
    field+=weight*(floorNoise(q)-.5)*(1.-smoothstep(.3,1.,pixel));
    q=mat2(1.76,1.32,-1.32,1.76)*q;
    pixel*=2.2;
    weight*=.5;
  }
  float edge=.026+min(.22,.63*basePixel);
  float threshold=sheetWetness.x-.5;
  float patchMask=smoothstep(-edge,edge,threshold-field);
  // Fade to the mean coverage once even the largest octave is subpixel.
  return mix(patchMask,sheetWetness.x,smoothstep(.23,.85,basePixel));
}
`;

// Sample the existing planar capture in linear colour. With volume compositing
// the capture is a shared, single-level texture: use the same filter at LOD 0.
export const mirrorBlurShader = `
uniform float sheetBlur, sheetMip;
vec3 softMirror(vec2 uv) {
  float spread=sheetBlur*sheetBlur*16.;
  float lod=sheetMip*log2(1.+spread);
  vec2 stepUV=vec2(min(spread,3.+sheetMip*spread))/vec2(textureSize(seaMirror,0));
  vec3 result=vec3(0.);
  for(int i=-1;i<=1;i++){
    for(int j=-1;j<=1;j++){
      float weight=(i==0?.5:.25)*(j==0?.5:.25);
      result+=weight*textureLod(seaMirror,clamp(uv+vec2(i,j)*stepUV,.001,.999),lod).rgb;
    }
  }
  return result;
}
`;
