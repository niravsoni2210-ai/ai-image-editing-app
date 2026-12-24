import { Adjust, curveLut, hexRgb } from './params';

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
uniform float exposure,contrast,highlights,shadows,whites,blacks,temp,tint,saturation,vibrance,clarity,sharpen,smoothA,fade,vignette,grain;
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
 if(smoothA>0.){ vec3 b=texture(blurFine,uv).rgb,d=c-b; c=mix(c,b,smoothA*.85*exp(-dot(d,d)*90.)); }
 if(sharpen>0.){ vec3 n=(texture(src,uv+vec2(px.x,0.)).rgb+texture(src,uv-vec2(px.x,0.)).rgb+texture(src,uv+vec2(0.,px.y)).rgb+texture(src,uv-vec2(0.,px.y)).rgb)*.25; c+=(s.rgb-n)*sharpen*1.6; }
 if(clarity!=0.){ float l=lum(c); c+=(l-lum(texture(blurWide,uv).rgb))*clarity*.7*(1.-pow(abs(2.*l-1.),2.)); }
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
 c=mix(c,c*.82+.13,fade);
 if(vignette!=0.){ vec2 q=(uv-vig.xy)/vig.zw; float v=smoothstep(.35,1.5,length(q)); c=vignette<0.?c*(1.+vignette*v*.95):mix(c,vec3(1.),vignette*v*.8); }
 if(grain>0.){ vec2 g=floor(uv/px*.75); c+=(rnd(g)-.5)*grain*.28*(1.-abs(lum(c)-.5)); }
 float m=amount*(useMask>.5?texture(mask,uv).a:1.); o=vec4(mix(s.rgb,clamp(c,0.,1.),m),s.a); }`;

export type Pass =
  | { t: 'adjust'; a: Adjust; amount?: number; mask?: HTMLCanvasElement; vig?: [number, number, number, number] }
  | { t: 'bg'; mode: 'blur' | 'color' | 'clear'; amount: number; color: string; mask: HTMLCanvasElement };
type Tex = { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number };

export class Renderer {
  canvas = document.createElement('canvas'); private gl!: WebGL2RenderingContext; private progs = new Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }>();
  private pool: Tex[] = []; private half = false; private lost = false; maxSize = 4096;
  constructor() { this.init(); this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }); }
  private init() {
    const gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('This device does not support WebGL 2, which the editor needs.');
    this.gl = gl; this.progs.clear(); this.pool = []; this.lost = false;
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
        const a = p.a, sm = a.smooth > 0 ? this.blur(cur.tex, w, h, 1024, 3.2) : null, wide = a.clarity !== 0 ? this.blur(cur.tex, w, h, 256, 4) : null;
        const lutT = this.bare(gl.LINEAR); temp.push(lutT); const d = new Uint8Array(1024), m = curveLut(a.curves.rgb), ch = [curveLut(a.curves.r), curveLut(a.curves.g), curveLut(a.curves.b)];
        for (let i = 0; i < 256; i++) { for (let k = 0; k < 3; k++) d[i * 4 + k] = m[ch[k][i]]; d[i * 4 + 3] = 255; }
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
        const mt = p.mask ? up(p.mask) : cur.tex; const u = this.use(ADJ);
        this.bind(0, cur.tex, u('src')); this.bind(1, mt, u('mask')); this.bind(2, (sm || cur).tex, u('blurFine')); this.bind(3, (wide || cur).tex, u('blurWide')); this.bind(4, lutT, u('lut'));
        gl.uniform1f(u('useMask'), p.mask ? 1 : 0); gl.uniform1f(u('amount'), p.amount ?? 1); const st = Math.max(1, Math.max(w, h) / 2048); gl.uniform2f(u('px'), st / w, st / h);
        for (const k of ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temp', 'tint', 'saturation', 'vibrance', 'clarity', 'sharpen', 'fade', 'vignette', 'grain'] as const) gl.uniform1f(u(k), a[k] / 100);
        gl.uniform1f(u('smoothA'), a.smooth / 100); gl.uniform1fv(u('hsl'), a.hsl.map((v) => v / 100)); gl.uniform1f(u('useHsl'), a.hsl.some((v) => v) ? 1 : 0);
        for (const [n, v] of [['shT', a.shadowTint], ['hiT', a.highlightTint], ['rec', a.recolor]] as const) gl.uniform4f(u(n), ...hexRgb(v[0]), v[1] / 100);
        gl.uniform4f(u('vig'), ...(p.vig || [0.5, 0.5, 0.5, 0.5])); this.draw(next, w, h); if (sm) this.free(sm); if (wide) this.free(wide);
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
