// 조작 입력 통합: 터치·마우스·키보드·자이로·게임패드를 한 인터페이스로 묶습니다.
// 화면(월드/교전)은 Input이 내놓는 값(move, look, zoom)과 이벤트만 읽습니다.
const THREE = window.THREE;

const DRAG_PX = 7;        // 이만큼 움직이면 탭이 아니라 끌기
const STICK_R = 58;       // 가상 조이스틱 반경(px)

export class Input {
  constructor(surface, stickEl) {
    this.surface = surface;
    this.stickEl = stickEl;
    this.mode = 'menu';             // 'world' | 'enc' | 'menu'
    this.keys = new Set();
    this.handlers = {};
    this.pointers = new Map();
    this.look = { x: 0, y: 0 };     // 프레임 사이에 쌓인 시점 이동량(px)
    this.zoom = 0;                  // 쌓인 확대 입력
    this.stick = { x: 0, y: 0, active: false };
    this.pad = { move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, prev: [] };
    this.locked = false;
    this.coarse = window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : false;
    this.sens = 1;
    this.invertY = false;

    this.gyro = { on: false, ready: false, q: new THREE.Quaternion(), alpha: 0, beta: 0, gamma: 0, events: 0 };
    this._gyroHandler = (e) => this._onOrient(e);
    this._e = new THREE.Euler();
    this._q0 = new THREE.Quaternion();
    this._q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
    this._zee = new THREE.Vector3(0, 0, 1);

    this._bind();
  }

  on(name, fn) { (this.handlers[name] || (this.handlers[name] = [])).push(fn); }
  emit(name, a, b) { const l = this.handlers[name]; if (l) for (const fn of l) fn(a, b); }

