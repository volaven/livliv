// HUNTED WORLD — 게임 데이터 (종, 장비, 임무, 밸런스)
// 수치를 바꾸려면 이 파일만 고치면 됩니다. 화면·로직은 여기 값을 읽기만 합니다.

export const RANKS = {
  C: { label: 'C', color: '#8cf5e0', order: 0, core: 'c' },
  B: { label: 'B', color: '#7db4ff', order: 1, core: 'b' },
  A: { label: 'A', color: '#ffb547', order: 2, core: 'a' },
  S: { label: 'S', color: '#ff7ad9', order: 3, core: 's' },
  X: { label: 'Ω', color: '#ff4d2e', order: 4, core: 's' },
};

// attacks: lunge(돌진, 좌우 회피) · volley(포화, 격추/실드) · slam(충격파, 실드)
export const SPECIES = {
  wisp: {
    id: 'wisp', name: '위습', code: 'WISP-01', klass: '잔불형', rank: 'C',
    rim: '#8cf5e0', base: '#141a33', core: '#d6fff6',
    hp: 110, power: 7, speed: 1.0, size: 1.0, hover: 1.55, dist: [6.0, 8.5], radius: 0.75,
    attacks: ['volley'], volley: 2,
    xp: 40, ether: 24, stats: { threat: 1, speed: 3, guard: 1 },
    weak: '중심핵. 고리 조각이 벌어질 때 드러납니다.',
    lore: '균열에서 가장 먼저 새어 나오는 잔불. 혼자서는 약하지만, 위습이 모이는 자리에는 반드시 더 큰 것이 따라옵니다.',
  },
  hound: {
    id: 'hound', name: '쉐이드 하운드', code: 'HOUND-07', klass: '추적형', rank: 'C',
    rim: '#9dc2ff', base: '#131529', core: '#e8f1ff',
    hp: 160, power: 12, speed: 1.15, size: 1.15, hover: 0, dist: [6.5, 9.5], radius: 0.9,
    attacks: ['lunge', 'lunge', 'volley'], volley: 2,
    xp: 55, ether: 32, stats: { threat: 2, speed: 4, guard: 2 },
    weak: '흉곽 안쪽의 핵. 돌진을 피한 직후 가슴이 열립니다.',
    lore: '냄새가 아니라 시선을 쫓는 사냥개. 렌즈로 오래 들여다볼수록 더 정확하게 당신을 찾아옵니다.',
  },
  lurker: {
    id: 'lurker', name: '러커', code: 'LURKER-12', klass: '부유형', rank: 'B',
    rim: '#b79bff', base: '#17122e', core: '#f1e8ff',
    hp: 230, power: 10, speed: 0.8, size: 1.25, hover: 2.0, dist: [6.5, 9.0], radius: 1.0,
    attacks: ['volley', 'volley', 'lunge'], volley: 4,
    xp: 85, ether: 48, stats: { threat: 3, speed: 2, guard: 3 },
    weak: '갓 아래의 핵. 촉수를 펼쳐 포화를 쏜 뒤 잠시 무방비가 됩니다.',
    lore: '도심 상공을 떠다니는 해파리형 포식체. 촉수 끝의 등불은 미끼이고, 진짜 핵은 갓 속에 숨어 있습니다.',
  },
  spire: {
    id: 'spire', name: '스파이어', code: 'SPIRE-19', klass: '결정형', rank: 'B',
    rim: '#7df0ff', base: '#0f1a2c', core: '#e2fbff',
    hp: 330, power: 16, speed: 0.6, size: 1.35, hover: 1.2, dist: [7.5, 10.0], radius: 1.25,
    attacks: ['slam', 'volley', 'slam'], volley: 3,
    xp: 100, ether: 60, stats: { threat: 3, speed: 1, guard: 5 },
    weak: '결정 사이로 보이는 균열핵. 충격파를 막아낸 직후가 기회입니다.',
    lore: '균열의 압력이 굳어 생긴 결정 군체. 느리지만 한 번 내려치면 거리 한 블록의 유리가 전부 울립니다.',
  },
  reaver: {
    id: 'reaver', name: '리버', code: 'REAVER-23', klass: '참수형', rank: 'A',
    rim: '#ffb547', base: '#1d1420', core: '#fff1d6',
    hp: 300, power: 18, speed: 1.45, size: 1.3, hover: 0, dist: [6.5, 9.5], radius: 1.0,
    attacks: ['lunge', 'lunge', 'volley', 'lunge'], volley: 3,
    xp: 150, ether: 90, stats: { threat: 4, speed: 5, guard: 3 },
    weak: '흉부 핵과 두 눈. 낫을 휘두른 직후 몸이 길게 펴집니다.',
    lore: '추적도가 오른 요원 앞에 가장 먼저 나타나는 사냥꾼. 낫이 접혀 있을 때는 기도하는 것처럼 보입니다.',
  },
  seraph: {
    id: 'seraph', name: '세라프', code: 'SERAPH-31', klass: '성환형', rank: 'S',
    rim: '#ff7ad9', base: '#1c1230', core: '#ffe9fa',
    hp: 430, power: 16, speed: 1.1, size: 1.3, hover: 2.3, dist: [7.5, 10.5], radius: 1.3,
    attacks: ['volley', 'slam', 'volley', 'lunge'], volley: 5,
    xp: 240, ether: 150, stats: { threat: 5, speed: 3, guard: 4 },
    weak: '세 고리가 한 평면으로 겹치는 순간의 중심 결정.',
    lore: '세 겹의 고리와 여섯 장의 날개. 기록된 개체는 손에 꼽으며, 목격 보고의 절반은 보고자가 돌아오지 못해 미완으로 남았습니다.',
  },
  apex: {
    id: 'apex', name: '월식', code: 'APEX-00', klass: '정점 포식체', rank: 'X',
    rim: '#ff4d2e', base: '#1a0d14', core: '#ffe0c2',
    hp: 720, power: 22, speed: 1.0, size: 1.9, hover: 2.4, dist: [8.5, 11.5], radius: 1.7,
    attacks: ['slam', 'volley', 'lunge', 'volley', 'slam'], volley: 5,
    xp: 600, ether: 400, stats: { threat: 5, speed: 3, guard: 5 },
    weak: '이마의 외눈과 갈비 속 핵. 눈이 감겨 있을 때는 통하지 않습니다.',
    lore: '하늘의 눈이 완전히 뜨이면 내려오는 것. 사냥하러 오는 것이 아니라, 사냥이 끝났음을 알리러 옵니다.',
  },
};

