// 공용 셰이더와 재질: 포식체 몸체, 핵, 하늘(눈 달린 달), 건물, 지면, 입자.
const THREE = window.THREE;

// 모든 재질이 같은 시간·안개·스캔 값을 보도록 유니폼 객체를 공유합니다.
export const SHARED = {
  uTime: { value: 0 },
  uTrace: { value: 0 },
  uFogColor: { value: new THREE.Color(0x0d0b1c) },
  uFogDensity: { value: 0.0042 },
  uScanPos: { value: new THREE.Vector3() },
  uScanR: { value: -1 },
  uScanA: { value: 0 },
  uPlayer: { value: new THREE.Vector3() },
  uPlayerView: { value: new THREE.Vector3(0, 0, -100) },
  uCut: { value: 0 },
};

// Simplex noise 3D — Ian McEwan, Ashima Arts (MIT)
export const NOISE = /* glsl */`
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.0-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;vec4 s1=floor(b1)*2.0+1.0;vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const HASH = /* glsl */`
float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float hash31(vec3 p){p=fract(p*0.3183099+0.1);p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
`;

const FACET_VERT = /* glsl */`
uniform float uTime; uniform float uWobble;
varying vec3 vView; varying vec3 vObj;
void main(){
  vec3 p = position;
  p += normal * sin(uTime*2.4 + position.y*3.1 + position.x*2.3) * uWobble;
  vObj = p;
  vec4 mv = modelViewMatrix * vec4(p,1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

// 흑요석 같은 각진 몸체 + 가장자리 발광 + 살아 움직이는 혈맥
const FACET_FRAG = /* glsl */`
uniform float uTime; uniform vec3 uBase; uniform vec3 uRim; uniform vec3 uTint;
uniform float uTintAmt; uniform float uFlash; uniform float uDissolve;
uniform float uVein; uniform float uVeinScale; uniform float uRimGain; uniform float uRimPow;
varying vec3 vView; varying vec3 vObj;
${NOISE}
void main(){
  float dn = snoise(vObj*1.9)*0.5+0.5;
  if (dn < uDissolve) discard;
  vec3 N = normalize(cross(dFdx(vView), dFdy(vView)));
  vec3 V = normalize(-vView);
  vec3 L = normalize(mat3(viewMatrix) * vec3(0.35,0.86,0.36));
  vec3 L2 = normalize(mat3(viewMatrix) * vec3(-0.6,-0.2,-0.5));
  float d = max(dot(N,L),0.0);
  float d2 = max(dot(N,L2),0.0);
  vec3 rimC = mix(uRim, uTint, uTintAmt);
  vec3 col = uBase * (0.42 + 1.25*d) + rimC * d2 * 0.16;
  float spec = pow(max(dot(reflect(-L,N),V),0.0), 28.0);
  col += vec3(0.75,0.82,1.0) * spec * 0.32;
  float nz = snoise(vObj*uVeinScale + vec3(0.0,uTime*0.12,0.0));
  float vein = smoothstep(0.045,0.0,abs(nz)) * (0.55+0.45*sin(uTime*2.2 + vObj.y*5.0));
  col += rimC * vein * uVein;
  float fres = pow(1.0 - max(dot(N,V),0.0), uRimPow);
  col += rimC * fres * uRimGain;
  float edge = smoothstep(uDissolve+0.09, uDissolve, dn) * step(0.0005,uDissolve);
  col += rimC * edge * 2.4 + vec3(1.0)*edge*0.5;
  col = mix(col, vec3(1.0), uFlash);
  gl_FragColor = vec4(col,1.0);
}`;

const CORE_FRAG = /* glsl */`
uniform float uTime; uniform vec3 uCore; uniform vec3 uRim; uniform vec3 uTint;
uniform float uTintAmt; uniform float uFlash; uniform float uDissolve; uniform float uExposed; uniform float uPhase;
varying vec3 vView; varying vec3 vObj;
${NOISE}
void main(){
  float dn = snoise(vObj*1.9)*0.5+0.5;
  if (dn < uDissolve) discard;
  vec3 N = normalize(cross(dFdx(vView), dFdy(vView)));
  vec3 V = normalize(-vView);
  float fres = pow(1.0 - abs(dot(N,V)), 1.6);
  float pulse = 0.78 + 0.22*sin(uTime*(4.0+6.0*uExposed) + uPhase);
  vec3 rimC = mix(uRim, uTint, uTintAmt);
  vec3 hot = mix(rimC, uCore, 0.55);
  vec3 col = mix(rimC*0.5, hot, 0.3+0.7*uExposed) * mix(0.5,1.12,uExposed) * pulse;
  col += rimC * fres * 0.9;
  col += uCore * pow(max(dot(N,V),0.0), 3.0) * (0.15+0.35*uExposed);
  col = mix(col, vec3(1.0), uFlash);
  gl_FragColor = vec4(col,1.0);
}`;

const GLOW_FRAG = /* glsl */`
uniform float uTime; uniform vec3 uRim; uniform vec3 uTint; uniform float uTintAmt;
uniform float uDissolve; uniform float uOpacity; uniform float uFlash;
varying vec3 vView; varying vec3 vObj;
void main(){
  vec3 N = normalize(cross(dFdx(vView), dFdy(vView)));
  vec3 V = normalize(-vView);
  float fres = pow(1.0 - abs(dot(N,V)), 1.4);
  vec3 rimC = mix(uRim, uTint, uTintAmt);
  float band = 0.7 + 0.3*sin(vObj.y*9.0 - uTime*3.0);
  float a = (0.22 + 0.78*fres) * band * uOpacity * (1.0-uDissolve);
  gl_FragColor = vec4(mix(rimC, vec3(1.0), uFlash*0.6) * a, a);
}`;

const EMBER = new THREE.Color(0xff4d2e);

// 한 개체가 쓰는 재질 묶음. tint/flash/dissolve를 한 번에 제어합니다.
export function creatureMaterials(spec) {
  const shared = {
    uTime: SHARED.uTime,
    uTint: { value: EMBER.clone() },
    uTintAmt: { value: 0 },
    uFlash: { value: 0 },
    uDissolve: { value: 0 },
  };
  const rim = new THREE.Color(spec.rim), base = new THREE.Color(spec.base), core = new THREE.Color(spec.core);
  const body = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uBase: { value: base }, uRim: { value: rim }, uWobble: { value: 0 },
      uVein: { value: spec.vein ?? 0.75 }, uVeinScale: { value: spec.veinScale ?? 1.7 },
      uRimGain: { value: spec.rimGain ?? 1.35 }, uRimPow: { value: spec.rimPow ?? 2.3 },
    },
    vertexShader: FACET_VERT, fragmentShader: FACET_FRAG,
    extensions: { derivatives: true },
  });
  const coreM = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uCore: { value: core }, uRim: { value: rim }, uWobble: { value: 0 },
      uExposed: { value: 0 }, uPhase: { value: Math.random() * 6 },
    },
    vertexShader: FACET_VERT, fragmentShader: CORE_FRAG,
    extensions: { derivatives: true },
  });
  const glow = new THREE.ShaderMaterial({
    uniforms: { ...shared, uRim: { value: rim }, uWobble: { value: 0 }, uOpacity: { value: 0.85 } },
    vertexShader: FACET_VERT, fragmentShader: GLOW_FRAG,
    extensions: { derivatives: true },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  return { body, core: coreM, glow, shared };
}

// 범용 각면 재질 (요원 아바타, 소품)
export function facetMaterial({ base = 0x1a1730, rim = 0x8cf5e0, vein = 0, rimGain = 1.1, rimPow = 2.6 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED.uTime, uTint: { value: EMBER.clone() }, uTintAmt: { value: 0 },
      uFlash: { value: 0 }, uDissolve: { value: 0 },
      uBase: { value: new THREE.Color(base) }, uRim: { value: new THREE.Color(rim) }, uWobble: { value: 0 },
      uVein: { value: vein }, uVeinScale: { value: 1.7 }, uRimGain: { value: rimGain }, uRimPow: { value: rimPow },
    },
    vertexShader: FACET_VERT, fragmentShader: FACET_FRAG,
    extensions: { derivatives: true },
  });
}

