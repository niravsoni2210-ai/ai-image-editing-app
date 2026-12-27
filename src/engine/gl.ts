import { Adjust, curveLut, hexRgb } from './params'; import type { Lut } from './media';

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;
const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D src;`;
const COPY = `${HEAD} uniform float flip; uniform float pre;
void main(){ vec4 c=texture(src, vec2(uv.x, mix(uv.y,1.-uv.y,flip))); o=vec4(mix(c.rgb,c.rgb*c.a,pre),c.a); }`;
// Separable gaussian. With useMask, colour is weighted by the mask so a sharp subject never bleeds into its own blurred background.
const BLUR = `${HEAD} uniform vec2 dir; uniform float sigma; uniform sampler2D mask; uniform float useMask;
void main(){ vec4 s=vec4(0.); float n=0.; int r=int(ceil(sigma*2.5));
 for(int i=-r;i<=r;i++){ float w=exp(-float(i*i)/(2.*sigma*sigma)); vec2 q=uv+dir*float(i); vec4 c=texture(src,q);
  if(useMask>.5){ float m=texture(mask,q).a+.0005; c=vec4(c.rgb*m,m); } s+=c*w; n+=w; } o=s/n; }`;
const BG = `${HEAD} uniform sampler2D blurT; uniform sampler2D mask; uniform int mode; uniform vec3 color; uniform float amount;
void main(){ vec4 c=texture(src,uv); float m=texture(mask,uv).a;
 if(mode==0){ vec4 b=texture(blurT,uv); vec3 bl=b.rgb/max(b.a,1e-4); o=vec4(mix(c.rgb,bl,m*amount),c.a); }
 else if(mode==1) o=vec4(mix(c.rgb,color,m),mix(c.a,1.,m)); else o=vec4(c.rgb,c.a*(1.-m)); }`;
const ADJ = `${HEAD}
uniform sampler2D mask, blurFine, blurWide, lut; uniform float useMask, amount; uniform vec2 px;
uniform float exposure,contrast,highlights,shadows,whites,blacks,temp,tint,saturation,vibrance,clarity,sharpen,smoothA,fade,vignette,grain,dehaze,denoise,glow,halation;
uniform float hsl[24]; uniform vec4 shT, hiT, rec; uniform vec4 vig; uniform float useHsl;
const vec3 L=vec3(.2126,.7152,.0722);
vec3 rgb2hsl(vec3 c){ float a=max(c.r,max(c.g,c.b)),b=min(c.r,min(c.g,c.b)),l=(a+b)*.5,d=a-b; if(d<1e-5) return vec3(0.,0.,l);
 float s=l>.5?d/(2.-a-b):d/(a+b); float h=a==c.r?(c.g-c.b)/d+(c.g<c.b?6.:0.):a==c.g?(c.b-c.r)/d+2.:(c.r-c.g)/d+4.; return vec3(h/6.,s,l); }