// 월드맵에 나타나는 일반 신호의 출현 가중치 (요원 레벨에 따라 상위 등급이 열림)
export const SPAWN_TABLE = [
  { id: 'wisp', w: 34, minLv: 1 },
  { id: 'hound', w: 30, minLv: 1 },
  { id: 'lurker', w: 18, minLv: 2 },
  { id: 'spire', w: 12, minLv: 3 },
  { id: 'reaver', w: 5, minLv: 4 },
  { id: 'seraph', w: 2, minLv: 5 },
];

export const GEAR = {
  pulse: {
    id: 'pulse', name: '펄스 이미터', desc: '탭 사격과 차지 사격의 위력',
    stat: (lv) => `위력 +${(lv - 1) * 25}%`, max: 5,
  },
  shield: {
    id: 'shield', name: '위상 실드', desc: '렌즈 내구도와 실드 효율',
    stat: (lv) => `내구 ${100 + (lv - 1) * 15} · 경감 ${78 + (lv - 1) * 4}%`, max: 5,
  },
  seal: {
    id: 'seal', name: '봉인 코일', desc: '봉인 타이밍 판정 폭',
    stat: (lv) => `판정 폭 +${(lv - 1) * 18}%`, max: 5,
  },
  scan: {
    id: 'scan', name: '광역 스캐너', desc: '월드 스캔 반경과 재사용 시간',
    stat: (lv) => `반경 ${130 + (lv - 1) * 28}m · ${Math.max(3, 7 - (lv - 1))}초`, max: 5,
  },
};

