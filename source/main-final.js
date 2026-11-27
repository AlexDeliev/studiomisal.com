import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import SP from './spiral.json';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// The inline page script publishes what the screen is showing: {kind, p, color}
const state = (window.MS = window.MS || { kind: 'intro', p: 0, color: '#EF3038' });
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const host = document.getElementById('gl');

function start() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (e) { return; }
  if (!renderer.getContext()) return;
  host.appendChild(renderer.domElement);
  document.body.classList.add('gl');

  // ---- the letters of the wordmark: they come up quietly, and when you leave they let go and drift apart, weightless
  const wordEl = document.querySelector('.word'), wsvg = wordEl && wordEl.querySelector('svg'), LT = [];
  if (wsvg) {
    wsvg.style.overflow = 'visible';
    const vb = wsvg.viewBox.baseVal, ex = vb.x + vb.width / 2, ey = vb.y + vb.height / 2;
    [...wsvg.children].filter((n) => n.tagName.toLowerCase() !== 'defs').forEach((n, i) => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); wsvg.insertBefore(g, n); g.appendChild(n);
      let b = { x: ex, y: ey, width: 0, height: 0 }; try { b = g.getBBox(); } catch (e) {}
      const r = (k) => { const v = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2, big = i < 4;
      LT.push({ g, cx, cy, th: Math.atan2(cy - ey, cx - ex) + (r(1) - .5) * 1.5, d: (big ? 120 : 80) + r(2) * (big ? 150 : 120), rot: (r(3) - .5) * (big ? 150 : 260), sc: .6 + r(4) * 1.2, ph: r(5) * 6.283, dl: r(6) * .3 });
    });
  }
  const cl01 = (v) => Math.min(1, Math.max(0, v)), sm = (v) => { v = cl01(v); return v * v * (3 - 2 * v); };
  function letters(a, x, t) {
    if (!wordEl) return;
    const wi = sm(a);
    wordEl.style.opacity = wi.toFixed(3); wsvg.style.transform = `translateY(${((1 - wi) * 8).toFixed(2)}px)`;
    for (const l of LT) {
      const xi = cl01(x * 1.3 - l.dl), k = 1 - Math.pow(1 - xi, 2.2);       // a soft push, then it just keeps drifting
      const tx = Math.cos(l.th) * l.d * k + Math.sin(t * .6 + l.ph) * 2 * k, ty = Math.sin(l.th) * l.d * k - 14 * k + Math.cos(t * .5 + l.ph) * 2 * k;
      const r = l.rot * k, s = 1 + (l.sc - 1) * k, op = 1 - sm((xi - .35) / .65), bl = k * Math.abs(l.sc - 1) * 7;
      l.g.setAttribute('transform', `translate(${(l.cx + tx).toFixed(2)} ${(l.cy + ty).toFixed(2)}) rotate(${r.toFixed(2)}) scale(${s.toFixed(3)}) translate(${(-l.cx).toFixed(2)} ${(-l.cy).toFixed(2)})`);
      l.g.style.opacity = op.toFixed(3); l.g.style.filter = bl > .08 ? `blur(${bl.toFixed(2)}px)` : '';
    }
  }

  const NIGHT = new THREE.Color('#070405');
  const scene = new THREE.Scene();
  scene.background = NIGHT.clone();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 80);

  // ---- the spiral: an S in the middle that unwinds into the rings of the logo
  const pts = SP.pts.map((q) => new THREE.Vector3(q[0], q[1], 0));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  curve.arcLengthDivisions = 4000;
  // the logo's own line as a lookup, so light can travel along it
  const CM = 2048, cdat = new Float32Array(CM * 4), cps = curve.getSpacedPoints(CM - 1);
  for (let i = 0; i < CM; i++) { cdat[i * 4] = cps[i].x; cdat[i * 4 + 1] = cps[i].y; cdat[i * 4 + 3] = 1; }
  const ctex = new THREE.DataTexture(cdat, CM, 1, THREE.RGBAFormat, THREE.FloatType);
  ctex.minFilter = ctex.magFilter = THREE.NearestFilter; ctex.needsUpdate = true;
  const UE = .032;                                         // where on the line the eye is
  const U = { uDepth: { value: 0 }, uF: { value: 1.03 }, uColor: { value: new THREE.Color('#EF3038') }, uGain: { value: 0 }, uT: { value: 0 }, uPx: { value: 1 },
    uIris: { value: 0 }, uEyeZ: { value: 0 }, uCurve: { value: ctex }, uSpark: { value: 1 } };
  const tubeMat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `uniform float uDepth; varying float vU;
      void main(){ vec3 p=position; vU=uv.x; float r=length(p.xy);
        p.z-=uDepth*pow(max(0.,1.02-r),1.35);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uGain,uF,uT; varying float vU;
      void main(){ float w=abs(vU-${UE})/(1.-${UE}); if(w>uF) discard;
        float d=uF-w, run=1.-smoothstep(1.,1.03,uF);
        float head=exp(-d*110.)*run, fresh=exp(-d*6.)*run;
        float flow=sin(w*150.-uT*1.4);
        vec3 c=mix(uColor,vec3(1.,.95,.9),.18+head*.7)*uGain*(1.+head*1.1+fresh*.22+flow*.035);
        gl_FragColor=vec4(c,1.); }`
  });
  const spiral = new THREE.Mesh(new THREE.TubeGeometry(curve, 1500, SP.tube, 10, false), tubeMat);
  spiral.frustumCulled = false;                           // the shader sinks it into a well; its flat bounds would cull it mid-fall
  scene.add(spiral);

  // ---- the light that runs the line: a comet with its dust. Each spark has a home on the sign.
  const SN = Math.min(innerWidth, innerHeight) < 700 ? 40000 : 90000;
  const spos = new Float32Array(SN * 3), sseed = new Float32Array(SN * 4);
  for (let i = 0; i < SN * 3; i++) spos[i] = Math.random();
  for (let i = 0; i < SN * 4; i++) sseed[i] = Math.random();
  const swGeo = new THREE.BufferGeometry();
  swGeo.setAttribute('position', new THREE.BufferAttribute(spos, 3)); swGeo.setAttribute('aS', new THREE.BufferAttribute(sseed, 4));
  const swMat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec4 aS; uniform float uDepth,uF,uT,uPx,uIris,uEyeZ,uSpark; uniform sampler2D uCurve; varying float vA; varying float vHot;
      vec2 cpt(float u){ float x=clamp(u,0.,1.)*${CM - 1}.; float i=floor(x), f=x-i;
        vec2 a=texelFetch(uCurve,ivec2(int(i),0),0).xy, b=texelFetch(uCurve,ivec2(int(min(i+1.,${CM - 1}.)),0),0).xy; return mix(a,b,f); }
      void main(){
        float u0=position.x, sgn=u0<${UE}?-1.:1.;
        float w0=abs(u0-${UE})/(1.-${UE});
        float dl=max(w0-uF,0.);                    // how far the light has run on since it left this spark's home
        float rider=step(aS.x,.1);                 // a few ride with the head, most are left behind as dust
        float vi=mix(aS.y*aS.y*.5,.82+.18*aS.y,rider);
        float wp=w0-dl*vi, lag=wp-uF;
        float hot=exp(-max(lag,0.)*mix(26.,9.,rider));
        float tw=.55+.45*sin(uT*(1.5+aS.z*5.)+aS.w*40.);
        vec3 p; float al;
        if(wp>0.){
          float u=${UE}+sgn*wp*(1.-${UE});
          vec2 c=cpt(u), tg=normalize(cpt(u+.0012)-cpt(u-.0012)+1e-7), n=vec2(-tg.y,tg.x);
          float an=position.y*6.2832, rr=${SP.tube}*(.35+.75*position.z);
          float sp=(1.-exp(-dl*5.))*(.006+.085*aS.w*aS.w)*mix(1.,.5,rider);
          float lat=cos(an)*(rr+sp)+sin(uT*.5+aS.w*31.+wp*37.)*.014*min(1.,dl*7.);
          p=vec3(c+n*lat,sin(an)*(rr+sp*1.5));
          p.z-=uDepth*pow(max(0.,1.02-length(p.xy)),1.35);
          float ghost=.5*exp(-dl*2.1)*smoothstep(-.3,-.03,uF)*tw;
          al=(hot*mix(.75,.5,rider)+ghost)*smoothstep(0.,.004,w0-uF);
        } else {
          float o=-wp;                              // past the eye: the ring that rides the lip of the opening
          float th=position.y*6.2832-o*(14.+30.*aS.y)-uT*(.25+.5*aS.y);
          float rad=uIris*(1.+.2*aS.w*aS.w)+.011+o*.2*aS.w*aS.w+.012*aS.z;
          p=vec3(cos(th)*rad,sin(th)*rad,uEyeZ+(aS.z-.5)*.05);
          al=(.35+.65*hot)*(1.-smoothstep(.16,.3,o))*tw*smoothstep(-.3,-.16,uF);
        }
        vec4 mv=modelViewMatrix*vec4(p,1.);
        vA=al*uSpark*mix(.3,1.,smoothstep(.7,3.2,-mv.z)); vHot=hot;   // sparks close to the lens are thinned out, or they burn the frame
        gl_PointSize=min(uPx*1.6,uPx*(.4+1.7*aS.w*aS.w*aS.w)*(1.+hot*.5)/max(.6,-mv.z));
        gl_Position=projectionMatrix*mv;
        if(vA<.004){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; } }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; varying float vHot;
      void main(){ float d=length(gl_PointCoord-.5); float g=smoothstep(.5,.0,d); g*=g;
        gl_FragColor=vec4(mix(uColor,vec3(1.,.9,.8),.22+vHot*.45)*(.85+vHot*.45),g*vA); }`
  });
  const swarm = new THREE.Points(swGeo, swMat); swarm.frustumCulled = false; spiral.add(swarm);

  // ---- the head of the comet: a hot point with a lens streak
  const hc = document.createElement('canvas'); hc.width = 512; hc.height = 128;
  { const g = hc.getContext('2d');
    const st = g.createLinearGradient(0, 0, 512, 0); st.addColorStop(0, 'rgba(255,255,255,0)'); st.addColorStop(.5, 'rgba(255,255,255,.95)'); st.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = st; g.fillRect(0, 62, 512, 4); g.globalAlpha = .35; g.fillRect(0, 59, 512, 10); g.globalAlpha = 1;
    const rg = g.createRadialGradient(256, 64, 0, 256, 64, 60); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(.25, 'rgba(255,255,255,.5)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(196, 4, 120, 120); }
  const headMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(hc), color: '#EF3038', transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
  const head = new THREE.Sprite(headMat); head.renderOrder = 5; spiral.add(head);
  const hp = new THREE.Vector3(), hw = new THREE.Vector3(), hcol = new THREE.Color();
  const zc = document.createElement('canvas'); zc.width = zc.height = 256;
  { const g = zc.getContext('2d'), rg = g.createRadialGradient(128, 128, 0, 128, 128, 128); rg.addColorStop(0, 'rgba(255,255,255,.9)'); rg.addColorStop(.18, 'rgba(255,255,255,.5)'); rg.addColorStop(.42, 'rgba(255,255,255,.16)'); rg.addColorStop(.66, 'rgba(255,255,255,.035)'); rg.addColorStop(.86, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(0, 0, 256, 256); }
  const hazeMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(zc), color: '#EF3038', transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
  const haze = new THREE.Sprite(hazeMat); haze.renderOrder = -1; haze.scale.set(7.4, 7.4, 1); spiral.add(haze);
  let flash = 0;
  const WELL = (r, depth) => -depth * Math.pow(Math.max(0, 1.02 - r), 1.35);
  // F: how much of the sign is lit, measured from the eye (1.03 whole, 0 nothing, below 0 the ring after the head has gone in)
  function light(F, depth, col, gain) {
    U.uF.value = F; U.uEyeZ.value = WELL(0, depth);
    flash = Math.exp(-Math.pow((F + .012) / .04, 2));
    hazeMat.color.copy(col); hazeMat.opacity = .2 * clamp(F / 1.03) * Math.min(1.4, U.uGain.value / .5) + flash * .1; haze.position.set(0, 0, WELL(0, depth) * .5 - .3);
    let k = 0;
    if (F > 0 && F < 1.02) { curve.getPointAt(Math.min(1, UE + F * (1 - UE)), hp); hp.z = WELL(Math.hypot(hp.x, hp.y), depth); k = Math.min(1, F * 30) * (1 - clamp((F - .97) / .05)); }
    else if (F <= 0) { hp.set(0, 0, WELL(0, depth)); k = Math.exp(F * 14); }
    head.position.copy(hp); headMat.opacity = Math.min(1, k * gain * .8 + flash);
    hcol.copy(col).lerp(WHITE, .45); headMat.color.copy(hcol);
    head.getWorldPosition(hw); const dist = Math.max(.2, camera.position.distanceTo(hw));
    const s = (.1 + .12 * Math.min(1, k)) * Math.min(1, dist / 3) * (F <= 0 ? .7 : 1) * (1 + flash * 2.2); head.scale.set(s * 4.6, s * 1.15, 1);
  }
  const WHITE = new THREE.Color('#fff');
  // the run in and the run out of a shot, in vh of scroll: V the ring at the eye, R the comet's lap of the sign
  function runF(a, z, len) {
    const sc = Math.min(1, len / 110), V = 17 * sc, R = 27 * sc;
    const f = (x) => x < V ? -.3 * (1 - x / V) : x < V + R ? 1.03 * Math.pow((x - V) / R, 1.35) : 1.03;
    return Math.min(f(a), f(z));
  }

  // ---- dust in the well, so falling has speed
  const DN = 900, dpos = new Float32Array(DN * 3);
  for (let i = 0; i < DN; i++) { const a = Math.random() * 6.283, r = 0.15 + Math.random() * 2.2; dpos[i * 3] = Math.cos(a) * r; dpos[i * 3 + 1] = Math.sin(a) * r; dpos[i * 3 + 2] = 2 - Math.random() * 14; }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
  const dc = document.createElement('canvas'); dc.width = dc.height = 64;
  { const g = dc.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(.3, 'rgba(255,255,255,.55)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(0, 0, 64, 64); }
  const dustMat = new THREE.PointsMaterial({ color: '#FFDCAA', size: 0.034, map: new THREE.CanvasTexture(dc), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const dust = new THREE.Points(dustGeo, dustMat); scene.add(dust);

  // ---- the smoke: panic, standing. A volume marched per pixel, lit from behind.
  const smokeMat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { uT: { value: 0 }, uAspect: { value: 1 }, uBlink: { value: 1 }, uSmile: { value: 0 }, uM: { value: new THREE.Vector2() }, uCol: { value: new THREE.Color('#1ABBBC') } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `precision highp float;
