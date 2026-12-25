// AR 교전: 요원은 제자리에서 주위를 둘러보며 포식체를 조준·사격·회피·봉인합니다.
// 배경은 두 가지입니다. 'sim'은 합성된 광장, 'cam'은 기기 카메라 영상입니다.
import { SPECIES, RANKS, BALANCE } from './data.js';
import {
  SHARED, makeSky, buildingMaterial, plazaMaterial, glowSprite, makeDust, Particles, facetMaterial,
  mulberry, damp, clamp, angDiff,
} from './fx.js';
import { Creature } from './creatures.js';
import { vibrate } from './input.js';

const THREE = window.THREE;
const V3 = THREE.Vector3;
const EYE = 1.6;
const EMBER = new THREE.Color(0xff4d2e);
const BONE = new THREE.Color(0xefe6d2);
const LUME = new THREE.Color(0x8cf5e0);

const TELE = { lunge: 0.95, volley: 0.7, slam: 1.15 };

export class EncounterStage {
  constructor({ engine, state, input, audio, hooks }) {
    this.engine = engine; this.state = state; this.input = input; this.audio = audio; this.hooks = hooks || {};
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.05, 900);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.bloom = { strength: 0.9, radius: 0.55, threshold: 0.6 };
    this.env = 'sim';
    this.active = false;
    this.running = false;
    this.paused = false;
    this.yaw = 0; this.pitch = 0.05;
    this.gyroYaw0 = 0; this.dragYaw = 0;
    this.hud = {};
    this.cr = null;
    this._v = new V3(); this._v2 = new V3(); this._v3 = new V3(); this._f = new V3(); this._q = new THREE.Quaternion();
    this._up = new V3(0, 1, 0); this._hc = new V3(); this._sc = new V3();
    this.video = null;

