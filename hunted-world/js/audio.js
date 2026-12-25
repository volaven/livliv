// 효과음과 배경음을 WebAudio로 합성합니다. 음원 파일이 없어도 동작합니다.

export class AudioKit {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.amb = null;
    this.tension = 0;
    this._beatAt = 0;
  }

  // 브라우저 정책상 첫 사용자 입력에서만 열 수 있습니다
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.9 : 0;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 5;
      this.master.connect(comp); comp.connect(this.ctx.destination);
      this._noise = this._makeNoise();
    } catch { this.ctx = null; }
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05);
  }

  _makeNoise() {
    const len = this.ctx.sampleRate * 1.2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _tone({ f = 440, f2 = null, dur = 0.15, type = 'sine', gain = 0.2, at = 0, attack = 0.005, pan = 0 }) {
    const c = this.ctx, t = c.currentTime + at;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    this._out(g, pan);
    o.start(t); o.stop(t + dur + 0.03);
  }

  _burst({ dur = 0.2, gain = 0.25, f = 1800, f2 = null, q = 0.8, type = 'bandpass', at = 0, pan = 0 }) {
    const c = this.ctx, t = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this._noise;
    const flt = c.createBiquadFilter(); flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f, t);
    if (f2) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(flt); flt.connect(g);
    this._out(g, pan);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.03);
  }

  _out(node, pan) {
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p); p.connect(this.master);
    } else node.connect(this.master);
  }

  play(name, o = {}) {
    if (!this.ctx || !this.enabled) return;
    const pan = o.pan || 0;
    switch (name) {
      case 'tap': this._tone({ f: 920, f2: 1300, dur: 0.06, type: 'triangle', gain: 0.1 }); break;
      case 'open': this._tone({ f: 420, f2: 840, dur: 0.14, type: 'triangle', gain: 0.12 }); this._tone({ f: 1260, dur: 0.1, gain: 0.05, at: 0.06 }); break;
      case 'close': this._tone({ f: 760, f2: 380, dur: 0.12, type: 'triangle', gain: 0.1 }); break;
      case 'deny': this._tone({ f: 180, f2: 140, dur: 0.16, type: 'square', gain: 0.08 }); break;
      case 'shot':
        this._tone({ f: 1500, f2: 260, dur: 0.11, type: 'sawtooth', gain: 0.1 });
        this._burst({ dur: 0.07, gain: 0.14, f: 3600, f2: 900 }); break;
      case 'charged':
        this._tone({ f: 300, f2: 60, dur: 0.42, type: 'sawtooth', gain: 0.22 });
        this._tone({ f: 2200, f2: 500, dur: 0.22, type: 'square', gain: 0.07 });
        this._burst({ dur: 0.3, gain: 0.3, f: 900, f2: 160, type: 'lowpass' }); break;
      case 'chargeup': this._tone({ f: 200, f2: 1100, dur: 0.75, type: 'sawtooth', gain: 0.045, attack: 0.2 }); break;
      case 'hit': this._burst({ dur: 0.09, gain: 0.2, f: 1300, f2: 400, pan }); this._tone({ f: 240, f2: 120, dur: 0.09, type: 'square', gain: 0.07, pan }); break;
      case 'crit':
        this._tone({ f: 1320, dur: 0.22, type: 'triangle', gain: 0.16, pan });
        this._tone({ f: 1980, dur: 0.3, type: 'sine', gain: 0.1, at: 0.03, pan });
        this._burst({ dur: 0.12, gain: 0.2, f: 4200, f2: 1500, pan }); break;
      case 'miss': this._burst({ dur: 0.12, gain: 0.05, f: 2600, f2: 5200, q: 3 }); break;
      case 'warn':
        this._tone({ f: 660, dur: 0.11, type: 'square', gain: 0.1 });
        this._tone({ f: 660, dur: 0.11, type: 'square', gain: 0.1, at: 0.17 });
        this._tone({ f: 990, dur: 0.16, type: 'square', gain: 0.1, at: 0.34 }); break;
      case 'hurt':
        this._tone({ f: 130, f2: 45, dur: 0.38, type: 'sawtooth', gain: 0.3 });
        this._burst({ dur: 0.28, gain: 0.34, f: 500, f2: 90, type: 'lowpass' }); break;
      case 'block':
        this._tone({ f: 520, f2: 1040, dur: 0.18, type: 'triangle', gain: 0.14 });
        this._burst({ dur: 0.16, gain: 0.12, f: 5200, q: 4 }); break;
      case 'shield': this._tone({ f: 330, f2: 495, dur: 0.2, type: 'sine', gain: 0.09 }); break;
      case 'dodge': this._burst({ dur: 0.2, gain: 0.16, f: 700, f2: 3200, q: 1.4, pan }); break;
      case 'perfect':
        [660, 880, 1320].forEach((f, i) => this._tone({ f, dur: 0.2, type: 'triangle', gain: 0.13, at: i * 0.05 })); break;
      case 'roar':
        this._tone({ f: 92, f2: 46, dur: 0.9, type: 'sawtooth', gain: 0.24, attack: 0.08, pan });
        this._tone({ f: 138, f2: 60, dur: 0.8, type: 'square', gain: 0.07, attack: 0.1, pan });
        this._burst({ dur: 0.8, gain: 0.18, f: 420, f2: 120, type: 'lowpass', pan }); break;
      case 'emerge':
        this._tone({ f: 60, f2: 240, dur: 1.2, type: 'sawtooth', gain: 0.1, attack: 0.5 });
        this._burst({ dur: 1.2, gain: 0.1, f: 300, f2: 3200, q: 2 }); break;
      case 'orb': this._tone({ f: 520, f2: 300, dur: 0.22, type: 'sine', gain: 0.1, pan }); break;
      case 'pop': this._tone({ f: 900, f2: 1800, dur: 0.07, type: 'triangle', gain: 0.12, pan }); this._burst({ dur: 0.06, gain: 0.1, f: 3000, pan }); break;
      case 'slam':
        this._tone({ f: 70, f2: 30, dur: 0.7, type: 'sine', gain: 0.4 });
        this._burst({ dur: 0.5, gain: 0.3, f: 260, f2: 60, type: 'lowpass' }); break;
      case 'subdue':
        [392, 523, 659, 784].forEach((f, i) => this._tone({ f, dur: 0.3, type: 'triangle', gain: 0.12, at: i * 0.07 })); break;
      case 'sealgood':
        [523, 659, 784, 1047, 1319].forEach((f, i) => this._tone({ f, dur: 0.34, type: 'triangle', gain: 0.13, at: i * 0.075 }));
        this._burst({ dur: 0.7, gain: 0.1, f: 2400, f2: 7000, q: 2, at: 0.1 }); break;
      case 'sealbad': this._tone({ f: 330, f2: 160, dur: 0.3, type: 'square', gain: 0.09 }); break;
      case 'defeat':
        [330, 262, 196, 131].forEach((f, i) => this._tone({ f, dur: 0.5, type: 'sawtooth', gain: 0.1, at: i * 0.16 })); break;
      case 'scan':
        this._tone({ f: 1400, f2: 700, dur: 0.6, type: 'sine', gain: 0.13 });
        this._tone({ f: 2100, f2: 1050, dur: 0.5, type: 'sine', gain: 0.05, at: 0.08 }); break;
      case 'reveal': this._tone({ f: 1760, dur: 0.12, type: 'sine', gain: 0.07 }); break;
      case 'pickup':
        [784, 988, 1175].forEach((f, i) => this._tone({ f, dur: 0.14, type: 'triangle', gain: 0.11, at: i * 0.05 })); break;
      case 'level':
        [523, 659, 784, 1047].forEach((f, i) => this._tone({ f, dur: 0.4, type: 'triangle', gain: 0.13, at: i * 0.09 }));
        this._tone({ f: 1568, dur: 0.6, type: 'sine', gain: 0.08, at: 0.36 }); break;
      case 'alarm':
        this._tone({ f: 440, f2: 330, dur: 0.4, type: 'sawtooth', gain: 0.11 });
        this._tone({ f: 440, f2: 330, dur: 0.4, type: 'sawtooth', gain: 0.11, at: 0.45 }); break;
      case 'step': this._burst({ dur: 0.05, gain: 0.035, f: 420, type: 'lowpass' }); break;
      default: break;
    }
  }

  // 배경 드론: world(잔잔) / enc(긴장) / off
  ambient(mode) {
    if (!this.ctx) return;
    if (this.amb && this.amb.mode === mode) return;
    const c = this.ctx, t = c.currentTime;
    if (this.amb) {
      const old = this.amb;
      old.gain.gain.setTargetAtTime(0.0001, t, 0.4);
      setTimeout(() => old.nodes.forEach((n) => { try { n.stop(); } catch { /* 이미 정지 */ } }), 1800);
      this.amb = null;
    }
    if (mode === 'off') return;
    const base = mode === 'enc' ? 55 : 49;
    const gain = c.createGain(); gain.gain.value = 0.0001;
    const flt = c.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = mode === 'enc' ? 520 : 380; flt.Q.value = 1.2;
    const nodes = [];
    [1, 1.498, 2.01, 3.0].forEach((m, i) => {
      const o = c.createOscillator(); o.type = i % 2 ? 'triangle' : 'sawtooth';
      o.frequency.value = base * m; o.detune.value = (i - 1.5) * 7;
      const g = c.createGain(); g.gain.value = [0.5, 0.22, 0.16, 0.06][i];
      o.connect(g); g.connect(flt); o.start(); nodes.push(o);
    });
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07;
    const lg = c.createGain(); lg.gain.value = 140;
    lfo.connect(lg); lg.connect(flt.frequency); lfo.start(); nodes.push(lfo);
    flt.connect(gain); gain.connect(this.master);
    gain.gain.setTargetAtTime(mode === 'enc' ? 0.085 : 0.06, t, 1.2);
    this.amb = { mode, gain, flt, nodes };
  }

  // 0..1 긴장도: 추적도·위기 상황에서 심장 박동을 겹칩니다
  setTension(v) { this.tension = Math.max(0, Math.min(1, v)); }

  update(now) {
    if (!this.ctx || !this.enabled || this.tension < 0.45) return;
    const gap = 1.25 - this.tension * 0.7;
    if (now - this._beatAt < gap) return;
    this._beatAt = now;
    const g = 0.1 + this.tension * 0.14;
    this._tone({ f: 62, f2: 40, dur: 0.16, type: 'sine', gain: g });
    this._tone({ f: 56, f2: 36, dur: 0.2, type: 'sine', gain: g * 0.7, at: 0.2 });
  }
}
