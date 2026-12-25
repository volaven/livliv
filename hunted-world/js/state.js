// 저장 데이터와 진행도. 브라우저 localStorage에 보관하며, 없거나 막혀 있어도 게임은 동작합니다.
import { MISSIONS, SPECIES, xpForLevel, gearCost, RANKS } from './data.js';

const KEY = 'hunted-world.save.v1';

function fresh() {
  return {
    v: 1,
    seed: 20261225,
    level: 1, xp: 0,
    ether: 120,
    cores: { c: 0, b: 0, a: 0, s: 0 },
    trace: 12,
    gear: { pulse: 1, shield: 1, seal: 1, scan: 1 },
    codex: {},          // id → { seen, caught, best }
    missions: {},       // id → { p, claimed }
    stats: { encounters: 0, sealed: 0, fled: 0, defeats: 0 },
    settings: { camera: false, gyro: false, sens: 1, quality: 'auto', sound: true, haptic: true, invertY: false },
    coach: { world: false, enc: false },
    pos: null,
  };
}

function merge(base, extra) {
  if (!extra || typeof extra !== 'object') return base;
  for (const k of Object.keys(base)) {
    const b = base[k], e = extra[k];
    if (e === undefined || e === null) continue;
    if (b && typeof b === 'object' && !Array.isArray(b)) base[k] = merge(b, e);
    else if (typeof e === typeof b) base[k] = e;
  }
  // 자유 키를 가진 맵은 그대로 가져옵니다
  for (const k of ['codex', 'missions']) {
    if (extra[k] && typeof extra[k] === 'object') base[k] = { ...extra[k] };
  }
  if (extra.pos && typeof extra.pos.x === 'number') base.pos = { x: extra.pos.x, z: extra.pos.z };
  return base;
}

export class GameState {
  constructor() {
    this.data = fresh();
    this.listeners = new Set();
    this._saveTimer = 0;
    this.load();
  }

  load(extra) {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { raw = null; }
    this.data = merge(fresh(), raw);
    if (extra && extra.v === 1) this.data = merge(this.data, extra);
  }

  save() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* 저장소가 막힌 환경 */ }
    }, 250);
  }

  reset() {
    const keep = this.data.settings;
    this.data = fresh();
    this.data.settings = keep;
    this.save();
    this.emit('reset');
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, payload) { for (const fn of this.listeners) fn(type, payload); }

  get d() { return this.data; }

  hpMax() { return 100 + (this.data.gear.shield - 1) * 15; }
  shieldBlock() { return 0.78 + (this.data.gear.shield - 1) * 0.04; }
  damageMul() { return 1 + (this.data.gear.pulse - 1) * 0.25; }
  sealWindow() { return 1 + (this.data.gear.seal - 1) * 0.18; }
  scanRadius() { return 130 + (this.data.gear.scan - 1) * 28; }
  scanCooldown() { return Math.max(3, 7 - (this.data.gear.scan - 1)); }

  addTrace(n) {
    const d = this.data;
    const before = d.trace;
    d.trace = Math.max(0, Math.min(100, d.trace + n));
    if (Math.floor(before) !== Math.floor(d.trace)) { this.emit('trace', d.trace); this.save(); }
  }

  addXp(n) {
    const d = this.data;
    d.xp += n;
    let ups = 0;
    while (d.xp >= xpForLevel(d.level)) { d.xp -= xpForLevel(d.level); d.level += 1; ups += 1; }
    if (ups) this.emit('levelup', d.level);
    this.emit('progress');
    this.save();
    return ups;
  }

  grant(reward) {
    const d = this.data;
    if (reward.ether) d.ether += reward.ether;
    if (reward.cores) for (const k of Object.keys(reward.cores)) d.cores[k] = (d.cores[k] || 0) + reward.cores[k];
    let ups = 0;
    if (reward.xp) ups = this.addXp(reward.xp);
    this.emit('progress');
    this.save();
    return ups;
  }

  see(id) {
    const c = this.data.codex[id] || (this.data.codex[id] = { seen: 0, caught: 0, best: '' });
    c.seen += 1;
    this.save();
  }

  caught(id, grade) {
    const c = this.data.codex[id] || (this.data.codex[id] = { seen: 1, caught: 0, best: '' });
    c.caught += 1;
    const order = ['', 'C', 'B', 'A', 'S'];
    if (order.indexOf(grade) > order.indexOf(c.best)) c.best = grade;
    this.save();
  }

  // 임무 진행: event 이름에 맞는 임무의 카운터를 올립니다
  track(event, n = 1) {
    let changed = false;
    for (const m of MISSIONS) {
      if (m.event !== event) continue;
      const s = this.data.missions[m.id] || (this.data.missions[m.id] = { p: 0, claimed: false });
      if (s.claimed || s.p >= m.goal) continue;
      s.p = Math.min(m.goal, s.p + n);
      changed = true;
      if (s.p >= m.goal) this.emit('mission', m);
    }
    if (changed) { this.emit('progress'); this.save(); }
  }

  missionState(id) { return this.data.missions[id] || { p: 0, claimed: false }; }

  claimable() {
    return MISSIONS.filter((m) => { const s = this.missionState(m.id); return s.p >= m.goal && !s.claimed; }).length;
  }

  claim(id) {
    const m = MISSIONS.find((x) => x.id === id);
    const s = this.missionState(id);
    if (!m || s.claimed || s.p < m.goal) return null;
    this.data.missions[id] = { p: s.p, claimed: true };
    this.grant(m.reward);
    return m.reward;
  }

  canUpgrade(id) {
    const lv = this.data.gear[id];
    if (lv >= 5) return { ok: false, reason: '최대 단계' };
    const c = gearCost(id, lv);
    if (this.data.ether < c.ether) return { ok: false, reason: '에테르 부족', cost: c };
    if ((this.data.cores[c.coreKind] || 0) < c.coreCount) return { ok: false, reason: '핵 부족', cost: c };
    return { ok: true, cost: c };
  }

  upgrade(id) {
    const r = this.canUpgrade(id);
    if (!r.ok) return false;
    this.data.ether -= r.cost.ether;
    this.data.cores[r.cost.coreKind] -= r.cost.coreCount;
    this.data.gear[id] += 1;
    this.emit('progress');
    this.save();
    return true;
  }

  // 교전 결과 → 보상 계산
  rewardFor(speciesId, grade, sealed) {
    const sp = SPECIES[speciesId];
    const mul = { S: 1.5, A: 1.25, B: 1.0, C: 0.8 }[grade] ?? 0.8;
    const base = sealed ? 1 : 0.4;
    const reward = { xp: Math.round(sp.xp * mul * base), ether: Math.round(sp.ether * mul * base), cores: {} };
    if (sealed) {
      const kind = RANKS[sp.rank].core;
      reward.cores[kind] = sp.rank === 'X' ? 3 : (grade === 'S' ? 2 : 1);
    }
    return reward;
  }
}