// 레벨 n → n+1 강화 비용
export function gearCost(id, lv) {
  const ether = [0, 80, 180, 360, 640][lv] ?? 0;
  const coreKind = ['c', 'c', 'b', 'a', 's'][lv] ?? 's';
  const coreCount = [0, 2, 2, 2, 1][lv] ?? 0;
  return { ether, coreKind, coreCount };
}

export const CORE_NAMES = { c: 'C급 핵', b: 'B급 핵', a: 'A급 핵', s: 'S급 핵' };

export const MISSIONS = [
  { id: 'm_first', title: '첫 교전', desc: '신호 1개를 제압하세요', event: 'subdue', goal: 1, reward: { ether: 60, xp: 40 } },
  { id: 'm_seal3', title: '현장 수거', desc: '포식체 3체를 봉인하세요', event: 'seal', goal: 3, reward: { ether: 120, xp: 90 } },
  { id: 'm_crit', title: '핵을 노려라', desc: '약점을 12회 명중시키세요', event: 'crit', goal: 12, reward: { ether: 90, xp: 60 } },
  { id: 'm_dodge', title: '종이 한 장', desc: '돌진을 5회 회피하세요', event: 'dodge', goal: 5, reward: { ether: 90, xp: 60 } },
  { id: 'm_cache', title: '보급선 확보', desc: '보급 캐시를 3개 회수하세요', event: 'cache', goal: 3, reward: { ether: 70, xp: 50 } },
  { id: 'm_scan', title: '넓게 보기', desc: '월드 스캔을 6회 실행하세요', event: 'scan', goal: 6, reward: { ether: 50, xp: 40 } },
  { id: 'm_brank', title: '위험 수당', desc: 'B급 이상을 2체 봉인하세요', event: 'sealB', goal: 2, reward: { ether: 180, xp: 140 } },
  { id: 'm_hunter', title: '사냥꾼 사냥', desc: '추적자를 1체 제압하세요', event: 'hunter', goal: 1, reward: { ether: 240, xp: 200 } },
];

export function xpForLevel(lv) { return Math.round(120 * Math.pow(lv, 1.45)); }

export const BALANCE = {
  walkSpeed: 11,          // m/s (게임 스케일)
  interactSignal: 26,
  interactCache: 14,
  safeRadius: 26,
  traceScan: 3,
  traceEngage: 8,
  traceWin: 5,
  traceFlee: 10,
  hunterAt: 50,
  apexAt: 100,
  hunterSpeed: 7.2,
  apexSpeed: 8.4,
  hunterContact: 7,
  energyMax: 100,
  energyRegen: 16,
  shotCost: 7,
  shotGap: 0.15,
  shotDamage: 10,
  chargeMin: 0.42,
  chargeFull: 1.15,
  chargeCost: 28,
  shieldDrain: 26,
  dodgeDist: 1.7,
  dodgeTime: 0.22,
  dodgeCooldown: 0.5,
};

export const COACH = {
  world: [
    { t: '이동', d: '왼쪽 아래를 끌거나 WASD로 걷습니다. 화면을 끌면 시점이 돌고, 두 손가락이나 휠로 확대합니다.' },
    { t: '신호 추적', d: '빛기둥이 포식체의 신호입니다. 가까이 가면 교전을 시작할 수 있습니다. 스캔으로 정체를 미리 확인하세요.' },
    { t: '추적도', d: '렌즈를 쓸수록 하늘의 눈이 뜨입니다. 절반을 넘으면 추적자가, 가득 차면 월식이 당신을 사냥하러 옵니다. 은신처에서 식히세요.' },
  ],
  enc: [
    { t: '조준', d: '화면을 끌거나 기기를 움직여 포식체를 중앙 조준선에 올립니다.' },
    { t: '사격', d: '탭하면 펄스, 길게 누르면 차지 사격입니다. 빛나는 핵을 맞히면 큰 피해를 줍니다.' },
    { t: '방어', d: '붉은 경고가 뜨면 돌진은 좌우 회피, 충격파는 실드로 막습니다. 탄환은 쏴서 떨어뜨릴 수 있습니다.' },
  ],
};
