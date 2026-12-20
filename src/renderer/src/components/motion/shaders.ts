// Original, artwork-tinted scenes. The history texture contains only light,
// never the actual album pixels. The DOM cover stays sharp and undistorted.
export const vertex = `#version 300 es
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  gl_Position=vec4(uv*2.-1.,0.,1.);
}`

const base = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
uniform sampler2D history;
uniform vec3 ink, silk, shade;
uniform vec4 beat;
uniform float clockTime, dt, warm;
#define bass beat.x
#define vocal beat.y
#define highBand beat.z
#define attack beat.w
#define t clockTime
mat2 rotate(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
float square(float x){return x*x;}
vec2 spin(vec2 p){return vec2(-p.y,p.x);}
float veil(float radius){return 1.-smoothstep(.66,.995,radius);}
float strand(float d,float w){return 1./(1.+square(d/w));}
vec3 last(vec2 at){return texture(history,at*.5+.5).rgb;}
void project(vec3 rgb, float r){
  rgb=clamp(rgb,0.,1.)*veil(r);
  outColor=vec4(rgb,max(max(rgb.r,rgb.g),rgb.b));
}
`

// Semi-Lagrangian pigment advection. Each velocity term is either a shear
// perpendicular to its gradient or a finite-core vortex. All are solenoidal.
// The mid-point trace keeps the two narrow jets from expanding at low FPS.
export const fluid = base+`
vec2 vortex(vec2 v,vec2 center,float core){
  vec2 q=v-center;
  return spin(q)*core/(core+dot(q,q));
}
vec2 current(vec2 p,vec2 a,vec2 b){
  vec2 v=spin(p)*.124;
  v+=vortex(p,a,.037)*2.85-vortex(p,b,.052)*2.27;
  v+=vortex(p,rotate(.31*t)*vec2(.29,-.51),.021)*1.76;
  v+=vec2(cos(p.y*8.2-t*.63),sin(p.x*7.6+t*.78))*.063;
  v+=vec2(sin(p.y*24.+t*.76),cos(p.x*28.-t))*.022;
  return v*(.82+.43*vocal+.6*bass+1.1*attack);
}
void main(){
  vec2 p=uv*2.-1.;
  float r=length(p);
  if(r>.997 || r<.33){outColor=vec4(0.);return;}
  vec2 a=rotate(.27*t+.6*sin(.24*t))*vec2(.54,.18);
  vec2 b=rotate(-.23*t+.45*cos(.3*t))*vec2(-.58,-.17);
  vec2 src=p-dt*current(p-.5*dt*current(p,a,b),a,b);
  vec3 prev=last(src);
  float f=atan(p.y,p.x);
  float swell=sin(f*3.+t*.71)*.06+cos(f*5.-t*.62)*.039;
  float d=r-.57-swell-.034*sin(f*8.+r*7.+t*.43)-.07*attack;
  float ridge=strand(d,.012)+.52*strand(d-.032,.0045);
  float body=strand(d,.117);
  vec3 tint=mix(ink,shade,smoothstep(-.72,.68,sin(f+t*.46)*.64+sin(f*3.-t*.34)*.47));
  vec3 birth=body*tint*.66+mix(tint,silk,.42)*ridge*.5;
  vec2 jet=rotate(.31*t+.64)*vec2(.51,0.);
  float plume=exp(-dot(p-jet,p-jet)*58.)+exp(-dot(p+jet,p+jet)*68.);
  float fold=.5+.5*sin(37.*d+f*5.+sin(f*6.+t*.49)*2.-t*.37);
  vec3 dye=birth*(.34+fold*.68)+plume*(tint+silk*.18)*(.44+.87*attack+.35*bass);
  float add=1.-exp(-dt*(1.12+vocal));
  vec3 mixed=prev*exp(-dt*.91)+dye*add*1.55;
  // Fresh ink and a luminous capillary edge are present on the first,
  // paused frame too. Decay and injection rates are expressed per second.
  vec3 color=mix(mixed,dye,warm);
  color=max(color,(ridge*.3+.095*body)*(tint+silk*.23));
  project(color,r);
}`

// A folded polar field drawn over a warped copy of its last frame. Three
// independently parameterized paths dissolve into one another without a cut.
export const echo = base+`
void main(){
  vec2 p=uv*2.-1.;
  float r=length(p);
  if(r>.997 || r<.30){outColor=vec4(0.);return;}
  float a=atan(p.y,p.x);
  float turn=.09*sin(.42*t)+.045*cos(5.*r-.68*t);
  vec2 src=rotate(dt*turn)*p*(1.-dt*(.116+.185*bass+.24*attack));
  vec3 trail=last(src)*exp(-dt*2.45);
  float drift=t*.114;
  float phase=t*.275+.21*vocal;
  vec3 weights=pow(.5+.5*cos(phase+vec3(0.,2.0943951,4.1887902)),vec3(3.5));
  weights/=max(dot(weights,vec3(1.)),.001);
  float energy=.035*bass+.068*attack;
  vec3 tint=mix(ink,shade,.5+.5*cos(3.*a+.64*t-r*5.));
  vec3 drawing=vec3(0.);
  for(int i=0;i<5;i++){
    float j=float(i);
    float k=a+drift+j*.043;
    float env=.51+.022*j+energy;
    float rose=env+.114*cos(7.*k+.2*sin(t))+.041*sin(k*14.-t*.75);
    float star=env+.108*abs(sin(5.*k-.34*t))+.073*cos(10.*k-.52*t+r*3.);
    float lace=env+.067*sin(k*4.+.47*t)+.067*cos(k*12.+r*6.+.63*t)+.025*cos(k*24.-t);
    vec3 d=vec3(rose,star,lace)-r;
    float width=.00285+.0014*highBand;
    vec3 wires=vec3(strand(d.x,width),strand(d.y,width),strand(d.z,width));
    vec3 bloom=vec3(strand(d.x,.023),strand(d.y,.026),strand(d.z,.019));
    float stroke=dot(weights,wires*.86+bloom*.185);
    drawing+=mix(tint,silk,.16+.085*j)*stroke*(1.-.097*j);
  }
  float axis=cos(24.*(a-drift*.32)+sin(6.*a-t*.32)*1.45);
  float dash=pow(max(0.,axis),10.)*strand(r-.702-energy,.049);
  drawing+=dash*tint*(.23+.4*highBand);
  drawing+=strand(r-.404-.022*attack,.009)*silk*.55;
  drawing+=strand(r-.48,.158)*tint*.124;
  project(max(drawing,trail*.96+drawing*dt*.55),r);
}`
