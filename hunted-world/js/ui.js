// DOM으로 그리는 HUD와 메뉴. 게임 상태를 읽어 표시만 하고, 조작은 hooks로 main.js에 알립니다.
import { SPECIES, RANKS, GEAR, gearCost, CORE_NAMES, MISSIONS, COACH, BALANCE, xpForLevel } from './data.js';
import { Creature } from './creatures.js';

const $ = (id) => document.getElementById(id);
const WARN = {
  lunge: ['돌진', '좌우로 회피'],
  volley: ['포화', '쏴서 떨어뜨리거나 실드'],
  slam: ['충격파', '실드로 방어'],
};
const TRACE_STATES = ['잠잠함', '주시 중', '추적자 활동', '월식 강림'];
const CORE_COLORS = { c: '#8cf5e0', b: '#7db4ff', a: '#ffb547', s: '#ff7ad9' };

export class UI {
  constructor({ state, input, audio, engine, hooks }) {
    this.state = state; this.input = input; this.audio = audio; this.engine = engine; this.hooks = hooks;
    this.app = $('app');
    this.cache = new Map();
    this.sheet = null;
    this.thumbs = {};
    this.coachState = null;
    this.w = innerWidth; this.h = innerHeight;
    this._bind();
    this.refresh();
    state.on((type, payload) => {
      if (type === 'progress' || type === 'reset' || type === 'trace') this.refresh();
      if (type === 'levelup') this.toast(`레벨 ${payload} 달성`, 'gold');
      if (type === 'mission') { this.toast(`임무 달성 — ${payload.title}`, 'gold'); this.audio.play('level'); }
    });
  }

  // 값이 바뀔 때만 DOM을 건드립니다
  set(key, value, fn) { if (this.cache.get(key) !== value) { this.cache.set(key, value); fn(value); } }