// ── 하늘: 추적도에 따라 눈을 뜨는 달 ─────────────────────
export function makeSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED.uTime, uTrace: SHARED.uTrace,
      uMoon: { value: new THREE.Vector3(0.42, 0.42, -0.8).normalize() },
      uLook: { value: new THREE.Vector2() },
      uDim: { value: 1 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform float uTrace; uniform vec3 uMoon; uniform vec2 uLook; uniform float uDim;
      varying vec3 vDir;
      ${NOISE}
      ${HASH}
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 zen = vec3(0.020,0.018,0.062);
        vec3 mid = mix(vec3(0.090,0.052,0.160), vec3(0.170,0.040,0.090), uTrace);
        vec3 hor = mix(vec3(0.330,0.140,0.280), vec3(0.560,0.130,0.080), uTrace);
        vec3 col = mix(mid, zen, smoothstep(0.06,0.78,h));
        col = mix(hor, col, smoothstep(-0.03,0.24,h));
        col = mix(col, vec3(0.020,0.017,0.040), smoothstep(0.0,-0.22,h));
        vec3 sp = d*320.0; vec3 ci = floor(sp); float sv = hash31(ci);
        float star = step(0.9955, sv) * smoothstep(0.42,0.05,length(fract(sp)-0.5)) * smoothstep(0.03,0.4,h);
        col += vec3(0.88,0.92,1.0) * star * (0.55+0.45*sin(uTime*2.0+sv*90.0)) * (1.0-uTrace*0.55);
        float az = atan(d.x, d.z);
        float band = snoise(vec3(az*1.7, h*4.5 - uTime*0.04, uTime*0.025));
        float curtain = smoothstep(0.2,0.95,band) * smoothstep(0.02,0.22,h) * smoothstep(0.8,0.28,h);
        col += mix(vec3(0.12,0.50,0.56), vec3(0.72,0.13,0.10), uTrace) * curtain * 0.24;

        vec3 m = normalize(uMoon);
        vec3 mx = normalize(cross(vec3(0.0,1.0,0.0), m)); vec3 my = cross(m, mx);
        vec2 q = vec2(dot(d,mx), dot(d,my)) / 0.135;
        float r = length(q);
        vec3 ember = vec3(1.0,0.30,0.16);
        if (dot(d,m) > 0.0) {
          col += ember * exp(-r*1.15) * (0.16+0.5*uTrace);
          float disc = smoothstep(1.0,0.965,r);
          float corona = smoothstep(0.74,1.0,r);
          float open = mix(0.085, 0.9, uTrace);
          float lid = open * sqrt(max(0.0, 1.0 - q.x*q.x*1.06));
          float inX = step(abs(q.x), 0.97);
          float eye = smoothstep(lid, lid-0.035, abs(q.y)) * inX;
          vec2 pq = q - uLook*0.2;
          float ir = length(pq);
          float iris = smoothstep(0.64,0.60,ir);
          float fib = 0.80 + 0.20*sin(atan(pq.y,pq.x)*46.0 + snoise(vec3(pq*5.5,2.0))*5.0);
          vec3 sclera = mix(vec3(0.80,0.70,0.62), vec3(0.92,0.46,0.36), uTrace);
          vec3 irisCol = mix(vec3(1.0,0.66,0.22), vec3(0.96,0.16,0.06), smoothstep(0.12,0.62,ir)) * fib;
          float pupil = smoothstep(0.105,0.07,abs(pq.x)) * smoothstep(0.5,0.42,abs(pq.y));
          vec3 eyeCol = mix(sclera*0.72, irisCol*1.12, iris);
          eyeCol = mix(eyeCol, vec3(0.012,0.0,0.01), pupil);
          eyeCol *= 0.8 + 0.2*smoothstep(1.0,0.2,r);
          vec3 body = vec3(0.028,0.013,0.032) + ember*corona*(0.5+0.9*uTrace);
          vec3 moon = mix(body, eyeCol, eye);
          moon += ember * smoothstep(0.06,0.0,abs(abs(q.y)-lid)) * inX * 0.55;
          col = mix(col, moon, disc);
        }
        gl_FragColor = vec4(col*uDim,1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.scale.setScalar(60);   // 카메라 near보다 크고 far보다 작게
  return mesh;
}

// ── 건물 (인스턴스) ─────────────────────────────────────
export function buildingMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED.uTime, uTrace: SHARED.uTrace, uFogColor: SHARED.uFogColor, uFogDensity: SHARED.uFogDensity,
      uScanPos: SHARED.uScanPos, uScanR: SHARED.uScanR, uScanA: SHARED.uScanA,
      uPlayerView: SHARED.uPlayerView, uCut: SHARED.uCut,
    },
    vertexShader: /* glsl */`
      attribute vec3 aScale; attribute float aSeed;
      varying vec3 vWorld; varying vec3 vMeters; varying vec3 vN; varying float vSeed; varying vec3 vScale; varying float vDist; varying vec3 vViewPos;
      void main(){
        vec4 wp = modelMatrix * instanceMatrix * vec4(position,1.0);
        vWorld = wp.xyz; vMeters = (position + vec3(0.5,0.0,0.5)) * aScale; vN = normal; vSeed = aSeed; vScale = aScale;
        vec4 mv = viewMatrix * wp; vDist = -mv.z; vViewPos = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform float uTrace; uniform vec3 uFogColor; uniform float uFogDensity;
      uniform vec3 uScanPos; uniform float uScanR; uniform float uScanA;
      uniform vec3 uPlayerView; uniform float uCut;
      varying vec3 vWorld; varying vec3 vMeters; varying vec3 vN; varying float vSeed; varying vec3 vScale; varying float vDist; varying vec3 vViewPos;
      ${HASH}
      void main(){
        // 요원을 가리는 건물은 점묘로 뚫어 보여 줍니다
        float cutEdge = 0.0;
        if (uCut > 0.5 && vViewPos.z > uPlayerView.z + 5.0) {
          vec2 a = vViewPos.xy / -vViewPos.z; vec2 b = uPlayerView.xy / -uPlayerView.z;
          float cut = smoothstep(0.17, 0.085, length(a-b));
          vec2 fc = floor(gl_FragCoord.xy);
          float dth = fract(dot(fc, vec2(0.5,0.25)));
          if (cut > dth + 0.14) discard;
          cutEdge = cut;
        }
        float vSeedQ = floor(vSeed + 0.5);
        bool roof = vN.y > 0.5;
        vec2 uv; vec2 dim;
        if (roof) { uv = vMeters.xz; dim = vScale.xz; }
        else if (abs(vN.x) > 0.5) { uv = vec2(vMeters.z, vMeters.y); dim = vec2(vScale.z, vScale.y); }
        else { uv = vec2(vMeters.x, vMeters.y); dim = vec2(vScale.x, vScale.y); }
        float hue = hash21(vec2(vSeedQ, 3.1));
        vec3 wallA = mix(vec3(0.050,0.046,0.105), vec3(0.078,0.052,0.118), hue);
        vec3 wallB = mix(vec3(0.125,0.108,0.215), vec3(0.160,0.110,0.205), hue);
        float lightSide = max(dot(vN, normalize(vec3(0.55,0.5,0.67))),0.0);
        float shade = 0.5 + 0.62*lightSide;
        vec3 col = mix(wallA, wallB, clamp(vMeters.y/80.0,0.0,1.0)) * shade;
        vec3 lume = vec3(0.55,0.96,0.88);
        vec3 ember = vec3(1.0,0.30,0.18);
        if (!roof) {
          col *= 0.5 + 0.5*smoothstep(0.0,16.0,vMeters.y);            // 바닥 쪽이 어두워지는 접지 음영
          vec2 cs = vec2(3.1,3.5);
          vec2 cell = floor(uv/cs); vec2 f = fract(uv/cs);
          float win = step(0.2,f.x)*step(f.x,0.8)*step(0.3,f.y)*step(f.y,0.78);
          win *= step(0.5, mod(cell.x + vSeedQ, 6.0));                  // 창 없는 기둥 열
          win *= step(0.5, mod(cell.y + vSeedQ, 11.0));                 // 설비층
          float rnd = hash21(cell + vSeedQ*7.31);
          float lit = step(0.72, rnd);
          float flick = step(0.993, hash21(cell + floor(uTime*0.7)));
          vec3 warm = mix(vec3(1.0,0.72,0.38), vec3(0.55,0.86,1.0), step(0.55,hash21(cell*1.7+vSeedQ)));
          warm = mix(warm, ember, uTrace*0.55*step(0.4,rnd));
          float above = step(4.0, vMeters.y);
          // 가까이서 보이는 창틀과 블라인드
          float near = smoothstep(150.0, 40.0, vDist);
          float mull = 1.0 - near*0.75*smoothstep(0.035,0.0,abs(f.x-0.5));
          float blind = 1.0 - near*0.55*step(f.y, 0.3 + 0.48*hash21(cell*2.3+vSeedQ)*step(0.5,hash21(cell*0.7)));
          float grad = mix(1.0, 0.72 + 0.4*f.y, near);
          col += warm * win * max(lit, flick) * above * (0.45+0.55*rnd) * mull * blind * grad;
          col += vec3(0.030,0.036,0.070) * win * (1.0-lit) * above;
          col += vec3(0.02,0.022,0.04) * (1.0-win) * step(0.94,f.y) * above;   // 층 구분선
          float sign = step(vMeters.y,3.6)*step(2.6,vMeters.y) * step(0.55, hash21(vec2(floor(uv.x/7.0), vSeedQ)));
          col += mix(lume, vec3(1.0,0.55,0.75), hash21(vec2(floor(uv.x/7.0)+3.0, vSeedQ))) * sign * 0.55;
          float ex = min(uv.x, dim.x-uv.x);
          col += lume * smoothstep(0.4,0.0,ex) * (0.10 + 0.22*lightSide);
          col += lume * smoothstep(0.55,0.0,dim.y-uv.y) * 0.36;
        } else {
          col = mix(wallA, wallB, 0.5) * 1.15;
          float ex = min(min(uv.x, dim.x-uv.x), min(uv.y, dim.y-uv.y));
          col += lume * smoothstep(0.7,0.0,ex) * 0.5;
          col *= 0.8 + 0.2*smoothstep(0.7,2.4,ex);
          vec2 rc = floor(uv/5.0); vec2 rf = fract(uv/5.0);
          float pad = step(0.62,hash21(rc+vSeedQ)) * step(1.6,ex) * step(0.12,rf.x)*step(rf.x,0.88)*step(0.12,rf.y)*step(rf.y,0.88);
          col += vec3(0.035,0.04,0.07) * pad;
          col += lume * 0.10 * step(0.5, fract((uv.x+uv.y)*0.25)) * step(dim.x*0.5-3.0, min(uv.x,dim.x-uv.x)) * step(dim.y*0.5-3.0, min(uv.y,dim.y-uv.y)) * step(26.0,min(dim.x,dim.y));
        }
        col += lume * smoothstep(0.35,1.0,cutEdge) * 0.5;
        // 스캔 고리가 지나가며 표면을 훑습니다
        float sd = distance(vWorld.xz, uScanPos.xz);
        float ring = smoothstep(9.0,0.0,abs(sd-uScanR)) * uScanA;
        col += lume * ring * (0.7 + 0.6*step(0.5,fract(vWorld.y*0.25)));
        float fog = 1.0 - exp(-vDist*vDist*uFogDensity*uFogDensity);
        col = mix(col, uFogColor, clamp(fog,0.0,1.0));
        gl_FragColor = vec4(col,1.0);
      }`,
  });
}

