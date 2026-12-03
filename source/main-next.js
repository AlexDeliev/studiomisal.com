import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import SP from './spiral.json';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';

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

  const wordEl = document.querySelector('.word'), wsvg = wordEl && wordEl.querySelector('svg');
  const cl01 = (v) => Math.min(1, Math.max(0, v)), sm = (v) => { v = cl01(v); return v * v * (3 - 2 * v); };
  // until (or unless) the letters exist as objects, the flat wordmark simply comes up and goes
  let letters = (a, x) => { if (wordEl) wordEl.style.opacity = (sm(a * 1.4 - .4) * (1 - sm(x / .2))).toFixed(3); };

  const NIGHT = new THREE.Color((getComputedStyle(document.documentElement).getPropertyValue('--night') || '#080714').trim());
  const WARM_NIGHT = new THREE.Color('#0D0610'), HSL = { h: 0, s: 0, l: 0 };   // the page's night, one source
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
  const U = { uPulse: { value: -1 }, uPulseA: { value: 0 }, uFlkW: { value: -1 }, uFlkA: { value: 0 }, uDepth: { value: 0 }, uF: { value: 1.03 }, uColor: { value: new THREE.Color('#EF3038') }, uGain: { value: 0 }, uT: { value: 0 }, uPx: { value: 1 },
    uIris: { value: 0 }, uEyeZ: { value: 0 }, uCurve: { value: ctex }, uSpark: { value: 1 } };
  const tubeMat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `uniform float uDepth; varying float vU;
      void main(){ vec3 p=position; vU=uv.x; float r=length(p.xy);
        p.z-=uDepth*pow(max(0.,1.02-r),1.35);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uGain,uF,uT,uPulse,uPulseA,uFlkW,uFlkA; varying float vU;
      void main(){ float w=abs(vU-${UE})/(1.-${UE}); if(w>uF||uGain<.004) discard;
        float d=uF-w, run=1.-smoothstep(1.,1.03,uF);
        float head=exp(-d*110.)*run, fresh=exp(-d*6.)*run;
        float flow=sin(w*150.-uT*1.4);
        vec3 c=mix(uColor,vec3(1.,.95,.9),.18+head*.7)*uGain*(1.+head*1.1+fresh*.22+flow*.035);
        c*=mix(.42,1.,smoothstep(.15,2.1,1./gl_FragCoord.w));   // right in front of the lens the tube softens instead of burning the frame white
        c*=1.+uPulseA*exp(-pow((w-uPulse)/.045,2.));                        // current running out along the line, now and then
        c*=1.-uFlkA*(1.-smoothstep(.0,.07,abs(w-uFlkW)));                     // a tired stretch of tube that stutters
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
        if(!(vA>=.004) || !(vA<1e4) || !(hot>=0.)){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; vA=0.; } }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; varying float vHot;
      void main(){ float d=length(gl_PointCoord-.5); float g=(1.-smoothstep(.0,.5,d)); g*=g;
        float a=g*vA, h=clamp(vHot,0.,1.); if(!(a>0.)) discard;   // NaN-safe (some phone GPUs): a bad spark is dropped, never drawn as a black dot
        gl_FragColor=vec4(mix(uColor,vec3(1.,.9,.8),.22+h*.45)*(.85+h*.45),min(a,1.)); }`
  });
  const swarm = new THREE.Points(swGeo, swMat); swarm.frustumCulled = false; spiral.add(swarm); if (/[?&]nospark/.test(location.search)) swMat.visible = false;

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
  // the haze's soft disc is computed here, not drawn by the browser: Safari dithers canvas gradients with coloured noise, and magnified
  // across the screen that noise showed up as dark violet and green blots on iPhones. Same profile as before (stops .9 / .5 / .16 / .035 / 0).
  const zc = (() => { const N = 256, d = new Uint8Array(N * N * 4), st = [[0, .9], [.18, .5], [.42, .16], [.66, .035], [.86, 0]];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const r = Math.hypot(x + .5 - N / 2, y + .5 - N / 2) / (N / 2); let a = 0;
      for (let k = 0; k < st.length - 1; k++) if (r >= st[k][0] && r < st[k + 1][0]) { a = st[k][1] + (st[k + 1][1] - st[k][1]) * (r - st[k][0]) / (st[k + 1][0] - st[k][0]); break; }
      const o = (y * N + x) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(a * 255); }
    const t = new THREE.DataTexture(d, N, N); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; })();
  const hazeMat = new THREE.SpriteMaterial({ map: zc, color: '#EF3038', transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
  const haze = new THREE.Sprite(hazeMat); haze.renderOrder = -1; haze.scale.set(7.4, 7.4, 1); spiral.add(haze);
  let flash = 0;
  const WELL = (r, depth) => -depth * Math.pow(Math.max(0, 1.02 - r), 1.35);
  // F: how much of the sign is lit, measured from the eye (1.03 whole, 0 nothing, below 0 the ring after the head has gone in)
  function light(F, depth, col, gain) {
    U.uF.value = F; U.uEyeZ.value = WELL(0, depth);
    flash = Math.exp(-Math.pow((F + .012) / .04, 2));
    hazeMat.color.copy(col); hazeMat.opacity = .12 * clamp(F / 1.03) * Math.min(1.4, U.uGain.value / .5) + flash * .1; haze.position.set(0, 0, WELL(0, depth) * .5 - .3);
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
    const f = (x, V, R) => x < V ? -.3 * (1 - x / V) : x < V + R ? 1.03 * Math.pow((x - V) / R, 1.35) : 1.03;
    return Math.min(f(a, V * .4, R * .85), f(z, V, R));   // on the way in the new sign starts writing almost at once: no long dark between two signs
  }

  // ---- the wordmark as real objects. Each letter is a thin solid, adrift in the dark with its light off:
  //      a silhouette that only the passing comet picks out. They come in slowly, dock, and the sign's current lights their faces.
  //      On the way out the current is cut and they are let go — constant drift, constant tumble, some past the lens, some into the deep.
  if (wsvg) try {
    const vb = wsvg.viewBox.baseVal, ex = vb.x + vb.width / 2, ey = vb.y + vb.height / 2, K = 12.786 * .2 / 380;
    const data = new SVGLoader().parse(new XMLSerializer().serializeToString(wsvg).replace(/currentColor/g, '#ffffff'));
    const LT = [], PEACH = new THREE.Color('#FFDCAA');
    const SMALL = Math.min(innerWidth, innerHeight) < 700;   // on a phone-sized screen STUDIO is cut a touch heavier, so the small word holds (optical compensation)
    // the plate behind each letter keeps its shape and density; its colour is the spiral's own, darkened, so the shadow sits inside the red haze instead of cutting a grey hole in it
    const PLATE_F = .028;
    const lv = `varying vec3 vN; varying vec3 vW; varying float vCap; varying vec2 vUv;
      void main(){ vUv=uv; vCap=abs(normal.z); vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
    const lcommon = `uniform vec3 uPeach,uColor,uL1,uCam; uniform float uLit,uOp,uK1,uK2,uFace,uMode; varying vec3 vN; varying vec3 vW; varying float vCap;
      vec3 shade(vec3 n,float cap){ vec3 v=normalize(uCam-vW); if(!(dot(n,n)>.5)) n=v; if(dot(n,v)<0.) n=-n;
        vec3 l1=uL1-vW; float d1=max(length(l1),1e-3); l1/=d1; float a1=uK1/(1.+d1*d1*1.6);
        vec3 l2=normalize(vec3(0.,0.,.25)-vW+vec3(0.,0.,.6));
        float df=max(dot(n,l1),0.)*a1*2.2+max(dot(n,l2),0.)*uK2*.22;
        float sp=pow(max(dot(reflect(-l1,n),v),0.),28.)*a1*2.4;
        float rim=pow(clamp(1.-dot(n,v),0.,1.),2.5)*(uK2*.35+a1*.8);
        float fr=pow(clamp(1.-dot(n,v),0.,1.),2.2);
        vec3 alb=mix(vec3(.045,.02,.085),vec3(.105,.048,.215),cap)*(.55+.45*max(dot(n,v),0.));              // blue velvet body: the face is a surface, lit or not
        vec3 c=alb*(1.-uLit*.8)+uColor*(df*mix(.6,1.,cap)+rim*(1.-cap*.6))+vec3(1.,.9,.85)*sp*(1.+(1.-uFace)*1.5)+vec3(.2,.09,.55)*fr*.2*(1.-uLit*.7);
        float nv=max(dot(n,v),0.);
        if(uMode>2.5){ vec3 neon=mix(uPeach*.7,vec3(1.,.96,.9),pow(nv,2.2));                       // a bent tube of gas
          vec3 off=vec3(.035,.02,.055)+vec3(.4,.34,.5)*pow(1.-nv,3.)*.6+uColor*(df*.5+rim)+vec3(1.,.9,.85)*sp;
          return mix(off,neon*1.1,uLit); }
        if(uMode>1.5){ vec3 g=vec3(.07,.045,.11)+vec3(.55,.48,.7)*pow(1.-nv,2.2)*.42+uColor*(df+rim)*.9+vec3(1.,.9,.85)*sp;   // frosted glass, lit from inside
          return g*(1.-uLit*.5)+uPeach*uLit*(.3+.55*pow(1.-nv,1.3)); }
        if(uMode>.5){ float band=smoothstep(.55,1.,sin(reflect(-v,n).y*5.+vW.x*3.+vW.y*2.));                              // dark metal, lit from behind
          return vec3(.02,.014,.03)+uColor*(df*.7+rim*1.3+band*.22*(.3+uK2))+vec3(.2,.09,.55)*fr*.25+vec3(1.,.9,.85)*sp*2.5+uPeach*uLit*(1.-cap)*.9; }
        return c+uPeach*uLit*(mix(.12,.52,cap)*uFace+(1.-uFace)*(1.-cap)*.95); }`;
    data.paths.forEach((path, i) => {
      const shapes = SVGLoader.createShapes(path); if (!shapes.length) return;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      shapes.forEach((s) => s.getPoints(10).forEach((p) => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }));
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0, h = y1 - y0, big = h * K > .2, dU = h * (big ? .1 : .16);
      const geo = new THREE.ExtrudeGeometry(shapes, { depth: dU, bevelEnabled: true, bevelThickness: dU * .16, bevelSize: Math.min(.28, dU * .05), bevelOffset: -Math.min(.28, dU * .05) + (!big && SMALL ? h * .018 : 0), bevelSegments: 2, curveSegments: 14 });
      geo.translate(-cx, -cy, -dU / 2); geo.scale(K, -K, K);
      const uni = { uPeach: { value: PEACH }, uColor: U.uColor, uL1: { value: hw }, uCam: { value: camera.position }, uLit: { value: 0 }, uOp: { value: 0 }, uK1: { value: 0 }, uK2: { value: 0 }, uFace: { value: 1 }, uMode: { value: 0 } };
      const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: uni, side: THREE.DoubleSide, transparent: true, depthTest: true, depthWrite: true,
        vertexShader: lv, fragmentShader: lcommon + `void main(){ gl_FragColor=vec4(shade(normalize(vN),vCap),uOp*(uMode>1.5&&uMode<2.5?.74:1.)); }` }));
      const sw = h * .042, tgeo = new THREE.ExtrudeGeometry(shapes, { depth: sw * .3, bevelEnabled: true, bevelThickness: sw, bevelSize: sw, bevelOffset: -sw, bevelSegments: 5, curveSegments: 14 });
      tgeo.translate(-cx, -cy, -sw * .15); tgeo.scale(K, -K, K);
      const tube = new THREE.Mesh(tgeo, mesh.material); tube.renderOrder = 7; tube.visible = false; tube.onBeforeRender = (rd) => rd.clearDepth();
      mesh.onBeforeRender = (rd) => rd.clearDepth();        // each letter hides its own far side (and nothing else): without this the walls draw over the face
      // the same letter out of focus: a soft card that tumbles with it and takes over as it leaves the focal plane
      const CS = 160, span = Math.max(w, h) * 2.1, sc = CS / span, cv = document.createElement('canvas'); cv.width = cv.height = CS;
      const g = cv.getContext('2d'); g.shadowColor = '#fff'; g.shadowBlur = CS * .085; g.shadowOffsetX = 4000; g.fillStyle = '#fff';
      g.translate(CS / 2 - 4000, CS / 2); g.scale(sc, sc); g.translate(-cx, -cy); g.beginPath();
      shapes.forEach((s) => [s, ...s.holes].forEach((c) => { const pts = c.getPoints(14); pts.forEach((p, n) => (n ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); }));
      g.fill('evenodd');
      const ctexL = new THREE.CanvasTexture(cv), uni2 = Object.assign({}, uni, { uOp: { value: 0 }, uMap: { value: ctexL } });
      // the light a lit letter throws behind itself
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(span * K * 1.12, span * K * 1.12), new THREE.MeshBasicMaterial({ map: ctexL, color: PEACH, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      halo.position.z = -.006; halo.renderOrder = 6;
      // a dark plate the letter carries just behind itself: where the neon passes behind a letter, the letter blocks it
      const pc = document.createElement('canvas'); pc.width = pc.height = CS; const g2 = pc.getContext('2d');
      g2.shadowColor = '#fff'; g2.shadowBlur = CS * .028; g2.shadowOffsetX = 4000; g2.fillStyle = g2.strokeStyle = '#fff'; g2.lineJoin = 'round'; g2.lineWidth = h * .24;
      g2.translate(CS / 2 - 4000, CS / 2); g2.scale(sc, sc); g2.translate(-cx, -cy); g2.beginPath();
      shapes.forEach((s) => [s, ...s.holes].forEach((c) => { const pts = c.getPoints(14); pts.forEach((p, n) => (n ? g2.lineTo(p.x, p.y) : g2.moveTo(p.x, p.y))); g2.closePath(); }));
      g2.fill('evenodd'); g2.stroke();
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(span * K, span * K), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(pc), color: '#050208', transparent: true, opacity: 0, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      plate.position.z = -.012; plate.renderOrder = 5;
      const card = new THREE.Mesh(new THREE.PlaneGeometry(span * K, span * K), new THREE.ShaderMaterial({ uniforms: uni2, side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false,
        vertexShader: lv, fragmentShader: lcommon + `uniform sampler2D uMap; varying vec2 vUv; void main(){ float a=texture2D(uMap,vUv).a; gl_FragColor=vec4(shade(normalize(vN),1.),a*uOp); }` }));
      const grp = new THREE.Group(); grp.add(plate); grp.add(halo); grp.add(mesh); grp.add(tube); grp.add(card); grp.renderOrder = 7; mesh.renderOrder = 7; card.renderOrder = 7; scene.add(grp);
      const r = (k) => { const v = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
      const home = new THREE.Vector3((cx - ex) * K, -(cy - ey) * K, .08), side = home.x < 0 ? -1 : 1, fore = r(7) > .72;
      LT.push({ grp, uni, uni2, card, halo, plate, mesh, tube, home, hero: i === 2, dl: big ? i * .11 : .5 + (i - 4) * .05, xd: i === 2 ? 0 : .04 + r(8) * .26,
        from: new THREE.Vector3(side * (1.5 + r(1) * 2.3), (r(2) - .5) * 2.6, fore ? .5 + r(3) * .7 : -.5 - r(3) * 2.6),
        ax: new THREE.Vector3(r(4) - .5, r(5) - .5, (r(6) - .5) * .6).normalize(), ang: (2.2 + r(9) * 3.4) * (r(10) > .5 ? 1 : -1),
        vel: new THREE.Vector3((home.x * 1.4 + (r(11) - .5) * 1.6), (r(12) - .45) * 1.9, (r(13) > .45 ? 1 : -1) * (.7 + r(14) * 1.9)).multiplyScalar(big ? .8 : 1),
        ax2: new THREE.Vector3(r(15) - .5, r(16) - .5, r(17) - .5).normalize(), spin: (.7 + r(18) * 1.5) * (r(19) > .5 ? 1 : -1), ph: r(20) * 6.283 });
    });
    if (LT.length) {
      wordEl.style.visibility = 'hidden';
      const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), pos = new THREE.Vector3(), tmp = new THREE.Vector3(), out = { lit: 0, cut: 1 };
      const smoother = (u) => u * u * u * (u * (6 * u - 15) + 10), C = .16;
      letters = (a, x, t, k1, k2) => {
        const fz = Math.max(2.4, camera.position.z);                                   // the lens holds focus on the sign's plane
        camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        const halo = state.mat === 'halo', cut = x <= 0 ? 1 : x < .02 ? .3 : 1 - sm((x - .02) / .22); let sum = 0;
        for (const l of LT) {
          const u = cl01(a * 1.65 - l.dl * .5), k = 1 - smoother(u), s = (a - (1 + l.dl * .5) / 1.65 - .07) / .045;
          const xi = cl01((x - l.xd) / (1 - l.xd)), d = xi < C ? xi * xi / (2 * C) : xi - C / 2, still1 = (1 - k) * (xi > 0 ? 0 : 1);
          pos.copy(l.home).addScaledVector(l.from, k).addScaledVector(l.vel, d);
          pos.x += Math.sin(t * .31 + l.ph) * (.12 * k + .0035 * still1); pos.y += Math.cos(t * .27 + l.ph * 1.7) * (.1 * k + .0045 * still1);
          l.grp.position.copy(pos);
          q1.setFromAxisAngle(l.ax, l.ang * Math.pow(k, 1.25) + t * .22 * k * Math.sign(l.ang));
          q2.setFromAxisAngle(l.ax2, l.spin * d + Math.sin(t * .5 + l.ph) * .02 * still1);
          l.grp.quaternion.copy(q1).multiply(q2);
          // the current catches after docking, with the stutter of a tube; it is cut the moment they are let go
          let lit = s <= 0 ? 0 : s < .1 ? .75 : s < .17 ? .12 : s < .3 ? .95 : s < .36 ? .4 : 1;
          lit *= cut;                                                                  // one cut for all of them
          if (l.hero && xi > .3) {                                                     // the Ъ is the one that crosses the lens: a soft dark wipe before the eye opens
            const w = cl01((xi - .4) / .6); tmp.set(1.12 - 2.3 * w, -.2 + .3 * w, -1.3); camera.localToWorld(tmp); pos.lerp(tmp, sm((xi - .28) / .3)); l.grp.position.copy(pos); }
          const dv = -tmp.copy(pos).applyMatrix4(camera.matrixWorldInverse).z; let df = dv < .08 ? 1 : cl01((Math.abs(dv - fz) / fz - .1) / .5);
          const hw2 = l.hero ? sm((xi - .3) / .25) : 0; if (hw2 > 0) df = df + (.22 - df) * hw2;
          const op = (dv < .08 ? 0 : 1) * cl01(a * 6) * (1 - sm((xi - (l.hero ? .9 : .72)) / (l.hero ? .1 : .28))) * cl01((dv - .08) / .35);
          const md = state.mat === 'tube' ? 3 : state.mat === 'glass' ? 2 : halo ? 1 : 0; l.uni.uMode.value = md; l.mesh.visible = md !== 3; l.tube.visible = md === 3;
          sum += lit; l.uni.uFace.value = halo ? 0 : 1;
          l.plate.material.opacity = op * (1 - k) * (1 - sm(xi / .22)) * (1 - df) * .96; l.plate.material.color.copy(U.uColor.value).multiplyScalar(PLATE_F); l.halo.material.opacity = op * lit * (halo ? .8 : state.mat === 'tube' ? .22 : state.mat === 'glass' ? .2 : .08) * (1 - df * .6);
          l.uni.uLit.value = lit; l.uni.uK1.value = k1; l.uni.uK2.value = Math.max(k2, hw2 * .42);
          l.uni.uOp.value = op * (1 - sm((df - .3) / .55)); l.uni2.uOp.value = op * sm(df / .75) * .45; l.card.scale.setScalar(1 + df * .45);
          l.grp.visible = op > .003 && state.kind === 'intro';
        }
        out.lit = sum / LT.length; out.cut = x > 0 && x < .02 ? .6 : 1; return out;
      };
      scene.userData.hideWord = () => { for (const l of LT) l.grp.visible = false; };
    }
  } catch (e) { console.warn('wordmark', e); }

  // ---- dust in the well, so falling has speed
  const DN = 900, dpos = new Float32Array(DN * 3);
  for (let i = 0; i < DN; i++) { const a = Math.random() * 6.283, r = 0.15 + Math.random() * 2.2; dpos[i * 3] = Math.cos(a) * r; dpos[i * 3 + 1] = Math.sin(a) * r; dpos[i * 3 + 2] = 2 - Math.random() * 14; }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
  const dc = document.createElement('canvas'); dc.width = dc.height = 64;
  { const g = dc.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(.3, 'rgba(255,255,255,.55)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(0, 0, 64, 64); }
  // the dust is drawn by its own small shader (same look as three's points: size 0.034 with perspective, the same soft falloff),
  // because on iPhones the stock textured points came out as dark blots; every value here is checked so a bad one is dropped, never drawn dark
  const dustU = { uPx: U.uPx, uOp: { value: 0 }, uCol: { value: new THREE.Color('#FFDCAA') } };
  const dustMat = new THREE.ShaderMaterial({ uniforms: dustU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uPx; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
      float z=-mv.z; gl_PointSize=clamp(.034*(uPx/.021)/max(z,.05),0.,256.);
      if(!(z>.05)){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; } }`,
    fragmentShader: `uniform float uOp; uniform vec3 uCol; void main(){ float r=length(gl_PointCoord-.5)*2.;
      float a=r<.3?mix(1.,.55,r/.3):mix(.55,0.,clamp((r-.3)/.7,0.,1.)); a*=uOp; if(!(a>0.)) discard; gl_FragColor=vec4(uCol,min(a,1.)); }` });
  const dust = new THREE.Points(dustGeo, dustMat); scene.add(dust); if (/[?&]nodust/.test(location.search)) dustMat.visible = false;
  dust.onBeforeRender = () => { dustU.uOp.value = dustMat.opacity; };

  // ---- the smoke: panic, standing. A volume marched per pixel, lit from behind.
  const smokeMat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { uN: { value: 44 }, uT: { value: 0 }, uAspect: { value: 1 }, uBlink: { value: 1 }, uSmile: { value: 0 }, uM: { value: new THREE.Vector2() }, uCol: { value: new THREE.Color('#1ABBBC') }, uIn: { value: 1 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `precision highp float;
uniform float uT,uAspect,uBlink,uSmile,uN,uIn; uniform vec2 uM; uniform vec3 uCol; varying vec2 vUv;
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
 float body=(1.-smoothstep(-.16,.12,d));
 float n2=fbm(w*vec3(3.5,1.1,3.5)+vec3(4.,-uT*.9,2.));
 float col=(1.-smoothstep(0.,.55,length(p.xz)/(.5-.12*h)))*(1.-smoothstep(.9,1.75,p.y))*smoothstep(-.2,.8,p.y);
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
  float st=(tb-ta)/uN, t=ta+st*hash(vec3(gl_FragCoord.xy,fract(uT)*91.));
  vec3 L=normalize(vec3(-.35,.55,-.75));
  float fl=.78+.22*noise(vec3(uT*2.3,1.7,4.1))+.1*sin(uT*17.)*noise(vec3(uT*.9,8.,2.));
  for(int i=0;i<44;i++){ if(float(i)>=uN)break;
   vec3 p=ro+rd*t; float d=dens(p); vec4 fa=face(p);
   if(d>.01){
    gCarve=0.; float lit=exp(-dens(p+L*.22)*3.2); gCarve=1.;
    vec3 c=vec3(.004,.009,.011)+uCol*lit*lit*.2+vec3(.8,1.,1.)*pow(lit,8.)*.06;
    c+=vec3(1.,.2,.015)*max((fa.z-fa.x)*uBlink,(fa.w-fa.y)*uSmile)*smoothstep(-.06,.08,p.z)*(1.-smoothstep(.2,.42,p.z))*.55*fl;
    float al=1.-exp(-d*st*13.);
    acc+=T*al*c; T*=1.-al;
   }
   float em=max(fa.x*uBlink,fa.y*uSmile)*(1.-smoothstep(.02,.24,p.z))*smoothstep(-.2,-.05,p.z);
   acc+=T*em*mix(vec3(1.,.42,.07),vec3(1.,.1,.008),smoothstep(-.06,.2,p.z))*fl*st*11.;
   if(T<.02)break; t+=st;
  }
 }
 gl_FragColor=vec4((bg*T+acc)*uIn,1.);
}`
  });
  const smoke = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), smokeMat);
  smoke.frustumCulled = false; smoke.visible = false; scene.add(smoke);

  // ---- post
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: Math.min(innerWidth, innerHeight) < 700 ? 0 : 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .7, .35, .12);
  // a pixel that comes out of the scene negative or not-a-number (some mobile GPUs) would be smeared by the bloom into dark blots: clean it first
  const clean = new ShaderPass({ uniforms: { tDiffuse: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c=texture2D(tDiffuse,vUv); if(any(notEqual(c,c))) c=vec4(0.); gl_FragColor=clamp(c,0.,64.); }' });
  composer.insertPass(clean, 1);
  composer.addPass(bloom); composer.addPass(new OutputPass());
  const DBG = location.search; if (/[?&]nobloom/.test(DBG)) bloom.enabled = false;

  let W = 1, H = 1, D = 5;
  function size() {
    W = host.clientWidth || innerWidth; H = host.clientHeight || innerHeight;
    const pr = Math.min(devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(pr); renderer.setSize(W, H); composer.setPixelRatio(pr); composer.setSize(W, H);
    camera.aspect = W / H; camera.updateProjectionMatrix(); state.resized = true;
    const frac = .6 * Math.min(W, H) / H;                  // logo radius as a share of half the height
    D = 1 / (Math.tan(THREE.MathUtils.degToRad(20)) * frac);
    document.documentElement.style.setProperty('--u', (.2 * .3 * Math.min(W, H)).toFixed(2) + 'px');
  }
  addEventListener('resize', size); size();

  const mouse = { x: 0, y: 0 }, m = { x: 0, y: 0 };
  let lastIn = 0, tilt = false;
  addEventListener('pointermove', (e) => { if (e.pointerType === 'touch' && tilt) return; mouse.x = e.clientX / innerWidth * 2 - 1; mouse.y = e.clientY / innerHeight * 2 - 1; lastIn = performance.now(); });
  // on a phone the sign answers to the hand: tilt is the mouse
  let base = null;
  const onTilt = (e) => {
    if (e.gamma == null || e.beta == null) return;
    const ang = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    let x = e.gamma, y = e.beta;
    if (ang === 90) { x = e.beta; y = -e.gamma; } else if (ang === -90 || ang === 270) { x = -e.beta; y = e.gamma; }
    if (!base) base = { x, y };
    base.x += (x - base.x) * .004; base.y += (y - base.y) * .004;          // slowly re-centre on however the phone is held
    const nx = Math.max(-1, Math.min(1, (x - base.x) / 16)), ny = Math.max(-1, Math.min(1, (y - base.y) / 16));
    if (Math.abs(nx - mouse.x) + Math.abs(ny - mouse.y) > .02) lastIn = performance.now();
    mouse.x = nx; mouse.y = ny; tilt = true;
  };
  if (!still && window.DeviceOrientationEvent) {
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {        // iOS asks once, on the first touch
      const ask = () => { DeviceOrientationEvent.requestPermission().then((s) => { if (s === 'granted') addEventListener('deviceorientation', onTilt); }).catch(() => {}); removeEventListener('touchend', ask); };
      addEventListener('touchend', ask);
    } else addEventListener('deviceorientation', onTilt);
  }
  let nextPulse = 3.2, nextFlk = 9, flkW = .5;
  const ease = (t) => t * t * (3 - 2 * t), clamp = (t) => Math.min(1, Math.max(0, t));
  const col = new THREE.Color(); let t0 = performance.now(), warm = 0, lastNow = 0, said = false, tStart = 0, held = 0;
  let lastKind = '', vsm = 0;
  const coarse = Math.min(innerWidth, innerHeight) < 700 || (matchMedia && matchMedia('(pointer:coarse)').matches);
  const qForce = /[?&]q=([012])/.exec(location.search);
  let tier = qForce ? +qForce[1] : coarse ? 1 : 2, qAvg = 16, qN = 0;
  if (navigator.deviceMemory && navigator.deviceMemory <= 2) tier = Math.min(tier, 0);   // (iPhones report few cores on purpose, so cores alone no longer send a phone to the lowest tier; a slow device still steps down by its real frame time)
  let dbg = null;
  if (/[?&]fps/.test(location.search)) { dbg = document.createElement('div'); dbg.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;font:11px/1.4 monospace;color:#9f9;background:rgba(0,0,0,.7);padding:4px 7px;pointer-events:none'; document.body.appendChild(dbg); }

  function tick(now) { requestAnimationFrame(tick); if (!state.manual) frame(now); }
  window.MSdraw = () => frame(performance.now());
  function frame(now) {
    const k = state.kind;
    if (k === 'off' || document.hidden) { lastKind = k; return; }
    // the opening runs on a clock that cannot lose its first beat: it starts only after the first frames are really on screen
    // (shaders compiled, letters built), and a hitch in the first seconds stops the clock instead of skipping the animation
    if (state.t == null) { if (warm < 3) { warm++; t0 = now; tStart = now; } else if (now - tStart < 1600 && held < 1200 && now - lastNow > 100) { const h = Math.min(now - lastNow - 33, 1200 - held); t0 += h; held += h; } lastNow = now; }   // only start-up hitches are absorbed; a device that is simply slow keeps real time
    const t = state.t != null ? state.t : (now - t0) / 1000, p = still ? Math.min(state.p, .0) : state.p;
    if ((state.v || 0) > .01) lastIn = now;
    // nobody is touching it: the camera breathes a little on its own, the current runs, a tube stutters
    const idle = still ? 0 : clamp(((now - lastIn) / 1000 - 1.8) / 2.5) * (tilt ? .45 : 1);
    m.x += (mouse.x + (Math.sin(t * .13) * .42 + Math.sin(t * .31 + 2) * .12) * idle - m.x) * .05;
    m.y += (mouse.y + (Math.sin(t * .17 + 1) * .3 + Math.sin(t * .27) * .08) * idle - m.y) * .05;
    if (!still) {
      if (t > nextPulse + 2.4) nextPulse = t + 5.5 + Math.random() * 3;
      const pa = (t - nextPulse) / 2.2; U.uPulse.value = Math.pow(clamp(pa), .8) * 1.08; U.uPulseA.value = pa > 0 && pa < 1.1 ? .5 * Math.sin(Math.min(1, pa) * Math.PI) + .12 : 0;
      if (t > nextFlk + .5) { nextFlk = t + 8 + Math.random() * 7; flkW = .25 + Math.random() * .7; }
      const fx = t - nextFlk; U.uFlkW.value = flkW; U.uFlkA.value = fx < 0 ? 0 : fx < .06 ? .7 : fx < .11 ? .1 : fx < .2 ? .85 : fx < .27 ? .3 : fx < .5 ? .6 * (1 - (fx - .27) / .23) : 0;
    }
    col.set(state.color);
    { const tvv = clamp(state.v || 0); vsm += (tvv - vsm) * (tvv > vsm ? .3 : .05); } const vel = vsm;
    const isSmoke = k === 'smoke';
    spiral.visible = dust.visible = !isSmoke; smoke.visible = isSmoke;
    if (k !== 'intro' && scene.userData.hideWord) scene.userData.hideWord();
    camera.rotation.set(0, 0, 0);

    const len = state.len || 110;
    U.uT.value = t; U.uPx.value = H * renderer.getPixelRatio() * .0105;
    if (k === 'intro') {
      // a spark, the line writes itself out of the eye, the gas catches; then the flat sign opens into a well and you go down it
      const tt = still ? 9 : t;
      if (!said && tt > 3) { said = true; document.body.classList.add('said'); }
      const draw = tt < .4 ? -.3 * (1 - tt / .4) : 1.03 * Math.pow(clamp((tt - .4) / 1.9), 1.35);
      const F = state.F != null ? state.F : still ? 1.03 : Math.min(draw, runF(999, (1 - p) * len, len));
      const on = tt < 2.3 ? .5 : tt < 2.38 ? .16 : tt < 2.5 ? .95 : tt < 2.56 ? .3 : tt < 2.7 ? 1.05 : 1;
      const gone = 1 - clamp(F / 1.03);
      bloom.radius = .35;
      U.uGain.value = on * (.6 + Math.sin(t * 2.1) * .035) * (1 - clamp((p - .4) / .4) * .34) * (1 + vel * .8);   // the sign keeps burning all the way down the well
      U.uColor.value.copy(col); U.uSpark.value = (state.spark != null ? state.spark : 1) * (1 - .5 * clamp(p * 2.5));
      const depth = ease(clamp(p / .55)) * 7;
      U.uDepth.value = depth;
      const f = p * p * (1.4 - .4 * p);
      const zm = state.zoom || 1;
      const cz = D * zm - f * (D * zm + depth * .9), live = (1 - clamp(p * 2.2));
      const ox = ((state.cx || 0) * Math.max(.5, cz) + m.x * .2) * live, oy = ((state.cy || 0) * Math.max(.5, cz) - m.y * .14) * live;
      camera.position.set(ox, oy, cz);
      U.uIris.value = (state.iris || 0) * 2 * Math.tan(THREE.MathUtils.degToRad(20)) * (camera.position.z - WELL(0, depth));
      spiral.rotation.z = ease(p) * 2.6 + (state.rot || 0); camera.rotation.z = p * .5;
      if (cz > .5) { camera.rotation.y = Math.atan2(ox, cz); camera.rotation.x = -Math.atan2(oy, cz); }
      light(F, depth, col, 1);
      const wl = letters(state.wa != null ? state.wa : still ? 1 : clamp((tt - .9) / 3.2), state.wx != null ? state.wx : clamp(p / .5), t, headMat.opacity, U.uGain.value * clamp(F));
      if (wl) { U.uGain.value *= wl.cut * (1 - .2 * wl.lit); hazeMat.opacity = hazeMat.opacity * wl.cut + wl.lit * .05; }
      dustMat.opacity = clamp(p * 3) * .28 + (tt < 2.3 ? clamp(tt) * .16 : .16 * (1 - p)); bloom.strength = .38 + p * .22 + vel * .4 + (tt < 2.3 ? .12 : 0) + gone * p * .25 + flash * .45;
    } else if (k === 'card' || k === 'soft') {
      const a = p * len, z = state.last ? 999 : (1 - p) * len, sc = Math.min(1, len / 110);
      const F = still ? 1.03 : runF(a, z, len), gone = 1 - clamp(F / 1.03);
      const dive = ease(clamp(1 - z / (40 * sc))) * (k === 'card' ? 1 : .45);
      const arrive = still ? 1 : ease(clamp((a - 10 * sc) / (48 * sc)));
      U.uColor.value.copy(col); U.uSpark.value = k === 'card' ? .55 : .45;
      const lum = col.r * .2126 + col.g * .7152 + col.b * .0722, even = Math.min(1, Math.max(.45, .5 / (lum + .3)));   // pale signs are turned down so the words stay readable
      // the sign is an event, not wallpaper: it is written, then it goes dark behind the words, and it returns only to leave
      U.uGain.value = ((k === 'card' ? .23 : .095) * (1 + (1 - arrive) * 1.5) + dive * .22 + vel * (k === 'card' ? .8 : .42)) * even;   // as on the main site: the sign stays lit behind the words and flares with the scroll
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
      u.uIn.value = still ? 1 : ease(clamp(p / .1)) * ease(clamp((1 - p) / .1));   // the monster comes out of the dark and goes back into it: no hard cut on either side
      bloom.strength = .28;
    }
    if (state.resized) { state.resized = false; lastKind = ''; }
    // ---- quality follows the device: measure how long frames really take and step down until it runs smoothly (never back up, so it cannot flutter)
    const dtm = now - (frame.last || now); frame.last = now;
    if (k === lastKind && dtm > 0 && dtm < 250 && !state.manual) {
      qAvg += (dtm - qAvg) * .06; qN++;
      if (qN > 50 && qAvg > 24 && tier > 0) { tier--; qN = 0; qAvg = 16; lastKind = ''; }
    } else if (k !== lastKind) { qN = 0; qAvg = 16; }
    if (k !== lastKind) {
      const base = isSmoke ? [.7, .85, 1][tier] : [1, 1.35, 1.75][tier];
      // a phone screen is small, so it can afford its own sharpness: a pixel budget per tier instead of a flat ratio (about 2x on a phone at tier 1)
      const pr = Math.min(devicePixelRatio || 1, coarse && !isSmoke ? Math.max(base, Math.sqrt([.75e6, 1.3e6, 2e6][tier] / (W * H))) : base); renderer.setPixelRatio(pr); composer.setPixelRatio(pr); composer.setSize(W, H);
      swGeo.setDrawRange(0, Math.floor(SN * [.3, .6, 1][tier])); bloom.enabled = (tier > 0 || !isSmoke) && !/[?&]nobloom/.test(location.search); smokeMat.uniforms.uN.value = [22, 32, 44][tier];
      document.documentElement.dataset.q = tier;
      if (dbg) dbg.dataset.t = tier;
    }
    if (dbg && qN % 20 === 0) dbg.textContent = 'quality ' + ['low', 'medium', 'high'][tier] + ' · dpr ' + (devicePixelRatio || 1) + ' · pr ' + renderer.getPixelRatio().toFixed(2) + ' · ' + Math.round(1000 / Math.max(1, qAvg)) + ' fps · ' + renderer.domElement.width + '×' + renderer.domElement.height;
    // the night warms a few steps under the red spirals (intro, Addiction, the end), so the red glow stays red and does not turn pink on the ink
    col.getHSL(HSL); scene.background.copy(NIGHT).lerp(WARM_NIGHT, clamp(1 - Math.min(HSL.h, 1 - HSL.h) / .06) * clamp(HSL.s * 1.2)); lastKind = k;
    { const D = window.MSDBG; if (D) {   // live layer switches for finding a device-only artifact (?dbg)
      tubeMat.visible = !D.tube; hazeMat.visible = !D.haze; headMat.visible = !D.head; dustMat.visible = !D.dust; swMat.visible = !D.spark;
      if (D.bloom) bloom.enabled = false; clean.enabled = !D.clean; renderer.domElement.style.visibility = D.gl ? 'hidden' : '';
      if (D.clear) { scene.background.setRGB(0, 0, 0); } } }
    composer.render();
  }
  requestAnimationFrame(tick);
}
start();
