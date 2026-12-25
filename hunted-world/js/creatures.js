// 포식체 7종의 3D 모델. 외부 모델 파일 없이 기본 도형을 조립하고, 매 프레임 관절을 움직입니다.
// 모든 개체는 +Z를 정면으로 봅니다. update(t, a)의 a는 { aggro, exposed, swing, flinch, walk, subdued } (0..1).
//
// 용량 원칙: 몬스터는 three.js 도형과 셰이더로만 만듭니다. 이미지·모델 파일을 쓰지 않습니다.
// 형상 데이터는 아래 GEO(기본 도형 13개)와 TUBES(곡선 관 캐시)에 한 번만 만들어 두고,
// 몇 마리를 소환하든 모든 개체가 같은 버퍼를 함께 씁니다. 개체마다 새로 만드는 것은 재질뿐입니다.
// 새 종을 추가할 때도 빌더 안에서 new THREE.*Geometry를 부르지 말고 GEO와 tube()만 쓰세요.
import { SPECIES } from './data.js';
import { creatureMaterials, NOISE } from './fx.js';

const THREE = window.THREE;
const V3 = THREE.Vector3;

const up0 = (g) => g.translate(0, 0.5, 0);
const GEO = {
  octa: new THREE.OctahedronGeometry(1, 0),
  octa0: new THREE.OctahedronGeometry(1, 0).translate(0, 1, 0),     // 밑동이 원점인 날
  ico: new THREE.IcosahedronGeometry(1, 0),
  ico1: new THREE.IcosahedronGeometry(1, 1),
  tetra: new THREE.TetrahedronGeometry(1, 0),
  spike: up0(new THREE.ConeGeometry(1, 1, 4, 1)),                   // 밑면 y=0, 끝 y=1
  spike6: up0(new THREE.ConeGeometry(1, 1, 6, 1)),
  prism: up0(new THREE.CylinderGeometry(1, 1, 1, 6, 1)),
  box0: up0(new THREE.BoxGeometry(1, 1, 1)),
  box: new THREE.BoxGeometry(1, 1, 1),
  dome: new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2),
  torus: new THREE.TorusGeometry(1, 0.045, 5, 30),
  plane: new THREE.PlaneGeometry(1, 1),
};

function mesh(geo, mat, { s = 1, p = null, r = null } = {}) {
  const m = new THREE.Mesh(geo, mat);
  if (typeof s === 'number') m.scale.setScalar(s); else m.scale.set(s[0], s[1], s[2]);
  if (p) m.position.set(p[0], p[1], p[2]);
  if (r) m.rotation.set(r[0], r[1], r[2]);
  return m;
}

function group(p = null, r = null) {
  const g = new THREE.Group();
  if (p) g.position.set(p[0], p[1], p[2]);
  if (r) g.rotation.set(r[0], r[1], r[2]);
  return g;
}

// 끝으로 갈수록 가늘어지는 곡선 관 (뿔, 갈비뼈)
function taperedTube(points, r0, r1, sides = 5, segs = 10) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new V3(p[0], p[1], p[2])));
  const geo = new THREE.TubeGeometry(curve, segs, 1, sides, false);
  const pos = geo.attributes.position;
  const v = new V3(), c = new V3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const rad = r0 + (r1 - r0) * (i / segs);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(rad).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  return geo;
}

// 관 형상은 처음 한 번만 만들어 캐시합니다. 좌우 대칭 쌍은 같은 형상을 x축으로 뒤집어 씁니다.
const TUBES = new Map();
function tube(mat, points, r0, r1, sides, segs, mirror = false) {
  const key = `${points.join(';')}|${r0}|${r1}|${sides}|${segs}`;
  let geo = TUBES.get(key);
  if (!geo) { geo = taperedTube(points, r0, r1, sides, segs); TUBES.set(key, geo); }
  const m = new THREE.Mesh(geo, mat);
  if (mirror) m.scale.x = -1;
  return m;
}

// 지금 메모리에 올라 있는 몬스터 형상의 총량 (개발용 점검)
export function creatureGeometryStats() {
  const all = [...Object.values(GEO), ...TUBES.values()];
  let vertices = 0, bytes = 0;
  for (const g of all) {
    vertices += g.attributes.position.count;
    for (const a of Object.values(g.attributes)) bytes += a.array.byteLength;
    if (g.index) bytes += g.index.array.byteLength;
  }
  return { geometries: all.length, vertices, bytes };
}

// 위아래가 뾰족한 육각 결정
function crystal(mat, h, rad) {
  const g = group();
  g.add(mesh(GEO.prism, mat, { s: [rad, h, rad] }));
  g.add(mesh(GEO.spike6, mat, { s: [rad, rad * 1.7, rad], p: [0, h, 0] }));
  g.add(mesh(GEO.spike6, mat, { s: [rad, rad * 1.1, rad], r: [Math.PI, 0, 0] }));
  return g;
}

const sin = Math.sin, cos = Math.cos, PI = Math.PI;
const lerp = (a, b, t) => a + (b - a) * t;