float hu(float p,float q,float t){ t=fract(t); return t<1./6.?p+(q-p)*6.*t:t<.5?q:t<2./3.?p+(q-p)*(2./3.-t)*6.:p; }
vec3 hsl2rgb(vec3 c){ if(c.y<1e-5) return vec3(c.z); float q=c.z<.5?c.z*(1.+c.y):c.z+c.y-c.z*c.y,p=2.*c.z-q; return vec3(hu(p,q,c.x+1./3.),hu(p,q,c.x),hu(p,q,c.x-1./3.)); }
float lum(vec3 c){ return dot(c,L); }
float rnd(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
 vec4 s=texture(src,uv); vec3 c=s.rgb;
 if(denoise>0.){ vec3 b=texture(blurFine,uv).rgb,d=c-b; c=mix(c,b,denoise*exp(-dot(d,d)*(700.-450.*denoise))); }
 if(smoothA>0.){ vec3 b=texture(blurFine,uv).rgb,d=c-b; c=mix(c,b,smoothA*.85*exp(-dot(d,d)*90.)); }
 if(sharpen>0.){ vec3 n=(texture(src,uv+vec2(px.x,0.)).rgb+texture(src,uv-vec2(px.x,0.)).rgb+texture(src,uv+vec2(0.,px.y)).rgb+texture(src,uv-vec2(0.,px.y)).rgb)*.25; c+=(s.rgb-n)*sharpen*1.6; }
 if(clarity!=0.){ float l=lum(c); c+=(l-lum(texture(blurWide,uv).rgb))*clarity*.7*(1.-pow(abs(2.*l-1.),2.)); }
 if(dehaze!=0.){ vec3 w=texture(blurWide,uv).rgb; float k=dehaze*.75*min(w.r,min(w.g,w.b)); c=(c-k)/(1.-k); }
 c=max(c,0.);
 if(exposure!=0.||temp!=0.||tint!=0.){ vec3 n=pow(c,vec3(2.2))*exp2(exposure*1.8); vec3 g=vec3(1.+.42*temp+.12*tint,1.-.22*tint,1.-.42*temp+.12*tint); n*=g/dot(g,L); c=pow(max(n,0.),vec3(1./2.2)); }
 float l=clamp(lum(c),0.,1.);
 float d=shadows*2.2*l*pow(1.-l,3.)+highlights*2.2*(1.-l)*pow(l,3.)+whites*.22*pow(l,4.);
 c*=max(l+d,0.)/max(l,.004); c+=blacks*.16*pow(1.-l,5.);
 c=(c-.5)*(1.+contrast*(contrast>0.?.75:.55))+.5; c=clamp(c,0.,1.);
 c=vec3(texture(lut,vec2(c.r*.99609+.00195,.5)).r,texture(lut,vec2(c.g*.99609+.00195,.5)).g,texture(lut,vec2(c.b*.99609+.00195,.5)).b);
 if(useHsl>.5){ vec3 h=rgb2hsl(c); float x[8]=float[8](0.,.083,.167,.333,.5,.625,.75,.875); vec3 a=vec3(0.); float tw=0.;
  for(int i=0;i<8;i++){ float q=abs(h.x-x[i]); q=min(q,1.-q); float w=max(0.,1.-q/.11); w*=w; a+=w*vec3(hsl[i*3],hsl[i*3+1],hsl[i*3+2]); tw+=w; }
  a/=max(tw,1e-4); float k=smoothstep(.02,.15,h.y); h.x=fract(h.x+a.x*.09*k+1.); h.y=clamp(h.y*(1.+a.y),0.,1.); h.z=clamp(h.z*(1.+a.z*.45*k),0.,1.); c=hsl2rgb(h); }
 l=lum(c); float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b)); c=mix(vec3(l),c,max(0.,1.+saturation+vibrance*(1.-(mx-mn))*.9)); c=clamp(c,0.,1.);
 l=lum(c); c=mix(c,c+(shT.rgb-lum(shT.rgb))*(1.-l)*(1.-l),shT.a); c=mix(c,c+(hiT.rgb-lum(hiT.rgb))*l*l,hiT.a);
 if(rec.a>0.){ l=lum(clamp(c,0.,1.)); float t=max(lum(rec.rgb),.03); float nl=mix(l,clamp(l*(.55+t*1.5)+t*.10,0.,1.),.85); vec3 k=rec.rgb/t*nl; float e=max(k.r,max(k.g,k.b)); if(e>1.) k=nl+(k-nl)*(1.-nl)/(e-nl); c=mix(c,k,rec.a); }
 if(glow>0.||halation>0.){ vec3 w=texture(blurWide,uv).rgb,g=max(w-.45,0.)*1.5*glow+vec3(1.,.32,.12)*max(lum(w)-.5,0.)*1.7*halation; c=1.-(1.-clamp(c,0.,1.))*(1.-clamp(g,0.,1.)); }
 c=mix(c,c*.82+.13,fade);
 if(vignette!=0.){ vec2 q=(uv-vig.xy)/vig.zw; float v=smoothstep(.35,1.5,length(q)); c=vignette<0.?c*(1.+vignette*v*.95):mix(c,vec3(1.),vignette*v*.8); }
 if(grain>0.){ vec2 g=floor(uv/px*.75); c+=(rnd(g)-.5)*grain*.28*(1.-abs(lum(c)-.5)); }
 float m=amount*(useMask>.5?texture(mask,uv).a:1.); o=vec4(mix(s.rgb,clamp(c,0.,1.),m),s.a); }`;

/** Moving and still effects. The same shader serves photos, clips and export. */
export const EFFECTS: { id: string; name: string }[] = [{ id: 'glitch', name: 'Glitch' }, { id: 'split', name: 'Colour split' }, { id: 'tape', name: 'Old tape' }, { id: 'film', name: 'Old film' }, { id: 'shake', name: 'Shake' }, { id: 'pulse', name: 'Pulse' }, { id: 'pixel', name: 'Pixels' }, { id: 'dream', name: 'Dream blur' }, { id: 'mirror', name: 'Mirror' }, { id: 'kaleido', name: 'Kaleidoscope' }, { id: 'wave', name: 'Wave' }, { id: 'dots', name: 'Print dots' }, { id: 'sketch', name: 'Sketch' }, { id: 'duo', name: 'Two colours' }, { id: 'flash', name: 'Flash' },
  { id: 'rush', name: 'Zoom blur' }, { id: 'leak', name: 'Light leak' }, { id: 'rain', name: 'Rain' }, { id: 'snow', name: 'Snow' }, { id: 'sparkle', name: 'Sparkles' }, { id: 'bokeh', name: 'Soft lights' }, { id: 'tv', name: 'Old TV' }, { id: 'edges', name: 'Neon lines' }, { id: 'poster', name: 'Poster' }, { id: 'heat', name: 'Heat camera' }, { id: 'night', name: 'Night vision' }, { id: 'negative', name: 'Negative' },
  { id: 'fisheye', name: 'Fisheye' }, { id: 'swirl', name: 'Swirl' }, { id: 'ripple', name: 'Water rings' }, { id: 'four', name: 'Four pictures' }, { id: 'strips', name: 'Three strips' }, { id: 'spot', name: 'Spotlight' }, { id: 'bars', name: 'Cinema bars' }, { id: 'strobe', name: 'Strobe' }, { id: 'hand', name: 'Handheld' }, { id: 'shine', name: 'Shine' }, { id: 'fog', name: 'Fog' }, { id: 'embers', name: 'Embers' }];
const FX_IDS = EFFECTS.map((e) => e.id), FX_FIRST = FX_IDS.indexOf('rush'); // from here on they are in the second shader, so that neither takes long to start
const FX = `${HEAD} uniform int mode; uniform float k,time; uniform vec2 size;
float h1(float n){ return fract(sin(n*12.9898)*43758.5453); } float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float lm(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); } vec4 T(vec2 q){ return texture(src,q); }
vec2 mir(vec2 q){ return 1.-abs(1.-mod(q,2.)); }
void main(){ vec2 q=uv; vec4 b=T(uv); vec3 c=b.rgb; vec2 px=1./size; float asp=size.x/size.y; float st=floor(time*12.);
 if(mode==0){ float row=floor(uv.y*18.),on=step(.72,h1(row+st*7.)); float dx=(h1(row*3.+st)-.5)*.16*k*on; float s=.012*k*(.4+h1(st)); c=vec3(T(vec2(uv.x+dx+s,uv.y)).r,T(vec2(uv.x+dx,uv.y)).g,T(vec2(uv.x+dx-s,uv.y)).b); }
 else if(mode==1){ vec2 s=(uv-.5)*.06*k+vec2(.006*k,0.); c=vec3(T(uv+s).r,c.g,T(uv-s).b); }
 else if(mode==2){ float j=(h1(floor(uv.y*size.y/3.)+st)-.5)*.006*k; float band=smoothstep(.06,0.,abs(uv.y-fract(time*.13)))*k; q.x+=j+band*.03; float s=.004*k; c=vec3(T(q+vec2(s,0.)).r,T(q).g,T(q-vec2(s,0.)).b); c=mix(c,vec3(lm(c)),.25*k); c*=1.-.16*k*step(.5,fract(uv.y*size.y/4.)); c+=(h2(floor(uv*size/2.)+st)-.5)*.16*k; }
 else if(mode==3){ q+=vec2(h1(st)-.5,h1(st+3.)-.5)*.006*k; c=T(q).rgb; vec3 s=vec3(lm(c))*vec3(1.08,.96,.78); c=mix(c,s,.85*k); c*=1.-.10*k*h1(st+9.); c+=(h2(floor(uv*size/2.)+st)-.5)*.2*k; float ln=step(.9965,h1(floor(uv.x*300.)+floor(time*4.))); c+=ln*.35*k; float v=length((uv-.5)*1.5); c*=1.-k*.6*smoothstep(.6,1.2,v); }
 else if(mode==4){ q=(uv-.5)/(1.+.07*k)+.5+vec2(sin(time*37.)+sin(time*61.),cos(time*43.)+sin(time*53.))*.012*k; c=T(q).rgb; }
 else if(mode==5){ float p=pow(abs(sin(time*3.14159*1.5)),6.); q=(uv-.5)/(1.+.14*k*p)+.5; c=T(q).rgb; }
 else if(mode==6){ float n=mix(220.,28.,k); vec2 g=vec2(n*min(1.,asp),n*min(1.,asp)/asp); c=T((floor(uv*g)+.5)/g).rgb; }
 else if(mode==7){ vec3 s=vec3(0.); float w=0.; for(int i=0;i<24;i++){ float a=float(i)*2.39996,r=sqrt(float(i)/24.)*.035; vec3 t=T(uv+vec2(cos(a)/asp,sin(a))*r).rgb; s+=t; w+=1.; } s/=w; c=mix(c,1.-(1.-c)*(1.-s*.75),k); c=mix(c,s,.35*k); }
 else if(mode==8){ q.x=.5-abs(uv.x-.5); c=mix(c,T(q).rgb,step(.001,k)); }
 else if(mode==9){ vec2 p=(uv-.5)*vec2(asp,1.); float a=atan(p.y,p.x)+time*.15,r=length(p),n=3.14159/ (3.+floor(k*4.)); a=abs(mod(a,2.*n)-n); q=mir(vec2(cos(a)/asp,sin(a))*r+.5); c=T(q).rgb; }
 else if(mode==10){ q+=vec2(sin(uv.y*18.+time*4.),cos(uv.x*14.+time*3.))*.014*k; c=T(mir(q)).rgb; }
 else if(mode==11){ float n=mix(160.,60.,k); vec2 g=vec2(uv.x*asp,uv.y)*n; g=mat2(.866,.5,-.5,.866)*g; vec2 f=fract(g)-.5; float r=sqrt(1.-lm(c))*.72; float d=smoothstep(r,r-.14,length(f)); c=mix(c,mix(vec3(.97,.95,.9),c*.45,d),min(1.,k*1.6)); }
 else if(mode==12){ vec2 p=px*max(1.,size.y/900.); float gx=lm(T(uv+vec2(p.x,0.)).rgb)-lm(T(uv-vec2(p.x,0.)).rgb),gy=lm(T(uv+vec2(0.,p.y)).rgb)-lm(T(uv-vec2(0.,p.y)).rgb); float e=clamp(length(vec2(gx,gy))*4.,0.,1.); c=mix(c,vec3(.98)-e*vec3(.9,.88,.82),k); }
 else if(mode==13){ float l=smoothstep(.05,.95,lm(c)); c=mix(c,mix(vec3(.16,.08,.36),vec3(1.,.72,.42),l),k); }
 else if(mode==14){ float p=pow(max(0.,1.-fract(time*1.5)*3.),2.); c=mix(c,vec3(1.),p*k); }
 o=vec4(clamp(c,0.,1.),mode==4||mode==5||mode==9||mode==10?T(clamp(q,0.,1.)).a:b.a); }`;
const FX2 = `${HEAD} uniform int mode; uniform float k,time; uniform vec2 size;
float h1(float n){ return fract(sin(n*12.9898)*43758.5453); } float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+1.),f.x),f.y); }
float fb(vec2 p){ return vn(p)*.5+vn(p*2.1+7.)*.3+vn(p*4.3+3.)*.2; } float lm(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); } vec4 T(vec2 q){ return texture(src,q); }
vec2 mir(vec2 q){ return 1.-abs(1.-mod(q,2.)); } vec3 scr(vec3 a,vec3 b){ return 1.-(1.-a)*(1.-clamp(b,0.,1.)); }
void main(){ vec2 q=uv; vec4 b=T(uv); vec3 c=b.rgb; vec2 px=1./size; float asp=size.x/size.y,a=b.a; vec2 p=(uv-.5)*vec2(asp,1.);
 if(mode==0){ vec3 s=vec3(0.); float w=0.; for(int i=0;i<24;i++){ float f=float(i)/24.,g=1.-f*.6; s+=T(.5+(uv-.5)*(1.-f*.32*k)).rgb*g; w+=g; } c=mix(c,s/w,smoothstep(.04,.4,length(p))); }
 else if(mode==1){ float m=vn(vec2(time*.5,2.)),n=vn(vec2(time*.7,9.)); float l=smoothstep(.75,0.,abs(uv.x-(m*1.5-.25))+.35*abs(uv.y-n)),r=smoothstep(.6,0.,distance(uv,vec2(1.05,n))); c=scr(c,(vec3(1.,.42,.12)*l+vec3(1.,.16,.3)*r)*k*1.05); }
 else if(mode==2){ float s=0.; for(int i=0;i<3;i++){ float f=float(i),n=55.+f*38.; vec2 g=vec2((uv.x*asp+uv.y*.12)*n,uv.y*(2.2+f*.8)+time*(4.6-f)); float r=h1(floor(g.x)+f*71.); g.y+=r*9.; float on=step(.72-.3*k,h2(vec2(floor(g.x),floor(g.y))+f)); vec2 u=fract(g); s+=on*smoothstep(.5,.1,abs(u.x-.5)*1.6)*smoothstep(0.,.1,u.y)*smoothstep(.55,.12,u.y)*(.42-f*.1); } c=mix(c,c*vec3(.72,.8,.9),k*.6); c=scr(c,vec3(.8,.88,1.)*s*(.5+k*.7)); }
 else if(mode==3){ float s=0.; for(int i=0;i<5;i++){ float f=float(i),n=5.+f*4.; vec2 g=vec2(uv.x*asp,uv.y)*n; g.y+=time*(1.5+f*.45); g.x+=sin(time*.7+f*2.+floor(g.y)*1.3)*.35; vec2 d=floor(g); float r=h2(d+f*13.); if(r<.25+.5*k){ vec2 o=vec2(h2(d+3.),h2(d+8.))*.5+.25; s+=smoothstep(.17-f*.012,.02,length(fract(g)-o))*(.95-f*.12); } } c=mix(c,c*vec3(.9,.95,1.05)+.03,k); c=scr(c,vec3(s)); }
 else if(mode==4){ float s=0.; for(int i=0;i<2;i++){ float n=9.+float(i)*7.; vec2 g=vec2(uv.x*asp,uv.y)*n,d=floor(g); float r=h2(d+float(i)*31.); vec2 f=fract(g)-.5-(vec2(h2(d+2.),h2(d+5.))-.5)*.5; float tw=pow(max(0.,sin(time*(2.+r*4.)+r*40.)),5.); vec2 e=abs(f); float st=smoothstep(.42,0.,e.x+e.y*14.)+smoothstep(.42,0.,e.y+e.x*14.)+smoothstep(.12,0.,length(f)); s+=st*tw*step(1.-.55*k,r)*(.55+.9*lm(T((d+.5)/vec2(n*asp,n)).rgb)); } c=scr(c,vec3(1.,.95,.8)*s); }
 else if(mode==5){ vec3 s=vec3(0.); for(int i=0;i<16;i++){ float f=float(i),r=h1(f+3.); if(f>4.+12.*k) break; vec2 o=vec2(h1(f*7.)*asp,fract(h1(f*3.)+time*(.02+.03*r))*1.4-.2); float z=.035+.075*r,d=length(vec2(uv.x*asp,uv.y)-o); vec3 t=mix(vec3(1.,.62,.25),mix(vec3(1.,.35,.5),vec3(.4,.7,1.),h1(f*5.)),h1(f*11.)*.8); s+=t*(smoothstep(z,z*.88,d)*.22+smoothstep(z*.12,0.,abs(d-z*.94))*.16)*(.6+.4*sin(time*1.3+f)); } c=scr(c,s*(.8+k)); }
 else if(mode==6){ vec2 u=uv*2.-1.; u*=1.+dot(u.yx,u.yx)*vec2(.06,.08)*k; q=u*.5+.5; float o=step(0.,q.x)*step(q.x,1.)*step(0.,q.y)*step(q.y,1.); vec2 s=vec2(.0016*k,0.); c=vec3(T(q+s).r,T(q).g,T(q-s).b); float ln=max(3.,size.y/260.); c*=1.-.3*k*(.5+.5*cos(gl_FragCoord.y*6.2832/ln)); float m=mod(floor(gl_FragCoord.x/max(1.,ln/3.)),3.); c*=mix(vec3(1.),vec3(m==0.?1.2:.85,m==1.?1.2:.85,m==2.?1.2:.85),.55*k); c*=(1.18+.04*sin(time*50.))*(1.-.45*k*smoothstep(.5,1.5,length(u))); c*=o; }
 else if(mode==7){ vec2 e=px*max(1.5,size.y/700.); float gx=lm(T(uv+vec2(e.x,0.)).rgb)-lm(T(uv-vec2(e.x,0.)).rgb),gy=lm(T(uv+vec2(0.,e.y)).rgb)-lm(T(uv-vec2(0.,e.y)).rgb); float g=clamp(length(vec2(gx,gy))*3.2,0.,1.); vec3 n=.5+.5*cos(6.2832*(uv.x*.6+uv.y*.4+time*.12+vec3(0.,.33,.67))); c=mix(c,c*.16+n*g*1.6,k); }
 else if(mode==8){ float n=floor(mix(9.,3.,k)); vec3 d=floor(c*n+.5)/n; float g=lm(d); c=mix(c,mix(vec3(g),d,1.35),min(1.,k*2.)); }
 else if(mode==9){ float l=smoothstep(.02,.95,lm(c)); vec3 h=l<.25?mix(vec3(.02,0.,.2),vec3(.35,0.,.6),l*4.):l<.5?mix(vec3(.35,0.,.6),vec3(.92,.13,.3),l*4.-1.):l<.75?mix(vec3(.92,.13,.3),vec3(1.,.65,.05),l*4.-2.):mix(vec3(1.,.65,.05),vec3(1.,1.,.82),l*4.-3.); c=mix(c,h,k); }
 else if(mode==10){ float l=pow(lm(c),.72)+(h2(floor(uv*size/2.)+floor(time*14.))-.5)*.22; vec3 g=vec3(.12,1.,.28)*l*1.1*(1.-.12*step(.5,fract(uv.y*size.y/5.))); g*=smoothstep(.72,.42,length(p/vec2(max(1.,asp),1.))); c=mix(c,g,k); }
 else if(mode==11){ c=mix(c,1.-c,k); }
 else if(mode==12){ float r=length(p),m=.5*min(1.,asp)*1.42,f=clamp(r/m,0.,1.); q=.5+(uv-.5)*mix(1.,.42+.58*f*f,k); c=T(q).rgb; a=T(q).a; }
 else if(mode==13){ float r=length(p),t=(1.-smoothstep(0.,.62,r))*3.4*k*(.75+.25*sin(time*1.4)); vec2 u=mat2(cos(t),-sin(t),sin(t),cos(t))*p; q=mir(u/vec2(asp,1.)+.5); c=T(q).rgb; a=T(q).a; }
 else if(mode==14){ float r=length(p); vec2 d=r>0.?p/r:vec2(0.); float w=sin(r*46.-time*7.)*exp(-r*2.6); q=mir(uv+d*w*.022*k/vec2(asp,1.)); c=T(q).rgb*(1.+w*.16*k); a=T(q).a; }
 else if(mode==15){ q=fract(uv*2.); vec2 d=floor(uv*2.); c=T(q).rgb; float i=d.x+d.y*2.; vec3 t=i==0.?vec3(1.,.55,.5):i==1.?vec3(.5,.9,1.):i==2.?vec3(1.,.9,.45):vec3(.75,.6,1.); c=mix(c,lm(c)*1.35*t,k*.9); }
 else if(mode==16){ float y=uv.y*3.,i=floor(y); q=vec2(uv.x,(fract(y)+1.)/3.); float zz=i==1.?1.:1.+.5*k; q=(q-.5)/zz+.5; c=T(q).rgb; if(i!=1.) c=mix(c,vec3(lm(c)),k); c*=smoothstep(0.,.02,fract(y))*smoothstep(1.,.98,fract(y)); }
 else if(mode==17){ vec2 o=vec2(sin(time*.9)*.22*asp,cos(time*.7)*.16); float l=smoothstep(.46,.2,length(p-o)/min(1.,max(.7,asp))); c*=mix(1.,.1+1.05*l,k); }
 else if(mode==18){ float e=1.-pow(1.-clamp(time/.8,0.,1.),3.),h=.17*k*e; c*=step(h,uv.y)*step(uv.y,1.-h); }
 else if(mode==19){ c*=1.-k*step(.5,fract(time*2.5)); }
 else if(mode==20){ vec2 d=vec2(vn(vec2(time*1.1,1.))-.5,vn(vec2(time*1.3,5.))-.5)*.05*k; float t=(vn(vec2(time*.9,8.))-.5)*.05*k; vec2 u=mat2(cos(t),-sin(t),sin(t),cos(t))*p; q=u/vec2(asp,1.)/(1.+.1*k)+.5+d; c=T(q).rgb; a=T(q).a; }
 else if(mode==21){ float s=fract(time*.45)*2.4-.7,d=(uv.x+(1.-uv.y)*.35)-s; c=scr(c,vec3(1.,.97,.9)*(smoothstep(.13,0.,abs(d))*.75+smoothstep(.02,0.,abs(d-.17))*.4)*k); }
 else if(mode==22){ float f=fb(vec2(uv.x*asp*2.2+time*.16,uv.y*2.4-time*.04))*.65+fb(vec2(uv.x*asp*4.-time*.1,uv.y*4.))*.35; c=mix(c,vec3(.86,.89,.93),clamp((f*1.5-.35)*(1.15-uv.y*.55)*k*1.15,0.,.95)); }
 else if(mode==23){ vec3 s=vec3(0.); for(int i=0;i<4;i++){ float f=float(i),n=7.+f*4.; vec2 g=vec2(uv.x*asp,uv.y)*n; g.y-=time*(1.7+f*.6); g.x+=sin(time*1.6+floor(g.y)*2.1+f)*.4; vec2 d=floor(g); float r=h2(d+f*17.); if(r<.12+.42*k){ vec2 u=fract(g)-(vec2(h2(d+4.),h2(d+6.))*.5+.25); s+=(vec3(1.,.75,.35)*smoothstep(.06,.01,length(u))+vec3(1.,.3,.05)*smoothstep(.2,0.,length(u))*.5)*(.6+.4*sin(time*9.+r*50.)); } } c=mix(c,c*vec3(1.06,.88,.76),k*.6); c=scr(c,s+vec3(1.,.28,.04)*pow(1.-uv.y,4.)*.4*k); }
 o=vec4(clamp(c,0.,1.),a); }`;
// Green screen: distance in colour only, so shadows on the screen still go. Leftover screen colour on edges is pulled back to neutral.
const KEY = `${HEAD} uniform vec3 key; uniform float range,soft;
vec2 cc(vec3 c){ float y=dot(c,vec3(.299,.587,.114)); return vec2(c.b-y,c.r-y)*vec2(.564,.713); }
void main(){ vec4 c=texture(src,uv); float d=distance(cc(c.rgb),cc(key)); float a=smoothstep(range,range+soft+.001,d); vec3 r=c.rgb;
 if(key.g>key.r&&key.g>key.b) r.g=min(r.g,mix(max(r.r,r.b),r.g,smoothstep(range+soft,range+soft+.25,d))); else if(key.b>key.r&&key.b>key.g) r.b=min(r.b,mix(max(r.r,r.g),r.b,smoothstep(range+soft,range+soft+.25,d)));
 o=vec4(r,c.a*a); }`;
const LUT = `${HEAD} uniform highp sampler3D cube; uniform float n,amount; void main(){ vec4 c=texture(src,uv); o=vec4(mix(c.rgb,texture(cube,clamp(c.rgb,0.,1.)*(n-1.)/n+.5/n).rgb,amount),c.a); }`;
const WARP = `${HEAD} uniform mat3 m; void main(){ vec3 p=m*vec3(uv,1.); vec2 q=p.xy/p.z; o=texture(src,clamp(q,0.,1.)); }`;

const MESH = `${HEAD} uniform sampler2D mesh; void main(){ vec2 d=texture(mesh,vec2(uv.x,1.-uv.y)).rg; o=texture(src,clamp(uv+vec2(d.x,-d.y),0.,1.)); }`;

export type Pass =
  | { t: 'adjust'; a: Adjust; amount?: number; mask?: HTMLCanvasElement; vig?: [number, number, number, number] }
  | { t: 'fx'; id: string; amount: number; time: number }
  | { t: 'key'; color: string; range: number; soft: number }
  | { t: 'lut'; lut: Lut; amount: number }
  | { t: 'warp'; m: number[] }
  | { t: 'mesh'; w: number; h: number; d: Float32Array }
  | { t: 'bg'; mode: 'blur' | 'color' | 'clear'; amount: number; color: string; mask: HTMLCanvasElement };
type Tex = { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number };

export class Renderer {
  canvas = document.createElement('canvas'); private gl!: WebGL2RenderingContext; private progs = new Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }>();
  private pool: Tex[] = []; private cubes = new Map<Lut, WebGLTexture>(); private half = false; private lost = false; maxSize = 4096;
  constructor() { this.init(); this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }); }
  private init() {
    const gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('This device does not support WebGL 2, which the editor needs.');
    this.gl = gl; this.progs.clear(); this.pool = []; this.cubes.clear(); this.lost = false;
    this.half = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.maxSize = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  private use(fs: string) {
    const gl = this.gl; let e = this.progs.get(fs);
    if (!e) {
      const p = gl.createProgram()!;
      for (const [type, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]] as const) {
        const sh = gl.createShader(type)!; gl.shaderSource(sh, s); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(sh)); gl.attachShader(p, sh);
      }
      gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(p));
      e = { p, u: new Map() }; this.progs.set(fs, e);
    }
    gl.useProgram(e.p); const { p, u } = e;
    return (n: string) => { if (!u.has(n)) u.set(n, gl.getUniformLocation(p, n)); return u.get(n)!; };
  }
  private bare(filter: number) {
    const gl = this.gl, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  private target(w: number, h: number): Tex {
    const i = this.pool.findIndex((x) => x.w === w && x.h === h); if (i >= 0) return this.pool.splice(i, 1)[0];
    const gl = this.gl, tex = this.bare(gl.LINEAR);
    this.half ? gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null) : gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }
  private free(t: Tex) {
    this.pool.push(t);
    while (this.pool.length > 6) { const x = this.pool.shift()!; this.gl.deleteTexture(x.tex); this.gl.deleteFramebuffer(x.fb); }
  }
  private upload(s: TexImageSource) {
    const gl = this.gl, t = this.bare(gl.LINEAR); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s); return t;
  }
  private bind(unit: number, t: WebGLTexture, loc: WebGLUniformLocation | null) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); }
  private draw(to: Tex | null, w: number, h: number) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  private blur(src: WebGLTexture, w: number, h: number, edge: number, sigma: number, mask?: WebGLTexture): Tex {
    const k = Math.min(1, edge / Math.max(w, h)), bw = Math.max(1, Math.round(w * k)), bh = Math.max(1, Math.round(h * k)), gl = this.gl;
    const a = this.target(bw, bh), b = this.target(bw, bh); const u = this.use(BLUR); gl.uniform1f(u('sigma'), sigma);
    this.bind(0, src, u('src')); this.bind(1, mask || src, u('mask')); gl.uniform1f(u('useMask'), mask ? 1 : 0); gl.uniform2f(u('dir'), 1 / bw, 0); this.draw(a, bw, bh);
    this.bind(0, a.tex, u('src')); gl.uniform1f(u('useMask'), 0); gl.uniform2f(u('dir'), 0, 1 / bh); this.draw(b, bw, bh); this.free(a); return b;
  }
  /** Runs the passes at w x h. The returned canvas is reused by the next call, so copy it if it must last. */
  run(source: TexImageSource, w: number, h: number, passes: Pass[]): HTMLCanvasElement {
    if (this.lost || this.gl.isContextLost()) { this.canvas = document.createElement('canvas'); this.init(); }
    const gl = this.gl; if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.disable(gl.BLEND); const temp: WebGLTexture[] = []; const up = (s: TexImageSource) => { const t = this.upload(s); temp.push(t); return t; };
    let cur = this.target(w, h); { const u = this.use(COPY); this.bind(0, up(source), u('src')); gl.uniform1f(u('flip'), 0); gl.uniform1f(u('pre'), 0); this.draw(cur, w, h); }
    for (const p of passes) {
      const next = this.target(w, h);
      if (p.t === 'adjust') {
        const a = p.a, sm = a.smooth > 0 || a.denoise > 0 ? this.blur(cur.tex, w, h, 1024, 3.2) : null, wide = a.clarity !== 0 || a.dehaze || a.glow > 0 || a.halation > 0 ? this.blur(cur.tex, w, h, 256, 4) : null;
        const lutT = this.bare(gl.LINEAR); temp.push(lutT); const d = new Uint8Array(1024), m = curveLut(a.curves.rgb), ch = [curveLut(a.curves.r), curveLut(a.curves.g), curveLut(a.curves.b)];
        for (let i = 0; i < 256; i++) { for (let k = 0; k < 3; k++) d[i * 4 + k] = m[ch[k][i]]; d[i * 4 + 3] = 255; }
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
        const mt = p.mask ? up(p.mask) : cur.tex; const u = this.use(ADJ);
        this.bind(0, cur.tex, u('src')); this.bind(1, mt, u('mask')); this.bind(2, (sm || cur).tex, u('blurFine')); this.bind(3, (wide || cur).tex, u('blurWide')); this.bind(4, lutT, u('lut'));
        gl.uniform1f(u('useMask'), p.mask ? 1 : 0); gl.uniform1f(u('amount'), p.amount ?? 1); const st = Math.max(1, Math.max(w, h) / 2048); gl.uniform2f(u('px'), st / w, st / h);
        for (const k of ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temp', 'tint', 'saturation', 'vibrance', 'clarity', 'sharpen', 'fade', 'vignette', 'grain', 'dehaze', 'denoise', 'glow', 'halation'] as const) gl.uniform1f(u(k), (a[k] || 0) / 100);
        gl.uniform1f(u('smoothA'), a.smooth / 100); gl.uniform1fv(u('hsl'), a.hsl.map((v) => v / 100)); gl.uniform1f(u('useHsl'), a.hsl.some((v) => v) ? 1 : 0);
        for (const [n, v] of [['shT', a.shadowTint], ['hiT', a.highlightTint], ['rec', a.recolor]] as const) gl.uniform4f(u(n), ...hexRgb(v[0]), v[1] / 100);
        gl.uniform4f(u('vig'), ...(p.vig || [0.5, 0.5, 0.5, 0.5])); this.draw(next, w, h); if (sm) this.free(sm); if (wide) this.free(wide);
      } else if (p.t === 'fx') { const n = FX_IDS.indexOf(p.id), late = n >= FX_FIRST, u = this.use(late ? FX2 : FX); this.bind(0, cur.tex, u('src')); gl.uniform1i(u('mode'), late ? n - FX_FIRST : n); gl.uniform1f(u('k'), p.amount); gl.uniform1f(u('time'), p.time); gl.uniform2f(u('size'), w, h); this.draw(next, w, h);
      } else if (p.t === 'key') { const u = this.use(KEY); this.bind(0, cur.tex, u('src')); gl.uniform3f(u('key'), ...hexRgb(p.color)); gl.uniform1f(u('range'), p.range); gl.uniform1f(u('soft'), p.soft); this.draw(next, w, h);
      } else if (p.t === 'mesh') { const t = this.bare(gl.LINEAR); temp.push(t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, p.w, p.h, 0, gl.RGBA, gl.FLOAT, p.d); const u = this.use(MESH); this.bind(0, cur.tex, u('src')); this.bind(1, t, u('mesh')); this.draw(next, w, h);
      } else if (p.t === 'warp') { const u = this.use(WARP); this.bind(0, cur.tex, u('src')); gl.uniformMatrix3fv(u('m'), false, p.m); this.draw(next, w, h);
      } else if (p.t === 'lut') { let tx = this.cubes.get(p.lut); if (!tx) { tx = gl.createTexture()!; gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, tx); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, p.lut.n, p.lut.n, p.lut.n, 0, gl.RGBA, gl.UNSIGNED_BYTE, p.lut.data); this.cubes.set(p.lut, tx); }
        const u = this.use(LUT); this.bind(0, cur.tex, u('src')); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, tx); gl.uniform1i(u('cube'), 1); gl.uniform1f(u('n'), p.lut.n); gl.uniform1f(u('amount'), p.amount); this.draw(next, w, h);
      } else {
        const mt = up(p.mask), bl = p.mode === 'blur' ? this.blur(cur.tex, w, h, 512, 2 + p.amount * 0.12, mt) : null; const u = this.use(BG);
        this.bind(0, cur.tex, u('src')); this.bind(1, mt, u('mask')); this.bind(2, (bl || cur).tex, u('blurT')); gl.uniform1i(u('mode'), { blur: 0, color: 1, clear: 2 }[p.mode]);
        gl.uniform1f(u('amount'), Math.min(1, p.amount / 10)); gl.uniform3f(u('color'), ...hexRgb(p.color)); this.draw(next, w, h); if (bl) this.free(bl);
      }
      this.free(cur); cur = next;
    }
    const u = this.use(COPY); this.bind(0, cur.tex, u('src')); gl.uniform1f(u('flip'), 0); gl.uniform1f(u('pre'), 1); this.draw(null, w, h); this.free(cur);
    temp.forEach((t) => gl.deleteTexture(t)); return this.canvas;
  }
}
let shared: Renderer | null = null;
export const renderer = () => (shared ??= new Renderer());