// ── 월드 지면: 도로·횡단보도·블록·스캔 고리 ─────────────────
export function groundMaterial(pitch, roadHalf, extent) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED.uTime, uTrace: SHARED.uTrace, uFogColor: SHARED.uFogColor, uFogDensity: SHARED.uFogDensity,
      uScanPos: SHARED.uScanPos, uScanR: SHARED.uScanR, uScanA: SHARED.uScanA, uPlayer: SHARED.uPlayer,
      uPitch: { value: pitch }, uRoad: { value: roadHalf }, uExtent: { value: extent },
    },
    vertexShader: /* glsl */`
      varying vec3 vWorld; varying float vDist;
      void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vWorld = wp.xyz; vec4 mv = viewMatrix*wp; vDist = -mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform float uTrace; uniform vec3 uFogColor; uniform float uFogDensity;
      uniform vec3 uScanPos; uniform float uScanR; uniform float uScanA; uniform vec3 uPlayer;
      uniform float uPitch; uniform float uRoad; uniform float uExtent;
      varying vec3 vWorld; varying float vDist;
      ${HASH}
      float aaLine(float d, float w){ float fw = fwidth(d)*1.2; return smoothstep(w+fw, w-fw, abs(d)); }
      void main(){
        vec2 p = vWorld.xz;
        vec2 g = abs(mod(p + uPitch*0.5, uPitch) - uPitch*0.5);   // 가장 가까운 도로 중심선까지
        float inside = step(max(abs(p.x),abs(p.y)), uExtent);
        float roadX = step(g.x, uRoad); float roadZ = step(g.y, uRoad);
        float road = max(roadX, roadZ) * inside;
        float cross = roadX*roadZ;
        vec3 lume = vec3(0.55,0.96,0.88);
        vec3 ember = vec3(1.0,0.30,0.18);
        vec3 asphalt = vec3(0.036,0.034,0.066);
        vec3 block = vec3(0.058,0.052,0.104);
        vec3 col = mix(block, asphalt, road);
        // 블록 안쪽 미세 격자
        vec2 bg = abs(fract(p/7.0)-0.5);
        col += vec3(0.02,0.022,0.04) * (1.0-road) * aaLine(min(bg.x,bg.y), 0.02) * inside;
        // 보도 경계선
        float curb = min(abs(g.x-uRoad), abs(g.y-uRoad));
        col += lume * aaLine(curb, 0.14) * 0.34 * inside * (1.0-cross);
        // 중앙 점선
        float dashX = roadX*(1.0-roadZ) * aaLine(g.x, 0.13) * step(0.5, fract(p.y/6.0));
        float dashZ = roadZ*(1.0-roadX) * aaLine(g.y, 0.13) * step(0.5, fract(p.x/6.0));
        col += vec3(0.62,0.58,0.48) * (dashX+dashZ) * 0.32 * inside;
        // 횡단보도
        float zx = roadX*(1.0-roadZ) * step(g.y, uRoad+4.2) * step(uRoad+1.0, g.y) * step(0.5, fract(p.x/1.5)) * step(g.x, uRoad-0.8);
        float zz = roadZ*(1.0-roadX) * step(g.x, uRoad+4.2) * step(uRoad+1.0, g.x) * step(0.5, fract(p.y/1.5)) * step(g.y, uRoad-0.8);
        col += vec3(0.55,0.56,0.66) * (zx+zz) * 0.22 * inside;
        // 젖은 노면 얼룩
        col += vec3(0.025,0.02,0.05) * road * hash21(floor(p*0.5)) * 0.6;
        // 도시 밖: 격자만 남기고 어둡게
        vec2 og = abs(fract(p/uPitch)-0.5);
        vec3 outside = vec3(0.022,0.02,0.045) + lume*aaLine(min(og.x,og.y),0.004)*0.07;
        col = mix(outside, col, inside);
        // 요원 주변 빛
        float pd = distance(p, uPlayer.xz);
        col += mix(lume, ember, uTrace*0.7) * exp(-pd*0.055) * 0.16;
        col += mix(lume, ember, uTrace*0.7) * aaLine(pd-26.0, 0.22) * 0.2;
        // 스캔 고리
        float sd = distance(p, uScanPos.xz);
        float ring = smoothstep(7.0,0.0,abs(sd-uScanR)) * uScanA;
        float trail = smoothstep(uScanR-60.0, uScanR, sd) * step(sd,uScanR) * uScanA * 0.25;
        vec2 hg = abs(fract(p/4.0)-0.5);
        col += lume * (ring*1.3 + trail*aaLine(min(hg.x,hg.y),0.03));
        float fog = 1.0 - exp(-vDist*vDist*uFogDensity*uFogDensity);
        col = mix(col, uFogColor, clamp(fog,0.0,1.0));
        gl_FragColor = vec4(col,1.0);
      }`,
    extensions: { derivatives: true },
  });
}