uniform float uT,uAspect,uBlink,uSmile; uniform vec2 uM; uniform vec3 uCol; varying vec2 vUv;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float ell(vec3 p,vec3 r){return (length(p/r)-1.)*min(min(r.x,r.y),r.z);}
float rbox(vec3 p,vec3 b,float r){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
float shape(vec3 p){
 float d=ell(p-vec3(0.,-.30,0.),vec3(.44,.95,.36));                     // the first body: one smooth column
 d=smin(d,ell(p-vec3(0.,-1.22,0.),vec3(.78,.22,.6)),.3);                // skirt on the floor
 d=smin(d,rbox(p-vec3(0.,.80,0.),vec3(.25,.20,.17),.07),.16);          // the squarish head
 vec3 q=vec3(abs(p.x)-.25,p.y-1.10,p.z); q.x+=q.y*.25;                  // two short ears on the corners
 return smin(d,ell(q,vec3(.06,.15,.06)),.05);}
float gCarve=1.;
vec4 face(vec3 p){                       // xy: openings, zw: the same, wider, for the lit rim
 vec3 e=p-vec3(0.,.83,0.); e.x=abs(e.x)-.14;
 vec2 er=vec2(e.x*.80+e.y*.60,-e.x*.60+e.y*.80);
 float sv=.058*(1.-er.x*er.x/.0256)-abs(er.y);
 vec3 s=p-vec3(0.,.615,0.); float sx=s.x/.27, sw=max(0.,1.-sx*sx);
 float lo=s.x*s.x*1.75-.03, zz=abs(fract(s.x*17.+.5)-.5)*.05;
 float mv=min(s.y-lo,lo+(.022+zz)*sw+.004-s.y);
 return vec4(smoothstep(0.,.024,sv),smoothstep(0.,.01,mv)*step(abs(sx),1.),smoothstep(-.05,.024,sv),smoothstep(-.035,.01,mv)*step(abs(sx),1.12));}
float dens(vec3 p){
 float h=clamp((p.y+1.4)/2.8,0.,1.);
 float a=uT*.3+sin(uT*.2+p.y*2.)*.7*(1.-h);
 float c=cos(a),s=sin(a); vec3 w=p; w.xz=mat2(c,-s,s,c)*w.xz;
 float n=fbm(w*vec3(2.4,1.6,2.4)+vec3(0.,-uT*.55,0.));
 float d=shape(p)+(n-.5)*(.34+.3*h)*mix(1.,.6,smoothstep(.4,.7,p.y));
 float body=smoothstep(.12,-.16,d);
 float n2=fbm(w*vec3(3.5,1.1,3.5)+vec3(4.,-uT*.9,2.));
 float col=smoothstep(.55,0.,length(p.xz)/(.5-.12*h))*smoothstep(1.75,.9,p.y)*smoothstep(-.2,.8,p.y);
 float wisp=smoothstep(.56,.8,n2)*col*.7;
 float dd=clamp(body*(.55+n*.9)+wisp,0.,1.)*smoothstep(-1.46,-1.3,p.y);
 vec4 fc=face(p);
 float hole=max(fc.x*uBlink,fc.y*uSmile)*smoothstep(-.08,.02,p.z);
 return dd*(1.-gCarve*hole*(.97-.6*smoothstep(.6,.8,n2)));}
void main(){
 vec2 uv=(vUv*2.-1.)*vec2(uAspect,1.);
 float fit=min(1.,uAspect/.62);
 vec3 ro=vec3(uM.x*.5,.12-uM.y*.1,4.6/fit), at=vec3(0.,.12,0.);
 vec3 f=normalize(at-ro), r=normalize(cross(f,vec3(0.,1.,0.))), u=cross(r,f);
 vec3 rd=normalize(f*2.75+uv.x*r+uv.y*u);
 vec2 g=uv-vec2(0.,.15);
 vec3 bg=vec3(.010,.018,.020)+uCol*(.26*exp(-dot(g,g)*1.5))+uCol*.05*exp(-abs(uv.y+.92)*9.);
 vec3 t0=(vec3(-1.3,-1.5,-.78)-ro)/rd, t1=(vec3(1.3,1.7,.78)-ro)/rd; vec3 tn=min(t0,t1), tf=max(t0,t1);
 float ta=max(max(tn.x,tn.y),tn.z), tb=min(min(tf.x,tf.y),tf.z);
 vec3 acc=vec3(0.); float T=1.;
 if(tb>ta){
  float st=(tb-ta)/44., t=ta+st*hash(vec3(gl_FragCoord.xy,fract(uT)*91.));
  vec3 L=normalize(vec3(-.35,.55,-.75));
  float fl=.78+.22*noise(vec3(uT*2.3,1.7,4.1))+.1*sin(uT*17.)*noise(vec3(uT*.9,8.,2.));
  for(int i=0;i<44;i++){
   vec3 p=ro+rd*t; float d=dens(p); vec4 fa=face(p);
   if(d>.01){
    gCarve=0.; float lit=exp(-dens(p+L*.22)*3.2); gCarve=1.;
    vec3 c=vec3(.004,.009,.011)+uCol*lit*lit*.2+vec3(.8,1.,1.)*pow(lit,8.)*.06;
    c+=vec3(1.,.2,.015)*max((fa.z-fa.x)*uBlink,(fa.w-fa.y)*uSmile)*smoothstep(-.06,.08,p.z)*smoothstep(.42,.2,p.z)*.55*fl;
    float al=1.-exp(-d*st*13.);
    acc+=T*al*c; T*=1.-al;
   }
   float em=max(fa.x*uBlink,fa.y*uSmile)*smoothstep(.24,.02,p.z)*smoothstep(-.2,-.05,p.z);
   acc+=T*em*mix(vec3(1.,.42,.07),vec3(1.,.1,.008),smoothstep(-.06,.2,p.z))*fl*st*11.;
   if(T<.02)break; t+=st;
  }
 }
 gl_FragColor=vec4(bg*T+acc,1.);
}`
  });
  const smoke = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), smokeMat);
  smoke.frustumCulled = false; smoke.visible = false; scene.add(smoke);

  // ---- post
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .7, .35, .12);
  composer.addPass(bloom); composer.addPass(new OutputPass());

  let W = 1, H = 1, D = 5;
  function size() {
    W = host.clientWidth || innerWidth; H = host.clientHeight || innerHeight;
    const pr = Math.min(devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(pr); renderer.setSize(W, H); composer.setPixelRatio(pr); composer.setSize(W, H);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    const frac = .6 * Math.min(W, H) / H;                  // logo radius as a share of half the height
    D = 1 / (Math.tan(THREE.MathUtils.degToRad(20)) * frac);
    document.documentElement.style.setProperty('--u', (.2 * .3 * Math.min(W, H)).toFixed(2) + 'px');
  }
  addEventListener('resize', size); size();

  const mouse = { x: 0, y: 0 }, m = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => { mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = e.clientY / innerHeight * 2 - 1; });
  const ease = (t) => t * t * (3 - 2 * t), clamp = (t) => Math.min(1, Math.max(0, t));
  const col = new THREE.Color(), t0 = performance.now();
  let lastKind = '', vsm = 0;

  function tick(now) {
    requestAnimationFrame(tick);
    const k = state.kind;
    if (k === 'off' || document.hidden) { lastKind = k; return; }
    const t = state.t != null ? state.t : (now - t0) / 1000, p = still ? Math.min(state.p, .0) : state.p;
    m.x += (mouse.x - m.x) * .05; m.y += (mouse.y - m.y) * .05;
    col.set(state.color);
    { const tvv = clamp(state.v || 0); vsm += (tvv - vsm) * (tvv > vsm ? .3 : .05); } const vel = vsm;
    const isSmoke = k === 'smoke';
    spiral.visible = dust.visible = !isSmoke; smoke.visible = isSmoke;
    camera.rotation.set(0, 0, 0);

    const len = state.len || 110;
    U.uT.value = t; U.uPx.value = H * renderer.getPixelRatio() * .0105;
    if (k === 'intro') {
      // a spark, the line writes itself out of the eye, the gas catches; then the flat sign opens into a well and you go down it
      const tt = still ? 9 : t;
      const draw = tt < .4 ? -.3 * (1 - tt / .4) : 1.03 * Math.pow(clamp((tt - .4) / 1.9), 1.35);
      const F = state.F != null ? state.F : still ? 1.03 : Math.min(draw, runF(999, (1 - p) * len, len));
      const on = tt < 2.3 ? .5 : tt < 2.38 ? .16 : tt < 2.5 ? .95 : tt < 2.56 ? .3 : tt < 2.7 ? 1.05 : 1;
      const gone = 1 - clamp(F / 1.03);
      bloom.radius = .35;
      U.uGain.value = on * (.72 + Math.sin(t * 2.1) * .04) * (1 - clamp((p - .4) / .4) * .7) * (1 + vel * .8);
      U.uColor.value.copy(col); U.uSpark.value = 1;
      const depth = ease(clamp(p / .55)) * 7;
      U.uDepth.value = depth;
      const f = p * p * (1.4 - .4 * p);
      const zm = state.zoom || 1;
      camera.position.set(m.x * .06 * (1 - p), -m.y * .06 * (1 - p), D * zm - f * (D * zm + depth * .9));
      U.uIris.value = (state.iris || 0) * 2 * Math.tan(THREE.MathUtils.degToRad(20)) * (camera.position.z - WELL(0, depth));
      spiral.rotation.z = ease(p) * 2.6 + (state.rot || 0); camera.rotation.z = p * .9;
      letters(state.wa != null ? state.wa : still ? 1 : clamp((tt - 2.35) / 1.2), state.wx != null ? state.wx : clamp(p / .3), t);
      light(F, depth, col, 1);
      dustMat.opacity = clamp(p * 3) * .6 + (tt < 2.3 ? clamp(tt) * .25 : .25 * (1 - p)); bloom.strength = .5 + p * .25 + vel * .4 + (tt < 2.3 ? .15 : 0) + gone * p * .3 + flash * .5;
    } else if (k === 'card' || k === 'soft') {
      const a = p * len, z = state.last ? 999 : (1 - p) * len, sc = Math.min(1, len / 110);
      const F = still ? 1.03 : runF(a, z, len), gone = 1 - clamp(F / 1.03);
      const dive = ease(clamp(1 - z / (40 * sc))) * (k === 'card' ? 1 : .45);
      const arrive = still ? 1 : ease(clamp((a - 10 * sc) / (48 * sc)));
      U.uColor.value.copy(col); U.uSpark.value = k === 'card' ? 1 : .8;
      const lum = col.r * .2126 + col.g * .7152 + col.b * .0722, even = Math.min(1, Math.max(.45, .5 / (lum + .3)));   // pale signs are turned down so the words stay readable
      U.uGain.value = ((k === 'card' ? .34 : .13) * (1 + (1 - arrive) * .9) + dive * .22 + vel * (k === 'card' ? .75 : .4)) * even;
      const depth = (2.2 + p * 2.5) * (.25 + .75 * arrive) + dive * 4;
      U.uDepth.value = depth;
      const still0 = 1 - clamp(gone * 3);
      camera.position.set(m.x * .12 * still0, -m.y * .12 * still0, (D * .34 - p * .5) * arrive + D * .82 * (1 - arrive) - dive * (depth * .8));
      spiral.rotation.z = t * .06 + p * 1.4; camera.rotation.z = dive * .7;
      U.uIris.value = (state.iris || 0) * 2 * Math.tan(THREE.MathUtils.degToRad(20)) * (camera.position.z - WELL(0, depth));
      light(F, depth, col, 1);
      const act = Math.sin(clamp(gone) * 3.14159);
      dustMat.opacity = .2 + dive * .4 + vel * .3 + gone * .2; bloom.strength = .45 + dive * .25 + vel * .5 + act * .08 + flash * .45; bloom.radius = .35 + act * .1;
    } else if (isSmoke) {
      const u = smokeMat.uniforms;
      u.uT.value = still ? 3 : t; u.uAspect.value = W / H; u.uM.value.set(m.x, m.y); u.uCol.value.copy(col);
      u.uBlink.value = (Math.sin(t * .45) > .965 ? 0 : 1) * clamp(p * 4 + .35);
      const ph = (t + 6) % 11; if (ph > 5.8 && ph < 10.6) u.uBlink.value = clamp(p * 4 + .35); u.uSmile.value = still ? 1 : ease(clamp((ph - 6) / 1.1)) * (1 - ease(clamp((ph - 9.6) / 1)));
      bloom.strength = .28;
    }
    if (k !== lastKind) { const pr = Math.min(devicePixelRatio || 1, isSmoke ? 1 : 1.75); renderer.setPixelRatio(pr); composer.setPixelRatio(pr); composer.setSize(W, H); }
    if (k !== lastKind) { scene.background.copy(NIGHT); lastKind = k; }
    composer.render();
  }
  requestAnimationFrame(tick);
}
start();
