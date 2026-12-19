// World-space text panels rendered from 2D canvases.
import * as THREE from 'three';

export class CanvasPanel {
  /**
   * @param w,h  world size in metres
   * @param px   canvas pixels per metre
   */
  constructor(w, h, px = 512) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(w * px);
    this.canvas.height = Math.round(h * px);
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false }),
    );
    this.mesh.renderOrder = 10;
    this._last = '';
  }

  /** Redraw only when `key` changes. `fn(ctx, W, H)` draws. */
  draw(key, fn) {
    if (key === this._last) return;
    this._last = key;
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    fn(ctx, canvas.width, canvas.height);
    this.texture.needsUpdate = true;
  }
}

export function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 6; ctx.stroke(); }
}

/** Floating feedback text ("PERFECT", "+250") – pooled sprites with cached textures. */
export class Popups {
  constructor(parent, size = 8) {
    this.cache = new Map();
    this.pool = [];
    for (let i = 0; i < size; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false }));
      s.visible = false;
      s.renderOrder = 20;
      s.userData.life = 0;
      parent.add(s);
      this.pool.push(s);
    }
    this.i = 0;
  }

  _tex(text, color) {
    const key = text + color;
    if (this.cache.has(key)) return this.cache.get(key);
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.font = 'bold 84px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(text, 256, 64);
    ctx.fillStyle = color; ctx.fillText(text, 256, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.cache.set(key, t);
    return t;
  }

  show(text, color, pos) {
    const s = this.pool[this.i++ % this.pool.length];
    s.material.map = this._tex(text, color);
    s.material.needsUpdate = true;
    s.position.copy(pos);
    s.scale.set(0.4, 0.1, 1);
    s.material.opacity = 1;
    s.userData.life = 0.8;
    s.visible = true;
  }

  update(dt) {
    for (const s of this.pool) {
      if (!s.visible) continue;
      s.userData.life -= dt;
      s.position.y += dt * 0.35;
      s.material.opacity = Math.max(0, s.userData.life / 0.8);
      if (s.userData.life <= 0) s.visible = false;
    }
  }
}

/** Simple pooled particle burst for impacts. */
export class Sparks {
  constructor(parent, count = 96) {
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({ size: 0.025, color: 0xffffff, transparent: true, depthWrite: false });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    parent.add(this.points);
    this.count = count;
    this.i = 0;
    this.pos.fill(9999);
  }

  burst(p, color, n = 16) {
    this.mat.color.set(color);
    for (let k = 0; k < n; k++) {
      const i = this.i++ % this.count;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
      const sp = 1 + Math.random() * 2;
      this.vel[i * 3] = Math.sin(ph) * Math.cos(th) * sp;
      this.vel[i * 3 + 1] = Math.cos(ph) * sp;
      this.vel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * sp;
      this.life[i] = 0.5;
    }
  }

  update(dt) {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = 9999; continue; }
      this.vel[i * 3 + 1] -= 4 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}