// ── 위습: 떠도는 잔불 ─────────────────────────────────────
function buildWisp(m) {
  const root = group();
  const core = mesh(GEO.ico, m.core, { s: 0.27 });
  const halo = mesh(GEO.octa, m.glow, { s: [0.44, 0.58, 0.44] });
  root.add(core, halo);
  const petals = [];
  for (let i = 0; i < 6; i++) {
    for (const row of [-1, 1]) {
      const yaw = group(null, [0, (i / 6) * PI * 2 + (row > 0 ? PI / 6 : 0), 0]);
      const tilt = group();
      const blade = mesh(GEO.octa, m.body, { s: [0.1, 0.34, 0.055], p: [0, 0, 0.44] });
      tilt.add(blade); yaw.add(tilt); root.add(yaw);
      petals.push({ tilt, blade, row });
    }
  }
  const ringA = group(), ringB = group(null, [0.9, 0, 0.4]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    ringA.add(mesh(GEO.tetra, m.body, { s: 0.085, p: [cos(a) * 0.86, sin(i * 2.1) * 0.06, sin(a) * 0.86], r: [a, a * 2, 0] }));
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * PI * 2;
    ringB.add(mesh(GEO.octa, m.glow, { s: [0.05, 0.13, 0.05], p: [cos(a) * 1.08, 0, sin(a) * 1.08], r: [0, -a, PI / 2] }));
  }
  root.add(ringA, ringB);
  const tail = [];
  for (let i = 0; i < 7; i++) {
    const bead = mesh(i % 2 ? GEO.octa : GEO.ico, i < 2 ? m.body : m.glow, { s: 0.15 * (1 - i * 0.12), p: [0, -0.52 - i * 0.2, 0] });
    root.add(bead); tail.push(bead);
  }
  return {
    root, cores: [{ node: core, r: 0.3 }], center: new V3(0, 0, 0),
    update(t, a) {
      const open = lerp(0.28, 1.0, a.exposed) + sin(t * 2.4) * 0.07;
      for (const p of petals) {
        p.tilt.rotation.x = p.row * lerp(0.55, 0.9, a.exposed);
        p.blade.position.z = 0.38 + open * 0.24;
        p.blade.rotation.x = p.row * open * 0.5;
      }
      const spin = 0.9 + a.aggro * 1.8;
      ringA.rotation.y = t * spin; ringA.rotation.x = sin(t * 0.7) * 0.25;
      ringB.rotation.y = -t * spin * 0.7;
      core.scale.setScalar(0.27 * (1 + sin(t * 5) * 0.06 + a.exposed * 0.25));
      core.rotation.y = t * 1.3; core.rotation.x = t * 0.8;
      halo.rotation.y = -t * 0.6;
      tail.forEach((b, i) => {
        b.position.x = sin(t * 2.2 - i * 0.6) * 0.045 * i;
        b.position.z = cos(t * 1.7 - i * 0.5) * 0.04 * i - a.aggro * 0.05 * i;
        b.rotation.y = t + i;
      });
      root.rotation.z = sin(t * 1.1) * 0.06 + a.flinch * 0.35;
    },
  };
}

