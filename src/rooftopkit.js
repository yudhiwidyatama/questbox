// Shared helpers for the rooftop scenery: GLSL snippets, geometry builders (many parts merged into one
// draw call), the truss generator and the canvas textures (ring canvas, roof pavers, clouds).

import * as THREE from 'three';
import { fbm } from './beachmath.js';
import {
  RING_HALF, APRON, BLOCK, ROAD, rng,
} from './rooftopmath.js';

export const f = (x) => (Number.isInteger(x) ? `${x}.0` : String(x)); // JS number -> GLSL float literal
export const col = (hex) => new THREE.Color(hex);
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const UPV = new THREE.Vector3(0, 1, 0);
export const tmpM = new THREE.Matrix4();
export const tmpQ = new THREE.Quaternion();
export const tmpS = new THREE.Vector3();
export const tmpP = new THREE.Vector3();

// Sine-free hashes (stable on mobile GPUs).
export const HASH_GLSL = /* glsl */`
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
`;

export const SKY_GLSL = /* glsl */`
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uGlow;
uniform float uGlowStrength;
uniform vec3 uMoonDir;
uniform vec3 uMoonColor;
vec3 skyColor(vec3 d) {
  float t = pow(clamp(d.y, 0.0, 1.0), 0.5);
  vec3 c = mix(uSkyHorizon, uSkyTop, t);
  c += uGlow * uGlowStrength * exp(-max(d.y, 0.0) * 9.0) * 0.6; // light pollution over the city
  float mu = max(dot(d, uMoonDir), 0.0);
  c += uMoonColor * pow(mu, 12.0) * 0.12;
  return c;
}`;

// City constants shared by the street and highway shaders.
export const CITY_GLSL = /* glsl */`
const float BLOCK = ${f(BLOCK)};
const float ROAD = ${f(ROAD)};
float roadOffset(float v) { return mod(v, BLOCK) - BLOCK * 0.5; } // signed distance to the nearest road centre line
// One lane of traffic: returns (light, car mask). s = position along the lane (m).
vec2 traffic(float s, float lane, float id, float t, float speed, float density, float px) {
  float sp = speed * (0.75 + 0.5 * hash12(vec2(id, lane)));
  float spacing = 9.0 + 16.0 * hash12(vec2(lane * 3.1, id * 1.7));
  float q = s + t * sp + hash12(vec2(id, lane * 7.0)) * 100.0;
  float cell = floor(q / spacing);
  float occ = step(hash12(vec2(cell, id * 13.0 + lane)), density);
  float u = fract(q / spacing) * spacing;          // metres into the cell
  float aa = max(px, 0.05);
  float body = smoothstep(0.0, aa, u) * (1.0 - smoothstep(4.4 - aa, 4.4, u));
  float lamp = 1.0 - smoothstep(0.0, 0.9 + aa, u); // lights at the front of the car
  // far away (car smaller than a pixel): use the average brightness so lanes don't shimmer
  float avg = density * 4.4 / spacing;
  float lod = smoothstep(0.8, 3.0, px);
  return vec2(mix(occ * (0.35 * body + lamp), avg * 0.55, lod), mix(occ * body, avg, lod));
}
`;

// ------------------------------------------------------------------------------------------ builders
/** Collects triangles (position, normal, colour, slew pivot) from many parts into one geometry = one draw call. */
export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.v = []; this.pivot = [0, 0, 0, 0]; }

  /** Parts added after this slowly slew (rotate back and forth) around a vertical axis at (x, z). */
  setPivot(x = 0, z = 0, speed = 0, phase = 0) { this.pivot = [x, z, speed, phase]; return this; }

  add(geo, matrix, color) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    const local = g.attributes.position.clone();
    if (matrix) g.applyMatrix4(matrix);
    const pos = g.attributes.position, nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      this.p.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      const c = typeof color === 'function' ? color(local.getX(i), local.getY(i), local.getZ(i)) : color;
      this.c.push(c.r, c.g, c.b);
      this.v.push(...this.pivot);
    }
    g.dispose();
    return this;
  }

  /** A box between two corners (axis-aligned). */
  box(x0, y0, z0, x1, y1, z1, color) {
    return this.add(UNIT_BOX, tmpM.compose(tmpP.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), tmpQ.identity(),
      tmpS.set(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0))).clone(), color);
  }

  /** A cylinder (rod) from a to b. */
  rod(a, b, r, color, radial = 6) {
    const d = tmpP.subVectors(b, a);
    const len = d.length();
    if (len < 1e-4) return this;
    const q = new THREE.Quaternion().setFromUnitVectors(UPV, d.clone().normalize());
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(r, len, r));
    return this.add(rodGeo(radial), m, color);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aPivot', new THREE.Float32BufferAttribute(this.v, 4));
    g.computeBoundingSphere();
    return g;
  }
}