// ── 교전 지면: 젖은 광장 포석 ─────────────────────────────
export function plazaMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED.uTime, uTrace: SHARED.uTrace, uFogColor: SHARED.uFogColor,
      uGlowPos: { value: new THREE.Vector3(0, 0, -8) }, uGlowColor: { value: new THREE.Color(0x8cf5e0) }, uGlow: { value: 0 },
      uRing: { value: -1 }, uRingA: { value: 0 }, uOpacity: { value: 1 }, uArOnly: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vWorld; varying float vDist;
      void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vWorld = wp.xyz; vec4 mv = viewMatrix*wp; vDist = -mv.z; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform float uTrace; uniform vec3 uFogColor;
      uniform vec3 uGlowPos; uniform vec3 uGlowColor; uniform float uGlow;
      uniform float uRing; uniform float uRingA; uniform float uOpacity; uniform float uArOnly;
      varying vec3 vWorld; varying float vDist;
      ${HASH}
      float aaLine(float d, float w){ float fw = fwidth(d)*1.2; return smoothstep(w+fw, w-fw, abs(d)); }
      void main(){
        vec2 p = vWorld.xz;
        float rad = length(p);
        vec2 t = p/1.6; vec2 tc = floor(t); vec2 tf = fract(t)-0.5;
        float joint = aaLine(min(abs(tf.x),abs(tf.y))-0.5, 0.02);
        float tone = hash21(tc);
        vec3 col = mix(vec3(0.040,0.036,0.072), vec3(0.062,0.054,0.100), tone);
        col -= joint*0.018;
        vec3 lume = vec3(0.55,0.96,0.88);
        // 측정 고리 (AR 앵커 눈금)
        float rings = aaLine(fract(rad/4.0)-0.5, 0.012) * smoothstep(34.0,6.0,rad);
        float ticks = aaLine(fract(atan(p.x,p.y)*3.8197)-0.5, 0.04) * aaLine(rad-8.0, 0.35);
        vec3 marks = lume * (rings*0.10 + ticks*0.5);
        // 포식체 아래 반사광
        float gd = distance(p, uGlowPos.xz);
        vec3 glow = uGlowColor * exp(-gd*0.42) * uGlow * (0.55+0.25*tone);
        // 지면 충격파
        float ring = smoothstep(1.1,0.0,abs(gd-uRing)) * uRingA;
        vec3 shock = mix(uGlowColor, vec3(1.0,0.35,0.2), 0.7) * ring * 1.6;
        float fog = clamp(1.0 - exp(-vDist*vDist*0.00042), 0.0, 1.0);
        vec3 sim = mix(col + marks + glow + shock, uFogColor, fog);
        // 카메라 AR에서는 바닥을 그리지 않고 눈금·빛만 얹습니다
        vec3 ar = marks*1.6 + glow*0.9 + shock;
        float arA = clamp(max(max(ar.r,ar.g),ar.b),0.0,1.0) * smoothstep(30.0,10.0,rad);
        gl_FragColor = mix(vec4(sim, uOpacity), vec4(ar, arA), uArOnly);
      }`,
    extensions: { derivatives: true },
    transparent: true,
  });
}

// ── 빛기둥·고리·원반 ─────────────────────────────────────
export function pillarMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: SHARED.uTime, uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv;
      void main(){
        float fade = pow(1.0-vUv.y, 1.7);
        float streak = 0.6 + 0.4*sin(vUv.x*37.7 + uTime*1.5) * sin(vUv.y*20.0 - uTime*4.0);
        float a = fade * streak * uAlpha;
        gl_FragColor = vec4(uColor*a, a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
}

// mode 0: 회전 점선 고리 · 1: 퍼지는 물결 · 2: 부드러운 원반
export function ringMaterial(color, mode = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: SHARED.uTime, uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 }, uMode: { value: mode }, uPhase: { value: Math.random() * 6 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv*2.0-1.0; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uColor; uniform float uAlpha; uniform float uMode; uniform float uPhase; varying vec2 vUv;
      void main(){
        float r = length(vUv); float ang = atan(vUv.y,vUv.x);
        float a = 0.0;
        if (uMode < 0.5) {
          float dash = step(0.5, fract(ang*2.546 + uTime*0.35 + uPhase));
          a = smoothstep(0.05,0.0,abs(r-0.9)) * dash + smoothstep(0.02,0.0,abs(r-0.72))*0.5;
          a += smoothstep(0.75,0.0,r)*0.10;
        } else if (uMode < 1.5) {
          float w = fract(uTime*0.45 + uPhase);
          a = smoothstep(0.07,0.0,abs(r-w)) * (1.0-w);
          a += smoothstep(0.045,0.0,abs(r-0.96))*0.55;
        } else {
          a = smoothstep(1.0,0.0,r); a *= a;
        }
        a *= uAlpha * step(r,1.0);
        gl_FragColor = vec4(uColor*a, a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
}

let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

export function glowSprite(color, size, opacity = 1) {
  const m = new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  return s;
}

// ── 입자 풀 (타격 불꽃, 봉인 소용돌이) ─────────────────────
export class Particles {
  constructor(max = 700) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.ttl = new Float32Array(max);
    this.base = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.cursor = 0;
    this.attract = null;      // { target: Vector3, force }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */`
        attribute float aSize; attribute vec3 color; uniform float uScale; varying vec3 vC;
        void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = aSize * uScale / max(0.1,-mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`
        varying vec3 vC;
        void main(){ vec2 c = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(c)); a*=a; gl_FragColor = vec4(vC*a, a); }`,
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 50;
    this.mat = mat;
  }

  emit(p, color, { n = 12, speed = 4, spread = 1, life = 0.6, size = 0.12, drag = 2.2, grav = 0, dir = null } = {}) {
    const c = color.isColor ? color : new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
      let vx = Math.random() * 2 - 1, vy = Math.random() * 2 - 1, vz = Math.random() * 2 - 1;
      const l = Math.hypot(vx, vy, vz) || 1;
      const sp = speed * (0.35 + Math.random() * 0.65);
      vx = vx / l * sp * spread; vy = vy / l * sp * spread; vz = vz / l * sp * spread;
      if (dir) { vx += dir.x * speed; vy += dir.y * speed; vz += dir.z * speed; }
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
      const b = 0.6 + Math.random() * 0.4;
      this.col[i * 3] = c.r * b; this.col[i * 3 + 1] = c.g * b; this.col[i * 3 + 2] = c.b * b;
      this.ttl[i] = this.life[i] = life * (0.5 + Math.random() * 0.5);
      this.base[i] = size * (0.5 + Math.random() * 0.8);
      this.drag[i] = drag; this.grav[i] = grav;
    }
  }

  update(dt) {
    const { pos, vel, life, ttl, size, base, drag, grav } = this;
    const at = this.attract;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) { size[i] = 0; continue; }
      life[i] -= dt;
      const j = i * 3;
      if (at) {
        const dx = at.target.x - pos[j], dy = at.target.y - pos[j + 1], dz = at.target.z - pos[j + 2];
        const d = Math.hypot(dx, dy, dz) + 0.001;
        const f = at.force * dt / d;
        vel[j] += dx * f; vel[j + 1] += dy * f; vel[j + 2] += dz * f;
        if (d < 0.35) life[i] = 0;
      }
      const k = Math.max(0, 1 - drag[i] * dt);
      vel[j] *= k; vel[j + 1] = vel[j + 1] * k - grav[i] * dt; vel[j + 2] *= k;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      const t = Math.max(0, life[i] / ttl[i]);
      size[i] = base[i] * Math.sqrt(t);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }

  clear() { this.life.fill(0); this.size.fill(0); }
}