// ── 쉐이드 하운드: 네 발 추적자 ───────────────────────────
function buildHound(m) {
  const root = group();
  const body = group([0, 0.74, 0]);
  root.add(body);
  body.add(mesh(GEO.octa, m.body, { s: [0.3, 0.34, 0.44], p: [0, 0.02, 0.28] }));
  body.add(mesh(GEO.octa, m.body, { s: [0.23, 0.25, 0.56], p: [0, 0.0, -0.14] }));
  body.add(mesh(GEO.octa, m.body, { s: [0.22, 0.26, 0.32], p: [0, -0.02, -0.56] }));
  const core = mesh(GEO.ico, m.core, { s: 0.15, p: [0, -0.03, 0.3] });
  body.add(core);
  const ribs = [];
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const pivot = group([sx * 0.1, 0.24, 0.12 + i * 0.15]);
      pivot.add(mesh(GEO.spike, m.body, { s: [0.035, 0.44, 0.07], r: [PI, 0, 0] }));
      body.add(pivot); ribs.push({ pivot, sx });
    }
  }
  for (let i = 0; i < 7; i++) {
    const z = 0.36 - i * 0.16;
    body.add(mesh(GEO.spike, m.body, { s: [0.035, 0.15 + sin(i * 0.9) * 0.07 + 0.05, 0.05], p: [0, 0.2 - i * 0.005, z], r: [-0.45, 0, 0] }));
  }
  const neck = group([0, 0.12, 0.56], [-0.35, 0, 0]);
  neck.add(mesh(GEO.octa, m.body, { s: [0.13, 0.15, 0.24], p: [0, 0.04, 0.12] }));
  body.add(neck);
  const head = group([0, 0.14, 0.34]);
  neck.add(head);
  head.add(mesh(GEO.spike, m.body, { s: [0.16, 0.46, 0.13], r: [PI / 2, 0, 0] }));
  head.add(mesh(GEO.octa, m.body, { s: [0.17, 0.13, 0.2], p: [0, 0.03, -0.03] }));
  const jaw = group([0, -0.05, 0.02]);
  jaw.add(mesh(GEO.spike, m.body, { s: [0.1, 0.36, 0.045], r: [PI / 2, 0, 0] }));
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) {
    jaw.add(mesh(GEO.spike, m.glow, { s: [0.012, 0.05, 0.012], p: [sx * (0.07 - i * 0.02), 0.02, 0.08 + i * 0.08] }));
  }
  head.add(jaw);
  const eyes = [];
  for (const sx of [-1, 1]) {
    head.add(mesh(GEO.spike, m.body, { s: [0.045, 0.32, 0.04], p: [sx * 0.11, 0.09, -0.08], r: [-1.05, 0, sx * -0.3] }));
    const eye = mesh(GEO.octa, m.core, { s: [0.035, 0.022, 0.065], p: [sx * 0.085, 0.04, 0.17], r: [0, sx * 0.3, 0] });
    head.add(eye); eyes.push(eye);
  }
  const tail = [];
  let parent = group([0, 0.05, -0.82], [-1.9, 0, 0]);
  body.add(parent);
  for (let i = 0; i < 6; i++) {
    const seg = group(i ? [0, 0.2, 0] : null);
    seg.add(mesh(GEO.spike, i > 3 ? m.glow : m.body, { s: [0.05 * (1 - i * 0.13), 0.24, 0.05 * (1 - i * 0.13)] }));
    parent.add(seg); tail.push(seg); parent = seg;
  }
  const legs = [];
  for (const [sx, z, ph] of [[-1, 0.3, 0], [1, 0.3, PI], [-1, -0.52, PI], [1, -0.52, 0]]) {
    const hip = group([sx * 0.2, -0.06, z]);
    hip.add(mesh(GEO.spike, m.body, { s: [0.085, 0.42, 0.1], r: [PI, 0, 0] }));
    const knee = group([0, -0.36, 0]);
    knee.add(mesh(GEO.spike, m.body, { s: [0.052, 0.42, 0.052], r: [PI, 0, 0] }));
    knee.add(mesh(GEO.octa, m.body, { s: [0.07, 0.03, 0.11], p: [0, -0.4, 0.05] }));
    hip.add(knee); body.add(hip);
    legs.push({ hip, knee, ph, front: z > 0 });
  }
  return {
    root, cores: [{ node: core, r: 0.26 }, { node: eyes[0], r: 0.1 }], center: new V3(0, 0.74, 0),
    update(t, a) {
      const w = 7 + a.aggro * 5;
      const walk = a.walk;
      for (const l of legs) {
        const s = sin(t * w + l.ph);
        l.hip.rotation.x = (l.front ? -0.28 : 0.2) + s * 0.5 * walk;
        l.knee.rotation.x = (l.front ? 0.55 : -0.5) + Math.max(0, cos(t * w + l.ph)) * (l.front ? 0.55 : -0.5) * walk;
      }
      const crouch = a.aggro * 0.1 + a.swing * 0.12 + a.subdued * 0.3;
      body.position.y = 0.74 - crouch + sin(t * w * 2) * 0.018 * walk + sin(t * 1.8) * 0.012;
      body.rotation.x = a.aggro * 0.12 - a.swing * 0.25 + a.flinch * -0.3 + a.subdued * 0.2;
      neck.rotation.x = -0.35 - a.aggro * 0.25 + sin(t * 1.3) * 0.06 + a.subdued * 0.7;
      head.rotation.y = sin(t * 0.9) * 0.18 * (1 - a.aggro);
      jaw.rotation.x = 0.1 + a.aggro * 0.3 + a.swing * 0.55 + Math.max(0, sin(t * 3)) * 0.06;
      for (const r of ribs) r.pivot.rotation.z = r.sx * (-0.55 - a.exposed * 0.95);
      tail.forEach((s, i) => { s.rotation.x = 0.22 + sin(t * 2.6 - i * 0.7) * 0.12; s.rotation.z = sin(t * 3.1 - i * 0.8) * (0.16 + a.aggro * 0.2); });
    },
  };
}

// ── 러커: 해파리형 ───────────────────────────────────────
function buildLurker(m) {
  const root = group();
  const bell = group();
  root.add(bell);
  bell.add(mesh(GEO.dome, m.body, { s: [0.86, 0.62, 0.86] }));
  bell.add(mesh(GEO.dome, m.glow, { s: [0.97, 0.7, 0.97], p: [0, -0.02, 0] }));
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * PI * 2;
    bell.add(mesh(GEO.spike, i % 2 ? m.body : m.glow, { s: [0.05, 0.2 + (i % 3) * 0.06, 0.05], p: [cos(a) * 0.82, 0.02, sin(a) * 0.82], r: [PI, 0, 0] }));
  }
  const core = mesh(GEO.ico1, m.core, { s: 0.25, p: [0, 0.14, 0] });
  root.add(core);
  const organs = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * PI * 2;
    const o = mesh(GEO.octa, m.core, { s: [0.06, 0.1, 0.06], p: [cos(a) * 0.34, 0.06, sin(a) * 0.34] });
    root.add(o); organs.push(o);
  }
  const tendrils = [];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * PI * 2;
    const long = k % 3 === 0;
    const base = group([sin(a) * (long ? 0.3 : 0.56), 0.0, cos(a) * (long ? 0.3 : 0.56)], [0, a, 0]);
    root.add(base);
    const segs = [];
    let parent = base;
    const n = long ? 9 : 6;
    for (let i = 0; i < n; i++) {
      const seg = group(i ? [0, -0.27, 0] : null);
      const w = 0.04 * (1 - i / (n + 2));
      seg.add(mesh(GEO.box0, i > n - 3 ? m.glow : m.body, { s: [w, 0.29, w], r: [PI, 0, 0] }));
      parent.add(seg); segs.push(seg); parent = seg;
    }
    if (long) parent.add(mesh(GEO.octa, m.core, { s: [0.055, 0.09, 0.055], p: [0, -0.34, 0] }));
    tendrils.push({ segs, ph: k * 1.7, long });
  }
  return {
    root, cores: [{ node: core, r: 0.33 }], center: new V3(0, 0.05, 0),
    update(t, a) {
      const beat = sin(t * 2.3);
      bell.scale.set(1 - beat * 0.06, 1 + beat * 0.09 + a.exposed * 0.25, 1 - beat * 0.06);
      bell.position.y = a.exposed * 0.22;
      root.rotation.z = sin(t * 0.8) * 0.07 + a.flinch * 0.4;
      root.rotation.x = cos(t * 0.6) * 0.05 - a.swing * 0.5 + a.subdued * 0.3;
      core.scale.setScalar(0.25 * (1 + sin(t * 4.4) * 0.07));
      core.rotation.y = t * 0.8;
      organs.forEach((o, i) => { o.rotation.y = t * 2 + i; });
      for (const td of tendrils) {
        td.segs.forEach((s, i) => {
          const flare = i === 0 ? -(0.12 + a.aggro * 0.7 + a.swing * 0.6) * (td.long ? 0.5 : 1) : 0;
          s.rotation.x = flare + sin(t * 2.3 - i * 0.62 + td.ph) * (0.16 + i * 0.015) + (i > 0 ? a.aggro * 0.1 : 0);
          s.rotation.z = cos(t * 1.9 - i * 0.5 + td.ph) * 0.12;
        });
      }
    },
  };
}