/** Emissive parts: colour + LED slot (0 = own colour, 1 = accent, 2 = accent 2) + base and beat-pulse weights. */
export class LedBuilder {
  constructor() { this.p = []; this.c = []; this.l = []; }
  add(geo, matrix, color, slot = 0, base = 1, pulse = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      this.p.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.c.push(color.r, color.g, color.b);
      this.l.push(slot, base, pulse);
    }
    g.dispose();
    return this;
  }
  box(x0, y0, z0, x1, y1, z1, color, slot, base, pulse) {
    return this.add(UNIT_BOX, new THREE.Matrix4().compose(V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), new THREE.Quaternion(),
      V(Math.abs(x1 - x0) || 0.001, Math.abs(y1 - y0) || 0.001, Math.abs(z1 - z0) || 0.001)), color, slot, base, pulse);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aLed', new THREE.Float32BufferAttribute(this.l, 3));
    g.computeBoundingSphere();
    return g;
  }
}

export const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
export const rodCache = new Map();
export function rodGeo(radial) {
  if (!rodCache.has(radial)) rodCache.set(radial, new THREE.CylinderGeometry(1, 1, 1, radial, 1, false));
  return rodCache.get(radial);
}

export const compose = (x, y, z, ry = 0, s = 1, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    typeof s === 'number' ? V(s, s, s) : s);

/** Square truss (4 chords + zig-zag lacing on every face) from a to b. */
export function truss(b, a, c, size, color) {
  const d = new THREE.Vector3().subVectors(c, a);
  const len = d.length();
  const dir = d.clone().normalize();
  const u = Math.abs(dir.y) > 0.9 ? V(1, 0, 0) : new THREE.Vector3().crossVectors(dir, UPV).normalize();
  const v = new THREE.Vector3().crossVectors(dir, u).normalize();
  const h = size / 2;
  const offs = [[h, h], [-h, h], [-h, -h], [h, -h]].map(([s, t]) => u.clone().multiplyScalar(s).add(v.clone().multiplyScalar(t)));
  for (const o of offs) b.rod(a.clone().add(o), c.clone().add(o), 0.024, color, 6);
  const n = Math.max(2, Math.round(len / 0.45));
  for (let k = 0; k < 4; k++) {
    const o1 = offs[k], o2 = offs[(k + 1) % 4];
    for (let i = 0; i < n; i++) {
      const p1 = a.clone().addScaledVector(dir, (len * i) / n).add(i % 2 ? o1 : o2);
      const p2 = a.clone().addScaledVector(dir, (len * (i + 1)) / n).add(i % 2 ? o2 : o1);
      b.rod(p1, p2, 0.011, color, 4);
    }
  }
}

// ------------------------------------------------------------------------------------------ textures
export function canvas2d(w, h) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext && c.getContext('2d');
  return g ? { c, g } : null;
}

