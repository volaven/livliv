// 월드맵: 절차 생성 도시 위에서 요원을 움직여 신호를 찾습니다.
// 도로는 PITCH 간격의 격자이고, 블록 안쪽 건물은 통과할 수 없습니다.
import { SPECIES, SPAWN_TABLE, RANKS, BALANCE } from './data.js';
import {
  SHARED, makeSky, buildingMaterial, groundMaterial, pillarMaterial, ringMaterial, glowSprite, glowTexture,
  makeDust, facetMaterial, mulberry, damp, clamp, angDiff,
} from './fx.js';
import { Creature } from './creatures.js';

const THREE = window.THREE;
const V3 = THREE.Vector3;

const N = 8;                 // 한 변의 블록 수
const PITCH = 58;            // 도로 중심선 간격(m)
const ROAD = 7;              // 도로 반폭
const EXTENT = (N * PITCH) / 2;
const BLOCK_HALF = PITCH / 2 - ROAD - 2.6;   // 건물이 차지하는 반폭(보도 제외)
const PLAYER_R = 1.5;

const LUME = 0x8cf5e0, EMBER = 0xff4d2e, AMBER = 0xffb547;

export class WorldStage {
  constructor({ state, input, audio, labelsEl, hooks }) {
    this.state = state; this.input = input; this.audio = audio; this.labelsEl = labelsEl; this.hooks = hooks || {};
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(46, 1, 1, 2600);
    this.bloom = { strength: 0.8, radius: 0.6, threshold: 0.6 };
    this.mode = 'title';
    this.time = 0;
    this.rand = mulberry(state.d.seed);
    this.cam = { yaw: -0.48, pitch: 0.95, dist: 138, tYaw: -0.48, tPitch: 0.95, tDist: 138, target: new V3(0, 3, 0) };
    this.entities = [];
    this.nextId = 1;
    this.near = null;
    this.selected = null;
    this.scanT = -1;
    this.scanCooldown = 0;
    this.respawn = [];
    this.hunter = null;
    this.hunterCooldown = 6;
    this.inSafe = false;
    this.stepT = 0;
    this.active = false;
    this._ray = new THREE.Raycaster();
    this._plane = new THREE.Plane(new V3(0, 1, 0), 0);
    this._v = new V3(); this._v2 = new V3();
    this.traceSmooth = state.d.trace / 100;

    this._buildCity();
    this._buildPlayer();
    this._buildAtmosphere();

    const pos = state.d.pos;
    if (pos && this._walkable(pos.x, pos.z)) { this.player.x = pos.x; this.player.z = pos.z; }
    for (let i = 0; i < 6; i++) this._spawnSignal(i < 2);
    for (let i = 0; i < 3; i++) this._spawnCache();
    this.cam.target.set(this.player.x, 3, this.player.z);

    input.on('tap', (p) => { if (this.active && this.mode === 'play') this._onTap(p); });
  }