// ── 스파이어: 결정 군체 ──────────────────────────────────
function buildSpire(m) {
  const root = group();
  const core = mesh(GEO.octa, m.core, { s: [0.28, 0.46, 0.28] });
  root.add(core);
  root.add(mesh(GEO.octa, m.glow, { s: [0.4, 0.62, 0.4] }));
  const shell = [];
  const H = [1.25, 0.9, 1.5, 1.0, 1.35, 0.8];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2 + 0.3;
    const yaw = group([0, -0.72, 0], [0, a, 0]);
    const lean = group([0, 0, 0.5]);
    lean.add(crystal(m.body, H[i], 0.2 + (i % 2) * 0.05));
    yaw.add(lean); root.add(yaw);
    shell.push({ lean, i });
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * PI * 2 + 0.8;
    const c = crystal(m.body, 0.5 + (i % 2) * 0.25, 0.13);
    c.position.set(cos(a) * 0.3, -0.75, sin(a) * 0.3);
    c.rotation.set(PI + sin(a) * 0.25, 0, cos(a) * 0.25);
    root.add(c);
  }
  const arms = [];
  for (const sx of [-1, 1]) {
    const shoulder = group([sx * 1.02, 0.36, 0]);
    shoulder.add(mesh(GEO.ico, m.body, { s: [0.36, 0.3, 0.33] }));
    const arm = group();
    [[0, 0.95, 0.17, 0], [0.16, 0.7, 0.12, 0.35], [-0.14, 0.6, 0.11, -0.4]].forEach(([x, h, rad, rz]) => {
      const c = crystal(m.body, h, rad);
      c.position.set(x * sx, -0.1, 0.05);
      c.rotation.set(PI, 0, rz * sx);
      arm.add(c);
    });
    arm.add(mesh(GEO.octa, m.glow, { s: [0.1, 0.2, 0.1], p: [0, -1.25, 0.05] }));
    shoulder.add(arm); root.add(shoulder);
    arms.push({ shoulder, arm, sx });
  }
  const rocks = group();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * PI * 2;
    rocks.add(mesh(i % 2 ? GEO.ico : GEO.tetra, i % 3 ? m.body : m.glow, { s: 0.07 + (i % 4) * 0.035, p: [cos(a) * 1.62, sin(i * 1.7) * 0.5, sin(a) * 1.62], r: [a, a * 1.3, 0] }));
  }
  root.add(rocks);
  return {
    root, cores: [{ node: core, r: 0.36 }], center: new V3(0, 0, 0),
    update(t, a) {
      for (const s of shell) {
        s.lean.position.z = 0.5 + a.exposed * 0.42 + sin(t * 1.2 + s.i) * 0.02;
        s.lean.rotation.x = 0.22 + a.exposed * 0.5 + sin(t * 0.9 + s.i * 2) * 0.02;
      }
      core.rotation.y = t * 0.9;
      core.scale.set(0.28, 0.46 * (1 + sin(t * 3.6) * 0.05), 0.28);
      rocks.rotation.y = t * 0.35; rocks.rotation.z = sin(t * 0.4) * 0.08;
      const raise = Math.min(1, a.swing * 1.7);
      const drop = Math.max(0, a.swing - 0.6) / 0.4;
      for (const ar of arms) {
        ar.shoulder.position.y = 0.36 + sin(t * 1.4 + ar.sx) * 0.05 + raise * 0.5 - drop * 1.0;
        ar.arm.rotation.z = ar.sx * (0.12 + raise * 1.9 - drop * 1.9 + a.aggro * 0.2);
        ar.arm.rotation.x = -a.aggro * 0.25 - drop * 0.4;
        ar.shoulder.rotation.y = sin(t * 0.7) * 0.1;
      }
      root.rotation.z = sin(t * 0.6) * 0.03 + a.flinch * 0.22;
      root.rotation.x = -a.swing * 0.12 + a.subdued * 0.25;
    },
  };
}

