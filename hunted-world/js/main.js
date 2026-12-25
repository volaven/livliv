// 시작점: 모듈을 조립하고 화면 흐름(타이틀 → 월드 → AR 교전 → 결과)을 관리합니다.
import { SPECIES, RANKS, BALANCE } from './data.js';
import { GameState } from './state.js';
import { AudioKit } from './audio.js';
import { Input, setHaptic } from './input.js';
import { Engine, webglAvailable } from './engine.js';
import { WorldStage } from './world.js';
import { EncounterStage } from './encounter.js';
import { ShowcaseStage } from './showcase.js';
import { UI } from './ui.js';
import { damp, clamp } from './fx.js';
import { creatureGeometryStats } from './creatures.js';

const $ = (id) => document.getElementById(id);

function start(hot) {
  const canvas = $('gl');
  const state = new GameState();
  if (hot && hot.save) state.load(hot.save);
  const audio = new AudioKit();
  const input = new Input(canvas, $('stick'));

  if (!webglAvailable() || !window.THREE) { $('fatal').hidden = false; return; }
  let engine;
  try { engine = new Engine(canvas); } catch { $('fatal').hidden = false; return; }

  let screen = 'title';
  let busy = false;
  let current = null;         // 교전 중인 월드 개체
  let traceLevel = state.d.trace >= BALANCE.apexAt ? 2 : state.d.trace >= BALANCE.hunterAt ? 1 : 0;

  const hooks = {
    onStart: startGame,
    onScan: () => { if (!world.scan()) { audio.play('deny'); ui.toast('스캐너 재충전 중'); } },
    onRecenter: () => world.recenter(),
    onAct: act,
    onPause: pause,
    onRetreat: () => { enc.paused = false; enc.retreat(); },
    onContinue: backToWorld,
    onSetting: applySetting,
    onReset: () => { state.reset(); location.reload(); },
    onHelp: () => ui.coach(screen === 'enc' ? 'enc' : 'world'),
    onGear: () => {},
    onFire: (down) => (down ? enc.fireDown() : enc.fireUp()),
    onShield: (on) => enc.setShield(on),
    onDodge: (dir) => enc.dodge(dir),
    onCodexDetail: openDetail,
    onDetailBack: closeDetail,
    onSheet: (name, open, opts) => {
      if (open) {
        input.mode = 'menu';
        if (screen === 'world') engine.timeScale = 0;
      } else {
        engine.timeScale = 1;
        input.mode = screen === 'enc' ? 'enc' : screen === 'world' ? 'world' : 'menu';
        if (screen === 'enc') enc.paused = false;
      }
      void opts;
    },
  };

  const world = new WorldStage({
    state, input, audio, labelsEl: $('labels'),
    hooks: {
      onReveal: (e) => ui.toast(`${SPECIES[e.species].name} 식별 · ${RANKS[SPECIES[e.species].rank].label}급`),
      onSafe: (inside) => { if (inside) { ui.toast('은신처 — 추적도가 식습니다'); audio.play('shield'); } },
      onHunterSpawn: (e) => ui.toast(e.apex ? '월식이 강림했습니다' : '추적자가 당신을 찾았습니다', 'warn'),
      onHunterLost: () => ui.toast('추적자가 흔적을 놓쳤습니다'),
      onHunterContact: (e) => { if (screen === 'world' && !ui.sheet && !ui.coachState) engage(e, true); },
    },
  });
  const enc = new EncounterStage({
    engine, state, input, audio,
    hooks: {
      onPause: pause,
      onFinish: finish,
      onDamage: (d) => ui.float(d),
      onToast: (t) => ui.toast(t),
    },
  });
  const showcase = new ShowcaseStage({ input });
  const ui = new UI({ state, input, audio, engine, hooks });

  // ── 설정 적용 ─────────────────────────────────────────
  const s0 = state.d.settings;
  input.sens = s0.sens; input.invertY = s0.invertY;
  engine.setQuality(s0.quality);
  audio.setEnabled(s0.sound);
  setHaptic(s0.haptic);

  async function applySetting(key, value) {
    const s = state.d.settings;
    if (key === 'camera') {
      if (value) {
        const ok = await enc.enableCamera();
        if (!ok) { value = false; ui.toast('카메라를 쓸 수 없어 합성 환경으로 진행합니다', 'warn'); ui.note('이 환경에서는 카메라를 쓸 수 없습니다. 합성 AR 환경으로 진행합니다.'); }
        else ui.note('교전 화면에 카메라 영상이 배경으로 깔립니다.');
      } else enc.disableCamera();
      s.camera = value;
      if (screen === 'enc') enc.setEnv(value ? 'cam' : 'sim');
    } else if (key === 'gyro') {
      if (value) {
        const ok = await input.enableGyro();
        if (!ok) { value = false; ui.toast('모션 센서가 없어 터치 조준을 씁니다', 'warn'); ui.note('모션 센서를 찾지 못했습니다. 화면을 끌어 조준합니다.'); }
        else { ui.note('기기를 움직여 조준합니다. 화면을 끌어 방향을 보정할 수 있습니다.'); enc._calibrated = false; }
      } else input.disableGyro();
      s.gyro = value;
    } else {
      s[key] = value;
      if (key === 'sens') input.sens = value;
      if (key === 'invertY') input.invertY = value;
      if (key === 'quality') engine.setQuality(value);
      if (key === 'sound') audio.setEnabled(value);
      if (key === 'haptic') setHaptic(value);
    }
    state.save();
    ui.refresh();
  }

  // ── 흐름 ──────────────────────────────────────────────
  function setScreen(name) { screen = name; ui.screen(name); }

  async function startGame() {
    if (busy || screen !== 'title') return;
    audio.unlock();
    // 저장된 선택이 켜져 있으면 이 클릭으로 권한을 요청합니다
    const s = state.d.settings;
    if (s.camera && !enc.video) applySetting('camera', true);
    if (s.gyro && !input.gyro.on) applySetting('gyro', true);
    world.setMode('play');
    setScreen('world');
    input.mode = 'world';
    audio.ambient('world');
    audio.play('emerge');
    if (!state.d.coach.world) { input.mode = 'menu'; ui.coach('world', () => { input.mode = 'world'; }); }
  }

  function act() {
    const near = world.near;
    if (!near || busy || screen !== 'world') return;
    if (near.kind === 'signal') engage(near, false);
    else if (near.kind === 'cache') {
      const ether = 20 + Math.floor(Math.random() * 26);
      const reward = { ether, xp: 12, cores: Math.random() < 0.3 ? { c: 1 } : {} };
      state.grant(reward);
      state.track('cache');
      state.addTrace(2);
      world.remove(near);
      audio.play('pickup');
      ui.toast(`보급 캐시 — ◆ ${ether}${reward.cores.c ? ' · C급 핵 1' : ''}`, 'gold');
    }
  }

  async function engage(entity, ambush) {
    if (busy) return;
    busy = true;
    input.mode = 'menu';
    current = entity;
    audio.play(ambush ? 'alarm' : 'emerge');
    await ui.rift(ambush ? '기습' : '교전');
    state.d.stats.encounters += 1;
    state.addTrace(BALANCE.traceEngage);
    engine.fx.uFade.value = 0;
    engine.setStage(enc);
    enc.setEnv(state.d.settings.camera && enc.video ? 'cam' : 'sim');
    enc.start({ species: entity.species, ambush, hunter: entity.kind === 'hunter' });
    setScreen('enc');
    ui.encStart(enc.hud);
    audio.ambient('enc');
    ui.riftOpen();
    busy = false;
    if (!state.d.coach.enc) { enc.paused = true; input.mode = 'menu'; ui.coach('enc', () => { enc.paused = false; input.mode = 'enc'; }); }
  }

  function pause() {
    if (screen !== 'enc' || !enc.running || enc.outcome || ui.sheet || ui.coachState) return;
    enc.paused = true;
    enc.setShield(false);
    input.exitLock();
    ui.openSheet('settings', { pause: true });
  }

  function finish(r) {
    const d = state.d, sp = SPECIES[r.species];
    let reward = null, note = '', levelUps = 0, firstSeal = false;
    if (r.outcome === 'sealed') {
      firstSeal = !(d.codex[r.species] && d.codex[r.species].caught);
      reward = state.rewardFor(r.species, r.grade, true);
      state.caught(r.species, r.grade);
      d.stats.sealed += 1;
      state.track('seal');
      if (RANKS[sp.rank].order >= 1) state.track('sealB');
      state.addTrace(r.hunter ? -35 : BALANCE.traceWin);
      if (r.hunter) note = '추적자를 봉인해 흔적이 끊겼습니다. 추적도가 크게 내려갑니다.';
    } else if (r.outcome === 'fled') {
      reward = state.rewardFor(r.species, r.grade, false);
      d.stats.fled += 1;
      state.addTrace(BALANCE.traceWin);
      note = '제압했지만 봉인에 실패했습니다. 보상의 일부만 회수했습니다.';
    } else if (r.outcome === 'defeat') {
      const loss = Math.round(d.ether * 0.15);
      d.ether -= loss; d.stats.defeats += 1;
      reward = { ether: -loss };
      state.addTrace(-d.trace + 10);
      note = '렌즈가 파손되어 가까운 은신처로 후송됩니다. 에테르 일부를 잃고 추적도가 초기화됩니다.';
    } else {
      state.addTrace(BALANCE.traceFlee);
      note = '교전에서 이탈했습니다. 흔적이 남아 추적도가 올랐습니다.';
    }
    if (reward && r.outcome !== 'defeat') levelUps = state.grant(reward);
    if (current) {
      const gone = r.outcome === 'sealed' || r.outcome === 'fled' || current.kind === 'hunter';
      if (gone && world.entities.includes(current)) world.remove(current);
      current = null;
    }
    if (r.outcome === 'defeat') { if (world.hunter) world.remove(world.hunter); world.toSafehouse(); }
    state.save();

    engine.fx.uFade.value = 0;
    engine.timeScale = 1;
    showcase.shift = 0.1;
    showcase.show(r.species, { sealed: r.outcome === 'sealed' });
    engine.setStage(showcase);
    input.mode = 'enc';
    setScreen('result');
    ui.showResult({ ...r, reward, levelUps, firstSeal, note });
    audio.ambient('off');
    audio.play(r.outcome === 'sealed' ? 'level' : r.outcome === 'defeat' ? 'defeat' : 'close');
  }

  async function backToWorld() {
    if (busy || screen !== 'result') return;
    busy = true;
    await ui.rift('');
    engine.setStage(world);
    setScreen('world');
    input.mode = 'world';
    audio.ambient('world');
    ui.riftOpen();
    busy = false;
  }

  function openDetail(id) {
    ui.closeSheet(true);
    const { locked } = ui.showDetail(id);
    showcase.shift = 0.15;
    showcase.show(id, { locked });
    engine.timeScale = 1;
    engine.setStage(showcase);
    input.mode = 'enc';
    setScreen('detail');
  }

  function closeDetail() {
    engine.setStage(world);
    setScreen('world');
    ui.openSheet('codex');
  }

  // ── 키보드·게임패드 (월드와 메뉴) ─────────────────────
  input.on('key', (code) => {
    if (ui.coachState) { if (code === 'Enter' || code === 'Space') ui._coachStep(1); return; }
    // 같은 키 입력이 시트를 열자마자 닫지 않도록 잠깐 기다립니다
    if (ui.sheet) { if (code === 'Escape' && performance.now() - ui.sheetAt > 250) ui.closeSheet(); return; }
    if (screen === 'title') { if (code === 'Enter' || code === 'Space') startGame(); return; }
    if (screen === 'result') { if (code === 'Enter' || code === 'Space') backToWorld(); return; }
    if (screen === 'detail') { if (code === 'Escape') closeDetail(); return; }
    if (screen !== 'world') return;
    if (code === 'Space') hooks.onScan();
    else if (code === 'KeyE' || code === 'Enter') act();
    else if (code === 'KeyR') world.recenter();
    else if (code === 'KeyC') ui.openSheet('codex');
    else if (code === 'KeyG') ui.openSheet('gear');
    else if (code === 'KeyM') ui.openSheet('missions');
    else if (code === 'Escape') ui.openSheet('settings');
  });
  input.on('paddown', (b) => {
    if (ui.coachState) { if (b === 'a') ui._coachStep(1); return; }
    if (ui.sheet) { if ((b === 'b' || b === 'start') && performance.now() - ui.sheetAt > 250) ui.closeSheet(); return; }
    if (screen === 'title' && (b === 'a' || b === 'start')) startGame();
    else if (screen === 'result' && b === 'a') backToWorld();
    else if (screen === 'world') {
      if (b === 'a') act();
      else if (b === 'x') hooks.onScan();
      else if (b === 'y') world.recenter();
      else if (b === 'start') ui.openSheet('settings');
    }
  });

  // 추적도 단계가 올라갈 때 알립니다
  state.on((type) => {
    if (type !== 'trace') return;
    const lv = state.d.trace >= BALANCE.apexAt ? 2 : state.d.trace >= BALANCE.hunterAt ? 1 : 0;
    if (lv > traceLevel && screen === 'world') {
      ui.toast(lv === 2 ? '추적도 한계 — 월식이 깨어납니다' : '추적도 50 — 추적자가 움직입니다', 'warn');
      audio.play('alarm');
    }
    traceLevel = lv;
  });

  // ── 루프 ──────────────────────────────────────────────
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    engine.resize(w, h);
    ui.resize(w, h);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));

  world.setMode('title');
  engine.setStage(world);
  resize();
  setScreen('title');

  let last = performance.now();
  function loop(now) {
    const raw = Math.min(0.1, (now - last) / 1000);
    last = now;
    input.pollPad();
    engine.frame(raw);
    const fx = engine.fx;
    if (screen === 'world') {
      ui.frameWorld(world);
      const hi = world.hunterInfo();
      const hunted = hi ? clamp(1.15 - hi.dist / 170, 0.2, 1) : state.d.trace >= BALANCE.hunterAt ? 0.15 : 0;
      fx.uHunted.value = damp(fx.uHunted.value, hunted, 3, raw);
      fx.uScan.value = 0.035;
      audio.setTension(hi ? Math.max(0.5, hunted) : state.d.trace / 220);
    } else if (screen === 'enc') {
      ui.frameEnc(enc.hud);
      fx.uHunted.value = damp(fx.uHunted.value, enc.hud.warn ? 0.9 : 0, 8, raw);
      fx.uScan.value = 0.06;
      audio.setTension(enc.hud.hpMax ? 1 - enc.hud.hp / enc.hud.hpMax : 0);
    } else {
      fx.uHunted.value = damp(fx.uHunted.value, 0, 4, raw);
      fx.uScan.value = 0.035;
      audio.setTension(0);
    }
    audio.update(now / 1000);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // 편집 중 새로 고쳐져도 진행 상태를 잇습니다
  if (window.claude && window.claude.hot && window.claude.hot.snapshot) {
    window.claude.hot.snapshot(() => ({ save: state.data }));
  }
  window.__hw = { state, world, enc, engine, ui, input, showcase, engage, monsterStats: creatureGeometryStats, get screen() { return screen; } };
}

const hotApi = window.claude && window.claude.hot;
if (hotApi && hotApi.ready) hotApi.ready(start);
else start((hotApi && hotApi.data) || {});