// ── 공기 중 먼지: 시점 주변을 떠도는 입자로 깊이감을 줍니다 ──
export function makeDust(count = 260, range = 22, color = 0x9fd8d0) {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * range * 2;
    pos[i * 3 + 1] = Math.random() * range * 0.6;
    pos[i * 3 + 2] = (Math.random() - 0.5) * range * 2;
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: SHARED.uTime, uColor: { value: new THREE.Color(color) }, uRange: { value: range }, uCenter: { value: new THREE.Vector3() }, uScale: { value: 600 }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float aSeed; uniform float uTime; uniform float uRange; uniform vec3 uCenter; uniform float uScale; varying float vA;
      void main(){
        vec3 p = position;
        p.y += uTime*(0.12+aSeed*0.35);
        p.x += sin(uTime*0.3+aSeed*40.0)*0.8; p.z += cos(uTime*0.23+aSeed*31.0)*0.8;
        vec3 rel = p - uCenter;
        rel.xz = mod(rel.xz + uRange, uRange*2.0) - uRange;
        rel.y = mod(rel.y, uRange*0.6);
        vec3 w = uCenter + rel; w.y = rel.y;
        vec4 mv = viewMatrix*vec4(w,1.0);
        float d = -mv.z;
        vA = smoothstep(uRange, uRange*0.5, length(rel.xz)) * smoothstep(0.3,1.6,d) * (0.35+0.65*aSeed);
        gl_PointSize = (0.035+aSeed*0.07) * uScale / max(0.2,d);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uAlpha; varying float vA;
      void main(){ vec2 c = gl_PointCoord-0.5; float a = smoothstep(0.5,0.05,length(c))*vA*uAlpha*0.55; gl_FragColor = vec4(uColor*a,a); }`,
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 40;
  return pts;
}

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function angDiff(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