// ── 리버: 사마귀형 사냥꾼 ─────────────────────────────────
function buildReaver(m) {
  const root = group();
  const body = group([0, 1.28, 0]);
  root.add(body);
  body.add(mesh(GEO.octa, m.body, { s: [0.2, 0.25, 0.66], p: [0, -0.14, -0.56], r: [0.38, 0, 0] }));
  body.add(mesh(GEO.octa, m.glow, { s: [0.12, 0.1, 0.5], p: [0, -0.02, -0.62], r: [0.38, 0, 0] }));
  const thorax = group([0, 0.0, 0], [0.28, 0, 0]);
  body.add(thorax);
  thorax.add(mesh(GEO.octa, m.body, { s: [0.2, 0.48, 0.22], p: [0, 0.24, 0] }));
  const core = mesh(GEO.ico, m.core, { s: 0.13, p: [0, 0.24, 0.15] });
  thorax.add(core);
  const plates = [];
  for (const sx of [-1, 1]) {
    const pv = group([sx * 0.05, 0.5, 0.17]);
    pv.add(mesh(GEO.spike, m.body, { s: [0.11, 0.5, 0.035], r: [PI, 0, 0] }));
    thorax.add(pv); plates.push({ pv, sx });
  }
  const neck = group([0, 0.66, 0.02], [0.35, 0, 0]);
  neck.add(mesh(GEO.box0, m.body, { s: [0.055, 0.3, 0.055] }));
  thorax.add(neck);
  const head = group([0, 0.36, 0], [-0.45, 0, 0]);
  neck.add(head);
  head.add(mesh(GEO.spike, m.body, { s: [0.2, 0.32, 0.1], r: [PI, 0, 0] }));
  head.add(mesh(GEO.octa, m.body, { s: [0.2, 0.07, 0.1] }));
  const eyes = [];
  for (const sx of [-1, 1]) {
    const eye = mesh(GEO.octa, m.core, { s: [0.075, 0.1, 0.045], p: [sx * 0.135, -0.05, 0.05], r: [0, sx * 0.5, sx * -0.4] });
    head.add(eye); eyes.push(eye);
    head.add(mesh(GEO.spike, m.glow, { s: [0.012, 0.55, 0.012], p: [sx * 0.06, 0.04, 0], r: [-0.7, 0, sx * -0.35] }));
    head.add(mesh(GEO.spike, m.body, { s: [0.022, 0.15, 0.022], p: [sx * 0.045, -0.26, 0.03], r: [PI - 0.5, 0, sx * 0.2] }));
  }
  const arms = [];
  for (const sx of [-1, 1]) {
    const shoulder = group([sx * 0.23, 0.5, 0.1]);
    shoulder.add(mesh(GEO.box0, m.body, { s: [0.06, 0.56, 0.06] }));
    shoulder.add(mesh(GEO.octa, m.body, { s: 0.085 }));
    const elbow = group([0, 0.56, 0]);
    elbow.add(mesh(GEO.octa0, m.body, { s: [0.032, 0.5, 0.15] }));
    elbow.add(mesh(GEO.octa0, m.glow, { s: [0.012, 0.52, 0.2] }));
    for (let i = 0; i < 4; i++) elbow.add(mesh(GEO.spike, m.body, { s: [0.02, 0.1, 0.02], p: [0, 0.2 + i * 0.17, 0.1], r: [0.9, 0, 0] }));
    elbow.add(mesh(GEO.octa, m.body, { s: 0.06 }));
    shoulder.add(elbow); thorax.add(shoulder);
    arms.push({ shoulder, elbow, sx });
  }
  const legs = [];
  for (const [sx, z, ph] of [[-1, 0.02, 0], [1, 0.02, PI], [-1, -0.34, PI], [1, -0.34, 0]]) {
    const hip = group([sx * 0.16, -0.1, z]);
    hip.add(mesh(GEO.box0, m.body, { s: [0.04, 0.62, 0.04] }));
    const knee = group([0, 0.62, 0]);
    knee.add(mesh(GEO.spike, m.body, { s: [0.035, 1.56, 0.035] }));
    knee.add(mesh(GEO.octa, m.body, { s: 0.055 }));
    hip.add(knee); body.add(hip);
    legs.push({ hip, knee, sx, ph, back: z < -0.1 });
  }
  const fins = [];
  for (let i = 0; i < 2; i++) for (const sx of [-1, 1]) {
    const pv = group([sx * (0.07 + i * 0.03), 0.42 - i * 0.2, -0.14], [-1.05 - i * 0.25, 0, 0]);
    pv.add(mesh(GEO.octa0, m.glow, { s: [0.14, 0.42 - i * 0.06, 0.012] }));
    thorax.add(pv); fins.push({ pv, sx, i });
  }
  return {
    root, cores: [{ node: core, r: 0.24 }, { node: eyes[0], r: 0.12 }, { node: eyes[1], r: 0.12 }], center: new V3(0, 1.45, 0),
    update(t, a) {
      const w = 8 + a.aggro * 4;
      for (const l of legs) {
        const s = sin(t * w + l.ph) * a.walk;
        l.hip.rotation.z = -l.sx * (1.02 + Math.max(0, s) * 0.14);
        l.hip.rotation.y = l.sx * (l.back ? 0.55 : -0.35) + s * 0.22;
        l.knee.rotation.z = -l.sx * 1.98 + l.sx * Math.max(0, s) * 0.1;
      }
      body.position.y = 1.28 + sin(t * 1.7) * 0.025 - a.aggro * 0.1 - a.subdued * 0.42;
      thorax.rotation.x = 0.28 + a.aggro * 0.22 + a.swing * 0.35 + sin(t * 1.2) * 0.03 + a.flinch * -0.4 + a.subdued * 0.5;
      head.rotation.y = sin(t * 1.9) * 0.22 * (1 - a.aggro * 0.7);
      head.rotation.z = sin(t * 2.7) * 0.12;
      head.rotation.x = -0.45 - a.aggro * 0.15 + a.subdued * 0.4;
      // 낫: 접힘(기도) → 치켜듦 → 내려침
      const raise = Math.min(1, a.swing / 0.55);
      const slash = Math.max(0, (a.swing - 0.55) / 0.45);
      for (const ar of arms) {
        ar.shoulder.rotation.x = lerp(1.25, -0.5, raise) + slash * 2.3 + sin(t * 1.5 + ar.sx) * 0.04;
        ar.shoulder.rotation.z = ar.sx * (-0.25 - a.aggro * 0.25 - raise * 0.3 + slash * 0.5);
        ar.elbow.rotation.x = lerp(-2.25, -0.9, Math.max(a.aggro * 0.35, raise)) + slash * 0.75;
      }
      for (const p of plates) p.pv.rotation.z = p.sx * (0.08 + a.exposed * 1.25);
      for (const f of fins) f.pv.rotation.z = f.sx * (0.25 + f.i * 0.25 + a.aggro * 0.75 + sin(t * 9) * 0.04 * a.aggro);
    },
  };
}

