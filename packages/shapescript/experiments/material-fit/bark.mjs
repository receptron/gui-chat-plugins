// A vertical front-facing patch. All lengths are fractions of the patch width.
export const shader = `Surface shade(vec3 p, vec3 n, vec3 base, vec4 params, float time) {
 vec2 q = p.xy * vec2(params.x,params.x*params.y);
 vec3 swell = sin(vec3(.64,.27,.78)*q.x+vec3(.31,-.42,.19)*q.y);
 vec3 a = sin(vec3(1.8,3.7,6.6)*q.x+vec3(2.7,-3.8,5.2)*q.y+1.9*swell);
 vec3 b = sin(vec3(4.8,8.5,15.2)*q.y + 1.3*a.zxy + 1.7*a.yzx);
 float x = q.x + dot(swell,vec3(.34,.69,.26)) + dot(a,vec3(.19,.063,.035)) + dot(b,vec3(.037,.019,.012));
 float w = params.w*params.x;
 float crack = (1.0-smoothstep(.01,.145,abs(fract(x)-.5)))*smoothstep(-1.2,.3,a.z+b.y);
 float split = 1.0-smoothstep(.02,.15,abs(fract(1.5*x+.41*b.y+q.y*.35)-.5));
 float fine = sin(x*72.0+3.0*b.z)*cos(q.y*41.0+a.x*5.0);
 float fiber = (1.0-smoothstep(.012,.065,w))*fine;
 float groove = (crack-.102)*(1.0-smoothstep(.05,.31,w))+.78*(split-.17)*(1.0-smoothstep(.02,.135,w));
 float relief = .16*swell.x+.14*a.x+.12*b.y+.12*b.z+.26*fiber-groove;
 float tone = clamp(1.0+params.z*relief,.06,3.0);
 return Surface(base*tone,.035*relief/params.x,vec3(0.0),.75+.13*groove,0.0,1.0);
}`;

export function scene({ color, params }) {
  return `export define FittedBark shader {
 color ${color.join(" ")}
 params ${params.join(" ")}
 glsl "${shader}"
}
camera {
 position 0 0 2.1
 target 0 0 0
 fov .16
}
light { color 1 1 1 .65 }
light {
 orientation 0 .27 .16
 color 1 .92 .8 2.4
}
cube {
 size 1 1 .03
 material FittedBark
}
`;
}