  _bind() {
    const H = this.hooks, tap = (id, fn) => $(id).addEventListener('click', (e) => { e.preventDefault(); this.audio.play('tap'); fn(e); });
    tap('btn-start', () => H.onStart());
    tap('btn-scan', () => H.onScan());
    tap('btn-recenter', () => H.onRecenter());
    tap('btn-act', () => H.onAct());
    tap('btn-menu', () => this.openSheet('settings'));
    tap('btn-codex', () => this.openSheet('codex'));
    tap('btn-gear', () => this.openSheet('gear'));
    tap('btn-missions', () => this.openSheet('missions'));
    tap('btn-pause', () => H.onPause());
    tap('btn-resume', () => this.closeSheet());
    tap('btn-retreat', () => { this.closeSheet(true); H.onRetreat(); });
    tap('btn-continue', () => H.onContinue());
    tap('btn-detail-back', () => H.onDetailBack());
    tap('btn-help', () => { this.closeSheet(); H.onHelp(); });
    tap('coach-next', () => this._coachStep(1));
    tap('coach-skip', () => this._coachStep(99));
    $('scrim').addEventListener('click', () => this.closeSheet());
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { this.audio.play('close'); this.closeSheet(); }));

    // 초기화는 두 번 눌러야 실행됩니다
    const reset = $('btn-reset');
    reset.addEventListener('click', () => {
      if (reset.dataset.armed) { delete reset.dataset.armed; reset.textContent = '진행 기록 초기화'; this.closeSheet(); H.onReset(); return; }
      reset.dataset.armed = '1'; reset.textContent = '한 번 더 누르면 초기화됩니다';
      setTimeout(() => { delete reset.dataset.armed; reset.textContent = '진행 기록 초기화'; }, 3000);
    });

    // 설정 (타이틀의 칩과 설정 시트가 같은 값을 씁니다)
    const toggle = (ids, key) => ids.forEach((id) => $(id).addEventListener('change', (e) => H.onSetting(key, e.target.checked)));
    toggle(['opt-cam', 'set-cam'], 'camera');
    toggle(['opt-gyro', 'set-gyro'], 'gyro');
    toggle(['set-invert'], 'invertY');
    toggle(['set-sound'], 'sound');
    toggle(['set-haptic'], 'haptic');
    $('set-sens').addEventListener('input', (e) => { H.onSetting('sens', +e.target.value); $('set-sens-val').textContent = (+e.target.value).toFixed(1); });
    $('set-quality').addEventListener('change', (e) => H.onSetting('quality', e.target.value));

    // 교전 버튼: 누르고 있는 동안 동작하므로 pointer 이벤트를 직접 받습니다
    const hold = (id, down, up) => {
      const el = $(id);
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('on'); down(); });
      const end = () => { if (el.classList.contains('on')) { el.classList.remove('on'); if (up) up(); } };
      el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    hold('btn-fire', () => H.onFire(true), () => H.onFire(false));
    hold('btn-shield', () => H.onShield(true), () => H.onShield(false));
    hold('btn-dl', () => H.onDodge(-1));
    hold('btn-dr', () => H.onDodge(1));
    this.app.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  resize(w, h) {
    this.w = w; this.h = h;
    const bar = document.querySelector('.trace-bar');
    if (bar) bar.style.setProperty('--seg', `${Math.max(6, bar.clientWidth / 20)}px`);
  }

  // ── 화면 전환 ─────────────────────────────────────────
  screen(name) {
    this.app.dataset.screen = name;
    $('title').hidden = name !== 'title';
    $('hud-world').hidden = name !== 'world';
    $('hud-enc').hidden = name !== 'enc';
    $('result').hidden = name !== 'result';
    $('detail').hidden = name !== 'detail';
    if (name === 'world') requestAnimationFrame(() => this.resize(this.w, this.h));
    if (name === 'title') {
      const d = this.state.d;
      $('title-save').textContent = d.stats.encounters ? `LV ${d.level} · 봉인 ${d.stats.sealed}` : 'NEW AGENT';
    }
    this.cache.clear();
  }

  rift(text) {
    const el = $('rift');
    $('rift-text').textContent = text || '';
    el.classList.add('on');
    void el.offsetWidth;
    el.classList.add('closed');
    return new Promise((r) => setTimeout(r, 520));
  }

  riftOpen() {
    const el = $('rift');
    el.classList.remove('closed');
    setTimeout(() => el.classList.remove('on'), 460);
  }

  toast(text, kind = '') {
    const box = $('toasts');
    const el = document.createElement('div');
    el.className = `toast ${kind === 'warn' ? 'warn-t' : kind}`;
    el.textContent = text;
    box.appendChild(el);
    while (box.children.length > 3) box.removeChild(box.firstChild);
    setTimeout(() => el.remove(), 2600);
  }

  float({ text, kind, at }) {
    const box = $('floats');
    const el = document.createElement('div');
    el.className = `float ${kind}`;
    el.textContent = text;
    const jx = kind === 'info' || kind === 'hurt' ? 0 : (Math.random() - 0.5) * 50;
    el.style.left = `${at.x + jx}px`; el.style.top = `${at.y}px`;
    box.appendChild(el);
    while (box.children.length > 10) box.removeChild(box.firstChild);
    setTimeout(() => el.remove(), 760);
  }

  // ── 공통 수치 ─────────────────────────────────────────
  refresh() {
    const d = this.state.d;
    $('w-lv').textContent = d.level;
    $('w-xp').style.width = `${Math.min(100, (d.xp / xpForLevel(d.level)) * 100)}%`;
    $('w-ether').textContent = d.ether;
    $('w-cores').innerHTML = Object.keys(CORE_COLORS).filter((k) => d.cores[k] > 0).map((k) => `<span style="--c:${CORE_COLORS[k]}">${d.cores[k]}</span>`).join('');
    const n = this.state.claimable();
    $('mission-badge').hidden = n === 0; $('mission-badge').textContent = n;
    const s = d.settings;
    for (const id of ['opt-cam', 'set-cam']) $(id).checked = s.camera;
    for (const id of ['opt-gyro', 'set-gyro']) $(id).checked = s.gyro;
    $('set-invert').checked = s.invertY; $('set-sound').checked = s.sound; $('set-haptic').checked = s.haptic;
    $('set-sens').value = s.sens; $('set-sens-val').textContent = s.sens.toFixed(1); $('set-quality').value = s.quality;
    if (this.sheet === 'gear') this._renderGear();
    if (this.sheet === 'missions') this._renderMissions();
  }

  note(text) { $('opt-note').textContent = text; }

  // ── 월드 HUD ──────────────────────────────────────────
  frameWorld(world) {
    const d = this.state.d;
    const tr = Math.round(d.trace);
    this.set('tr', tr, (v) => { $('trace-num').textContent = v; $('trace-fill').style.width = `${v}%`; });
    const level = d.trace >= BALANCE.apexAt ? 3 : d.trace >= BALANCE.hunterAt ? 2 : d.trace >= 25 ? 1 : 0;
    this.set('trl', level, (v) => { $('trace').dataset.level = v; $('trace-state').textContent = TRACE_STATES[v]; });

    const cd = world.scanCooldown > 0 ? world.scanCooldown / (world.scanMax || 1) : 0;
    this.set('scd', Math.round(cd * 50), () => { $('scan-cd').style.strokeDashoffset = 100 * cd; });
    this.set('scool', cd > 0, (v) => $('btn-scan').classList.toggle('cooling', v));

    // 가까운 대상에 따라 바뀌는 행동 버튼
    const near = world.near;
    const key = near ? `${near.id}:${near.revealed}:${world.inSafe}` : '';
    this.set('act', key, () => {
      const btn = $('btn-act');
      btn.hidden = !near;
      if (!near) return;
      btn.dataset.kind = near.kind;
      btn.dataset.rank = near.species ? SPECIES[near.species].rank : '';
      if (near.kind === 'signal') { $('act-sub').textContent = '교전 개시'; $('act-main').textContent = near.revealed ? SPECIES[near.species].name : '미확인 신호'; }
      else if (near.kind === 'cache') { $('act-sub').textContent = '회수'; $('act-main').textContent = '보급 캐시'; }
      else { $('act-sub').textContent = '은신 중'; $('act-main').textContent = '추적도가 식고 있습니다'; }
    });

    // 추적자 방향 표시
    const hi = world.hunterInfo();
    const show = !!hi && !hi.onScreen;
    this.set('harrow', show, (v) => { $('hunter-arrow').hidden = !v; });
    this.set('hbanner', !!hi, (v) => { $('hunter-banner').hidden = !v; });
    if (hi) {
      this.set('hbt', hi.apex, (v) => { $('hunter-banner').firstElementChild.textContent = v ? '월식 강림' : '추적자 접근'; });
      if (show) {
        const el = $('hunter-arrow');
        const rx = this.w / 2 - 46, ry = this.h / 2 - 150;
        const sx = Math.sin(hi.angle), sy = -Math.cos(hi.angle);
        const k = 1 / Math.max(Math.abs(sx) / rx, Math.abs(sy) / ry);
        el.style.transform = `translate(${(this.w / 2 + sx * k).toFixed(0)}px, ${(this.h / 2 + sy * k).toFixed(0)}px)`;
        el.style.setProperty('--a', `${hi.angle.toFixed(2)}rad`);
      }
      this.set('hdist', Math.round(hi.dist), (v) => { $('hunter-dist').textContent = `${v}m`; $('hunter-banner-sub').textContent = `${v}m · 은신처로 피하거나 맞서 싸우세요`; });
    }
  }

  // ── 교전 HUD ──────────────────────────────────────────
  encStart(hud) {
    const sp = SPECIES[Object.keys(SPECIES).find((k) => SPECIES[k].name === hud.name)];
    $('e-name').textContent = sp.name; $('e-code').textContent = sp.code;
    $('e-rank').textContent = RANKS[sp.rank].label; $('e-rank').style.setProperty('--rc', RANKS[sp.rank].color);
    $('e-tag-name').textContent = sp.code;
    $('e-chp-lag').style.transition = 'none'; $('e-chp-lag').style.transform = 'scaleX(1)';
    requestAnimationFrame(() => { $('e-chp-lag').style.transition = ''; });
    $('floats').innerHTML = '';
    this.cache.clear();
  }

  frameEnc(hud) {
    if (!hud || hud.cHpMax === undefined) return;
    const chp = hud.cHp / hud.cHpMax;
    this.set('chp', Math.round(chp * 300), () => { $('e-chp').style.transform = `scaleX(${chp})`; $('e-chp-lag').style.transform = `scaleX(${chp})`; });
    this.set('stg', Math.round(hud.stagger * 100), () => { $('e-stagger').style.transform = `scaleX(${hud.stagger})`; });
    const hp = hud.hp / hud.hpMax;
    this.set('hp', Math.round(hud.hp), (v) => { $('e-hp').style.transform = `scaleX(${hp})`; $('e-hp-num').textContent = v; });
    this.set('hplow', hp < 0.3, (v) => $('e-hp').closest('.vital').classList.toggle('low', v));
    this.set('en', Math.round(hud.energy * 100), () => { $('e-en').style.transform = `scaleX(${hud.energy})`; });
    this.set('enlow', hud.energy < 0.28, (v) => $('e-en').closest('.vital').classList.toggle('low', v));
    this.set('env', hud.env, (v) => { $('e-env').textContent = v === 'cam' ? 'CAM · LIVE' : 'SIM · 합성 환경'; });
    const secs = Math.floor(hud.time);
    this.set('time', secs, (v) => { $('e-time').textContent = `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; });

    // 조준선
    const ret = $('reticle');
    this.set('on', hud.onTarget, (v) => ret.classList.toggle('on', v));
    this.set('core', hud.onCore, (v) => ret.classList.toggle('core', v));
    this.set('lock', Math.round(hud.lock * 40), () => { $('r-lock').style.strokeDashoffset = 100 - hud.lock * 100; });
    this.set('chg', Math.round(hud.charge * 40), () => { $('r-charge').style.strokeDashoffset = 100 - hud.charge * 100; });
    this.set('full', hud.charge >= 1, (v) => ret.classList.toggle('full', v));
    const label = hud.charge >= 1 ? 'CHARGED' : hud.onCore ? 'CORE' : hud.onTarget ? 'LOCK' : '';
    this.set('rl', label, (v) => { $('r-label').textContent = v; });

    // 나침반: 화면 중앙이 요원의 정면
    const px = 80 / (Math.PI / 6);
    $('e-ticks').style.backgroundPosition = `${(hud.yaw * px).toFixed(1)}px 100%, ${(hud.yaw * px).toFixed(1)}px 100%`;
    const half = $('e-ticks').clientWidth / 2;
    $('e-mark').style.transform = `translateX(${Math.max(-half, Math.min(half, -hud.bearing * px)).toFixed(1)}px)`;

    // 이름표와 화면 밖 화살표
    const tag = $('e-tag');
    this.set('tagon', hud.tag.on, (v) => { tag.style.opacity = v ? 1 : 0; });
    if (hud.tag.on) tag.style.transform = `translate3d(${hud.tag.x.toFixed(1)}px, ${hud.tag.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    this.set('tagd', Math.round(hud.dist * 10), (v) => { $('e-tag-dist').textContent = `${(v / 10).toFixed(1)}m`; });
    this.set('arr', !!hud.arrow, (v) => { $('e-arrow').hidden = !v; });
    if (hud.arrow) $('e-arrow').style.setProperty('--a', `${hud.arrow.angle.toFixed(2)}rad`);

    // 공격 예고
    const w = hud.warn;
    this.set('warn', w ? w.type : '', (v) => {
      $('e-warn').hidden = !v;
      if (v) { $('e-warn-title').textContent = WARN[v][0]; $('e-warn-sub').textContent = WARN[v][1]; }
    });
    if (w) $('e-warn-bar').style.transform = `scaleX(${(1 - w.k).toFixed(3)})`;
    this.set('exp', hud.exposed && !w, (v) => { $('e-expose').hidden = !v; });

    // 봉인 고리
    const s = hud.seal;
    this.set('seal', !!s && hud.state === 'subdued', (v) => { $('e-seal').hidden = !v; $('hud-enc').classList.toggle('sealing', v); });
    if (s) {
      // 고리는 포식체 위에 겹쳐 그립니다 (화면 밖이면 중앙)
      const c = hud.center;
      const dx = c && c.on ? Math.max(-this.w * 0.3, Math.min(this.w * 0.3, c.x - this.w / 2)) : 0;
      const dy = c && c.on ? Math.max(-this.h * 0.22, Math.min(this.h * 0.12, c.y - this.h / 2)) : 0;
      $('e-seal').style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      const k = 35 / s.center;
      $('s-move').setAttribute('r', (s.r * k).toFixed(1));
      this.set('szone', s.good, (v) => { $('s-zone').style.strokeWidth = (v * k * 2).toFixed(1); });
      this.set('spips', s.tries, (v) => { $('s-pips').innerHTML = [0, 1, 2].map((i) => `<i class="${i < v ? '' : 'off'}"></i>`).join(''); });
      this.set('shit', Math.abs(s.r - s.center) <= s.good, (v) => $('e-seal').classList.toggle('hit', v));
    }

    this.set('sh', hud.shield, (v) => $('btn-shield').classList.toggle('on', v));
    this.set('shb', hud.shieldBroken, (v) => $('btn-shield').classList.toggle('off', v));
    this.set('dg', hud.dodgeReady, (v) => { $('btn-dl').classList.toggle('off', !v); $('btn-dr').classList.toggle('off', !v); });
  }

  // ── 결과 ──────────────────────────────────────────────
  showResult(r) {
    const sp = SPECIES[r.species];
    const el = $('result');
    el.dataset.outcome = r.outcome;
    $('res-kicker').textContent = { sealed: '봉인 완료', fled: '봉인 실패 — 도주', defeat: '렌즈 파손', retreat: '철수' }[r.outcome];
    $('res-name').textContent = sp.name;
    const g = $('res-grade');
    const grade = r.outcome === 'sealed' || r.outcome === 'fled' ? r.grade : '-';
    g.textContent = grade === '-' ? '—' : grade; g.dataset.g = grade;
    g.style.animation = 'none'; void g.offsetWidth; g.style.animation = '';
    $('res-time').textContent = `${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`;
    $('res-acc').textContent = `${Math.round(r.accuracy * 100)}%`;
    $('res-dmg').textContent = Math.round(r.dmgTaken);
    $('res-crit').textContent = r.crits;
    const items = [];
    const rw = r.reward;
    if (rw) {
      if (rw.xp) items.push(`<span class="reward"><b>+${rw.xp}</b>XP</span>`);
      if (rw.ether) items.push(`<span class="reward"><b>${rw.ether > 0 ? '+' : ''}${rw.ether}</b>에테르</span>`);
      for (const k of Object.keys(rw.cores || {})) items.push(`<span class="reward"><b>+${rw.cores[k]}</b>${CORE_NAMES[k]}</span>`);
    }
    if (r.levelUps) items.push(`<span class="reward up">레벨 ${this.state.d.level} 달성</span>`);
    if (r.firstSeal) items.push('<span class="reward up">도감 신규 등록</span>');
    $('res-rewards').innerHTML = items.map((h, i) => h.replace('class="reward', `style="animation-delay:${0.5 + i * 0.12}s" class="reward`)).join('');
    $('res-note').textContent = r.note || '';
    $('btn-continue').textContent = r.outcome === 'defeat' ? '은신처에서 재정비' : '현장 복귀';
  }

  // ── 시트 ──────────────────────────────────────────────
  openSheet(name, opts = {}) {
    if (this.sheet) this.closeSheet(true);
    this.sheet = name;
    this.sheetAt = performance.now();
    $('scrim').hidden = false;
    $(`sheet-${name}`).hidden = false;
    this.audio.play('open');
    if (name === 'codex') this._renderCodex();
    if (name === 'gear') this._renderGear();
    if (name === 'missions') this._renderMissions();
    if (name === 'settings') {
      const pause = !!opts.pause;
      $('pause-actions').hidden = !pause; $('set-foot').hidden = pause;
      $('settings-title').textContent = pause ? '일시정지' : '설정';
    }
    this.hooks.onSheet(name, true, opts);
  }

  closeSheet(silent = false) {
    if (!this.sheet) return;
    const name = this.sheet;
    $(`sheet-${name}`).hidden = true;
    $('scrim').hidden = true;
    this.sheet = null;
    if (!silent) this.hooks.onSheet(name, false, {});
  }

  thumb(id) {
    if (!this.thumbs[id]) {
      const c = new Creature(id);
      c.anim.aggro = 0.3;
      c.update(1.4);
      this.thumbs[id] = this.engine.snapshot(c.group, { size: 220, yaw: 0.6, pitch: 0.14, fit: 1.12 });
      c.dispose();
    }
    return this.thumbs[id];
  }

  _renderCodex() {
    const d = this.state.d;
    const ids = Object.keys(SPECIES);
    let caught = 0;
    $('codex-grid').innerHTML = ids.map((id) => {
      const sp = SPECIES[id], rec = d.codex[id];
      const st = rec && rec.caught ? 'caught' : rec && rec.seen ? 'seen' : 'locked';
      if (st === 'caught') caught += 1;
      const name = st === 'locked' ? '미확인' : sp.name;
      const sub = st === 'caught' ? `봉인 ${rec.caught} · 최고 ${rec.best || '-'}` : st === 'seen' ? '조우함 · 미봉인' : sp.code.replace(/[A-Z]/g, '?');
      return `<button class="cx ${st}" data-id="${id}" style="--rc:${RANKS[sp.rank].color}"><img alt="" src="${this.thumb(id)}"><span class="rank" style="--rc:${RANKS[sp.rank].color}">${RANKS[sp.rank].label}</span><b>${name}</b><small>${sub}</small></button>`;
    }).join('');
    $('codex-count').textContent = `${caught} / ${ids.length}`;
    $('codex-grid').querySelectorAll('.cx').forEach((b) => b.addEventListener('click', () => { this.audio.play('tap'); this.hooks.onCodexDetail(b.dataset.id); }));
  }

  showDetail(id) {
    const sp = SPECIES[id], rec = this.state.d.codex[id];
    const known = !!(rec && rec.seen);
    const color = RANKS[sp.rank].color;
    $('detail').style.setProperty('--rc', color);
    $('d-rank').textContent = RANKS[sp.rank].label; $('d-rank').style.setProperty('--rc', color);
    $('d-name').textContent = known ? sp.name : '미확인 개체';
    $('d-code').textContent = known ? `${sp.code} · ${sp.klass}` : '기록 없음';
    $('d-record').innerHTML = rec && rec.caught ? `봉인 ${rec.caught}<br>최고 ${rec.best || '-'}` : known ? `조우 ${rec.seen}` : '';
    const rows = [['위협', sp.stats.threat], ['속도', sp.stats.speed], ['방호', sp.stats.guard]];
    $('d-stats').innerHTML = rows.map(([n, v]) => `<div class="d-stat"><span>${n}</span><div>${[1, 2, 3, 4, 5].map((i) => `<i class="${known && i <= v ? 'on' : ''}"></i>`).join('')}</div></div>`).join('');
    $('d-weak').textContent = rec && rec.caught ? sp.weak : '봉인하면 약점 기록이 열립니다.';
    $('d-lore').textContent = known ? sp.lore : '조우 기록이 없습니다. 월드에서 신호를 추적하세요.';
    return { locked: !known };
  }

  _renderGear() {
    const d = this.state.d;
    $('gear-wallet').innerHTML = `◆ ${d.ether} · ` + Object.keys(CORE_NAMES).map((k) => `${k.toUpperCase()} ${d.cores[k] || 0}`).join(' · ');
    $('gear-list').innerHTML = Object.values(GEAR).map((g) => {
      const lv = d.gear[g.id], can = this.state.canUpgrade(g.id), c = can.cost;
      const pips = [1, 2, 3, 4, 5].map((i) => `<i class="${i <= lv ? 'on' : ''}"></i>`).join('');
      const cost = lv >= g.max ? '' : `<div class="cost"><span class="${d.ether < c.ether ? 'no' : ''}">◆ ${c.ether}</span><br><span class="${(d.cores[c.coreKind] || 0) < c.coreCount ? 'no' : ''}">${CORE_NAMES[c.coreKind]} ×${c.coreCount}</span></div>`;
      const btn = lv >= g.max ? '<button class="btn ghost sm" disabled>최대</button>' : `<button class="btn ${can.ok ? 'primary' : 'ghost'} sm" data-up="${g.id}" ${can.ok ? '' : 'disabled'}>강화</button>`;
      return `<div class="gear"><h4>${g.name} <small style="font:500 11px var(--f-mono);color:var(--bone-3)">LV ${lv}</small></h4><p>${g.desc}</p><div class="lv">${pips}</div><div class="stat">${g.stat(lv)}${lv < g.max ? `  →  ${g.stat(lv + 1)}` : ''}</div><div class="buy">${btn}${cost}</div></div>`;
    }).join('');
    $('gear-list').querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => {
      if (this.state.upgrade(b.dataset.up)) { this.audio.play('level'); this.toast(`${GEAR[b.dataset.up].name} 강화 완료`, 'gold'); this.hooks.onGear(); }
    }));
  }

  _renderMissions() {
    let done = 0;
    $('mission-list').innerHTML = MISSIONS.map((m) => {
      const s = this.state.missionState(m.id);
      const ready = s.p >= m.goal && !s.claimed;
      if (s.claimed) done += 1;
      const side = s.claimed ? '완료' : ready ? `<button class="btn primary sm" data-claim="${m.id}">보상 받기</button>` : `${s.p} / ${m.goal}`;
      return `<div class="mission ${ready ? 'done' : ''} ${s.claimed ? 'claimed' : ''}"><h4>${m.title}</h4><p>${m.desc}</p><div class="prog"><i style="width:${Math.min(100, (s.p / m.goal) * 100)}%"></i></div><div class="side">${side}<span>◆ ${m.reward.ether} · XP ${m.reward.xp}</span></div></div>`;
    }).join('');
    $('mission-count').textContent = `${done} / ${MISSIONS.length}`;
    $('mission-list').querySelectorAll('[data-claim]').forEach((b) => b.addEventListener('click', () => {
      const r = this.state.claim(b.dataset.claim);
      if (r) { this.audio.play('pickup'); this.toast(`보상 수령 — ◆ ${r.ether} · XP ${r.xp}`, 'gold'); }
    }));
  }

  // ── 조작 안내 ─────────────────────────────────────────
  coach(kind, onDone) {
    this.coachState = { kind, i: 0, onDone };
    $('coach').hidden = false;
    this._coachRender();
  }

  _coachRender() {
    const c = this.coachState, steps = COACH[c.kind], s = steps[c.i];
    $('coach-idx').textContent = `${c.i + 1} / ${steps.length}`;
    $('coach-title').textContent = s.t; $('coach-desc').textContent = s.d;
    $('coach-next').textContent = c.i === steps.length - 1 ? '시작' : '다음';
  }

  _coachStep(n) {
    const c = this.coachState; if (!c) return;
    c.i += n;
    if (c.i >= COACH[c.kind].length) {
      $('coach').hidden = true;
      this.coachState = null;
      this.state.d.coach[c.kind] = true; this.state.save();
      if (c.onDone) c.onDone();
    } else this._coachRender();
  }

  fatal() { $('fatal').hidden = false; }
}
