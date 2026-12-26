// Execute only the fixed shader bundled with this experiment, on a blank page.
export function setup(shade) {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: false });
  if (!gl) throw Error("WebGL2 unavailable");
  const program = gl.createProgram();
  function attach(type, body) {
    const s = gl.createShader(type);
    gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + body);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  attach(
    gl.VERTEX_SHADER,
    `out vec2 uv;
 void main(){ uv=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);gl_Position=vec4(uv*2.-1.,0.,1.);}`,
  );
  attach(
    gl.FRAGMENT_SHADER,
    `in vec2 uv; out vec4 pixel;
 uniform float pan; uniform vec3 tint; uniform vec4 controls;
 struct Surface {vec3 dye; float height; vec3 glow; float rough; float metal; float cover;};
 ${shade}
 void main(){
 vec3 c=shade(vec3(uv-.5+vec2(pan,0.),0.),vec3(0.,0.,1.),tint,controls,0.).dye;
 pixel=vec4(mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c)),1.);
 }`,
  );
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  window.samplePatch = ({ color, params }, size, pan) => {
    canvas.width = canvas.height = size;
    gl.viewport(0, 0, size, size);
    gl.uniform1f(gl.getUniformLocation(program, "pan"), pan);
    gl.uniform3fv(gl.getUniformLocation(program, "tint"), color);
    gl.uniform4fv(gl.getUniformLocation(program, "controls"), params);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (gl.isContextLost() || gl.getError())
      throw Error("Patch drawing failed");
    return canvas.toDataURL().split(",")[1];
  };
}