    this._buildEnvironment();
    this._buildEffects();
    this._buildEmitter();
    this._bindInput();
  }

  // ── 환경 ──────────────────────────────────────────────
  _buildEnvironment() {
    const rnd = mulberry(77);
    this.sky = makeSky();
    this.sky.material.uniforms.uMoon.value.set(0.5, 0.52, -0.7).normalize();
    this.scene.add(this.sky);

    this.plaza = new THREE.Mesh(new THREE.CircleGeometry(170, 64), plazaMaterial());
    this.plaza.rotation.x = -Math.PI / 2;
    this.plaza.renderOrder = -10;
    this.scene.add(this.plaza);

    // 광장을 둘러싼 건물 두 겹
    const lots = [];
    for (let ring = 0; ring < 2; ring++) {
      const n = ring ? 26 : 16;
      for (let i = 0; i < n; i++) {
        if (ring === 0 && (i % 4 === 0)) continue;       // 골목 틈
        const a = (i / n) * Math.PI * 2 + rnd() * 0.12 + ring * 0.2;
        const r = ring ? 96 + rnd() * 46 : 46 + rnd() * 16;
        const w = 14 + rnd() * 14, d = 14 + rnd() * 14;
        const h = ring ? 44 + rnd() * 90 : 12 + rnd() * 34;
        lots.push({ x: Math.sin(a) * r, z: Math.cos(a) * r, w, d, h });
        if (rnd() < 0.5) lots.push({ x: Math.sin(a) * r, z: Math.cos(a) * r, w: w * 0.5, d: d * 0.5, h: h + 4 + rnd() * 10 });
      }
    }
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const aScale = new Float32Array(lots.length * 3), aSeed = new Float32Array(lots.length);
    const city = new THREE.InstancedMesh(geo, buildingMaterial(), lots.length);
    const m = new THREE.Matrix4();
    lots.forEach((l, i) => {
      m.makeScale(l.w, l.h, l.d); m.setPosition(l.x, 0, l.z);
      city.setMatrixAt(i, m);
      aScale.set([l.w, l.h, l.d], i * 3); aSeed[i] = Math.floor(rnd() * 97);
    });
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(aScale, 3));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 1));
    city.frustumCulled = false;

    // 가로등과 균열 결정: 가까운 물체가 있어야 시차로 깊이가 느껴집니다
    const props = new THREE.Group();
    const pole = new THREE.MeshBasicMaterial({ color: 0x15132a });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.35;
      const r = 15 + (i % 3) * 5;
      const g = new THREE.Group();
      g.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6.2, 5), pole); p.position.y = 3.1;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.08), pole); arm.position.set(0.5, 6.1, 0);
      const lamp = glowSprite(0xffd9a0, 2.6, 0.9); lamp.position.set(1.05, 5.95, 0);
      const pool = glowSprite(0xffc27a, 9, 0.12); pool.position.set(1.05, 0.4, 0);
      g.rotation.y = a + Math.PI / 2;
      g.add(p, arm, lamp, pool);
      props.add(g);
    }
    const shardMat = facetMaterial({ base: 0x151230, rim: 0x8cf5e0, vein: 0.9, rimGain: 1.1 });
    this.shards = [];
    for (let i = 0; i < 14; i++) {
      const a = rnd() * Math.PI * 2, r = 9 + rnd() * 26;
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), shardMat);
      const h = 0.4 + rnd() * 1.6;
      s.scale.set(0.2 + rnd() * 0.3, h, 0.2 + rnd() * 0.3);
      s.position.set(Math.sin(a) * r, h * 0.55 + (i % 3 === 0 ? 1.2 + rnd() * 2.5 : 0), Math.cos(a) * r);
      s.rotation.set(rnd() * 0.5, rnd() * 3, rnd() * 0.5);
      props.add(s);
      if (i % 3 === 0) this.shards.push(s);
    }
    this.simGroup = new THREE.Group();
    this.simGroup.add(city, props);
    this.scene.add(this.simGroup);

    this.dust = makeDust(300, 16, 0xbfeee6);
    this.scene.add(this.dust);
  }

  _buildEffects() {
    this.particles = new Particles(800);
    this.scene.add(this.particles.points);

    // 요원의 탄
    this.bolts = [];
    const boltGeo = new THREE.CylinderGeometry(0.02, 0.05, 1, 6, 1, true).rotateX(Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xd6fff6, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(boltGeo, mat);
      mesh.frustumCulled = false; mesh.visible = false;
      const head = glowSprite(0xd6fff6, 0.5, 1); mesh.add(head);
      this.scene.add(mesh);
      this.bolts.push({ mesh, head, t: 0, dur: 0, from: new V3(), to: new V3(), on: false, big: false, hit: null });
    }
    // 포식체의 탄
    this.orbs = [];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: 0xffe3d0 }));
      const glow = glowSprite(0xff4d2e, 1.9, 0.95);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.025, 4, 16), new THREE.MeshBasicMaterial({ color: 0xff7a55 }));
      g.add(core, glow, ring);
      g.visible = false;
      this.scene.add(g);
      this.orbs.push({ g, ring, on: false, s: 0, dur: 2, from: new V3(), to: new V3(), side: new V3(), curve: 0, power: 0 });
    }
    // 타격 섬광
    this.flashes = [];
    for (let i = 0; i < 6; i++) {
      const s = glowSprite(0xffffff, 1, 0); s.visible = false; s.renderOrder = 60;
      this.scene.add(s);
      this.flashes.push({ s, t: 0, dur: 0.2, size: 1, on: false });
    }
    // 실드: 눈앞에 뜨는 육각 막
    this.shieldMesh = new THREE.Mesh(
      new THREE.CircleGeometry(1.25, 6),
      new THREE.ShaderMaterial({
        uniforms: { uTime: SHARED.uTime, uOn: { value: 0 }, uHit: { value: 0 } },
        vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv*2.0-1.0; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: /* glsl */`
          uniform float uTime; uniform float uOn; uniform float uHit; varying vec2 vUv;
          void main(){
            float r = length(vUv);
            vec2 h = vUv*5.0; h.x += floor(h.y)*0.5;
            vec2 f = abs(fract(h)-0.5);
            float cell = smoothstep(0.46,0.5,max(f.x,f.y));
            float edge = smoothstep(0.75,1.0,r);
            float a = (cell*0.35 + edge*0.6 + 0.04 + uHit*0.5) * uOn * smoothstep(1.02,0.96,r);
            vec3 col = mix(vec3(0.45,0.92,1.0), vec3(1.0), uHit);
            gl_FragColor = vec4(col*a, a);
          }`,
        transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }),
    );
    this.shieldMesh.position.set(0, -0.05, -1.5);
    this.shieldMesh.renderOrder = 70;
    this.camera.add(this.shieldMesh);
  }

  // 화면 아래에 보이는 렌즈 이미터 (1인칭 장비)
  _buildEmitter() {
    const g = new THREE.Group();
    const mat = facetMaterial({ base: 0x1d1936, rim: 0x8cf5e0, rimGain: 0.9, rimPow: 3 });
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.34, 6, 1).rotateX(Math.PI / 2), mat);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.012, 4, 6), mat); collar.position.z = -0.1;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), mat); grip.position.set(0, -0.09, 0.1); grip.rotation.x = 0.3;
    g.add(barrel, collar, grip);
    this.prongs = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
      const p = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.2, 4).rotateX(-Math.PI / 2), mat);
      p.position.set(Math.cos(a) * 0.06, Math.sin(a) * 0.06, -0.22);
      g.add(p); this.prongs.push({ p, a });
    }
    this.muzzleGlow = glowSprite(0x8cf5e0, 0.16, 0.9); this.muzzleGlow.position.z = -0.3;
    g.add(this.muzzleGlow);
    g.scale.setScalar(0.72);
    g.position.set(0.24, -0.27, -0.62);
    g.rotation.set(0.16, 0.3, 0);
    this.emitter = g;
    this.emitterBase = g.position.clone();
    this.recoil = 0;
    this.camera.add(g);
  }

  // ── 카메라 AR ─────────────────────────────────────────
  async enableCamera() {
    if (this.video) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      const el = document.createElement('video');
      el.setAttribute('playsinline', ''); el.muted = true; el.srcObject = stream;
      await el.play();
      const tex = new THREE.VideoTexture(el);
      tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, color: 0xb9b6c6, depthTest: false, depthWrite: false }));
      plane.renderOrder = -900; plane.frustumCulled = false; plane.visible = false;
      this.camera.add(plane);
      this.video = { el, tex, plane, stream };
      this._fitVideo();
      return true;
    } catch { return false; }
  }

  disableCamera() {
    if (!this.video) return;
    this.video.stream.getTracks().forEach((t) => t.stop());
    this.camera.remove(this.video.plane);
    this.video.tex.dispose();
    this.video = null;
    this.setEnv('sim');
  }

  _fitVideo() {
    const v = this.video; if (!v) return;
    const D = 400;
    const H = 2 * D * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const W = H * this.camera.aspect;
    v.plane.position.set(0, 0, -D); v.plane.scale.set(W, H, 1);
    const va = (v.el.videoWidth || 16) / (v.el.videoHeight || 9), sa = this.camera.aspect;
    if (va > sa) { v.tex.repeat.set(sa / va, 1); v.tex.offset.set((1 - sa / va) / 2, 0); }
    else { v.tex.repeat.set(1, va / sa); v.tex.offset.set(0, (1 - va / sa) / 2); }
  }

  setEnv(env) {
    this.env = env === 'cam' && this.video ? 'cam' : 'sim';
    const cam = this.env === 'cam';
    this.simGroup.visible = !cam; this.sky.visible = !cam;
    if (this.video) this.video.plane.visible = cam;
    this.plaza.material.uniforms.uArOnly.value = cam ? 1 : 0;
    this.bloom = cam ? { strength: 0.7, radius: 0.5, threshold: 0.78 } : { strength: 0.9, radius: 0.55, threshold: 0.6 };
  }

  // ── 입력 ──────────────────────────────────────────────
  _bindInput() {
    const I = this.input;
    const live = () => this.active && this.running && !this.paused;
    I.on('press', (p) => {
      if (!live()) return;
      if (p.button === 2) { this._pressShield = true; this.setShield(true); return; }
      if (p.type === 'mouse' && !I.coarse) I.requestLock();
      this.fireDown();
      this._pressAim = true;
    });
    I.on('dragstart', () => { if (this._pressAim) { this._cancelCharge(); this._pressAim = false; } });
    I.on('release', (r) => {
      if (this._pressShield) { this._pressShield = false; this.setShield(false); return; }
      if (!this._pressAim) return;
      this._pressAim = false;
      if (!live() || r.cancelled || r.moved) { this._cancelCharge(); return; }
      this.fireUp();
    });
    I.on('lockdown', (b) => { if (!live()) return; if (b === 0) this.fireDown(); if (b === 2) this.setShield(true); });
    I.on('lockup', (b) => { if (b === 0 && live()) this.fireUp(); if (b === 2) this.setShield(false); });
    I.on('key', (code) => {
      if (!this.active) return;
      if (code === 'Escape' || code === 'KeyP') { if (this.hooks.onPause) this.hooks.onPause(); return; }
      if (!live()) return;
      if (code === 'KeyF' || code === 'Enter') this.fireDown();
      if (code === 'Space' || code === 'ShiftLeft') this.setShield(true);
      if (code === 'KeyA' || code === 'ArrowLeft') this.dodge(-1);
      if (code === 'KeyD' || code === 'ArrowRight') this.dodge(1);
    });
    I.on('keyup', (code) => {
      if (!this.active) return;
      if ((code === 'KeyF' || code === 'Enter') && live()) this.fireUp();
      if (code === 'Space' || code === 'ShiftLeft') this.setShield(false);
    });
    I.on('paddown', (b) => {
      if (!this.active) return;
      if (b === 'start') { if (this.hooks.onPause) this.hooks.onPause(); return; }
      if (!live()) return;
      if (b === 'rt' || b === 'a') this.fireDown();
      if (b === 'lt' || b === 'b') this.setShield(true);
      if (b === 'lb' || b === 'left') this.dodge(-1);
      if (b === 'rb' || b === 'right') this.dodge(1);
    });
    I.on('padup', (b) => {
      if (!this.active) return;
      if ((b === 'rt' || b === 'a') && live()) this.fireUp();
      if (b === 'lt' || b === 'b') this.setShield(false);
    });
    I.on('hidden', () => { if (this.active && this.running && this.hooks.onPause) this.hooks.onPause(); });
  }

  // ── 교전 시작 ─────────────────────────────────────────
  start({ species, ambush = false, hunter = false }) {
    if (this.cr) { this.scene.remove(this.cr.group); this.cr.dispose(); }
    const spec = SPECIES[species];
    this.spec = spec;
    this.cr = new Creature(species);
    this.scene.add(this.cr.group);
    this.cr.setDissolve(1);

    const S = this.state;
    this.p = {
      hp: S.hpMax(), hpMax: S.hpMax(), energy: BALANCE.energyMax, regenWait: 0,
      charging: false, chargeT: 0, shotWait: 0, shield: false, shieldBroken: 0,
      dodgeT: -1, dodgeDir: 0, dodgeVec: new V3(), dodgeWait: 0, offset: new V3(),
      shots: 0, hits: 0, crits: 0, dodges: 0, blocks: 0, dmgTaken: 0,
    };
    this.c = {
      hp: spec.hp, hpMax: spec.hp, stagger: 0,
      st: 'intro', t: 0, az: 0, azVel: 0.35 * spec.speed * (Math.random() < 0.5 ? -1 : 1), flipIn: 2.5,
      dist: (spec.dist[0] + spec.dist[1]) / 2, distT: spec.dist[1],
      attackIn: ambush ? 0.4 : 2.6, attackIdx: 0, attack: null, exposed: false, recoverFor: 0,
      from: new V3(), to: new V3(), volleyLeft: 0, volleyGap: 0, slamRing: -1, slamHit: false, lungeDone: false,
      flashT: 0, flinch: 0, bob: Math.random() * 6,
    };
    this.seal = null;
    this.ambush = ambush; this.hunter = hunter;
    this.elapsed = 0;
    this.running = true; this.paused = false;
    this.outcome = null; this.endT = 0;
    this.slow = 0;
    this.yaw = 0; this.pitch = spec.hover > 1.8 ? 0.12 : 0.0; this.dragYaw = 0;
    this._calibrated = false;
    this.particles.clear();
    this.particles.attract = null;
    for (const o of this.orbs) { o.on = false; o.g.visible = false; }
    for (const b of this.bolts) { b.on = false; b.mesh.visible = false; }
    this.plaza.material.uniforms.uGlowColor.value.set(spec.rim);
    this.plaza.material.uniforms.uRing.value = -1;
    this.plaza.material.uniforms.uRingA.value = 0;
    this.engine.fx.uDamage.value = 0;
    this._place(0);
    this.audio.play('emerge');
    this.state.see(species);
    this._hud();
  }

  enter() {
    this.active = true;
    SHARED.uFogDensity.value = 0.0085;
    SHARED.uCut.value = 0;
    this.input.mode = 'enc';
  }

  leave() {
    this.active = false;
    this.input.exitLock();
    this.setShield(false);
    this.engine.fx.uShield.value = 0; this.engine.fx.uDamage.value = 0;
    this.engine.timeScale = 1;
  }

  resize(w, h) {
    this.w = w; this.h = h;
    this.camera.aspect = w / h;
    this.camera.fov = h > w ? 66 : 56;
    this.distMul = h > w ? 0.8 : 1;       // 세로 화면에서는 더 가까이 다가옵니다
    this.camera.updateProjectionMatrix();
    const scale = h / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.particles.mat.uniforms.uScale.value = scale;
    this.dust.material.uniforms.uScale.value = scale;
    // 세로 화면에서는 이미터를 더 안쪽으로
    const portrait = h > w;
    this.emitterBase.set(portrait ? 0.17 : 0.4, portrait ? -0.37 : -0.27, -0.62);
    this._fitVideo();
  }

  // ── 요원 조작 ─────────────────────────────────────────
  fireDown() {
    if (!this.running || this.paused) return;
    if (this.seal) { this.trySeal(); return; }
    const p = this.p;
    if (p.charging) return;
    p.charging = true; p.chargeT = 0; p.chargeSound = false;
  }

  fireUp() {
    const p = this.p;
    if (!p || !p.charging) return;
    p.charging = false;
    if (!this.running || this.paused || this.seal) return;
    const k = clamp((p.chargeT - BALANCE.chargeMin) / (BALANCE.chargeFull - BALANCE.chargeMin), 0, 1);
    if (p.chargeT >= BALANCE.chargeMin && p.energy >= BALANCE.chargeCost) this._shoot(2.4 + k * 2.2, true);
    else this._shoot(1, false);
    p.chargeT = 0;
  }

  _cancelCharge() { if (this.p) { this.p.charging = false; this.p.chargeT = 0; } }

  setShield(on) {
    const p = this.p; if (!p) return;
    if (on && (!this.running || this.paused || p.shieldBroken > 0 || p.energy < 6 || this.seal)) return;
    if (on && !p.shield) this.audio.play('shield');
    p.shield = on;
  }

  dodge(dir) {
    const p = this.p;
    if (!this.running || this.paused || !p || p.dodgeWait > 0 || this.seal) return;
    p.dodgeT = 0; p.dodgeDir = dir; p.dodgeWait = BALANCE.dodgeCooldown;
    // 화면 기준 좌우로 미끄러집니다
    p.dodgeVec.set(Math.cos(this.yaw) * dir, 0, -Math.sin(this.yaw) * dir).multiplyScalar(BALANCE.dodgeDist);
    this.audio.play('dodge', { pan: dir * 0.6 });
    vibrate(12);
  }

  _muzzleWorld(out) { return this.muzzleGlow.getWorldPosition(out); }

  _shoot(mult, charged) {
    const p = this.p, c = this.c;
    if (p.shotWait > 0 && !charged) return;
    const cost = charged ? BALANCE.chargeCost : BALANCE.shotCost;
    if (p.energy < cost) { this.audio.play('deny'); if (this.hooks.onToast) this.hooks.onToast('에너지 부족'); return; }
    p.energy -= cost; p.regenWait = 0.45; p.shotWait = BALANCE.shotGap;
    p.shots += 1;
    this.recoil = charged ? 1 : 0.5;
    this.audio.play(charged ? 'charged' : 'shot');
    vibrate(charged ? [18, 30, 30] : 8);
    if (charged) this.engine.addShake(0.35);

    const origin = this.camera.getWorldPosition(this._v);
    const dir = this.camera.getWorldDirection(this._f);
    let best = null, bestD = Infinity;
    const test = (center, r, kind, ref) => {
      const d = raySphere(origin, dir, center, r);
      if (d !== null && d < bestD) { bestD = d; best = { kind, ref, d }; }
    };
    for (const o of this.orbs) if (o.on) test(o.g.position, 0.55, 'orb', o);
    const vulnerable = !['intro', 'subdued', 'sealed', 'fled'].includes(c.st);
    if (vulnerable) {
      const cr = this.cr;
      const body = cr.centerWorld(this._v2);
      const bodyHit = raySphere(origin, dir, body, this.spec.radius);
      for (let i = 0; i < cr.coreCount(); i++) {
        const cw = cr.coreWorld(i, this._v3);
        // 핵은 몸통에 가려져도 조준이 정확하면 맞습니다 (조준 보정)
        const d = raySphere(origin, dir, cw, cr.coreRadius(i) * 1.15);
        if (d !== null && d - 0.6 < bestD) { bestD = d - 0.6; best = { kind: 'core', d }; }
      }
      if (bodyHit !== null && bodyHit < bestD) { bestD = bodyHit; best = { kind: 'body', d: bodyHit }; }
    }
    const hitPoint = new V3().copy(origin).addScaledVector(dir, best ? best.d : 46);
    const bolt = this.bolts.find((b) => !b.on) || this.bolts[0];
    this._muzzleWorld(bolt.from);
    bolt.to.copy(hitPoint); bolt.t = 0; bolt.on = true; bolt.big = charged;
    bolt.dur = clamp(bolt.from.distanceTo(hitPoint) / 85, 0.045, 0.22);
    bolt.hit = best ? { ...best, mult, charged, point: hitPoint } : null;
    bolt.mesh.visible = true;
    if (!best) this.audio.play('miss');
  }

  _resolveHit(h) {
    const c = this.c, p = this.p;
    if (h.kind === 'orb') {
      const o = h.ref;
      if (!o.on) return;
      o.on = false; o.g.visible = false;
      this.particles.emit(o.g.position, EMBER, { n: 18, speed: 5, life: 0.5, size: 0.14 });
      this._flash(o.g.position, 0xffb090, 1.6, 0.18);
      this.audio.play('pop');
      p.hits += 1;
      if (this.hooks.onDamage) this.hooks.onDamage({ text: '격추', kind: 'info', at: this._screen(o.g.position) });
      return;
    }
    if (['intro', 'subdued', 'sealed', 'fled'].includes(c.st)) return;
    p.hits += 1;
    let dmg = BALANCE.shotDamage * this.state.damageMul() * h.mult;
    let crit = false;
    if (h.kind === 'core') {
      crit = true;
      dmg *= c.exposed ? 2.6 : 1.6;
      c.stagger += (c.exposed ? 9 : 16) * (h.charged ? 2.2 : 1);
      p.crits += 1;
      this.state.track('crit');
    }
    dmg = Math.round(dmg * (0.92 + Math.random() * 0.16));
    c.hp = Math.max(0, c.hp - dmg);
    c.flashT = crit ? 0.16 : 0.09;
    c.flinch = Math.min(1, c.flinch + (crit ? 0.6 : 0.25) * (h.charged ? 1.6 : 1));
    const rim = this.cr.mats.body.uniforms.uRim.value;
    this.particles.emit(h.point, crit ? BONE : rim, { n: crit ? 26 : 12, speed: crit ? 7 : 4.5, life: crit ? 0.7 : 0.45, size: crit ? 0.16 : 0.11, grav: 3 });
    this._flash(h.point, crit ? 0xffffff : rim.getHex(), crit ? 2.6 : 1.5, crit ? 0.22 : 0.14);
    this.audio.play(crit ? 'crit' : 'hit', { pan: clamp(-angDiff(this.yaw, c.az), -1, 1) });
    if (crit) vibrate(22);
    if (h.charged) this.engine.addShake(0.25);
    if (this.hooks.onDamage) this.hooks.onDamage({ text: String(dmg), kind: crit ? 'crit' : 'hit', at: this._screen(h.point) });
    if (c.hp <= 0) this._subdue();
    else if (c.stagger >= 100 && c.st !== 'stagger') this._setState('stagger');
  }

  _hurt(amount, how) {
    const p = this.p;
    if (!this.running || this.outcome) return;
    let dmg = amount;
    if (p.shield && p.shieldBroken <= 0) {
      dmg = Math.round(amount * (1 - this.state.shieldBlock()));
      p.energy = Math.max(0, p.energy - 14);
      p.blocks += 1;
      this.shieldMesh.material.uniforms.uHit.value = 1;
      this.audio.play('block');
      vibrate(16);
      if (this.hooks.onDamage) this.hooks.onDamage({ text: '방어', kind: 'info', at: { x: this.w / 2, y: this.h * 0.56 } });
    } else {
      this.audio.play('hurt');
      this.engine.fx.uDamage.value = 1;
      this.engine.addShake(how === 'slam' ? 0.9 : 0.7);
      vibrate([40, 30, 60]);
    }
    p.hp = Math.max(0, p.hp - dmg);
    p.dmgTaken += dmg;
    if (dmg > 0 && this.hooks.onDamage) this.hooks.onDamage({ text: `-${dmg}`, kind: 'hurt', at: { x: this.w / 2, y: this.h * 0.62 } });
    if (p.hp <= 0) this._finish('defeat');
    return dmg;
  }

  // ── 포식체 상태 ───────────────────────────────────────
  _setState(st, opts = {}) {
    const c = this.c;
    c.st = st; c.t = 0;
    if (st === 'roam') { c.exposed = false; c.attackIn = (2.0 + Math.random() * 1.8) / this.spec.speed; c.distT = lerp(this.spec.dist[0], this.spec.dist[1], Math.random()); }
    if (st === 'tele') {
      c.attack = opts.attack; c.exposed = false;
      this.audio.play(c.attack === 'slam' ? 'roar' : 'warn');
      vibrate(c.attack === 'slam' ? [30, 40, 30] : 14);
    }
    if (st === 'lunge') {
      c.from.copy(this.cr.group.position);
      // 요원이 서 있던 자리 바로 앞까지 파고듭니다
      const tx = 0, tz = 0;
      const dx = c.from.x - tx, dz = c.from.z - tz, d = Math.hypot(dx, dz) || 1;
      c.to.set(tx + (dx / d) * 2.0, c.from.y * 0.6 + (this.cr.grounded ? 0 : 0.5), tz + (dz / d) * 2.0);
      c.lungeDone = false;
      this.audio.play('roar', { pan: clamp(-angDiff(this.yaw, c.az), -1, 1) });
    }
    if (st === 'volley') { c.volleyLeft = this.spec.volley; c.volleyGap = 0.1; }
    if (st === 'slam') { c.slamRing = -1; c.slamHit = false; }
    if (st === 'recover') { c.exposed = !!opts.exposed; c.recoverFor = opts.time || 1.4; c.from.copy(this.cr.group.position); }
    if (st === 'stagger') {
      c.exposed = true; c.stagger = 0; c.recoverFor = 2.8;
      this.audio.play('perfect');
      if (this.hooks.onToast) this.hooks.onToast('무력화 — 핵이 드러났다');
      for (const o of this.orbs) if (o.on) { o.on = false; o.g.visible = false; }
    }
  }

  _subdue() {
    const c = this.c;
    c.st = 'subdued'; c.t = 0; c.exposed = true;
    for (const o of this.orbs) { o.on = false; o.g.visible = false; }
    this.setShield(false);
    this._cancelCharge();
    this.audio.play('subdue');
    this.state.track('subdue');
    if (this.hunter) this.state.track('hunter');
    this.engine.addShake(0.4);
    this.slow = 0.5;
    const w = this.state.sealWindow();
    this.seal = { t: 0, period: 1.3, r: 1, tries: 3, perfect: 0.07 * w, good: 0.17 * w, center: 0.32, ready: false, result: null };
    this.input.exitLock();
  }

  trySeal() {
    const s = this.seal;
    if (!s || !s.ready || s.lock > 0) return;
    const off = Math.abs(s.r - s.center);
    const pen = { C: 0, B: 0.06, A: 0.14, S: 0.22, X: 0.28 }[this.spec.rank];
    let chance, label;
    if (off <= s.perfect) { chance = 1; label = 'PERFECT'; }
    else if (off <= s.good) { chance = 0.78 - pen; label = 'GOOD'; }
    else { chance = 0.16; label = 'MISS'; }
    s.tries -= 1;
    const ok = Math.random() < chance;
    if (this.hooks.onDamage) this.hooks.onDamage({ text: label, kind: label === 'PERFECT' ? 'crit' : 'info', at: { x: this.w / 2, y: this.h * 0.36 } });
    if (ok) {
      s.result = label; s.ready = false;
      this.sealPerfect = label === 'PERFECT';
      this.c.st = 'sealed'; this.c.t = 0;
      this.audio.play('sealgood');
      vibrate([20, 40, 20, 40, 60]);
      this.particles.attract = { target: new V3(), force: 60 };
    } else {
      this.audio.play('sealbad');
      vibrate(30);
      this.c.flinch = 1;
      s.lock = 0.55;
      if (s.tries <= 0) { s.ready = false; this.c.st = 'fled'; this.c.t = 0; }
      else if (this.hooks.onToast) this.hooks.onToast(`봉인 실패 — ${s.tries}회 남음`);
    }
  }

  retreat() { if (this.running && !this.outcome) this._finish('retreat'); }

  _finish(outcome) {
    if (this.outcome) return;
    this.outcome = outcome; this.endT = 0;
    this.setShield(false);
    this._cancelCharge();
    this.seal = null;
    this.input.exitLock();
    if (outcome === 'defeat') this.audio.play('defeat');
  }

  _result() {
    const p = this.p;
    const acc = p.shots ? p.hits / p.shots : 0;
    const par = 22 + this.spec.hp / 11;
    let score = 100 - p.dmgTaken * 0.55 - Math.max(0, this.elapsed - par) * 0.7 + acc * 14 + (this.sealPerfect ? 6 : 0) - 14;
    if (this.outcome !== 'sealed') score -= 25;
    const grade = score >= 88 ? 'S' : score >= 70 ? 'A' : score >= 48 ? 'B' : 'C';
    return {
      outcome: this.outcome, species: this.spec.id, grade, time: this.elapsed, accuracy: acc,
      dmgTaken: p.dmgTaken, crits: p.crits, dodges: p.dodges, blocks: p.blocks, hunter: this.hunter, perfect: !!this.sealPerfect,
    };
  }

  // ── 프레임 ────────────────────────────────────────────
  update(dt, t, rawDt) {
    SHARED.uTime.value = t;
    const fx = this.engine.fx;
    fx.uDamage.value = Math.max(0, fx.uDamage.value - rawDt * 2.2);
    if (!this.cr) return;
    if (this.paused) { this.input.consumeLook(); return; }

    // 회피 성공 직후의 짧은 슬로모션
    if (this.slow > 0) { this.slow -= rawDt; this.engine.timeScale = this.slow > 0 ? 0.35 : 1; }

    this._updateView(dt);
    if (this.running && !this.outcome) { this.elapsed += dt; this._updatePlayer(dt); this._updateCreature(dt, t); }
    else if (this.outcome) this._updateEnd(dt);
    this._updateProjectiles(dt);
    this._updateFx(dt, t);
    this._hud();
  }

  _updateView(dt) {
    const I = this.input, p = this.p;
    const look = I.consumeLook();
    if (I.gyro.on && I.gyro.ready) {
      const f = this._f.set(0, 0, -1).applyQuaternion(I.gyro.q);
      const gy = Math.atan2(-f.x, -f.z);
      if (!this._calibrated) { this.gyroYaw0 = gy; this._calibrated = true; }
      this.dragYaw -= look.x;
      this.yaw = gy - this.gyroYaw0 + this.dragYaw;
      this.pitch = Math.asin(clamp(f.y, -1, 1));
      this._q.setFromAxisAngle(this._up, this.dragYaw - this.gyroYaw0);
      this.camera.quaternion.copy(I.gyro.q).premultiply(this._q);
    } else {
      this.yaw -= look.x;
      this.pitch = clamp(this.pitch - look.y, -1.0, 1.15);
      // 봉인 단계에서는 시선을 포식체 쪽으로 부드럽게 돌려 줍니다
      if (this.seal && this.cr) {
        const c = this.cr.centerWorld(this._sc), e = this.camera.position;
        this.yaw += angDiff(this.yaw, Math.atan2(-(c.x - e.x), -(c.z - e.z))) * Math.min(1, dt * 4);
        this.pitch = damp(this.pitch, Math.atan2(c.y - e.y, Math.hypot(c.x - e.x, c.z - e.z)), 4, dt);
      }
      this.camera.rotation.set(this.pitch, this.yaw, 0);
    }
    // 좌우 회피: 실제로 옆으로 미끄러져 시차가 생깁니다
    let k = 0;
    if (p && p.dodgeT >= 0) {
      p.dodgeT += dt;
      const a = p.dodgeT;
      k = a < 0.14 ? a / 0.14 : a < 0.42 ? 1 : a < 0.78 ? 1 - (a - 0.42) / 0.36 : 0;
      k = k * k * (3 - 2 * k);
      if (a >= 0.78) p.dodgeT = -1;
    }
    if (p) { p.offset.copy(p.dodgeVec).multiplyScalar(k); p.iframe = p.dodgeT >= 0.03 && p.dodgeT < 0.5; }
    const bob = Math.sin(this.engine.time * 1.7) * 0.012;
    this.camera.position.set(p ? p.offset.x : 0, EYE + bob, p ? p.offset.z : 0);
    if (!(I.gyro.on && I.gyro.ready) && p) this.camera.rotation.z = -p.dodgeDir * k * 0.07;
    this.sky.position.copy(this.camera.position);
    this.sky.material.uniforms.uLook.value.set(Math.sin(this.yaw) * 0.5, -0.4);
    this.dust.material.uniforms.uCenter.value.copy(this.camera.position);
  }

  _updatePlayer(dt) {
    const p = this.p;
    p.shotWait = Math.max(0, p.shotWait - dt);
    p.dodgeWait = Math.max(0, p.dodgeWait - dt);
    p.shieldBroken = Math.max(0, p.shieldBroken - dt);
    if (p.charging) {
      p.chargeT += dt;
      if (p.chargeT > BALANCE.chargeMin * 0.6 && !p.chargeSound && p.energy >= BALANCE.chargeCost) { p.chargeSound = true; this.audio.play('chargeup'); }
    }
    if (p.shield) {
      p.energy -= BALANCE.shieldDrain * dt; p.regenWait = 0.6;
      if (p.energy <= 0) { p.energy = 0; p.shield = false; p.shieldBroken = 1.4; this.audio.play('deny'); if (this.hooks.onToast) this.hooks.onToast('실드 과열'); }
    }
    p.regenWait -= dt;
    if (p.regenWait <= 0 && !p.charging) p.energy = Math.min(BALANCE.energyMax, p.energy + BALANCE.energyRegen * dt);
  }

  _place(t) {
    const c = this.c, cr = this.cr;
    const y = cr.grounded ? 0 : this.spec.hover + Math.sin(t * 1.4 + c.bob) * 0.16;
    const d = c.dist * (this.distMul || 1);
    cr.group.position.set(-Math.sin(c.az) * d, y, -Math.cos(c.az) * d);
  }

  _face() {
    const g = this.cr.group.position, p = this.camera.position;
    this.cr.group.rotation.y = Math.atan2(p.x - g.x, p.z - g.z);
  }

  _updateCreature(dt, t) {
    const c = this.c, cr = this.cr, a = cr.anim, spec = this.spec;
    c.t += dt;
    let tint = 0, aggro = 0.15, exposed = 0, swing = 0, walk = 0, subdued = 0;
    const eye = this.camera.position;
    const wide = this.input.gyro.on && this.input.gyro.ready;   // 자이로일 때만 360도로 돕니다

    switch (c.st) {
      case 'intro': {
        const k = clamp(c.t / (this.ambush ? 0.9 : 1.7), 0, 1);
        cr.setDissolve(1 - k);
        this._place(t);
        if (Math.random() < 0.6) this.particles.emit(this._v.copy(cr.group.position).setY(cr.grounded ? 0.2 : cr.group.position.y - 0.8), cr.mats.body.uniforms.uRim.value, { n: 2, speed: 1.2, life: 0.9, size: 0.1, grav: -2.5, spread: 1.4 });
        aggro = k;
        if (k >= 1) { cr.setDissolve(0); this._setState('roam'); if (this.ambush) c.attackIn = 0.35; }
        break;
      }
      case 'roam': {
        c.flipIn -= dt;
        if (c.flipIn <= 0) { c.flipIn = 1.8 + Math.random() * 2.6; if (Math.random() < 0.6) c.azVel *= -1; }
        const lim = wide ? Infinity : 1.25;
        if (Math.abs(c.az) > lim && Math.sign(c.azVel) === Math.sign(c.az)) c.azVel *= -1;
        c.az += c.azVel * dt * (0.8 + 0.4 * Math.sin(t * 0.9));
        c.dist = damp(c.dist, c.distT, 0.9, dt);
        this._place(t);
        walk = 1;
        c.attackIn -= dt;
        if (c.attackIn <= 0) {
          const attack = spec.attacks[c.attackIdx % spec.attacks.length]; c.attackIdx += 1;
          this._setState('tele', { attack });
        }
        break;
      }
      case 'tele': {
        const dur = TELE[c.attack];
        const k = clamp(c.t / dur, 0, 1);
        tint = k; aggro = 1;
        swing = c.attack === 'slam' ? k * 0.55 : c.attack === 'lunge' ? k * 0.5 : 0.2 + 0.2 * Math.sin(k * 20);
        this._place(t);
        if (c.attack === 'lunge') cr.group.position.y += cr.grounded ? 0 : -k * 0.3;
        if (k >= 1) this._setState(c.attack);
        break;
      }
      case 'lunge': {
        const k = clamp(c.t / 0.3, 0, 1);
        const e = k * k;
        cr.group.position.lerpVectors(c.from, c.to, e);
        tint = 1; aggro = 1; swing = 0.5 + k * 0.5; walk = 1;
        if (k >= 1 && !c.lungeDone) {
          c.lungeDone = true;
          const p = this.p;
          const lateral = Math.hypot(eye.x - 0, eye.z - 0);
          if (p.iframe || lateral > 1.0) {
            p.dodges += 1;
            this.state.track('dodge');
            this.audio.play('perfect');
            this.slow = 0.42;
            if (this.hooks.onDamage) this.hooks.onDamage({ text: '회피', kind: 'info', at: { x: this.w / 2, y: this.h * 0.56 } });
            this._setState('recover', { exposed: true, time: 2.7 });
          } else {
            this._hurt(spec.power * 1.5, 'lunge');
            this._setState('recover', { exposed: false, time: 1.0 });
          }
        }
        break;
      }
      case 'volley': {
        aggro = 1; tint = 0.5;
        this._place(t);
        c.volleyGap -= dt;
        swing = 0.3 + Math.max(0, c.volleyGap) * 1.5;
        if (c.volleyGap <= 0 && c.volleyLeft > 0) {
          c.volleyLeft -= 1; c.volleyGap = 0.36;
          this._launchOrb();
        }
        if (c.volleyLeft <= 0 && c.volleyGap <= -0.3) this._setState('recover', { exposed: true, time: 1.5 });
        break;
      }
      case 'slam': {
        aggro = 1;
        const k = clamp(c.t / 0.32, 0, 1);
        swing = 0.55 + k * 0.45; tint = 1 - k * 0.5;
        this._place(t);
        const u = this.plaza.material.uniforms;
        if (k >= 1 && c.slamRing < 0) {
          c.slamRing = 0.5;
          this.audio.play('slam');
          this.engine.addShake(0.6);
          this.particles.emit(this._v.copy(cr.group.position).setY(0.2), EMBER, { n: 40, speed: 7, life: 0.8, size: 0.16, grav: 5, spread: 1 });
        }
        if (c.slamRing >= 0) {
          c.slamRing += dt * 11;
          u.uRing.value = c.slamRing; u.uRingA.value = 1;
          const d = Math.hypot(cr.group.position.x - eye.x, cr.group.position.z - eye.z);
          if (!c.slamHit && c.slamRing >= d) {
            c.slamHit = true;
            const blocked = this.p.shield && this.p.shieldBroken <= 0;
            this._hurt(spec.power * 1.35, 'slam');
            this._setState('recover', { exposed: blocked, time: blocked ? 2.5 : 1.1 });
            if (blocked && this.hooks.onToast) this.hooks.onToast('충격파 방어 — 반격 기회');
          }
        }
        break;
      }
      case 'recover': {
        exposed = c.exposed ? 1 : 0; aggro = 0.3;
        // 원래 거리로 물러납니다
        const k = clamp(c.t / 0.7, 0, 1);
        this._v.set(-Math.sin(c.az) * c.dist * this.distMul, cr.grounded ? 0 : spec.hover, -Math.cos(c.az) * c.dist * this.distMul);
        cr.group.position.lerpVectors(c.from, this._v, k * k * (3 - 2 * k));
        if (c.t >= c.recoverFor) this._setState('roam');
        break;
      }
      case 'stagger': {
        exposed = 1;
        this._place(t);
        cr.group.position.y -= cr.grounded ? 0 : 0.35;
        cr.group.rotation.z = Math.sin(t * 22) * 0.04;
        if (c.t >= c.recoverFor) { cr.group.rotation.z = 0; this._setState('roam'); }
        break;
      }
      case 'subdued': {
        subdued = clamp(c.t / 0.7, 0, 1); exposed = 1;
        const y0 = cr.grounded ? 0 : spec.hover;
        cr.group.position.y = damp(cr.group.position.y, cr.grounded ? 0 : Math.max(1.0, y0 - 0.7), 3, dt);
        if (this.seal) {
          const s = this.seal;
          if (c.t > 0.8) s.ready = s.ready || s.result === null;
          s.t += dt; s.lock = Math.max(0, (s.lock || 0) - dt);
          s.r = 1 - ((s.t % s.period) / s.period);
        }
        break;
      }
      case 'sealed': {
        subdued = 1; exposed = 1;
        const k = clamp(c.t / 1.5, 0, 1);
        cr.setDissolve(k);
        cr.group.scale.setScalar(1 - k * 0.35);
        const target = this._muzzleWorld(this.particles.attract.target);
        cr.centerWorld(this._v);
        if (k < 0.9) this.particles.emit(this._v, Math.random() < 0.5 ? BONE : cr.mats.body.uniforms.uRim.value, { n: 5, speed: 2.5, life: 1.0, size: 0.13, drag: 0.6, spread: spec.radius });
        void target;
        if (c.t >= 1.9) { this.engine.fx.uFlash.value = 0.7; this._finish('sealed'); }
        break;
      }
      case 'fled': {
        const k = clamp(c.t / 1.0, 0, 1);
        cr.setDissolve(k);
        cr.group.position.y += dt * 2.5;
        if (k >= 1) this._finish('fled');
        break;
      }
      default: break;
    }

    if (c.st !== 'lunge') this._face();
    c.flashT = Math.max(0, c.flashT - dt);
    c.flinch = Math.max(0, c.flinch - dt * 3.2);
    cr.setFlash(c.flashT > 0 ? 0.75 : 0);
    cr.setTint(damp(cr.mats.shared.uTintAmt.value, tint, 12, dt));
    a.aggro = damp(a.aggro, aggro, 8, dt);
    a.exposed = damp(a.exposed, exposed, 9, dt);
    a.swing = damp(a.swing, swing, 16, dt);
    a.walk = damp(a.walk, walk, 6, dt);
    a.flinch = c.flinch;
    a.subdued = damp(a.subdued, subdued, 5, dt);
    cr.update(t * (0.9 + spec.speed * 0.25));
    cr.group.updateMatrixWorld(true);

    // 바닥 반사광과 충격파 고리
    const u = this.plaza.material.uniforms;
    u.uGlowPos.value.set(cr.group.position.x, 0, cr.group.position.z);
    u.uGlow.value = damp(u.uGlow.value, c.st === 'intro' ? 1.4 : c.st === 'fled' || c.st === 'sealed' ? 0 : 0.85 + tint * 0.8, 6, dt);
    if (c.st !== 'slam') u.uRingA.value = Math.max(0, u.uRingA.value - dt * 2.4);
    if (c.st !== 'slam' && u.uRingA.value > 0) u.uRing.value += dt * 11;
  }

  _launchOrb() {
    const o = this.orbs.find((x) => !x.on); if (!o) return;
    const cr = this.cr;
    cr.centerWorld(o.from);
    // 얼굴 바로 앞에서 터지도록 눈보다 조금 앞을 겨눕니다 (화면을 뒤덮지 않게)
    o.to.set(0, EYE - 0.05, 0);
    const dir = this._v.copy(o.to).sub(o.from).normalize();
    o.to.addScaledVector(dir, -1.0);
    o.side.crossVectors(dir, this._up).normalize();
    o.curve = (Math.random() * 2 - 1) * 2.2;
    o.rise = 0.6 + Math.random() * 1.2;
    o.s = 0; o.dur = (2.0 + Math.random() * 0.5) / (0.85 + this.spec.speed * 0.2);
    o.power = this.spec.power * 0.62;
    o.on = true; o.g.visible = true; o.g.position.copy(o.from);
    this.audio.play('orb', { pan: clamp(-angDiff(this.yaw, this.c.az), -1, 1) });
  }

  _updateProjectiles(dt) {
    for (const b of this.bolts) {
      if (!b.on) continue;
      b.t += dt;
      const k = clamp(b.t / b.dur, 0, 1);
      const len = Math.min(b.from.distanceTo(b.to) * 0.5, b.big ? 5 : 3);
      b.mesh.position.lerpVectors(b.from, b.to, k);
      b.mesh.lookAt(b.to);
      b.mesh.scale.set(b.big ? 3.2 : 1.3, b.big ? 3.2 : 1.3, len);
      b.mesh.material.opacity = 0.95;
      b.head.scale.setScalar(b.big ? 0.5 : 0.22);
      if (k >= 1) {
        b.on = false; b.mesh.visible = false;
        if (b.hit) this._resolveHit(b.hit);
      }
    }
    const eye = this.camera.position;
    for (const o of this.orbs) {
      if (!o.on) continue;
      o.s += dt / o.dur;
      const s = o.s, arc = Math.sin(Math.min(1, s) * Math.PI);
      o.g.position.lerpVectors(o.from, o.to, s).addScaledVector(o.side, arc * o.curve);
      o.g.position.y += arc * o.rise;
      o.ring.rotation.x += dt * 5; o.ring.rotation.y += dt * 3;
      const sc = 1 + Math.sin(this.engine.time * 14) * 0.12;
      o.g.scale.setScalar(sc * (0.75 + 0.25 * Math.min(1, s)));
      if (s >= 1) {
        o.on = false; o.g.visible = false;
        // 회피로 옆으로 비켜 있으면 맞지 않습니다
        const d = Math.hypot(eye.x, eye.z);
        if (this.running && !this.outcome) {
          this.particles.emit(o.g.position, EMBER, { n: 10, speed: 3.5, life: 0.4, size: 0.1 });
          if (d < 0.9 && !this.p.iframe) this._hurt(o.power, 'orb');
        }
      }
    }
  }

  _flash(pos, color, size, dur) {
    const f = this.flashes.find((x) => !x.on) || this.flashes[0];
    f.s.position.copy(pos); f.s.material.color.setHex(color); f.size = size; f.dur = dur; f.t = 0; f.on = true; f.s.visible = true;
  }

  _updateFx(dt, t) {
    this.particles.update(dt);
    for (const f of this.flashes) {
      if (!f.on) continue;
      f.t += dt; const k = f.t / f.dur;
      if (k >= 1) { f.on = false; f.s.visible = false; continue; }
      f.s.scale.setScalar(f.size * (0.5 + k)); f.s.material.opacity = 1 - k;
    }
    for (const s of this.shards) { s.rotation.y += dt * 0.4; s.position.y += Math.sin(t * 0.8 + s.position.x) * 0.002; }
    const p = this.p;
    // 이미터: 반동과 차지 표현
    this.recoil = Math.max(0, this.recoil - dt * 5);
    const charge = p && p.charging ? clamp((p.chargeT - BALANCE.chargeMin * 0.5) / (BALANCE.chargeFull - BALANCE.chargeMin * 0.5), 0, 1) : 0;
    this.emitter.position.copy(this.emitterBase);
    this.emitter.position.z += this.recoil * 0.09;
    this.emitter.position.y += Math.sin(t * 1.9) * 0.004 - this.recoil * 0.012;
    this.emitter.rotation.x = 0.16 + this.recoil * 0.2;
    this.emitter.position.x += (Math.random() - 0.5) * charge * 0.004;
    for (const pr of this.prongs) {
      const r = 0.06 + charge * 0.035;
      pr.p.position.set(Math.cos(pr.a + t * (1 + charge * 9)) * r, Math.sin(pr.a + t * (1 + charge * 9)) * r, -0.22);
    }
    this.muzzleGlow.scale.setScalar(0.12 + charge * 0.42 + this.recoil * 0.3);
    this.muzzleGlow.material.color.setHex(charge > 0.98 ? 0xffffff : 0x8cf5e0);
    // 실드
    const su = this.shieldMesh.material.uniforms;
    su.uOn.value = damp(su.uOn.value, p && p.shield ? 1 : 0, 14, dt);
    su.uHit.value = Math.max(0, su.uHit.value - dt * 4);
    this.shieldMesh.visible = su.uOn.value > 0.01;
    this.engine.fx.uShield.value = su.uOn.value;
    this.engine.fx.uFlash.value = Math.max(0, this.engine.fx.uFlash.value - dt * 1.6);
  }

  _updateEnd(dt) {
    this.endT += dt;
    const c = this.c;
    if (this.outcome === 'defeat' || this.outcome === 'retreat') {
      this.engine.fx.uFade.value = clamp(this.endT / 0.9, 0, 1);
      if (this.outcome === 'defeat') this.engine.fx.uDamage.value = 0.6;
    }
    if (c && this.cr) this.cr.update(this.engine.time);
    const wait = this.outcome === 'sealed' ? 0.5 : 1.0;
    if (this.endT >= wait && this.running) {
      this.running = false;
      this.engine.timeScale = 1;
      if (this.hooks.onFinish) this.hooks.onFinish(this._result());
    }
  }

  _screen(world) {
    const v = this._v3.copy(world).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h };
  }

  // UI가 매 프레임 읽는 값
  _hud() {
    const h = this.hud, c = this.c, p = this.p, cr = this.cr;
    if (!c || !p) return;
    h.state = c.st; h.name = this.spec.name; h.rank = this.spec.rank; h.code = this.spec.code;
    h.cHp = c.hp; h.cHpMax = c.hpMax; h.stagger = clamp(c.stagger / 100, 0, 1);
    h.hp = p.hp; h.hpMax = p.hpMax; h.energy = p.energy / BALANCE.energyMax;
    h.charge = p.charging ? clamp((p.chargeT - BALANCE.chargeMin * 0.5) / (BALANCE.chargeFull - BALANCE.chargeMin * 0.5), 0, 1) : 0;
    h.shield = p.shield; h.shieldBroken = p.shieldBroken > 0; h.dodgeReady = p.dodgeWait <= 0;
    h.exposed = c.exposed && ['recover', 'stagger'].includes(c.st);
    h.warn = c.st === 'tele' ? { type: c.attack, k: clamp(c.t / TELE[c.attack], 0, 1) } : c.st === 'volley' ? { type: 'volley', k: 1 } : c.st === 'slam' && !c.slamHit ? { type: 'slam', k: 1 } : null;
    h.time = this.elapsed; h.env = this.env; h.outcome = this.outcome;
    h.yaw = this.yaw; h.pitch = this.pitch;

    this.camera.updateMatrixWorld();
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
    const center = cr.centerWorld(this._hc);
    const camPos = this.camera.getWorldPosition(this._v2);
    const to = this._v3.copy(center).sub(camPos);
    const dist = to.length();
    const fwd = this.camera.getWorldDirection(this._f);
    const ang = Math.acos(clamp(to.dot(fwd) / (dist || 1), -1, 1));
    h.dist = dist;
    h.lock = clamp(1 - ang / 0.42, 0, 1);
    h.onTarget = raySphere(camPos, fwd, center, this.spec.radius) !== null && !['intro', 'sealed', 'fled'].includes(c.st);
    h.onCore = false;
    if (h.onTarget || h.lock > 0.5) {
      for (let i = 0; i < cr.coreCount(); i++) {
        if (raySphere(camPos, fwd, cr.coreWorld(i, this._v3), cr.coreRadius(i) * 1.15) !== null) { h.onCore = true; break; }
      }
    }
    h.bearing = angDiff(this.yaw, c.az);      // +면 왼쪽
    // 이름표와 화면 밖 화살표
    const top = this._v3.copy(cr.group.position); top.y += cr.topY() + 0.35;
    const local = this._v.copy(top).applyMatrix4(this.camera.matrixWorldInverse);
    const ndc = top.project(this.camera);
    const on = local.z < 0 && Math.abs(ndc.x) < 0.92 && ndc.y < 0.9 && ndc.y > -0.9;
    h.tag = { on: on && !['sealed', 'fled'].includes(c.st), x: (ndc.x * 0.5 + 0.5) * this.w, y: (-ndc.y * 0.5 + 0.5) * this.h };
    const cl = this._v.copy(center).applyMatrix4(this.camera.matrixWorldInverse);
    const cn = this._v3.copy(center).project(this.camera);
    const visible = cl.z < 0 && Math.abs(cn.x) < 0.95 && Math.abs(cn.y) < 0.95;
    h.arrow = visible || ['sealed', 'fled'].includes(c.st) ? null : { angle: Math.atan2(cl.x, cl.y) };
    h.center = { on: visible, x: (cn.x * 0.5 + 0.5) * this.w, y: (-cn.y * 0.5 + 0.5) * this.h };
    h.seal = this.seal ? { r: this.seal.r, center: this.seal.center, perfect: this.seal.perfect, good: this.seal.good, tries: this.seal.tries, ready: this.seal.ready && !(this.seal.lock > 0) } : null;
  }
}

function raySphere(o, d, c, r) {
  const lx = c.x - o.x, ly = c.y - o.y, lz = c.z - o.z;
  const tca = lx * d.x + ly * d.y + lz * d.z;
  if (tca < 0) return null;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  if (d2 > r * r) return null;
  return tca - Math.sqrt(r * r - d2);
}

function lerp(a, b, t) { return a + (b - a) * t; }
