// shaders
// all glsl source strings in one place
// easier to read and edit without them scattered through other files

// fullscreen quad vertex shader used for all compute and composite passes
export const QUAD_VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main(){
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0, 1);
}`

// force pass
// for each particle read all other particle positions and sum up gravitational acceleration
// the bh lives at texel 0,0 and is pinned so its velocity never updates
export const FORCE_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 v_uv;
uniform sampler2D u_pos, u_vel;
uniform float u_dt, u_soft2, u_G;
uniform int u_tw, u_th;
out vec4 o;
void main(){
  vec2 bhUV = (vec2(0.0,0.0)+0.5)/vec2(float(u_tw),float(u_th));
  if(abs(v_uv.x-bhUV.x)<0.5/float(u_tw) && abs(v_uv.y-bhUV.y)<0.5/float(u_th)){
    o = vec4(0.0); return;
  }
  vec3 pos = texture(u_pos, v_uv).xyz;
  vec3 vel = texture(u_vel, v_uv).xyz;
  vec3 acc = vec3(0.0);
  for(int y=0;y<u_th;y++) for(int x=0;x<u_tw;x++){
    vec2 uv = (vec2(float(x),float(y))+0.5)/vec2(float(u_tw),float(u_th));
    vec4 op = texture(u_pos, uv);
    vec3 d = op.xyz - pos;
    float d2 = dot(d,d) + u_soft2;
    acc += u_G * op.w * inversesqrt(d2*d2*d2) * d;
  }
  o = vec4(vel + acc*u_dt, 0.0);
}`

// integrate pass
// move each particle by its new velocity
// bh stays pinned at origin, mass preserved in w channel
export const INTEG_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 v_uv;
uniform sampler2D u_pos, u_vel;
uniform float u_dt;
uniform int u_tw, u_th;
out vec4 o;
void main(){
  vec2 bhUV = (vec2(0.0,0.0)+0.5)/vec2(float(u_tw),float(u_th));
  if(abs(v_uv.x-bhUV.x)<0.5/float(u_tw) && abs(v_uv.y-bhUV.y)<0.5/float(u_th)){
    vec4 bh = texture(u_pos, v_uv);
    o = vec4(0.0, 0.0, 0.0, bh.w); return;
  }
  vec4 pos = texture(u_pos, v_uv);
  o = vec4(pos.xyz + texture(u_vel,v_uv).xyz * u_dt, pos.w);
}`

// particle vertex shader
// reads position and colour from textures by vertex id
// point size scales with depth and a resolution normalisation factor
export const PART_VS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D u_pos;
uniform sampler2D u_col;
uniform mat4 u_mvp;
uniform int u_tw, u_th;
uniform float u_pxScale;
out vec3 v_col;
out float v_size;
void main(){
  int id = gl_VertexID;
  int px = id - (id/u_tw)*u_tw;
  int py = id / u_tw;
  vec2 uv = (vec2(float(px),float(py))+0.5)/vec2(float(u_tw),float(u_th));
  vec4 world = texture(u_pos, uv);
  vec4 meta  = texture(u_col, uv);
  vec4 clip  = u_mvp * vec4(world.xyz, 1.0);
  gl_Position = clip;
  float depth = clamp(1.5/(0.5+clip.w*0.18), 0.2, 1.5);
  float sz = meta.r;
  gl_PointSize = clamp(sz*depth*u_pxScale, 0.4, 6.0*u_pxScale);
  v_col  = meta.gba;
  v_size = sz;
}`

// particle fragment shader
// soft circular point with brightness scaled by star size
export const PART_FS = `#version 300 es
precision highp float;
in vec3 v_col;
in float v_size;
out vec4 o;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d,d) * 4.0;
  if(r > 1.0) discard;
  float a = (1.0-r)*(1.0-r);
  float brightness = mix(0.6, 1.2, clamp(v_size/3.5, 0.0, 1.0));
  o = vec4(v_col*a*brightness, a*0.7);
}`

// separable gaussian blur used for bloom
// two passes horizontal then vertical at two different radii
export const BLUR_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_dir;
out vec4 o;
void main(){
  float w[7];
  w[0]=0.0625; w[1]=0.125; w[2]=0.25; w[3]=0.375;
  w[4]=0.25;   w[5]=0.125; w[6]=0.0625;
  vec4 c = vec4(0.0);
  for(int i=0;i<7;i++) c += texture(u_tex, v_uv+u_dir*float(i-3)) * w[i];
  o = c;
}`

// composite shader
// combines background starfield, sharp particles, and bloom into final image
// background stars are suppressed where the galaxy bloom is bright
// this simulates how bright diffuse light washes out faint stars behind it
export const COMP_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_sf;
uniform sampler2D u_sharp;
uniform sampler2D u_bloom;
uniform float u_alpha;
out vec4 o;
void main(){
  vec3 sf = texture(u_sf,    v_uv).rgb;
  vec3 s  = texture(u_sharp, v_uv).rgb;
  vec3 b  = texture(u_bloom, v_uv).rgb;
  float partLum = dot(s + b, vec3(0.299, 0.587, 0.114));
  float suppress = 1.0 / (1.0 + partLum * 12.0);
  vec3 col = sf * suppress + s + b * 0.68;
  col = col / (col + 0.44);
  col = pow(col, vec3(0.90));
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, 1.08);
  o = vec4(col * u_alpha, 1.0);
}`

// background star vertex shader
// stars are projected from 3d sphere directions on the cpu each frame
// so this just takes precomputed ndc positions and sizes
export const SF_VS = `#version 300 es
in vec4 a_posSize;
in vec3 a_col;
out vec4 v_col;
void main(){
  gl_Position  = vec4(a_posSize.xy, 0.999, 1.0);
  gl_PointSize = a_posSize.z;
  v_col = vec4(a_col * a_posSize.w, 1.0);
}`

// background star fragment shader
// soft circular dot, boosted so tonemap doesnt crush dim stars to black
export const SF_FS = `#version 300 es
precision highp float;
in vec4 v_col;
out vec4 o;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d,d) * 4.0;
  if(r > 1.0) discard;
  o = vec4(v_col.rgb * (1.0-r) * 3.0, 1.0);
}`