  _bind() {
    const s = this.surface;
    s.addEventListener('pointerdown', (e) => this._down(e));
    s.addEventListener('pointermove', (e) => this._move(e));
    s.addEventListener('pointerup', (e) => this._up(e));
    s.addEventListener('pointercancel', (e) => this._up(e, true));
    s.addEventListener('contextmenu', (e) => e.preventDefault());
    s.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom += Math.sign(e.deltaY) * Math.min(3, Math.abs(e.deltaY) / 80 + 0.4); }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) { this.keys.add(e.code); this.emit('key', e.code); }
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); this.emit('keyup', e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); this._releaseAll(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.keys.clear(); this._releaseAll(); this.emit('hidden'); } });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === s;
      this.emit('lock', this.locked);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.look.x += e.movementX || 0;
      this.look.y += e.movementY || 0;
    });
  }

  _releaseAll() {
    for (const p of this.pointers.values()) if (p.role === 'aim') this.emit('release', { moved: true, held: 0, cancelled: true });
    this.pointers.clear();
    this._setStick(0, 0, false);
  }

  _down(e) {
    if (this.mode === 'menu') return;
    if (this.locked) { this.emit('lockdown', e.button); return; }
    try { this.surface.setPointerCapture(e.pointerId); } catch { /* 캡처 불가 환경 */ }
    const rect = this.surface.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const p = { id: e.pointerId, x0: x, y0: y, x, y, t0: performance.now(), moved: false, role: 'view', type: e.pointerType, button: e.button };
    if (this.mode === 'world') {
      const touchLike = e.pointerType !== 'mouse';
      if (touchLike && !this.stick.active && x < rect.width * 0.5 && y > rect.height * 0.5) {
        p.role = 'stick';
        this._showStick(x, y);
      }
    } else if (this.mode === 'enc') {
      p.role = 'aim';
      this.emit('press', { x, y, button: e.button, type: e.pointerType });
    }
    this.pointers.set(e.pointerId, p);
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const rect = this.surface.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y;
    if (!p.moved && Math.hypot(x - p.x0, y - p.y0) > DRAG_PX) {
      p.moved = true;
      if (p.role === 'aim') this.emit('dragstart');
    }
    if (p.role === 'stick') {
      let vx = x - p.x0, vy = y - p.y0;
      const len = Math.hypot(vx, vy);
      if (len > STICK_R) { vx *= STICK_R / len; vy *= STICK_R / len; }
      this._setStick(vx / STICK_R, vy / STICK_R, true);
      return;
    }
    const views = [...this.pointers.values()].filter((q) => q.role === 'view');
    if (p.role === 'view' && views.length >= 2) {
      // 두 손가락: 간격 변화로 확대
      const [a, b] = views;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (this._pinch) this.zoom += (this._pinch - dist) / 28;
      this._pinch = dist;
      return;
    }
    if (p.moved) { this.look.x += dx; this.look.y += dy; }
  }

  _up(e, cancelled = false) {
    if (this.locked) { this.emit('lockup', e.button); return; }
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    this._pinch = 0;
    const held = (performance.now() - p.t0) / 1000;
    if (p.role === 'stick') { this._setStick(0, 0, false); return; }
    if (p.role === 'aim') { this.emit('release', { moved: p.moved, held, cancelled, x: p.x, y: p.y }); return; }
    if (!cancelled && !p.moved && held < 0.35) this.emit('tap', { x: p.x, y: p.y });
  }

  _showStick(x, y) {
    if (!this.stickEl) return;
    this.stickEl.style.left = `${x}px`;
    this.stickEl.style.top = `${y}px`;
    this.stickEl.classList.add('on');
  }

  _setStick(x, y, active) {
    this.stick.x = x; this.stick.y = y; this.stick.active = active;
    if (!this.stickEl) return;
    if (!active) this.stickEl.classList.remove('on');
    const knob = this.stickEl.firstElementChild;
    if (knob) knob.style.transform = `translate(${x * STICK_R * 0.8}px, ${y * STICK_R * 0.8}px)`;
  }

  // 이동 입력(-1..1). 조이스틱 > 게임패드 > 키보드 순으로 합칩니다.
  moveVector() {
    let x = 0, y = 0;
    const k = this.keys;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) y -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) y += 1;
    if (this.stick.active) { x = this.stick.x; y = this.stick.y; }
    else if (Math.hypot(this.pad.move.x, this.pad.move.y) > 0.01) { x = this.pad.move.x; y = this.pad.move.y; }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }

  // 쌓인 시점 이동량을 꺼내고 비웁니다 (라디안)
  consumeLook(scale = 0.0042) {
    const s = scale * this.sens;
    let x = this.look.x * s, y = this.look.y * s * (this.invertY ? -1 : 1);
    this.look.x = 0; this.look.y = 0;
    x += this.pad.look.x * 0.045 * this.sens;
    y += this.pad.look.y * 0.035 * this.sens * (this.invertY ? -1 : 1);
    if (this.mode === 'enc') {
      const k = this.keys;
      if (k.has('KeyJ')) x -= 0.03; if (k.has('KeyL')) x += 0.03;
      if (k.has('KeyI')) y -= 0.022; if (k.has('KeyK')) y += 0.022;
    }
    return { x, y };
  }

  consumeZoom() { const z = this.zoom; this.zoom = 0; return z; }

  requestLock() {
    if (this.coarse || !this.surface.requestPointerLock) return;
    try {
      const r = this.surface.requestPointerLock();
      if (r && r.catch) r.catch(() => {});
    } catch { /* 샌드박스에서 거부될 수 있음 */ }
  }

  exitLock() { if (this.locked && document.exitPointerLock) document.exitPointerLock(); }

  // ── 자이로 ─────────────────────────────────────────────
  async enableGyro() {
    if (this.gyro.on) return true;
    if (typeof DeviceOrientationEvent === 'undefined') return false;
    try {
      const perms = await claudeNamespace('permissions');
      if (perms && perms.request) await perms.request(['motion']);
    } catch { /* 권한 계층이 없는 환경 */ }
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') return false;
      }
    } catch { return false; }
    this.gyro.events = 0;
    window.addEventListener('deviceorientation', this._gyroHandler);
    // 1초 안에 값이 안 오면 지원하지 않는 기기로 봅니다
    await new Promise((res) => setTimeout(res, 1000));
    if (this.gyro.events < 2) {
      window.removeEventListener('deviceorientation', this._gyroHandler);
      return false;
    }
    this.gyro.on = true;
    return true;
  }

  disableGyro() {
    window.removeEventListener('deviceorientation', this._gyroHandler);
    this.gyro.on = false; this.gyro.ready = false;
  }

  _onOrient(e) {
    if (e.alpha === null || e.beta === null) return;
    const g = this.gyro;
    g.events += 1;
    g.alpha = THREE.MathUtils.degToRad(e.alpha);
    g.beta = THREE.MathUtils.degToRad(e.beta);
    g.gamma = THREE.MathUtils.degToRad(e.gamma || 0);
    const orient = THREE.MathUtils.degToRad((screen.orientation && screen.orientation.angle) || window.orientation || 0);
    this._e.set(g.beta, g.alpha, -g.gamma, 'YXZ');
    g.q.setFromEuler(this._e);
    g.q.multiply(this._q1);
    g.q.multiply(this._q0.setFromAxisAngle(this._zee, -orient));
    g.ready = true;
  }

  // ── 게임패드 ───────────────────────────────────────────
  pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = null;
    for (const g of pads) if (g && g.connected) { gp = g; break; }
    const P = this.pad;
    if (!gp) { P.move.x = P.move.y = P.look.x = P.look.y = 0; return; }
    const dz = (v) => (Math.abs(v) < 0.16 ? 0 : v);
    P.move.x = dz(gp.axes[0] || 0); P.move.y = dz(gp.axes[1] || 0);
    P.look.x = dz(gp.axes[2] || 0); P.look.y = dz(gp.axes[3] || 0);
    const names = { 0: 'a', 1: 'b', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 6: 'lt', 7: 'rt', 9: 'start', 14: 'left', 15: 'right' };
    gp.buttons.forEach((b, i) => {
      const down = b.pressed || b.value > 0.5;
      if (down !== !!P.prev[i]) {
        P.prev[i] = down;
        if (names[i]) this.emit(down ? 'paddown' : 'padup', names[i]);
      }
    });
  }
}

// Claude 아티팩트 런타임의 기능 네임스페이스. 없는 환경에서는 null.
export async function claudeNamespace(name, timeoutMs = 2500) {
  const c = window.claude;
  if (!c || typeof c.use !== 'function') return null;
  try {
    return await Promise.race([
      c.use(name),
      new Promise((res) => setTimeout(() => res(null), timeoutMs)),
    ]);
  } catch { return null; }
}

let hapticOn = true;
export function setHaptic(on) { hapticOn = !!on; }
export function vibrate(pattern) {
  if (!hapticOn) return;
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch { /* 미지원 */ }
}