export function canvasTexture(c, repeat = false) {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Tileable cloud noise (sampled twice by the sky shader at different scales). */
export function makeCloudTexture(size = 256, period = 8) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = fbm((x / size) * period, (y / size) * period, 5, period);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.round(Math.min(1, Math.max(0, (v - 0.2) / 0.6)) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Ring canvas: the square top (canvas with the centre logo, corner colours, scuffs) in the upper 1024 px,
 * and the skirt banner in the lower 128 px strip. Text in the strip is drawn squeezed because the
 * strip is stretched 1.8x along each side of the ring.
 */
export function makeRingTexture() {
  const cv = canvas2d(1024, 1152);
  if (!cv) return null;
  const { c, g } = cv;
  const r = rng(21);
  const S = 1024, k = S / (2 * (RING_HALF + APRON)); // px per metre
  const toPx = (m) => (m + RING_HALF + APRON) * k;
  // apron (outside the ropes) and canvas
  g.fillStyle = '#121a2e'; g.fillRect(0, 0, S, S);
  const inner = toPx(-RING_HALF), innerW = toPx(RING_HALF) - inner;
  const grad = g.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S * 0.62);
  grad.addColorStop(0, '#2c4f86'); grad.addColorStop(1, '#1d355e');
  g.fillStyle = grad; g.fillRect(inner, inner, innerW, innerW);
  // woven canvas texture
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.025 + r() * 0.03})`;
    g.fillRect(inner + r() * innerW, inner + r() * innerW, 1 + r() * 3, 1);
  }
  // corner triangles: red (back-left), blue (front-right), white neutral corners
  const tri = (cx, cy, sx, sy, color) => {
    g.fillStyle = color; g.beginPath();
    g.moveTo(cx, cy); g.lineTo(cx + sx * 120, cy); g.lineTo(cx, cy + sy * 120); g.closePath(); g.fill();
  };
  tri(inner, inner + innerW, 1, -1, 'rgba(220,40,50,0.85)');           // (-x, +z)
  tri(inner + innerW, inner, -1, 1, 'rgba(40,110,230,0.85)');          // (+x, -z)
  tri(inner, inner, 1, 1, 'rgba(235,235,240,0.7)');
  tri(inner + innerW, inner + innerW, -1, -1, 'rgba(235,235,240,0.7)');
  // rope line and apron border
  g.strokeStyle = 'rgba(255,255,255,0.65)'; g.lineWidth = 3;
  g.strokeRect(inner + 2, inner + 2, innerW - 4, innerW - 4);
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 2;
  g.strokeRect(6, 6, S - 12, S - 12);
  // centre logo: rings of text around a QB monogram
  g.save(); g.translate(S / 2, S / 2);
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 6;
  g.beginPath(); g.arc(0, 0, 210, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 150, 0, Math.PI * 2); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.arc(0, 0, 150, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.8)';
  g.font = 'bold 150px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('QB', 0, 8);
  g.font = 'bold 34px Arial, sans-serif';
  const ringText = '\u2022 QUESTBOX \u2022 ROOFTOP SERIES \u2022 JAKARTA ';
  for (let i = 0; i < ringText.length; i++) {
    g.save(); g.rotate((i / ringText.length) * Math.PI * 2); g.fillText(ringText[i], 0, -180); g.restore();
  }
  g.restore();
  // apron text (readable from inside the ring)
  g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = 'bold 30px Arial, sans-serif'; g.textAlign = 'center';
  for (let s = 0; s < 4; s++) {
    g.save(); g.translate(S / 2, S / 2); g.rotate((s * Math.PI) / 2);
    g.fillText('QUESTBOX  \u2022  FIGHT NIGHT', 0, S / 2 - 22); g.restore();
  }
  // scuffs and resin marks from footwork
  for (let i = 0; i < 160; i++) {
    const x = inner + r() * innerW, y = inner + r() * innerW;
    g.fillStyle = `rgba(${r() < 0.6 ? '200,210,230' : '10,15,25'},${0.03 + r() * 0.05})`;
    g.beginPath(); g.ellipse(x, y, 6 + r() * 26, 3 + r() * 10, r() * 3, 0, Math.PI * 2); g.fill();
  }
  // skirt banner strip (y 1024..1152): squeezed text, stretched back by the skirt mapping
  g.fillStyle = '#0b1020'; g.fillRect(0, 1024, S, 128);
  g.fillStyle = '#e8edf7';
  g.save(); g.translate(0, 1088); g.scale(1 / 1.8, 1);
  g.font = 'bold 74px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('QUESTBOX \u2022 ROOFTOP FIGHT NIGHT \u2022 JAKARTA', S * 0.9, 0);
  g.restore();
  g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(0, 1030, S, 3); g.fillRect(0, 1143, S, 3);
  return canvasTexture(c);
}

/** Concrete roof pavers (0.6 m) with joints, drains and stains. */
export function makePaverTexture() {
  const cv = canvas2d(512, 512);
  if (!cv) return null;
  const { c, g } = cv;
  const r = rng(33);
  const n = 8, s = 512 / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = 128 + Math.round((r() - 0.5) * 22);
      g.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      g.fillRect(i * s, j * s, s, s);
      for (let k = 0; k < 60; k++) {
        const w = Math.round((r() - 0.5) * 30);
        g.fillStyle = `rgba(${v + w},${v + w},${v + w - 4},0.35)`;
        g.fillRect(i * s + r() * s, j * s + r() * s, 1 + r() * 2, 1 + r() * 2);
      }
    }
  }
  g.strokeStyle = 'rgba(40,40,44,0.9)'; g.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, 512); g.stroke();
    g.beginPath(); g.moveTo(0, i * s); g.lineTo(512, i * s); g.stroke();
  }
  for (let k = 0; k < 6; k++) { // water stains
    const x = r() * 512, y = r() * 512, rad = 20 + r() * 60;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(60,60,64,0.25)'); gr.addColorStop(1, 'rgba(60,60,64,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return canvasTexture(c, true);
}