  // ── 도시 ──────────────────────────────────────────────
  _buildCity() {
    const rnd = this.rand;
    this.blocks = [];
    const lots = [];
    const safeIdx = new Set();
    while (safeIdx.size < 2) safeIdx.add(Math.floor(rnd() * N * N));
    let k = 0;
    for (let bi = 0; bi < N; bi++) for (let bj = 0; bj < N; bj++, k++) {
      const cx = (bi - N / 2 + 0.5) * PITCH, cz = (bj - N / 2 + 0.5) * PITCH;
      const central = Math.abs(cx) < PITCH && Math.abs(cz) < PITCH;
      let type;
      const roll = rnd();
      if (safeIdx.has(k)) type = 'safe';
      else if (roll < 0.11) type = 'plaza';
      else if (roll < 0.27) type = 'tower';
      else if (roll < 0.47) type = 'slab';
      else type = 'quad';
      const block = { cx, cz, type, solid: type !== 'plaza' && type !== 'safe' };
      this.blocks.push(block);
      const B = BLOCK_HALF;
      const tall = central ? 1.35 : 1;
      if (type === 'tower') {
        const w = 26 + rnd() * 8;
        lots.push({ x: cx, z: cz, w, d: w, h: (60 + rnd() * 60) * tall });
        lots.push({ x: cx, z: cz, w: B * 2, d: B * 2, h: 5 + rnd() * 4 });
      } else if (type === 'slab') {
        const horiz = rnd() < 0.5;
        for (const s of [-1, 1]) {
          const h = (16 + rnd() * 44) * tall;
          if (horiz) lots.push({ x: cx, z: cz + s * (B / 2 + 1), w: B * 2, d: B - 3, h });
          else lots.push({ x: cx + s * (B / 2 + 1), z: cz, w: B - 3, d: B * 2, h });
        }
      } else if (type === 'quad') {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          if (rnd() < 0.08) continue;
          const w = B - 2.5 - rnd() * 3, d = B - 2.5 - rnd() * 3;
          const h = (9 + Math.pow(rnd(), 1.8) * 58) * tall;
          lots.push({ x: cx + sx * (B / 2 + 0.6), z: cz + sz * (B / 2 + 0.6), w, d, h });
          if (h > 34 && rnd() < 0.5) lots.push({ x: cx + sx * (B / 2 + 0.6), z: cz + sz * (B / 2 + 0.6), w: w * 0.55, d: d * 0.55, h: h + 6 + rnd() * 14 });
        }
      }
    }
    // 옥상 설비: 큰 건물 위에 작은 상자를 얹어 윤곽에 요철을 줍니다
    for (const l of lots.slice()) {
      if (l.h < 14 || l.w < 12) continue;
      const n = 1 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const w = 2.5 + rnd() * (l.w * 0.28), d = 2.5 + rnd() * (l.d * 0.28);
        lots.push({ x: l.x + (rnd() - 0.5) * (l.w - w - 2), z: l.z + (rnd() - 0.5) * (l.d - d - 2), w, d, h: l.h + 1.2 + rnd() * 3.2, top: true });
      }
      if (l.h > 70 && rnd() < 0.7) lots.push({ x: l.x, z: l.z, w: 0.7, d: 0.7, h: l.h + 14 + rnd() * 16, top: true });
    }
    // 건물 인스턴스
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const count = lots.length;
    const aScale = new Float32Array(count * 3), aSeed = new Float32Array(count);
    const mesh = new THREE.InstancedMesh(geo, buildingMaterial(), count);
    const mtx = new THREE.Matrix4();
    const beacons = [];
    lots.forEach((l, i) => {
      mtx.makeScale(l.w, l.h, l.d); mtx.setPosition(l.x, 0, l.z);
      mesh.setMatrixAt(i, mtx);
      aScale.set([l.w, l.h, l.d], i * 3);
      aSeed[i] = Math.floor(rnd() * 97);
      if (l.h > 62 && (!l.top || l.w < 1)) beacons.push(l.x, l.h + 1.5, l.z);
    });
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(aScale, 3));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 1));
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200), groundMaterial(PITCH, ROAD, EXTENT));
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    // 가로등 불빛, 옥상 경고등, 도로 위를 흐르는 불빛을 점 하나씩으로 그립니다
    const lamps = [];
    for (let i = -N / 2; i <= N / 2; i++) for (let j = -N / 2; j <= N / 2; j++) {
      for (const [ox, oz] of [[1, 1], [-1, -1]]) lamps.push(i * PITCH + ox * (ROAD + 1.2), 7.5, j * PITCH + oz * (ROAD + 1.2));
    }
    this.scene.add(this._points(lamps, 0xffd9a0, 5.5, 0));
    this.scene.add(this._points(beacons, EMBER, 9, 1));
    this._buildTraffic(rnd);

    // 광장 조형물과 은신처
    this.safehouses = [];
    for (const b of this.blocks) {
      if (b.type === 'plaza') this._buildPlaza(b, rnd);
      if (b.type === 'safe') this._buildSafehouse(b);
    }
  }

  _points(arr, color, size, blink) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: SHARED.uTime, uColor: { value: new THREE.Color(color) }, uSize: { value: size }, uBlink: { value: blink }, uScale: { value: 600 }, uFogDensity: SHARED.uFogDensity },
      vertexShader: /* glsl */`
        uniform float uSize; uniform float uScale; uniform float uTime; uniform float uBlink; uniform float uFogDensity; varying float vA;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); float d = -mv.z;
          float b = mix(1.0, step(0.5, fract(uTime*0.6 + position.x*0.013)), uBlink);
          vA = b * exp(-d*d*uFogDensity*uFogDensity*0.6);
          gl_PointSize = uSize * uScale / max(1.0,d); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor; varying float vA;
        void main(){ vec2 c = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(c)); a = a*a*vA; gl_FragColor = vec4(uColor*a,a); }`,
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    (this._pointMats || (this._pointMats = [])).push(mat);
    return pts;
  }

  _buildTraffic(rnd) {
    const n = 150;
    const a = new Float32Array(n * 3), dir = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const line = (Math.floor(rnd() * (N + 1)) - N / 2) * PITCH;
      const alongX = rnd() < 0.5, fwd = rnd() < 0.5 ? 1 : -1;
      const lane = fwd * 3.2;
      a.set(alongX ? [0, 0.9, line + lane] : [line - lane, 0.9, 0], i * 3);
      dir.set([alongX ? fwd : 0, rnd(), alongX ? 0 : fwd], i * 3);     // y: 위상
      const warm = fwd > 0;
      col.set(warm ? [1.0, 0.9, 0.72] : [1.0, 0.25, 0.18], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
    geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
    geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: SHARED.uTime, uExtent: { value: EXTENT }, uScale: { value: 600 }, uFogDensity: SHARED.uFogDensity },
      vertexShader: /* glsl */`
        attribute vec3 aDir; attribute vec3 aCol; uniform float uTime; uniform float uExtent; uniform float uScale; uniform float uFogDensity;
        varying vec3 vC; varying float vA;
        void main(){
          float s = mod(aDir.y*uExtent*2.0 + uTime*(9.0+aDir.y*9.0), uExtent*2.0) - uExtent;
          vec3 p = position + vec3(aDir.x, 0.0, aDir.z) * s;
          vec4 mv = modelViewMatrix*vec4(p,1.0); float d = -mv.z;
          vC = aCol; vA = exp(-d*d*uFogDensity*uFogDensity*0.6) * smoothstep(uExtent, uExtent-20.0, abs(s));
          gl_PointSize = 2.6 * uScale / max(1.0,d); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`
        varying vec3 vC; varying float vA;
        void main(){ vec2 c = gl_PointCoord-0.5; float a = smoothstep(0.5,0.0,length(c)); a = a*a*vA; gl_FragColor = vec4(vC*a,a); }`,
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this._pointMats.push(mat);
    this.scene.add(pts);
  }

  _buildPlaza(b, rnd) {
    const g = new THREE.Group();
    g.position.set(b.cx, 0, b.cz);
    const mat = facetMaterial({ base: 0x16132c, rim: LUME, vein: 0.5, rimGain: 0.9 });
    const h = 9 + rnd() * 6;
    const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.5, h, 4, 1), mat);
    ob.position.y = h / 2; g.add(ob);
    const cap = new THREE.Mesh(new THREE.OctahedronGeometry(1.5, 0), mat);
    cap.position.y = h + 2.2; g.add(cap);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), ringMaterial(LUME, 0));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.12; ring.material.uniforms.uAlpha.value = 0.35; g.add(ring);
    this.scene.add(g);
    (this.spinners || (this.spinners = [])).push(cap);
  }

  _buildSafehouse(b) {
    const g = new THREE.Group();
    g.position.set(b.cx, 0, b.cz);
    const R = 10;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(R, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: { uTime: SHARED.uTime, uColor: { value: new THREE.Color(0x7db4ff) }, uOn: { value: 0 } },
        vertexShader: /* glsl */`varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix*vec4(position,1.0); vV = -mv.xyz; vN = normalMatrix*normal; gl_Position = projectionMatrix*mv; }`,
        fragmentShader: /* glsl */`
          uniform float uTime; uniform vec3 uColor; uniform float uOn; varying vec3 vN; varying vec3 vV; varying vec3 vP;
          void main(){
            float f = pow(1.0-abs(dot(normalize(vN),normalize(vV))), 2.0);
            float lat = smoothstep(0.06,0.0,abs(fract(vP.y*0.45 - uTime*0.15)-0.5));
            float lon = smoothstep(0.035,0.0,abs(fract(atan(vP.x,vP.z)*1.91)-0.5));
            float a = (f*0.75 + (lat+lon)*0.2 + 0.05) * (0.7+0.6*uOn);
            gl_FragColor = vec4(uColor*a, a);
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }),
    );
    g.add(dome);
    const mat = facetMaterial({ base: 0x121a33, rim: 0x7db4ff, rimGain: 1.2 });
    const hut = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 4.5, 6, 1), mat);
    hut.position.y = 2.25; g.add(hut);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2.4, 6, 1), mat);
    roof.position.y = 5.7; g.add(roof);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 90, 8, 1, true).translate(0, 45, 0), pillarMaterial(0x7db4ff));
    beam.position.y = 6; g.add(beam);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(BALANCE.safeRadius * 2, BALANCE.safeRadius * 2), ringMaterial(0x7db4ff, 0));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.14; ring.material.uniforms.uAlpha.value = 0.7; g.add(ring);
    this.scene.add(g);
    const e = this._entity({ kind: 'safe', x: b.cx, z: b.cz, group: g, name: '은신처', sub: '추적도를 식힙니다', color: '#7db4ff', labelY: 13 });
    e.dome = dome;
    this.safehouses.push(e);
  }

  // ── 요원 ──────────────────────────────────────────────
  _buildPlayer() {
    const g = new THREE.Group();
    const mat = facetMaterial({ base: 0x211c3d, rim: LUME, rimGain: 1.5, rimPow: 2.0 });
    const body = new THREE.Group();
    const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.1, 6, 1), mat); cloak.position.y = 1.15;
    const shoulders = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), mat); shoulders.scale.set(0.74, 0.24, 0.48); shoulders.position.y = 2.0;
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), mat); head.position.y = 2.48;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.12), new THREE.MeshBasicMaterial({ color: 0xd6fff6 })); visor.position.set(0, 2.5, 0.27);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.3), mat); pack.position.set(0, 1.75, -0.42);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.3, 4), mat); ant.position.set(0.18, 2.7, -0.45);
    const tip = glowSprite(EMBER, 0.8); tip.position.set(0.18, 3.4, -0.45);
    const lens = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ color: 0xd6fff6 })); lens.position.set(0.55, 1.5, 0.5);
    const lensGlow = glowSprite(LUME, 1.6, 0.9); lensGlow.position.copy(lens.position);
    body.add(cloak, shoulders, head, visor, pack, ant, tip, lens, lensGlow);
    body.scale.setScalar(2.1);
    g.add(body);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), ringMaterial(LUME, 0));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.2; g.add(ring);
    const cone = new THREE.Mesh(
      new THREE.CircleGeometry(15, 18, Math.PI / 2 - 0.42, 0.84),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(LUME) } },
        vertexShader: /* glsl */`varying float vR; void main(){ vR = length(position.xy)/15.0; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: /* glsl */`uniform vec3 uColor; varying float vR; void main(){ float a = (1.0-vR)*(1.0-vR)*0.3; gl_FragColor = vec4(uColor*a,a); }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }),
    );
    cone.rotation.x = -Math.PI / 2; cone.position.y = 0.16; g.add(cone);
    const light = glowSprite(LUME, 16, 0.3); light.position.y = 3; g.add(light);
    this.scene.add(g);
    this.player = { x: 0, z: 0, heading: 0, speed: 0, auto: null, group: g, body, tip, lens, ring };

    const dest = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), ringMaterial(0xefe6d2, 1));
    dest.rotation.x = -Math.PI / 2; dest.position.y = 0.22; dest.visible = false;
    this.scene.add(dest);
    this.destMarker = dest;

    // 추적자와 요원을 잇는 붉은 선
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
    this.huntLine = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: EMBER, transparent: true, opacity: 0.6 }));
    this.huntLine.frustumCulled = false; this.huntLine.visible = false;
    this.scene.add(this.huntLine);
  }

  _buildAtmosphere() {
    this.sky = makeSky();
    this.scene.add(this.sky);
    this.dust = makeDust(240, 60, 0xb6e8df);
    this.dust.material.uniforms.uAlpha.value = 0.8;
    this.scene.add(this.dust);
  }

  // ── 개체 ──────────────────────────────────────────────
  _entity(e) {
    e.id = this.nextId++;
    e.el = document.createElement('div');
    e.el.className = `wl wl-${e.kind}`;
    e.el.innerHTML = '<b></b><i></i>';
    e.el.style.setProperty('--c', e.color || '#8cf5e0');
    this.labelsEl.appendChild(e.el);
    e.bEl = e.el.firstChild; e.iEl = e.el.lastChild;
    e.bEl.textContent = e.name;
    this.entities.push(e);
    return e;
  }

  _roadPoint(minFromPlayer = 0) {
    const rnd = Math.random;
    for (let tries = 0; tries < 60; tries++) {
      const line = (Math.floor(rnd() * (N + 1)) - N / 2) * PITCH;
      const along = (rnd() * 2 - 1) * (EXTENT - 6);
      const side = (rnd() * 2 - 1) * (ROAD - 2);
      const p = rnd() < 0.5 ? { x: line + side, z: along } : { x: along, z: line + side };
      if (Math.hypot(p.x - this.player.x, p.z - this.player.z) < minFromPlayer) continue;
      let ok = true;
      for (const e of this.entities) if (Math.hypot(e.x - p.x, e.z - p.z) < 34) { ok = false; break; }
      if (ok) return p;
    }
    return { x: 0, z: PITCH };
  }

  _pickSpecies() {
    const lv = this.state.d.level;
    const pool = SPAWN_TABLE.filter((s) => lv >= s.minLv);
    let total = pool.reduce((a, s) => a + s.w, 0);
    let r = Math.random() * total;
    for (const s of pool) { r -= s.w; if (r <= 0) return s.id; }
    return pool[0].id;
  }

  _beacon(color, height, radius, ringSize) {
    const g = new THREE.Group();
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 12, 1, true).translate(0, height / 2, 0), pillarMaterial(color));
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(ringSize, ringSize), ringMaterial(color, 1));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.18;
    g.add(pillar, ring);
    return { g, pillar, ring };
  }

  _spawnSignal(nearby = false, forceId = null) {
    const id = forceId || this._pickSpecies();
    const sp = SPECIES[id];
    const p = this._roadPoint(nearby ? 45 : 75);
    if (nearby) {
      // 첫 신호는 걸어서 금방 닿는 거리에 둡니다
      const a = Math.random() * Math.PI * 2;
      const q = this._snapRoad({ x: this.player.x + Math.cos(a) * 60, z: this.player.z + Math.sin(a) * 60 });
      p.x = clamp(q.x, -EXTENT + 6, EXTENT - 6); p.z = clamp(q.z, -EXTENT + 6, EXTENT - 6);
    }
    const color = RANKS[sp.rank].color;
    const { g, pillar, ring } = this._beacon(color, 78, 1.5, 20);
    g.position.set(p.x, 0, p.z);
    const glyph = new THREE.Mesh(new THREE.OctahedronGeometry(2.4, 0), facetMaterial({ base: 0x191533, rim: 0xefe6d2, rimGain: 1.6, vein: 0.8 }));
    glyph.position.y = 8;
    g.add(glyph);
    this.scene.add(g);
    const e = this._entity({ kind: 'signal', species: id, x: p.x, z: p.z, x0: p.x, z0: p.z, group: g, pillar, ring, glyph, revealed: false, name: '미확인 신호', color: '#efe6d2', labelY: 15, ph: Math.random() * 6 });
    return e;
  }

  _reveal(e, silent = false) {
    if (e.revealed || e.kind !== 'signal') return;
    e.revealed = true;
    const sp = SPECIES[e.species];
    const color = RANKS[sp.rank].color;
    e.name = sp.name; e.color = color;
    e.bEl.textContent = `${sp.name} · ${RANKS[sp.rank].label}`;
    e.el.style.setProperty('--c', color);
    e.el.classList.add('known');
    e.group.remove(e.glyph);
    const c = new Creature(e.species);
    const holder = new THREE.Group();
    const s = 3.4 / Math.max(1, sp.size * 0.8);
    holder.scale.setScalar(s);
    holder.position.y = c.grounded ? 0.4 : sp.hover * s * 0.6 + 2;
    holder.add(c.group);
    e.group.add(holder);
    e.creature = c; e.holder = holder;
    if (!silent) this.audio.play('reveal');
  }

  _spawnCache() {
    const p = this._roadPoint(40);
    // 보도 쪽으로 살짝 밀어 놓습니다
    const { g } = this._beacon(AMBER, 22, 0.7, 11);
    g.position.set(p.x, 0, p.z);
    const mat = facetMaterial({ base: 0x2a1c12, rim: AMBER, rimGain: 1.5, vein: 0.5 });
    const crate = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 2.6), mat);
    crate.position.y = 3.2; crate.rotation.set(0.6, 0.4, 0.2);
    g.add(crate);
    const glow = glowSprite(AMBER, 9, 0.5); glow.position.y = 3.2; g.add(glow);
    this.scene.add(g);
    return this._entity({ kind: 'cache', x: p.x, z: p.z, group: g, crate, name: '보급 캐시', color: '#ffb547', labelY: 8 });
  }

  _spawnHunter(apex) {
    const id = apex ? 'apex' : 'reaver';
    const a = Math.random() * Math.PI * 2;
    const x = this.player.x + Math.cos(a) * 170, z = this.player.z + Math.sin(a) * 170;
    const { g, pillar, ring } = this._beacon(EMBER, 110, apex ? 3.2 : 2.0, apex ? 36 : 24);
    g.position.set(x, 0, z);
    const c = new Creature(id);
    c.anim.aggro = 1; c.anim.walk = 1;
    const holder = new THREE.Group();
    holder.scale.setScalar(apex ? 4.2 : 3.6);
    holder.position.y = c.grounded ? 0.4 : 12;
    holder.add(c.group);
    g.add(holder);
    this.scene.add(g);
    const sp = SPECIES[id];
    const e = this._entity({ kind: 'hunter', species: id, x, z, group: g, pillar, ring, creature: c, holder, apex, revealed: true, name: apex ? '월식 강림' : `추적자 · ${sp.name}`, color: '#ff4d2e', labelY: apex ? 30 : 18 });
    this.hunter = e;
    this.audio.play('alarm');
    if (this.hooks.onHunterSpawn) this.hooks.onHunterSpawn(e);
    return e;
  }

  remove(e) {
    const i = this.entities.indexOf(e);
    if (i >= 0) this.entities.splice(i, 1);
    this.scene.remove(e.group);
    if (e.el.parentNode) e.el.parentNode.removeChild(e.el);
    if (e.creature) e.creature.dispose();
    if (this.near === e) { this.near = null; if (this.hooks.onNear) this.hooks.onNear(null); }
    if (this.selected === e) this.selected = null;
    if (this.hunter === e) { this.hunter = null; this.hunterCooldown = 14; this.huntLine.visible = false; }
    if (e.kind === 'signal') this.respawn.push({ t: 7 + Math.random() * 6, kind: 'signal' });
    if (e.kind === 'cache') this.respawn.push({ t: 22 + Math.random() * 10, kind: 'cache' });
  }

  // ── 이동과 충돌 ───────────────────────────────────────
  _blockAt(x, z) {
    const bi = Math.floor(x / PITCH + N / 2), bj = Math.floor(z / PITCH + N / 2);
    if (bi < 0 || bj < 0 || bi >= N || bj >= N) return null;
    return this.blocks[bi * N + bj];
  }

  _walkable(x, z) {
    if (Math.abs(x) > EXTENT + ROAD || Math.abs(z) > EXTENT + ROAD) return false;
    const b = this._blockAt(x, z);
    if (!b || !b.solid) return true;
    return Math.abs(x - b.cx) > BLOCK_HALF + PLAYER_R || Math.abs(z - b.cz) > BLOCK_HALF + PLAYER_R;
  }

  _collide(p) {
    const lim = EXTENT + ROAD - 1;
    p.x = clamp(p.x, -lim, lim); p.z = clamp(p.z, -lim, lim);
    const b = this._blockAt(p.x, p.z);
    if (!b || !b.solid) return;
    const h = BLOCK_HALF + PLAYER_R;
    const dx = p.x - b.cx, dz = p.z - b.cz;
    if (Math.abs(dx) < h && Math.abs(dz) < h) {
      // 더 얕게 파고든 축으로 밀어냅니다 (벽을 따라 미끄러짐)
      if (h - Math.abs(dx) < h - Math.abs(dz)) p.x = b.cx + Math.sign(dx || 1) * h;
      else p.z = b.cz + Math.sign(dz || 1) * h;
    }
  }

  _snapRoad(p) {
    const lx = Math.round(p.x / PITCH) * PITCH, lz = Math.round(p.z / PITCH) * PITCH;
    const dx = Math.abs(p.x - lx), dz = Math.abs(p.z - lz);
    const lim = EXTENT;
    if (Math.min(dx, dz) <= ROAD) return { x: clamp(p.x, -lim, lim), z: clamp(p.z, -lim, lim) };
    return dx < dz ? { x: clamp(lx, -lim, lim), z: clamp(p.z, -lim, lim) } : { x: clamp(p.x, -lim, lim), z: clamp(lz, -lim, lim) };
  }

  // 도로망을 따라가는 경로: 출발점 → 교차로 → 교차로 → 도착점
  _route(from, to) {
    const a = this._snapRoad(from);
    const b = this._walkable(to.x, to.z) && this._blockAt(to.x, to.z) && !this._blockAt(to.x, to.z).solid ? this._snapRoad(to) : this._snapRoad(to);
    const lat = (v) => [Math.floor(v / PITCH) * PITCH, Math.ceil(v / PITCH) * PITCH];
    const onV = (p) => Math.abs(p.x - Math.round(p.x / PITCH) * PITCH) <= ROAD;   // 세로 도로 위
    const onH = (p) => Math.abs(p.z - Math.round(p.z / PITCH) * PITCH) <= ROAD;
    // 같은 도로 위라면 직선
    if ((onV(a) && onV(b) && Math.abs(a.x - b.x) <= ROAD * 2) || (onH(a) && onH(b) && Math.abs(a.z - b.z) <= ROAD * 2)) return [b];
    const nodesOf = (p) => {
      const out = [];
      if (onV(p)) { const lx = Math.round(p.x / PITCH) * PITCH; for (const z of lat(p.z)) out.push({ x: lx, z }); }
      if (onH(p)) { const lz = Math.round(p.z / PITCH) * PITCH; for (const x of lat(p.x)) out.push({ x, z: lz }); }
      return out;
    };
    let best = null, bestLen = Infinity;
    for (const na of nodesOf(a)) for (const nb of nodesOf(b)) {
      const len = Math.hypot(na.x - a.x, na.z - a.z) + Math.abs(na.x - nb.x) + Math.abs(na.z - nb.z) + Math.hypot(nb.x - b.x, nb.z - b.z);
      if (len < bestLen) { bestLen = len; best = [na, { x: nb.x, z: na.z }, nb, b]; }
    }
    if (!best) return [b];
    return best.filter((p, i, arr) => i === arr.length - 1 || Math.hypot(p.x - arr[i + 1].x, p.z - arr[i + 1].z) > 0.5);
  }

  walkTo(target, stopAt = 0) {
    const pts = this._route(this.player, target);
    const b = this._blockAt(target.x, target.z);
    if (b && !b.solid) pts.push({ x: target.x, z: target.z });     // 광장·은신처 안쪽
    this.player.auto = { pts, i: 0, stopAt, goal: target };
    const last = pts[pts.length - 1];
    this.destMarker.position.set(last.x, 0.22, last.z);
    this.destMarker.visible = true;
  }

  _onTap(p) {
    const ndc = new THREE.Vector2((p.x / this.w) * 2 - 1, -(p.y / this.h) * 2 + 1);
    this._ray.setFromCamera(ndc, this.camera);
    const hit = this._ray.ray.intersectPlane(this._plane, this._v);
    if (!hit) return;
    // 화면에서 가까운 개체를 먼저 고릅니다
    let pick = null, best = 56;
    for (const e of this.entities) {
      if (!e.screen || !e.screen.on) continue;
      const d = Math.hypot(e.screen.x - p.x, e.screen.gy - p.y);
      const d2 = Math.hypot(e.screen.x - p.x, e.screen.y - p.y);
      const m = Math.min(d, d2);
      if (m < best) { best = m; pick = e; }
    }
    if (pick) {
      this.selected = pick;
      const range = pick.kind === 'signal' ? BALANCE.interactSignal : pick.kind === 'cache' ? BALANCE.interactCache : 10;
      this.walkTo({ x: pick.x, z: pick.z }, range * 0.6);
      this.audio.play('tap');
      if (this.hooks.onSelect) this.hooks.onSelect(pick);
      return;
    }
    this.selected = null;
    this.walkTo({ x: hit.x, z: hit.z });
    this.audio.play('tap');
  }

  // ── 스캔 ──────────────────────────────────────────────
  scan() {
    if (this.scanCooldown > 0 || this.mode !== 'play') return false;
    this.scanT = 0;
    this.scanCooldown = this.state.scanCooldown();
    this.scanMax = this.state.scanCooldown();
    SHARED.uScanPos.value.set(this.player.x, 0, this.player.z);
    this.audio.play('scan');
    this.state.addTrace(BALANCE.traceScan);
    this.state.track('scan');
    return true;
  }

  recenter() { this.cam.tYaw = this.player.heading + Math.PI; this.cam.tPitch = 0.95; this.cam.tDist = 138; }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'title') { this.cam.tPitch = 0.0; this.cam.tDist = 210; this.cam.tYaw = -0.48; }
    else { this.cam.tPitch = 0.95; this.cam.tDist = 138; }
    SHARED.uCut.value = mode === 'play' ? 1 : 0;
  }

  enter() { this.active = true; this.labelsEl.classList.remove('off'); SHARED.uFogDensity.value = 0.0042; SHARED.uCut.value = this.mode === 'play' ? 1 : 0; }
  leave() { this.active = false; this.labelsEl.classList.add('off'); SHARED.uCut.value = 0; }

  resize(w, h) {
    this.w = w; this.h = h;
    this.camera.aspect = w / h;
    this.portrait = h > w;
    this.camera.fov = this.portrait ? 58 : 44;
    this.camera.updateProjectionMatrix();
    const scale = h / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    for (const m of this._pointMats) m.uniforms.uScale.value = scale;
    this.dust.material.uniforms.uScale.value = scale;
  }

  // ── 프레임 ────────────────────────────────────────────
  update(dt, t) {
    this.time = t;
    SHARED.uTime.value = t;
    const d = this.state.d;
    this.traceSmooth = damp(this.traceSmooth, d.trace / 100, 2, dt);
    SHARED.uTrace.value = this.traceSmooth;
    SHARED.uFogColor.value.setRGB(lerp(0.105, 0.24, this.traceSmooth), lerp(0.062, 0.058, this.traceSmooth), lerp(0.135, 0.07, this.traceSmooth));

    const P = this.player;
    const play = this.mode === 'play';

    // 이동
    let mvx = 0, mvz = 0;
    if (play) {
      const mv = this.input.moveVector();
      const yaw = this.cam.yaw;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);       // 화면 위쪽이 가리키는 방향
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      mvx = rx * mv.x + fx * -mv.y; mvz = rz * mv.x + fz * -mv.y;
      if (Math.hypot(mvx, mvz) > 0.05) { P.auto = null; this.destMarker.visible = false; }
      else if (P.auto) {
        const a = P.auto, pt = a.pts[a.i];
        const dx = pt.x - P.x, dz = pt.z - P.z, dist = Math.hypot(dx, dz);
        const goalDist = Math.hypot(a.goal.x - P.x, a.goal.z - P.z);
        if (a.stopAt && goalDist < a.stopAt) { P.auto = null; this.destMarker.visible = false; }
        else if (dist < 1.6) { a.i += 1; if (a.i >= a.pts.length) { P.auto = null; this.destMarker.visible = false; } }
        else { mvx = dx / dist; mvz = dz / dist; }
      }
    }
    const sp = Math.hypot(mvx, mvz);
    const sprint = this.input.keys.has('ShiftLeft') || this.input.keys.has('ShiftRight') ? 1.45 : 1;
    P.speed = damp(P.speed, sp > 0.05 ? BALANCE.walkSpeed * Math.min(1, sp) * sprint : 0, 10, dt);
    if (sp > 0.05) {
      P.x += (mvx / sp) * P.speed * dt; P.z += (mvz / sp) * P.speed * dt;
      this._collide(P);
      P.heading += angDiff(P.heading, Math.atan2(mvx, mvz)) * Math.min(1, dt * 10);
      this.stepT += dt * P.speed;
      if (this.stepT > 5.2) { this.stepT = 0; this.audio.play('step'); }
    }
    P.group.position.set(P.x, 0, P.z);
    P.group.rotation.y = P.heading;
    const moving = P.speed / BALANCE.walkSpeed;
    P.body.position.y = Math.abs(Math.sin(t * 9)) * 0.22 * moving;
    P.body.rotation.x = moving * 0.14;
    P.body.rotation.z = Math.sin(t * 9) * 0.05 * moving;
    P.tip.material.opacity = 0.4 + 0.6 * (Math.sin(t * 5) > 0.6 ? 1 : 0.15);
    P.lens.rotation.y = t * 2;
    SHARED.uPlayer.value.set(P.x, 0, P.z);
    if (play && (Math.abs((d.pos ? d.pos.x : 0) - P.x) > 12 || Math.abs((d.pos ? d.pos.z : 0) - P.z) > 12)) { d.pos = { x: P.x, z: P.z }; this.state.save(); }

    // 스캔 고리
    if (this.scanCooldown > 0) this.scanCooldown = Math.max(0, this.scanCooldown - dt);
    if (this.scanT >= 0) {
      this.scanT += dt;
      const R = this.state.scanRadius();
      const k = Math.min(1, this.scanT / 1.5);
      const r = (1 - Math.pow(1 - k, 2)) * R;
      SHARED.uScanR.value = r;
      SHARED.uScanA.value = 1 - Math.pow(k, 3);
      for (const e of this.entities) if (e.kind === 'signal' && !e.revealed && Math.hypot(e.x - SHARED.uScanPos.value.x, e.z - SHARED.uScanPos.value.z) < r) {
        this._reveal(e);
        if (this.hooks.onReveal) this.hooks.onReveal(e);
      }
      if (k >= 1) { this.scanT = -1; SHARED.uScanA.value = 0; }
    }

    // 재출현
    for (let i = this.respawn.length - 1; i >= 0; i--) {
      const r = this.respawn[i]; r.t -= dt;
      if (r.t <= 0) { this.respawn.splice(i, 1); if (r.kind === 'signal') this._spawnSignal(); else this._spawnCache(); }
    }

    // 은신처
    let inSafe = false;
    for (const s of this.safehouses) {
      const ds = Math.hypot(s.x - P.x, s.z - P.z);
      const on = ds < BALANCE.safeRadius;
      s.dome.material.uniforms.uOn.value = damp(s.dome.material.uniforms.uOn.value, on ? 1 : 0, 4, dt);
      if (on) inSafe = true;
    }
    if (inSafe !== this.inSafe) { this.inSafe = inSafe; if (this.hooks.onSafe) this.hooks.onSafe(inSafe); }
    if (inSafe && play && d.trace > 0) this.state.addTrace(-9 * dt);

    // 추적자
    if (play) this._updateHunter(dt, inSafe);

    // 개체 애니메이션, 근접 판정
    let near = null, nearD = Infinity;
    for (const e of this.entities) {
      const dist = Math.hypot(e.x - P.x, e.z - P.z);
      e.dist = dist;
      if (e.kind === 'signal') {
        e.x = e.x0 + Math.sin(t * 0.21 + e.ph) * 3.2; e.z = e.z0 + Math.cos(t * 0.17 + e.ph) * 3.2;
        e.group.position.set(e.x, 0, e.z);
        if (e.revealed) {
          e.creature.anim.walk = 0.6;
          e.creature.update(t + e.ph);
          e.holder.rotation.y = Math.atan2(P.x - e.x, P.z - e.z);
          if (!e.creature.grounded) e.holder.position.y = 8 + Math.sin(t * 1.3 + e.ph) * 0.8;
        } else {
          e.glyph.rotation.y = t * 1.2; e.glyph.position.y = 8 + Math.sin(t * 1.6 + e.ph) * 0.9;
        }
        if (dist < 34 && !e.revealed) { this._reveal(e); if (this.hooks.onReveal) this.hooks.onReveal(e); }
        if (dist < BALANCE.interactSignal && dist < nearD) { near = e; nearD = dist; }
      } else if (e.kind === 'cache') {
        e.crate.rotation.y = t * 0.9; e.crate.position.y = 3.2 + Math.sin(t * 1.8 + e.id) * 0.4;
        if (dist < BALANCE.interactCache && dist < nearD) { near = e; nearD = dist; }
      } else if (e.kind === 'safe') {
        if (dist < BALANCE.safeRadius && !near) { near = e; }
      }
    }
    if (this.spinners) for (const s of this.spinners) { s.rotation.y = t * 0.6; s.position.y += Math.sin(t * 1.3) * 0.002; }
    if (near !== this.near) { this.near = near; if (this.hooks.onNear) this.hooks.onNear(near); }

    this._updateCamera(dt, t, play);
    this._updateLabels();
  }

  _updateHunter(dt, inSafe) {
    const d = this.state.d, P = this.player;
    this.hunterCooldown = Math.max(0, this.hunterCooldown - dt);
    const H = this.hunter;
    if (!H) {
      if (this.hunterCooldown <= 0 && !inSafe) {
        if (d.trace >= BALANCE.apexAt) this._spawnHunter(true);
        else if (d.trace >= BALANCE.hunterAt) this._spawnHunter(false);
      }
      this.huntLine.visible = false;
      return;
    }
    // 추적도가 가득 차면 추적자가 월식으로 바뀝니다
    if (!H.apex && d.trace >= BALANCE.apexAt) { this.remove(H); this.hunterCooldown = 0.5; return; }
    if (!H.apex && d.trace < 30) {
      if (this.hooks.onHunterLost) this.hooks.onHunterLost(H);
      this.remove(H); return;
    }
    const dx = P.x - H.x, dz = P.z - H.z, dist = Math.hypot(dx, dz) || 1;
    let speed = H.apex ? BALANCE.apexSpeed : BALANCE.hunterSpeed;
    if (inSafe) speed = dist < BALANCE.safeRadius + 22 ? -3 : 0;      // 은신처에는 들어오지 못합니다
    H.x += (dx / dist) * speed * dt; H.z += (dz / dist) * speed * dt;
    H.group.position.set(H.x, 0, H.z);
    H.holder.rotation.y = Math.atan2(dx, dz);
    H.creature.anim.walk = 1;
    H.creature.update(this.time * 1.3);
    if (!H.creature.grounded) H.holder.position.y = 12 + Math.sin(this.time * 1.2) * 1.2;
    H.dist = dist;
    const pos = this.huntLine.geometry.attributes.position;
    pos.setXYZ(0, H.x, 1.2, H.z); pos.setXYZ(1, P.x, 1.2, P.z); pos.needsUpdate = true;
    this.huntLine.visible = true;
    this.huntLine.material.opacity = 0.35 + 0.35 * Math.sin(this.time * 6);
    if (dist < BALANCE.hunterContact && !inSafe && this.hooks.onHunterContact) this.hooks.onHunterContact(H);
  }

  _updateCamera(dt, t, play) {
    const c = this.cam, P = this.player;
    if (play) {
      const look = this.input.consumeLook(0.005);
      c.tYaw -= look.x; c.tPitch = clamp(c.tPitch + look.y, 0.3, 1.38);
      c.tDist = clamp(c.tDist + this.input.consumeZoom() * 9, 48, 230);
    } else {
      this.input.consumeLook(); this.input.consumeZoom();
      c.tYaw = -0.48 + Math.sin(t * 0.07) * 0.5;
    }
    c.yaw += angDiff(c.yaw, c.tYaw) * (1 - Math.exp(-(play ? 12 : 1.2) * dt));
    c.pitch = damp(c.pitch, c.tPitch, play ? 10 : 1.6, dt);
    c.dist = damp(c.dist, c.tDist, play ? 8 : 1.6, dt);
    const ty = play ? 4 : 112;
    c.target.x = damp(c.target.x, P.x, 7, dt); c.target.z = damp(c.target.z, P.z, 7, dt);
    c.target.y = damp(c.target.y, ty, 2, dt);
    const cp = Math.cos(c.pitch), s = Math.sin(c.pitch);
    const wide = this.portrait ? 1 : 0.86;
    this.camera.position.set(c.target.x + Math.sin(c.yaw) * cp * c.dist * wide, (play ? c.target.y : 92 + Math.sin(t * 0.2) * 3) + s * c.dist * wide, c.target.z + Math.cos(c.yaw) * cp * c.dist * wide);
    this.camera.lookAt(c.target);
    this.camera.updateMatrixWorld();
    SHARED.uPlayerView.value.set(P.x, 2.5, P.z).applyMatrix4(this.camera.matrixWorldInverse);
    this.sky.position.copy(this.camera.position);
    this.sky.material.uniforms.uLook.value.set(Math.sin(t * 0.23) * 0.6, Math.cos(t * 0.31) * 0.3);
    this.dust.material.uniforms.uCenter.value.set(P.x, 0, P.z);
  }

  _updateLabels() {
    const v = this._v;
    for (const e of this.entities) {
      const far = e.dist > 300 && e.kind !== 'hunter';
      v.set(e.x, e.labelY, e.z).project(this.camera);
      const on = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 && !far && this.mode === 'play';
      const sx = (v.x * 0.5 + 0.5) * this.w, sy = (-v.y * 0.5 + 0.5) * this.h;
      this._v2.set(e.x, 0, e.z).project(this.camera);
      e.screen = { on, x: sx, y: sy, gy: (-this._v2.y * 0.5 + 0.5) * this.h };
      if (on) {
        e.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        const m = Math.round(e.dist);
        if (e._m !== m) { e._m = m; e.iEl.textContent = e.kind === 'safe' ? (e.dist < BALANCE.safeRadius ? '은신 중' : `${m}m`) : `${m}m`; }
        e.el.classList.toggle('sel', e === this.near);
      }
      if (e._on !== on) { e._on = on; e.el.style.opacity = on ? 1 : 0; }
    }
  }

  // 패배 후 후송: 가장 가까운 은신처 옆으로 옮깁니다
  toSafehouse() {
    const P = this.player;
    let best = null, bd = Infinity;
    for (const s of this.safehouses) { const d = Math.hypot(s.x - P.x, s.z - P.z); if (d < bd) { bd = d; best = s; } }
    if (!best) return;
    P.x = best.x + 8; P.z = best.z + 8; P.auto = null; this.destMarker.visible = false;
    this.cam.target.set(P.x, 4, P.z);
    this.state.d.pos = { x: P.x, z: P.z };
  }

  // 화면 가장자리 경고용: 추적자의 거리와 화면상의 방향(라디안, 0 = 위)
  hunterInfo() {
    const H = this.hunter;
    if (!H) return null;
    const dx = H.x - this.player.x, dz = H.z - this.player.z;
    const world = Math.atan2(dx, dz);
    const camFwd = this.cam.yaw + Math.PI;
    return { dist: H.dist || Math.hypot(dx, dz), angle: -angDiff(camFwd, world), apex: H.apex, onScreen: H.screen && H.screen.on };
  }
}

function lerp(a, b, t) { return a + (b - a) * t; }
