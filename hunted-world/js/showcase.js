// 전시대: 결과 화면과 도감 상세에서 포식체를 돌려 보는 3D 뷰어입니다.
import { SPECIES } from './data.js';
import { SHARED, ringMaterial, glowSprite, makeDust, Particles, damp, clamp } from './fx.js';
import { Creature } from './creatures.js';

const THREE = window.THREE;

export class ShowcaseStage {
  constructor({ input }) {
    this.input = input;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
    this.bloom = { strength: 0.95, radius: 0.6, threshold: 0.55 };
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    this.yaw = 0.5; this.pitch = 0.12; this.spin = 0.45; this.zoom = 1;
    this.shift = 0.16;          // 화면 위쪽으로 올려 보이는 비율
    this.cr = null;
    this.locked = false;

    // 받침대: 겹친 고리와 아래에서 올라오는 빛
    this.rings = [];
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMaterial(0x8cf5e0, i === 1 ? 1 : 0));
      r.rotation.x = -Math.PI / 2;
      r.material.uniforms.uAlpha.value = [0.9, 0.55, 0.3][i];
      this.scene.add(r); this.rings.push(r);
    }
    this.glow = glowSprite(0x8cf5e0, 6, 0.35);
    this.scene.add(this.glow);
    this.back = glowSprite(0x8cf5e0, 14, 0.16);
    this.scene.add(this.back);
    this.dust = makeDust(160, 7, 0xd6fff6);
    this.scene.add(this.dust);
    this.particles = new Particles(240);
    this.scene.add(this.particles.points);
    this._c = new THREE.Vector3();
  }

  show(id, { locked = false, sealed = false } = {}) {
    if (this.cr) { this.pivot.remove(this.cr.group); this.cr.dispose(); this.cr = null; }
    const spec = SPECIES[id];
    this.spec = spec; this.locked = locked; this.sealed = sealed;
    const cr = new Creature(id);
    this.cr = cr;
    this.pivot.add(cr.group);
    cr.group.position.y = cr.grounded ? 0 : spec.hover * 0.55 + 0.6;
    cr.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(cr.group);
    this.sphere = box.getBoundingSphere(new THREE.Sphere());
    this.radius = Math.max(1.1, this.sphere.radius);
    const col = new THREE.Color(locked ? 0x5a5670 : spec.rim);
    this.rings.forEach((r, i) => { r.material.uniforms.uColor.value.copy(col); r.scale.setScalar(this.radius * [2.3, 3.1, 4.2][i]); r.position.y = 0.02 + i * 0.01; });
    this.glow.material.color.copy(col); this.back.material.color.copy(col);
    this.glow.position.set(0, 0.3, 0); this.glow.scale.setScalar(this.radius * 3.4);
    this.back.position.set(0, this.sphere.center.y, -this.radius * 1.2); this.back.scale.setScalar(this.radius * 6);
    // 미발견 개체는 윤곽만 보입니다
    cr.setTint(0); cr.setFlash(0);
    cr.mats.body.uniforms.uRimGain.value = locked ? 0.25 : cr.mats.body.uniforms.uRimGain.value;
    if (locked) { cr.mats.body.uniforms.uBase.value.set(0x07060d); cr.mats.core.uniforms.uCore.value.set(0x15131f); cr.mats.glow.uniforms.uOpacity.value = 0; }
    cr.setDissolve(sealed ? 1 : 0);
    this.appear = sealed ? 0 : 1;
    this.yaw = 0.5; this.pitch = 0.1; this.zoom = 1;
    this.t0 = -1;
  }

  enter() { SHARED.uFogDensity.value = 0; SHARED.uCut.value = 0; }

  resize(w, h) {
    this.w = w; this.h = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const scale = h / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.dust.material.uniforms.uScale.value = scale;
    this.particles.mat.uniforms.uScale.value = scale;
  }

  update(dt, t) {
    SHARED.uTime.value = t;
    if (!this.cr) return;
    const look = this.input.consumeLook(0.006);
    this.zoom = clamp(this.zoom - this.input.consumeZoom() * 0.08, 0.7, 1.5);
    if (look.x || look.y) { this.yaw -= look.x; this.pitch = clamp(this.pitch + look.y, -0.25, 0.7); this.idle = 0; }
    else { this.idle = (this.idle || 0) + dt; if (this.idle > 1.2) this.yaw += dt * this.spin; }
    if (this.appear < 1) {
      this.appear = Math.min(1, this.appear + dt / 1.3);
      this.cr.setDissolve(1 - this.appear);
      if (Math.random() < 0.7) this.particles.emit(this._c.copy(this.sphere.center), this.cr.mats.body.uniforms.uRim.value, { n: 3, speed: 2.2, life: 0.8, size: 0.09, spread: this.radius });
    }
    this.particles.update(dt);
    this.pivot.rotation.y = this.yaw;
    const a = this.cr.anim;
    a.walk = this.locked ? 0 : 0.5; a.aggro = damp(a.aggro, this.locked ? 0 : 0.25 + 0.25 * Math.sin(t * 0.7), 3, dt);
    this.cr.update(this.locked ? 0.6 : t);
    // 세로 화면에서는 폭에 맞추고, 가로에서는 높이에 맞춥니다
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const fit = Math.min(vfov * (1 - this.shift * 2) * 0.5, hfov * 0.5);
    const dist = (this.radius * 1.25) / Math.sin(Math.max(0.08, fit * 0.9)) / this.zoom;
    const c = this.sphere.center;
    this.camera.position.set(0, c.y + Math.sin(this.pitch) * dist, Math.cos(this.pitch) * dist);
    this.camera.lookAt(0, c.y, 0);
    const portrait = this.h > this.w;
    if (portrait) this.camera.setViewOffset(this.w, this.h, 0, this.h * this.shift, this.w, this.h);
    else this.camera.setViewOffset(this.w, this.h, this.w * 0.2, 0, this.w, this.h);
    this.rings[0].rotation.z = t * 0.2; this.rings[1].rotation.z = -t * 0.35; this.rings[2].rotation.z = t * 0.1;
    this.dust.material.uniforms.uCenter.value.set(0, c.y, 0);
  }
}
