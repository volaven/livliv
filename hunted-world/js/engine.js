// 렌더러와 후처리(블룸 + 렌즈 효과). 화면(Stage)을 하나 받아 매 프레임 그립니다.
const THREE = window.THREE;

// 렌즈 패스: 비네트, 색수차, 주사선, 입자감, 피격·피추적 색조
const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.9 },
    uAberration: { value: 0.0012 },
    uScan: { value: 0.035 },
    uGrain: { value: 0.035 },
    uDamage: { value: 0 },
    uHunted: { value: 0 },
    uFlash: { value: 0 },
    uShield: { value: 0 },
    uFade: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uAberration;
    uniform float uScan; uniform float uGrain; uniform float uDamage; uniform float uHunted; uniform float uFlash;
    uniform float uShield; uniform float uFade; uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p){ p = fract(p*vec2(443.897,441.423)); p += dot(p, p.yx+19.19); return fract((p.x+p.y)*p.x); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c,c);
      float ab = uAberration * (1.0 + uDamage*6.0) * (0.4 + r2*4.0);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + c*ab).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - c*ab).b;
      col *= 1.0 - uScan * (0.5+0.5*sin(vUv.y*uRes.y*1.6 + uTime*3.0));
      col += (hash(vUv*uRes + fract(uTime)*91.7) - 0.5) * uGrain;
      float vig = smoothstep(0.95, 0.18, r2*2.1);
      col *= mix(1.0, vig, uVignette);
      vec3 ember = vec3(1.0,0.22,0.12);
      float edge = smoothstep(0.08,0.5,r2*1.6);
      col += ember * edge * (uHunted*0.30*(0.75+0.25*sin(uTime*3.2)) + uDamage*0.85);
      col = mix(col, col*vec3(1.05,0.72,0.72), uDamage*0.6);
      col += vec3(0.45,0.92,1.0) * edge * uShield * 0.32;
      col = mix(col, vec3(1.0,0.97,0.9), uFlash);
      col *= 1.0 - uFade;
      gl_FragColor = vec4(col,1.0);
    }`,
};

const QUALITY = {
  low: { dpr: 1.0, bloom: false },
  medium: { dpr: 1.5, bloom: true },
  high: { dpr: 2.0, bloom: true },
};

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x0b0a14, 1);
    this.renderer.autoClear = true;
    this.width = 1; this.height = 1;
    this.stage = null;
    this.time = 0;
    this.timeScale = 1;
    this.quality = 'medium';
    this.autoQuality = true;
    this._slow = 0;

    this.composer = new THREE.EffectComposer(this.renderer);
    this.renderPass = new THREE.RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.bloom = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.62);
    this.lens = new THREE.ShaderPass(LensShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.lens);
    this.fx = this.lens.uniforms;

    this.shake = 0;
    this._shakeOff = new THREE.Vector3();
    this.setQuality('auto');
  }

  setQuality(q) {
    this.autoQuality = q === 'auto';
    if (this.autoQuality) {
      const small = Math.min(window.innerWidth, window.innerHeight) < 520;
      const cores = navigator.hardwareConcurrency || 4;
      q = small || cores <= 4 ? 'medium' : 'high';
    }
    this.quality = q;
    this._applyQuality();
  }

  _applyQuality() {
    const cfg = QUALITY[this.quality];
    this.dpr = Math.min(window.devicePixelRatio || 1, cfg.dpr);
    this.bloom.enabled = cfg.bloom;
    this.resize(this.width, this.height, true);
  }

  resize(w, h, force = false) {
    w = Math.max(1, Math.floor(w)); h = Math.max(1, Math.floor(h));
    if (!force && w === this.width && h === this.height) return;
    this.width = w; this.height = h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(w, h);
    this.fx.uRes.value.set(w, h);
    if (this.stage) this.stage.resize(w, h);
  }

  setStage(stage) {
    if (this.stage && this.stage.leave) this.stage.leave();
    this.stage = stage;
    this.renderPass.scene = stage.scene;
    this.renderPass.camera = stage.camera;
    stage.resize(this.width, this.height);
    if (stage.enter) stage.enter();
  }

  addShake(amount) { this.shake = Math.min(1.2, this.shake + amount); }

  frame(rawDt) {
    const dt = Math.min(0.05, rawDt) * this.timeScale;
    this.time += dt;
    const stage = this.stage;
    if (!stage) return;
    stage.update(dt, this.time, rawDt);

    const b = stage.bloom || { strength: 0.85, radius: 0.55, threshold: 0.62 };
    this.bloom.strength = b.strength; this.bloom.radius = b.radius; this.bloom.threshold = b.threshold;
    this.fx.uTime.value = this.time;

    // 화면 흔들림: 카메라를 잠깐 밀었다가 그린 뒤 되돌립니다
    const cam = stage.camera;
    if (this.shake > 0.001) {
      const s = this.shake * this.shake * 0.22;
      this._shakeOff.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, 0).applyQuaternion(cam.quaternion);
      cam.position.add(this._shakeOff);
      this.shake = Math.max(0, this.shake - rawDt * 2.6);
    } else this._shakeOff.set(0, 0, 0);

    this.composer.render(rawDt);
    cam.position.sub(this._shakeOff);

    // 자동 품질: 느린 프레임이 이어지면 한 단계 내립니다 (올리지는 않습니다)
    if (this.autoQuality && this.quality !== 'low') {
      this._slow = rawDt > 0.034 ? this._slow + rawDt : Math.max(0, this._slow - rawDt * 0.5);
      if (this._slow > 2.5) {
        this._slow = 0;
        this.quality = this.quality === 'high' ? 'medium' : 'low';
        this._applyQuality();
      }
    }
  }

  // 3D 물체를 작은 그림으로 찍어 data URL로 돌려줍니다 (도감 썸네일용)
  snapshot(object, { size = 256, fov = 30, yaw = 0.55, pitch = 0.12, fit = 1.25 } = {}) {
    const scene = new THREE.Scene();
    scene.add(object);
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.05, 200);
    const dist = (sphere.radius * fit) / Math.sin(THREE.MathUtils.degToRad(fov / 2));
    cam.position.set(
      sphere.center.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      sphere.center.y + Math.sin(pitch) * dist,
      sphere.center.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    cam.lookAt(sphere.center);
    const rt = new THREE.WebGLRenderTarget(size, size);
    const prevColor = this.renderer.getClearColor(new THREE.Color());
    const prevAlpha = this.renderer.getClearAlpha();
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setRenderTarget(rt);
    this.renderer.clear();
    this.renderer.render(scene, cam);
    const px = new Uint8Array(size * size * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(prevColor, prevAlpha);
    rt.dispose();
    scene.remove(object);
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const src = (size - 1 - y) * size * 4;
      img.data.set(px.subarray(src, src + size * 4), y * size * 4);
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  }
}

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}