// ── 세라프: 세 겹 고리 ───────────────────────────────────
function buildSeraph(m) {
  const root = group();
  const core = mesh(GEO.octa, m.core, { s: [0.24, 0.6, 0.24] });
  root.add(core);
  root.add(mesh(GEO.octa, m.glow, { s: [0.38, 0.86, 0.38] }));
  const rings = [];
  [0.95, 1.25, 1.56].forEach((rad, k) => {
    const g = group();
    g.add(mesh(GEO.torus, m.body, { s: [rad, rad, rad * 1.25] }));
    const n = 6 + k * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2;
      g.add(mesh(GEO.octa, i % 2 ? m.core : m.body, { s: [0.05, 0.05, 0.085], p: [cos(a) * rad, sin(a) * rad, 0], r: [0, 0, a] }));
    }
    root.add(g); rings.push(g);
  });
  const wings = [];
  const back = group([0, 0.2, -0.22]);
  root.add(back);
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) {
    const pv = group();
    pv.add(mesh(GEO.octa0, m.body, { s: [0.06, 0.92 - i * 0.14, 0.022] }));
    pv.add(mesh(GEO.octa0, m.glow, { s: [0.2, 0.84 - i * 0.14, 0.008], p: [0, 0.08, -0.01] }));
    back.add(pv); wings.push({ pv, sx, i });
  }
  const crown = group([0, 1.08, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    crown.add(mesh(GEO.octa, m.glow, { s: [0.035, 0.11, 0.035], p: [cos(a) * 0.42, 0, sin(a) * 0.42] }));
  }
  root.add(crown);
  const eyes = rings[0].children[2];
  return {
    root, cores: [{ node: core, r: 0.34 }, { node: eyes, r: 0.12 }], center: new V3(0, 0, 0),
    update(t, a) {
      const free = 1 - a.exposed;          // 무방비일 때 고리가 한 평면으로 겹칩니다
      const sp = 1 + a.aggro * 1.2;
      rings[0].rotation.set(t * 0.8 * sp * free, t * 0.35 * free, t * 0.5);
      rings[1].rotation.set(sin(t * 0.4) * 0.6 * free, t * 0.6 * sp * free, -t * 0.4);
      rings[2].rotation.set(-t * 0.45 * sp * free + PI / 2 * free, t * 0.2 * free, t * 0.3);
      core.rotation.y = t * 1.1;
      core.scale.set(0.24, 0.6 * (1 + sin(t * 3) * 0.05), 0.24);
      crown.rotation.y = -t * 0.9; crown.position.y = 1.08 + sin(t * 2) * 0.04;
      for (const w of wings) {
        const spread = 0.42 + w.i * 0.44 + a.aggro * 0.2 + sin(t * 1.5 + w.i * 0.7) * 0.1 - a.subdued * 0.3;
        w.pv.rotation.z = -w.sx * spread;
        w.pv.rotation.x = -0.25 + sin(t * 1.5 + w.i) * 0.08 + a.swing * 0.6;
      }
      root.rotation.z = sin(t * 0.7) * 0.04 + a.flinch * 0.3;
      root.rotation.x = -a.swing * 0.2 + a.subdued * 0.3;
    },
  };
}

// 월식의 광륜: 검은 원반과 타오르는 테두리
function coronaMaterial(shared, rim) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uRim: { value: rim }, uOpen: { value: 0 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv*2.0-1.0; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uRim; uniform float uDissolve; uniform float uOpen; uniform float uFlash;
      varying vec2 vUv;
      ${NOISE}
      void main(){
        float r = length(vUv); float ang = atan(vUv.y, vUv.x);
        float n = snoise(vec3(cos(ang)*2.2, sin(ang)*2.2, uTime*0.5 - r*2.0));
        float edge = 0.56;
        float disc = smoothstep(edge+0.01, edge-0.01, r);
        float flame = smoothstep(edge-0.02, edge+0.01, r) * exp(-(r-edge)*(6.5-3.0*n-2.0*uOpen));
        float ray = pow(max(0.0, sin(ang*9.0 + n*2.0)), 6.0) * exp(-(r-edge)*3.2) * step(edge,r) * 0.35;
        float lim = smoothstep(0.98,0.7,r);
        flame *= lim; ray *= lim;
        float a = max(disc*0.94, clamp(flame+ray,0.0,1.0)) * (1.0-uDissolve);
        vec3 col = (uRim*1.25 + vec3(0.5,0.3,0.1)*uFlash) * (flame+ray) * (1.0-uDissolve);
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

// ── 월식: 정점 포식체 ────────────────────────────────────
function buildApex(m) {
  const root = group();
  const corona = mesh(GEO.plane, coronaMaterial(m.shared, m.body.uniforms.uRim.value), { s: 5.2, p: [0, 0.55, -0.75] });
  corona.renderOrder = -1;
  root.add(corona);
  const head = group([0, 0.5, 0]);
  root.add(head);
  head.add(mesh(GEO.ico1, m.body, { s: [0.78, 0.95, 0.7] }));
  head.add(mesh(GEO.octa, m.body, { s: [0.74, 0.15, 0.42], p: [0, 0.44, 0.44], r: [0.42, 0, 0] }));
  head.add(mesh(GEO.octa, m.body, { s: [0.36, 0.5, 0.3], p: [0, -0.28, 0.5] }));
  const eye = mesh(GEO.ico1, m.core, { s: [0.26, 0.26, 0.12], p: [0, 0.12, 0.66] });
  head.add(eye);
  head.add(mesh(GEO.torus, m.body, { s: [0.33, 0.33, 0.6], p: [0, 0.12, 0.69] }));
  const pupil = mesh(GEO.octa, m.body, { s: [0.04, 0.2, 0.03], p: [0, 0.12, 0.79] });
  head.add(pupil);
  const lids = [1, -1].map((sy) => {
    const lid = mesh(GEO.octa, m.body, { s: [0.42, 0.16, 0.12], p: [0, 0.12 + sy * 0.1, 0.74] });
    head.add(lid); return { lid, sy };
  });
  for (const sx of [-1, 1]) {
    const flip = sx < 0;
    head.add(tube(m.body, [[0.5, 0.55, 0], [1.15, 0.95, -0.25], [1.42, 1.75, 0.0], [1.0, 2.5, 0.5]], 0.17, 0.012, 5, 12, flip));
    head.add(tube(m.body, [[0.6, 0.2, 0.1], [1.05, 0.25, 0.05], [1.3, 0.7, 0.2]], 0.09, 0.01, 4, 7, flip));
    head.add(tube(m.body, [[0.55, -0.35, 0.25], [0.92, -0.62, 0.55], [0.8, -0.3, 1.0]], 0.1, 0.01, 4, 8, flip));
    for (let i = 0; i < 3; i++) head.add(mesh(GEO.spike, m.glow, { s: [0.035, 0.22, 0.035], p: [sx * (0.1 + i * 0.13), -0.62 + i * 0.03, 0.56 - i * 0.07], r: [PI, 0, 0] }));
  }
  const jaw = group([0, -0.62, 0.15]);
  jaw.add(mesh(GEO.octa, m.body, { s: [0.5, 0.17, 0.5], p: [0, -0.14, 0.1] }));
  for (let i = -3; i <= 3; i++) jaw.add(mesh(GEO.spike, m.glow, { s: [0.035, 0.2, 0.035], p: [i * 0.11, -0.04, 0.5 - Math.abs(i) * 0.06] }));
  head.add(jaw);
  const chest = group([0, -1.15, 0]);
  root.add(chest);
  const core = mesh(GEO.ico1, m.core, { s: 0.23, p: [0, -0.1, 0.1] });
  chest.add(core);
  chest.add(mesh(GEO.ico, m.glow, { s: 0.36, p: [0, -0.1, 0.1] }));
  const ribs = [];
  for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) {
    const y = 0.42 - i * 0.24, sc = 1 - i * 0.1;
    const pv = group([0, y, -0.28]);
    pv.add(tube(m.body, [[0, 0, 0], [0.55 * sc, -0.05, 0.12], [0.66 * sc, -0.2, 0.5], [0.3 * sc, -0.3, 0.8]], 0.06, 0.012, 4, 8, sx < 0));
    chest.add(pv); ribs.push({ pv, sx });
  }
  const spine = [];
  let parent = group([0, 0.55, -0.3]);
  chest.add(parent);
  for (let i = 0; i < 9; i++) {
    const seg = group(i ? [0, -0.27, 0] : null);
    seg.add(mesh(GEO.octa, m.body, { s: [0.12 * (1 - i * 0.07), 0.14, 0.12 * (1 - i * 0.07)] }));
    seg.add(mesh(GEO.spike, m.body, { s: [0.03, 0.2, 0.03], p: [0, 0, -0.08], r: [-1.7, 0, 0] }));
    parent.add(seg); spine.push(seg); parent = seg;
  }
  const hands = [];
  for (const sx of [-1, 1]) {
    const hand = group([sx * 1.75, -0.6, 0.5]);
    hand.add(mesh(GEO.octa, m.body, { s: [0.24, 0.1, 0.28] }));
    hand.add(mesh(GEO.octa, m.core, { s: [0.07, 0.04, 0.07], p: [0, 0.06, 0] }));
    for (let i = 0; i < 4; i++) {
      const f = group([sx * (-0.14 + i * 0.1) * 1, 0, 0.18], [0.9, sx * (-0.3 + i * 0.2), 0]);
      f.add(mesh(GEO.spike, m.body, { s: [0.05, 0.3, 0.05] }));
      const tip = group([0, 0.28, 0], [0.9, 0, 0]);
      tip.add(mesh(GEO.spike, m.glow, { s: [0.04, 0.34, 0.04] }));
      f.add(tip); hand.add(f);
    }
    root.add(hand); hands.push({ hand, sx });
  }
  const shards = group([0, 0.6, 0]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2;
    shards.add(mesh(GEO.tetra, i % 2 ? m.body : m.glow, { s: 0.08 + (i % 3) * 0.03, p: [cos(a) * 1.95, sin(i * 2.3) * 0.25, sin(a) * 1.95], r: [a, a, 0] }));
  }
  root.add(shards);
  return {
    root, cores: [{ node: eye, r: 0.34 }, { node: core, r: 0.32 }], center: new V3(0, 0, 0), mats: [corona.material],
    update(t, a) {
      const open = Math.max(a.exposed, a.aggro * 0.55, a.swing > 0.05 ? 0.7 : 0);
      for (const l of lids) l.lid.position.y = 0.12 + l.sy * (0.09 + open * 0.28);
      corona.material.uniforms.uOpen.value = open;
      head.rotation.y = sin(t * 0.5) * 0.12; head.rotation.x = sin(t * 0.7) * 0.05 - a.swing * 0.2 + a.subdued * 0.35 + a.flinch * -0.2;
      head.position.y = 0.5 + sin(t * 1.1) * 0.05;
      jaw.rotation.x = 0.08 + a.aggro * 0.25 + a.swing * 0.5 + Math.max(0, sin(t * 1.3)) * 0.05;
      eye.scale.set(0.26, 0.26 * (0.35 + open * 0.75), 0.12);
      pupil.scale.set(0.04 + a.aggro * 0.02, 0.2 * (0.3 + open * 0.75), 0.03);
      core.scale.setScalar(0.23 * (1 + sin(t * 3.4) * 0.08));
      for (const r of ribs) r.pv.rotation.y = r.sx * (-0.1 - a.exposed * 0.75 + sin(t * 1.6) * 0.04);
      spine.forEach((s, i) => { s.rotation.x = sin(t * 1.3 - i * 0.5) * 0.07 + 0.03; s.rotation.z = sin(t * 1.0 - i * 0.6) * 0.09; });
      const raise = Math.min(1, a.swing / 0.6), drop = Math.max(0, (a.swing - 0.6) / 0.4);
      for (const h of hands) {
        h.hand.position.set(h.sx * (1.75 - raise * 0.4), -0.6 + sin(t * 1.3 + h.sx) * 0.12 + raise * 1.7 - drop * 2.6, 0.5 + a.aggro * 0.3 + drop * 0.5);
        h.hand.rotation.set(-0.3 - raise * 0.8 + drop * 1.4, h.sx * -0.3, h.sx * (0.2 + sin(t * 0.9) * 0.1));
      }
      shards.rotation.y = t * 0.4; shards.rotation.x = sin(t * 0.3) * 0.15;
    },
  };
}

const BUILDERS = { wisp: buildWisp, hound: buildHound, lurker: buildLurker, spire: buildSpire, reaver: buildReaver, seraph: buildSeraph, apex: buildApex };


export class Creature {
  constructor(id) {
    this.spec = SPECIES[id];
    this.id = id;
    this.mats = creatureMaterials({ ...this.spec, vein: id === 'spire' ? 0.5 : 0.75 });
    if (id === 'lurker') this.mats.body.side = THREE.DoubleSide;
    const built = BUILDERS[id](this.mats);
    this.rig = built;
    this.group = new THREE.Group();
    this.group.add(built.root);
    built.root.scale.setScalar(this.spec.size);
    this.anim = { aggro: 0, exposed: 0, swing: 0, flinch: 0, walk: 0, subdued: 0 };
    this.grounded = this.spec.hover === 0;
    this.update(0.6);
  }

  update(t) {
    this.rig.update(t, this.anim);
    this.mats.core.uniforms.uExposed.value = Math.max(this.anim.exposed, this.anim.subdued * 0.6);
  }

  setTint(v) { this.mats.shared.uTintAmt.value = v; }
  setFlash(v) { this.mats.shared.uFlash.value = v; }
  setDissolve(v) { this.mats.shared.uDissolve.value = v; }

  // 몸통 중심(월드 좌표)
  centerWorld(out) {
    return out.copy(this.rig.center).multiplyScalar(this.spec.size).applyMatrix4(this.group.matrixWorld);
  }

  coreCount() { return this.rig.cores.length; }
  coreWorld(i, out) { return this.rig.cores[i].node.getWorldPosition(out); }
  coreRadius(i) { return this.rig.cores[i].r * this.spec.size * (1 + this.anim.exposed * 0.5); }

  // 높이(머리 위 이름표 위치 계산용)
  topY() { return (this.grounded ? { hound: 1.25, reaver: 2.5 }[this.id] : { apex: 3.0, seraph: 1.5, spire: 1.3, lurker: 0.85, wisp: 0.9 }[this.id]) * this.spec.size; }

  // 형상은 모든 개체가 공유하므로 해제하지 않습니다. 개체마다 따로 만든 재질만 해제합니다.
  dispose() {
    this.mats.body.dispose(); this.mats.core.dispose(); this.mats.glow.dispose();
    for (const m of this.rig.mats || []) m.dispose();
  }
}

