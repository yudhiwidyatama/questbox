// "Coach Kai" – QuestBox's original stylised coach: one smooth skinned mesh generated in code
// (big friendly head, simple expressive face, sporty outfit, real boxing gloves).
//
// Pure JS, no Three.js: geometry, skin weights, bone poses and CPU skinning live here so the
// character can be unit-tested and previewed in Node. src/coach.js wraps the arrays in a
// THREE.SkinnedMesh (one draw call). The coach is driven by the joint positions from
// coachpose.js (keyframes + IK); every bone is posed directly in coach space.
//
// Coach space: facing +Z (toward the player), +Y up, metres. Like coachpose.js, side 'L' is the
// screen-left arm (x < 0, blue glove) – anatomically the coach's right arm, see BONES[].vrm.
import { solveSkeleton, samplePose, MOVES } from './coachpose.js';

// ---------------------------------------------------------------- small vector / quaternion kit
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const spow = (x, e) => Math.sign(x) * Math.abs(x) ** e;
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];

export const qIdentity = () => [0, 0, 0, 1];
export function qMul(a, b) {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
}
export const qConj = (q) => [-q[0], -q[1], -q[2], q[3]];
export function qRot(q, v) {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w - iw * x - iy * z + iz * y, iy * w - iw * y - iz * x + ix * z, iz * w - iw * z - ix * y + iy * x];
}
export function qAxis(axis, angle) { const s = Math.sin(angle / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; }
const qNorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
/** Shortest rotation taking unit vector a onto unit vector b (same algorithm as three.js). */
export function qFromUnit(a, b) {
  let r = dot(a, b) + 1;
  if (r < 1e-8) return qNorm(Math.abs(a[0]) > Math.abs(a[2]) ? [-a[1], a[0], 0, 0] : [0, -a[2], a[1], 0]);
  return qNorm([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], r]);
}
/** Rotation whose matrix columns are the orthonormal basis x, y, z. */
function qFromBasis(x, y, z) {
  const m11 = x[0], m12 = y[0], m13 = z[0], m21 = x[1], m22 = y[1], m23 = z[1], m31 = x[2], m32 = y[2], m33 = z[2];
  const tr = m11 + m22 + m33;
  let s;
  if (tr > 0) { s = 0.5 / Math.sqrt(tr + 1); return qNorm([(m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s]); }
  if (m11 > m22 && m11 > m33) { s = 2 * Math.sqrt(1 + m11 - m22 - m33); return qNorm([0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s]); }
  if (m22 > m33) { s = 2 * Math.sqrt(1 + m22 - m11 - m33); return qNorm([(m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s]); }
  s = 2 * Math.sqrt(1 + m33 - m11 - m22);
  return qNorm([(m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s]);
}
function qToMat(q) { // row-major 3x3
  const [x, y, z, w] = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}

// ---------------------------------------------------------------- palette (sRGB hex → linear)
const lin = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => (c / 255) ** 2.2);
const PALETTE = {
  skin: 0xf2bd94, skinShade: 0xe6a47c, blush: 0xf59088, hair: 0x3b271d, brow: 0x35231a,
  eyeWhite: 0xfbfbff, pupil: 0x1d1a24, mouth: 0x7c2231, teeth: 0xffffff,
  tank: 0x16a387, trim: 0xffffff, shorts: 0x252a35, stripe: 0xffffff, band: 0xe5463d,
  sock: 0xffffff, shoe: 0xf6f6f6, sole: 0x2c3039, accent: 0x16a387, gloveBand: 0xffffff,
};

// ---------------------------------------------------------------- skeleton
/** Bones (flat: every bone is posed directly in coach space). vrm = VRM humanoid name. */
export const BONES = [
  ['hips', 'hips'], ['spine', 'chest'], ['head', 'head'], ['eyes', null], ['mouth', null], ['brow.L', null], ['brow.R', null],
  ['upperArm.L', 'rightUpperArm'], ['upperArm.R', 'leftUpperArm'], ['foreArm.L', 'rightLowerArm'], ['foreArm.R', 'leftLowerArm'],
  ['hand.L', 'rightHand'], ['hand.R', 'leftHand'], ['thigh.L', 'rightUpperLeg'], ['thigh.R', 'leftUpperLeg'],
  ['shin.L', 'rightLowerLeg'], ['shin.R', 'leftLowerLeg'], ['foot.L', 'rightFoot'], ['foot.R', 'leftFoot'],
].map(([name, vrm], index) => ({ name, vrm, index }));
const BI = Object.fromEntries(BONES.map((b) => [b.name, b.index]));
const SX = { L: -1, R: 1 };
const SIDES = ['L', 'R'];

/** Rest (bind) pose = the guard stance. */
export const J0 = solveSkeleton(samplePose(MOVES.guard, 0));
const hipJoint = (j, s) => [j.hip[0] + SX[s] * 0.1, j.hip[1], j.hip[2]];
const FOOT_Y = 0.05; // shoes stay planted even when the leg IK cannot quite reach its foot target
const ankle = (j, s) => [j.foot[s][0], FOOT_Y, j.foot[s][2]];
const NECK = 0.12;                       // neck pivot: this far from the chest joint toward the head
export const HEAD_R = [0.166, 0.186, 0.168]; // big friendly head (ellipsoid radii)
const H0 = J0.head;
const NECK0 = norm(sub(J0.head, J0.chest));
const P0 = add(J0.chest, mul(NECK0, NECK));

/** Point on the front of the head ellipsoid at (x, y) from its centre, with its surface frame. */
function faceFrame(x, y) {
  const [rx, ry, rz] = HEAD_R;
  const z = rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2 - (y / ry) ** 2));
  const n = norm([x / rx ** 2, y / ry ** 2, z / rz ** 2]);
  const tx = norm(cross(Y, n));
  return { S: [H0[0] + x, H0[1] + y, H0[2] + z], n, tx, ty: cross(n, tx) };
}
const FACE_Y = { eyes: 0.004, brows: 0.069, nose: -0.046, mouth: -0.088, cheeks: -0.052 };
const EYE_X = 0.062, BROW_X = 0.064;
const browFrame = (s) => faceFrame(SX[s] * BROW_X, FACE_Y.brows);
const mouthFrame = faceFrame(0, FACE_Y.mouth);

/** Rest origin + rest orientation of every bone. */
const REST = (() => {
  const r = BONES.map(() => ({ p: [0, 0, 0], q: qIdentity() }));
  const set = (name, p, q = qIdentity()) => { r[BI[name]] = { p, q }; };
  set('hips', J0.hip); set('spine', J0.hip); set('head', P0);
  set('eyes', [H0[0], H0[1] + FACE_Y.eyes, H0[2] + HEAD_R[2]]);
  set('mouth', add(mouthFrame.S, mul(mouthFrame.n, 0.004)), qFromBasis(mouthFrame.tx, mouthFrame.ty, mouthFrame.n));
  for (const s of SIDES) {
    const f = browFrame(s);
    set(`brow.${s}`, add(f.S, mul(f.n, 0.005)), qFromBasis(f.tx, f.ty, f.n));
    set(`upperArm.${s}`, J0.shoulder[s]); set(`foreArm.${s}`, J0.elbow[s]); set(`hand.${s}`, J0.glove[s]);
    set(`thigh.${s}`, hipJoint(J0, s)); set(`shin.${s}`, J0.knee[s]); set(`foot.${s}`, ankle(J0, s));
  }
  return r;
})();

// ---------------------------------------------------------------- mesh builder
class Builder {
  constructor() { this.P = []; this.C = []; this.W = []; this.I = []; this.n = 0; }

  vert(o, colorOf, weightOf) {
    this.P.push(o.p[0], o.p[1], o.p[2]);
    const c = colorOf(o);
    this.C.push(c[0], c[1], c[2]);
    this.W.push(normWeights(weightOf(o)));
    return this.n++;
  }

  /** Closed surface from rings of points (+ optional poles); rings may wrap (torus). */
  surface(rings, poleA, poleB, colorOf, weightOf, wrap = false) {
    const base = this.n, i0 = this.I.length, S = rings[0].length, R = rings.length;
    const off = poleA ? 1 : 0;
    const vid = (r, k) => base + off + ((r + R) % R) * S + ((k % S) + S) % S;
    if (poleA) this.vert(poleA, colorOf, weightOf);
    for (const ring of rings) for (const o of ring) this.vert(o, colorOf, weightOf);
    if (poleB) this.vert(poleB, colorOf, weightOf);
    const t = (a, b, c) => this.I.push(a, b, c);
    if (poleA) for (let k = 0; k < S; k++) t(base, vid(0, k + 1), vid(0, k));
    for (let r = 0; r < (wrap ? R : R - 1); r++) {
      for (let k = 0; k < S; k++) {
        const a = vid(r, k), b = vid(r, k + 1), c = vid(r + 1, k), d = vid(r + 1, k + 1);
        t(a, c, b); t(b, c, d);
      }
    }
    if (poleB) { const pb = base + off + R * S; for (let k = 0; k < S; k++) t(pb, vid(R - 1, k), vid(R - 1, k + 1)); }
    // make every triangle face outward (positive enclosed volume)
    let cx = 0, cy = 0, cz = 0;
    for (let v = base; v < this.n; v++) { cx += this.P[3 * v]; cy += this.P[3 * v + 1]; cz += this.P[3 * v + 2]; }
    const m = this.n - base, c = [cx / m, cy / m, cz / m];
    const p = (v) => [this.P[3 * v] - c[0], this.P[3 * v + 1] - c[1], this.P[3 * v + 2] - c[2]];
    let vol = 0;
    for (let i = i0; i < this.I.length; i += 3) vol += dot(p(this.I[i]), cross(p(this.I[i + 1]), p(this.I[i + 2])));
    if (vol < 0) for (let i = i0; i < this.I.length; i += 3) { const tmp = this.I[i + 1]; this.I[i + 1] = this.I[i + 2]; this.I[i + 2] = tmp; }
  }

  /** Deformed sphere: fn(unit direction d) → point. Objects passed to color/weight carry {p, d}. */
  blob(fn, S, R, colorOf, weightOf) {
    const rings = [];
    for (let i = 1; i < R; i++) {
      const th = Math.PI * i / R, y = -Math.cos(th), r = Math.sin(th), ring = [];
      for (let k = 0; k < S; k++) { const ph = 2 * Math.PI * k / S, d = [r * Math.sin(ph), y, r * Math.cos(ph)]; ring.push({ p: fn(d), d }); }
      rings.push(ring);
    }
    const pole = (d) => ({ p: fn(d), d });
    this.surface(rings, pole([0, -1, 0]), pole([0, 1, 0]), colorOf, weightOf);
  }

  /** Ellipsoid on an arbitrary basis (ax, ay, az unit vectors) with radii r; shape(d) may reshape d. */
  ellipsoid(c, axes, r, S, R, colorOf, weightOf, shape = (d) => d) {
    this.blob((d0) => {
      const d = shape(d0);
      return [0, 1, 2].map((i) => c[i] + axes[0][i] * d[0] * r[0] + axes[1][i] * d[1] * r[1] + axes[2][i] * d[2] * r[2]);
    }, S, R, colorOf, weightOf);
  }

  /** Capsule-like tube from A to B with radii r0→r1 and rounded caps. Objects carry {p, t, radial}. */
  tube(A, B, r0, r1, colorOf, weightOf, { S = 24, caps = 6, body = 8 } = {}) {
    const ax = norm(sub(B, A)), L = len(sub(B, A));
    const u = norm(cross(Math.abs(ax[1]) < 0.9 ? Y : X, ax)), v = cross(ax, u);
    const ring = (c, rad) => {
      const out = [];
      for (let k = 0; k < S; k++) {
        const ph = 2 * Math.PI * k / S, radial = add(mul(u, Math.cos(ph)), mul(v, Math.sin(ph)));
        const p = add(c, mul(radial, rad));
        out.push({ p, radial, t: dot(sub(p, A), ax) / L });
      }
      return out;
    };
    const rings = [];
    for (let k = 1; k <= caps; k++) { const a = -Math.PI / 2 + Math.PI / 2 * k / caps; rings.push(ring(add(A, mul(ax, r0 * Math.sin(a))), r0 * Math.cos(a))); }
    for (let k = 1; k < body; k++) { const t = k / body; rings.push(ring(add(A, mul(ax, L * t)), lerp(r0, r1, t))); }
    for (let k = 0; k < caps; k++) { const a = Math.PI / 2 * k / caps; rings.push(ring(add(B, mul(ax, r1 * Math.sin(a))), r1 * Math.cos(a))); }
    const pole = (p) => ({ p, radial: ax, t: dot(sub(p, A), ax) / L });
    this.surface(rings, pole(sub(A, mul(ax, r0))), pole(add(B, mul(ax, r1))), colorOf, weightOf);
  }

  /** Elliptical torus around centre c in the plane of unit vectors u, v. */
  torus(c, u, v, Ru, Rv, r, colorOf, weightOf, { N = 56, S = 12 } = {}) {
    const n = norm(cross(u, v)), rings = [];
    for (let i = 0; i < N; i++) {
      const th = 2 * Math.PI * i / N;
      const ctr = add(c, add(mul(u, Math.cos(th) * Ru), mul(v, Math.sin(th) * Rv)));
      const out = norm(add(mul(u, Math.cos(th)), mul(v, Math.sin(th)))), ring = [];
      for (let k = 0; k < S; k++) { const ph = 2 * Math.PI * k / S; ring.push({ p: add(ctr, mul(add(mul(out, Math.cos(ph)), mul(n, Math.sin(ph))), r)), th }); }
      rings.push(ring);
    }
    this.surface(rings, null, null, colorOf, weightOf, true);
  }

  finish() {
    const nv = this.n;
    const positions = new Float32Array(this.P), colors = new Float32Array(this.C);
    const index = new Uint32Array(this.I);
    const normals = new Float32Array(nv * 3);
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
      const pa = [positions[3 * a], positions[3 * a + 1], positions[3 * a + 2]];
      const e1 = sub([positions[3 * b], positions[3 * b + 1], positions[3 * b + 2]], pa);
      const e2 = sub([positions[3 * c], positions[3 * c + 1], positions[3 * c + 2]], pa);
      const fn = cross(e1, e2);
      for (const v of [a, b, c]) { normals[3 * v] += fn[0]; normals[3 * v + 1] += fn[1]; normals[3 * v + 2] += fn[2]; }
    }
    for (let v = 0; v < nv; v++) {
      const l = Math.hypot(normals[3 * v], normals[3 * v + 1], normals[3 * v + 2]) || 1;
      normals[3 * v] /= l; normals[3 * v + 1] /= l; normals[3 * v + 2] /= l;
    }
    const skinIndex = new Uint16Array(nv * 4), skinWeight = new Float32Array(nv * 4);
    this.W.forEach((w, v) => w.forEach(([b, x], k) => { skinIndex[4 * v + k] = b; skinWeight[4 * v + k] = x; }));
    return { positions, normals, colors, index, skinIndex, skinWeight, vertexCount: nv, triangleCount: index.length / 3 };
  }
}

/** Merge duplicate bones, keep the 4 strongest influences, normalise to 1. */
function normWeights(list) {
  const m = new Map();
  for (const [b, w] of list) if (w > 1e-4) m.set(b, (m.get(b) || 0) + w);
  const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const s = top.reduce((a, [, w]) => a + w, 0) || 1;
  return top.map(([b, w]) => [b, w / s]);
}

/** Weights along a limb: own bone, blending into the parent near t=0 and the child near t=1. */
function chain(t, own, parent, child, tp = 0.22, tc = 0.2) {
  const wp = parent == null ? 0 : 0.5 * smoothstep(0, 1, 1 - t / tp);
  const wc = child == null ? 0 : 0.5 * smoothstep(0, 1, (t - (1 - tc)) / tc);
  const out = [[own, 1 - wp - wc]];
  if (wp > 0) out.push([parent, wp]);
  if (wc > 0) out.push([child, wc]);
  return out;
}

// ---------------------------------------------------------------- the character
/**
 * Build the coach mesh. Returns typed arrays ready for a THREE.BufferGeometry plus the bone list.
 * @param {{colorL?: number, colorR?: number, detail?: number}} opts glove colours (hex), tessellation scale
 */
export function buildCoachModel({ colorL = 0x2f8bff, colorR = 0xff7a1a, detail = 1 } = {}) {
  const C = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, lin(v)]));
  const glove = { L: lin(colorL), R: lin(colorR) };
  const n = (x) => Math.max(6, Math.round(x * detail));
  const b = new Builder();
  const only = (bone) => () => [[BI[bone], 1]];
  const paint = (c) => () => c;
  const H = H0;

  // ---- head: ellipsoid, ears, nose
  b.ellipsoid(H, [X, Y, Z], HEAD_R, n(48), n(32), paint(C.skin), only('head'));
  for (const s of SIDES) {
    b.ellipsoid(add(H, [SX[s] * 0.162, -0.014, -0.006]), [X, Y, Z], [0.024, 0.039, 0.029], n(16), n(10), paint(C.skinShade), only('head'));
  }
  {
    const f = faceFrame(0, FACE_Y.nose);
    b.ellipsoid(add(f.S, mul(f.n, 0.004)), [f.tx, f.ty, f.n], [0.023, 0.019, 0.016], n(16), n(10), paint(C.skinShade), only('head'));
  }

  // ---- face features on the head surface (bent to follow its curve)
  const feature = (f, offset, r, shape, color, bone, at = [0, 0]) => {
    b.blob((d0) => {
      const d = shape ? shape(d0) : d0;
      const lx = at[0] + d[0] * r[0], ly = at[1] + d[1] * r[1];
      const lz = offset + d[2] * r[2] - (lx * lx + ly * ly) / (2 * HEAD_R[2]);
      return add(f.S, add(mul(f.tx, lx), add(mul(f.ty, ly), mul(f.n, lz))));
    }, n(20), n(12), paint(color), only(bone));
  };
  for (const s of SIDES) {
    const e = faceFrame(SX[s] * EYE_X, FACE_Y.eyes);
    feature(e, 0.0035, [0.024, 0.033, 0.004], null, C.eyeWhite, 'eyes');
    feature(e, 0.0065, [0.017, 0.024, 0.003], null, C.pupil, 'eyes', [-SX[s] * 0.003, -0.003]);
    feature(e, 0.009, [0.005, 0.0064, 0.0015], null, C.eyeWhite, 'eyes', [SX[s] * 0.002, 0.007]);
    // brow: arched, tapering toward the outer end
    const bf = browFrame(s);
    feature(bf, 0.005, [0.029, 0.008, 0.004], (d) => {
      const outer = (d[0] * SX[s] * Math.sign(bf.tx[0] || 1) + 1) / 2; // 0 inner … 1 outer
      return [d[0], d[1] * (1 - 0.4 * outer) + 0.75 * (1 - d[0] * d[0]), d[2]];
    }, C.brow, `brow.${s}`);
    // blush
    feature(faceFrame(SX[s] * 0.098, FACE_Y.cheeks), 0.0015, [0.026, 0.014, 0.0025], null, C.blush, 'head');
  }
  // open-smile "D" mouth hinged at its top edge (the mouth bone scales it open/closed) + teeth
  feature(mouthFrame, 0.004, [0.038, 0.039, 0.006], (d) => [d[0] * (1 - 0.15 * Math.max(0, -d[1]) ** 3), d[1] > 0 ? d[1] * 0.1 : d[1], d[2]], C.mouth, 'mouth');
  feature(mouthFrame, 0.0075, [0.028, 0.0048, 0.0025], null, C.teeth, 'mouth', [0, -0.0035]);

  // ---- hair: a cap that tucks smoothly into the scalp along the hairline, plus a quiff
  {
    const r = [HEAD_R[0] + 0.013, HEAD_R[1] + 0.016, HEAD_R[2] + 0.013], c = add(H, [0, 0.008, -0.004]);
    b.blob((d) => {
      const a = Math.abs(Math.atan2(d[0], d[2]));
      const thr = a < Math.PI / 2 ? 0.42 - 0.47 * (a / (Math.PI / 2)) : -0.05 - 0.55 * ((a - Math.PI / 2) / (Math.PI / 2));
      const k = lerp(0.86, 1, smoothstep(thr - 0.05, thr + 0.08, d[1])) * (1 + 0.06 * Math.max(0, d[1]));
      return [c[0] + d[0] * r[0] * k, c[1] + d[1] * r[1] * k, c[2] + d[2] * r[2] * k];
    }, n(72), n(48), paint(C.hair), only('head'));
    const q = qMul(qAxis(X, 0.45), qAxis(Z, -0.28));
    b.ellipsoid(add(H, [0.03, 0.168, 0.064]), [qRot(q, X), qRot(q, Y), qRot(q, Z)], [0.097, 0.044, 0.086], n(24), n(14), paint(C.hair), only('head'));
  }

  // ---- sweatband with two short tails at the back
  {
    const tilt = qAxis(X, -0.15), u = X, v = qRot(tilt, Z), c = add(H, [0, 0.066, -0.004]);
    b.torus(c, u, v, 0.176, 0.183, 0.015, paint(C.band), only('head'), { N: n(56), S: n(12) });
    for (const k of [-1, 1]) {
      b.tube(add(H, [k * 0.024, 0.05, -0.175]), add(H, [k * 0.058, -0.05, -0.235]), 0.014, 0.009, paint(C.band), only('head'), { S: n(12), caps: 3, body: 4 });
    }
  }

  // ---- neck
  b.tube(add(J0.chest, [0, -0.03, -0.01]), add(H, [0, -0.14, -0.012]), 0.056, 0.053, paint(C.skin),
    (o) => [[BI.spine, 1 - smoothstep(0.45, 0.95, o.t)], [BI.head, smoothstep(0.45, 0.95, o.t)]], { S: n(20), caps: 3, body: 5 });

  // ---- torso: tank top with white trim, skin at the arm holes and neckline
  const hipY = J0.hip[1], chestY = J0.chest[1];
  {
    const c = [0, (hipY + 0.02 + chestY + 0.08) / 2, 0.0], hy = (chestY + 0.08 - hipY + 0.02) / 2;
    // signed "inside skin" fields: > 0 inside the arm holes / neckline
    const mix3 = (a, b2, k) => [lerp(a[0], b2[0], k), lerp(a[1], b2[1], k), lerp(a[2], b2[2], k)];
    const tank = (o) => {
      const [x, y, z] = o.p, ax = Math.abs(x);
      const hole = Math.min(y - (chestY - 0.06), ax - 0.138);
      const neck = z > 0 ? Math.min(0.08 - ax - 0.7 * Math.max(0, chestY + 0.03 - y), y - (chestY - 0.04)) : Math.min(0.09 - ax, y - (chestY + 0.05));
      const f = Math.max(hole, neck);
      const trim = smoothstep(-0.03, -0.018, f) * (1 - smoothstep(-0.006, 0.004, f));
      return mix3(mix3(C.tank, C.trim, trim), C.skin, smoothstep(-0.004, 0.006, f));
    };
    b.blob((d) => {
      const h = (d[1] + 1) / 2;
      const hx = lerp(0.172, 0.214, smoothstep(0, 0.85, h)), hz = lerp(0.128, 0.142, h);
      return [c[0] + spow(d[0], 0.8) * hx, c[1] + spow(d[1], 0.85) * hy, c[2] + spow(d[2], 0.85) * hz];
    }, n(72), n(44), tank, (o) => {
      const k = smoothstep(hipY + 0.03, hipY + 0.2, o.p[1]);
      return [[BI.hips, 1 - k], [BI.spine, k]];
    });
  }

  // ---- shorts + waistband
  {
    const c = [0, hipY - 0.015, 0.0];
    b.blob((d) => [c[0] + spow(d[0], 0.8) * 0.2, c[1] + spow(d[1], 0.9) * 0.12, c[2] + spow(d[2], 0.8) * 0.148],
      n(40), n(20), paint(C.shorts), only('hips'));
    b.torus([0, hipY + 0.062, 0.0], X, Z, 0.17, 0.127, 0.017, paint(C.trim), only('hips'), { N: n(48), S: n(10) });
  }

  // ---- arms + gloves
  for (const s of SIDES) {
    const sh = J0.shoulder[s], el = J0.elbow[s], gl = J0.glove[s];
    const up = BI[`upperArm.${s}`], fore = BI[`foreArm.${s}`], hand = BI[`hand.${s}`];
    b.tube(sh, el, 0.07, 0.055, paint(C.skin), (o) => chain(o.t, up, BI.spine, fore, 0.3, 0.22), { S: n(24), caps: 6, body: 8 });
    b.tube(el, gl, 0.054, 0.045, (o) => (o.t > 0.6 ? C.trim : C.skin), (o) => chain(o.t, fore, up, hand, 0.22, 0.15), { S: n(24), caps: 5, body: 8 });
    // glove frame: along the forearm, "up" toward the sky, side toward the body midline
    const a = norm(sub(gl, el));
    const gu = norm(sub(Y, mul(a, a[1])));
    let gs = cross(a, gu);
    if (gs[0] * -SX[s] < 0) gs = mul(gs, -1);
    const gc = glove[s];
    b.ellipsoid(add(gl, mul(a, 0.028)), [gs, gu, a], [0.07, 0.076, 0.086], n(32), n(20), paint(gc), () => [[hand, 1]],
      (d) => { const e = [spow(d[0], 0.85), spow(d[1], 0.85), spow(d[2], 0.9)]; return [e[0], e[1] * (e[1] > 0 ? 1 : 0.9), e[2]]; });
    b.ellipsoid(add(gl, add(mul(a, 0.012), add(mul(gu, 0.048), mul(gs, 0.057)))), [a, gu, gs], [0.046, 0.028, 0.03], n(16), n(10), paint(gc), () => [[hand, 1]]);
    b.tube(sub(gl, mul(a, 0.12)), sub(gl, mul(a, 0.035)), 0.057, 0.064, (o) => (o.t > 0.3 && o.t < 0.62 ? C.gloveBand : gc), () => [[hand, 1]], { S: n(24), caps: 3, body: 4 });
  }

  // ---- legs: shorts legs, skin, socks, shoes
  for (const s of SIDES) {
    const hj = hipJoint(J0, s), kn = J0.knee[s], ft = J0.foot[s];
    const th = BI[`thigh.${s}`], sh = BI[`shin.${s}`], fo = BI[`foot.${s}`];
    const tdir = norm(sub(kn, hj)), tl = len(sub(kn, hj));
    const legW = (o) => chain(dot(sub(o.p, hj), tdir) / tl, th, BI.hips, sh, 0.3, 0.2);
    b.tube(hj, add(hj, mul(tdir, 0.29)), 0.105, 0.097, (o) => (dot(o.radial, [SX[s], 0, 0]) > 0.93 ? C.stripe : C.shorts), legW, { S: n(28), caps: 4, body: 3 });
    b.tube(hj, kn, 0.085, 0.067, paint(C.skin), legW, { S: n(22), caps: 4, body: 8 });
    b.tube(kn, ft, 0.066, 0.05, (o) => (o.t > 0.7 ? C.sock : C.skin), (o) => chain(o.t, sh, th, fo, 0.2, 0.08), { S: n(22), caps: 4, body: 8 });
    const q = qAxis(Y, SX[s] * 0.12), ax = [qRot(q, X), Y, qRot(q, Z)];
    const c = add(ankle(J0, s), [0, -0.005, 0.03]);
    b.blob((d) => {
      const e = [spow(d[0], 0.75), spow(d[1], 0.7), spow(d[2], 0.85)];
      const w = e[2] > 0 ? 1 : 0.9;
      return [0, 1, 2].map((i) => c[i] + ax[0][i] * e[0] * 0.064 * w + ax[1][i] * e[1] * 0.05 + ax[2][i] * e[2] * 0.128);
    }, n(32), n(18), (o) => {
      const y = o.p[1];
      if (y < 0.014) return C.sole;
      if (Math.abs(y - (0.028 + 0.035 * (1 - (o.d[2] + 1) / 2))) < 0.006 && Math.abs(o.d[0]) > 0.4) return C.accent;
      return C.shoe;
    }, () => [[fo, 1]]);
  }

  return { ...b.finish(), bones: BONES.map((bn, i) => ({ ...bn, rest: REST[i].p.slice(), restQ: REST[i].q.slice() })) };
}

// ---------------------------------------------------------------- expressions
/** Face presets: brow tilt (+ = angry / focused), brow raise (m), squint 0..1, mouth openness 0..1. */
export const EXPRESSIONS = {
  neutral: { browTilt: 0, browRaise: 0, squint: 0, mouth: 0.3 },
  focus: { browTilt: 0.3, browRaise: -0.003, squint: 0.2, mouth: 0.12 },
  happy: { browTilt: -0.2, browRaise: 0.006, squint: 0.5, mouth: 0.7 },
  shout: { browTilt: 0.38, browRaise: 0.002, squint: 0.05, mouth: 1 },
};

export function defaultFace() { return { ...EXPRESSIONS.neutral, blink: 0, nod: 0, look: 0 }; }

/** Face animation: expression blending, blinking, talking mouth + nods. Pure (clock passed in). */
export class FaceAnimator {
  constructor() {
    this.face = defaultFace();
    this.base = 'neutral';
    this.expr = null; this.exprUntil = 0;
    this.talkUntil = 0;
    this.nextBlink = 1.5; this.blinkStart = -1;
    this.last = null;
  }

  /** Default expression when nothing else is going on. */
  setBase(name) { if (EXPRESSIONS[name]) this.base = name; }
  /** Show an expression for `seconds`. */
  express(name, seconds, now) { if (EXPRESSIONS[name]) { this.expr = name; this.exprUntil = now + seconds; } }
  /** Move the mouth as if speaking for `seconds`. */
  talk(seconds, now) { this.talkUntil = Math.max(this.talkUntil, now + seconds); }

  update(now) {
    const dt = this.last === null ? 0.016 : Math.min(0.1, Math.max(0, now - this.last));
    this.last = now;
    const target = EXPRESSIONS[this.expr && now < this.exprUntil ? this.expr : this.base];
    const k = 1 - Math.exp(-dt * 12);
    const f = this.face;
    for (const key of ['browTilt', 'browRaise', 'squint']) f[key] += (target[key] - f[key]) * k;
    let mouth = target.mouth;
    const talking = now < this.talkUntil;
    if (talking) {
      // syllable-ish rhythm: two incommensurate sines give a natural, non-repeating flap
      const s = Math.abs(Math.sin(now * 13.1)) * 0.7 + Math.abs(Math.sin(now * 7.3 + 1.1)) * 0.3;
      mouth = Math.max(mouth * 0.6, 0.15 + 0.75 * s);
    }
    f.mouth += (mouth - f.mouth) * (1 - Math.exp(-dt * (talking ? 30 : 10)));
    f.nod = talking ? 0.035 * Math.sin(now * 5.2) : f.nod * (1 - k);
    // blink every 2–5 s (130 ms), sometimes a double blink
    if (this.blinkStart < 0 && now >= this.nextBlink) this.blinkStart = now;
    if (this.blinkStart >= 0) {
      const p = (now - this.blinkStart) / 0.13;
      f.blink = p < 1 ? Math.sin(p * Math.PI) : 0;
      if (p >= 1) {
        this.blinkStart = -1;
        this.nextBlink = now + (Math.random() < 0.15 ? 0.2 : 2 + Math.random() * 3);
      }
    }
    return f;
  }
}

// ---------------------------------------------------------------- posing
/**
 * Bone transforms for a solved skeleton.
 * @param j      joints from solveSkeleton(pose)
 * @param pose   the pose (for body yaw)
 * @param face   {blink, mouth, browTilt, browRaise, squint, nod, look}
 * @returns array of {p, q, s} per bone (coach space; q includes the bone's rest orientation)
 */
export function poseCoach(j, pose, face = defaultFace()) {
  const yaw = pose.body?.yaw || 0;
  const T = BONES.map(() => null);
  const put = (name, p, q, s = [1, 1, 1]) => { T[BI[name]] = { p, q, s }; };
  const swing = (parentQ, restDir, dir) => qMul(qFromUnit(norm(qRot(parentQ, restDir)), norm(dir)), parentQ);

  const qHips = qAxis(Y, yaw * 0.4);
  put('hips', j.hip, qHips);
  const qYaw = qAxis(Y, yaw);
  const qSpine = swing(qYaw, sub(J0.chest, J0.hip), sub(j.chest, j.hip));
  put('spine', j.hip, qSpine);

  // head: follows the neck, but keeps looking at the player (counter-yaw), plus nod / look
  const neck = norm(sub(j.head, j.chest));
  let qHead = swing(qSpine, NECK0, neck);
  qHead = qMul(qAxis(Y, -yaw * 0.75 + (face.look || 0)), qHead);
  qHead = qMul(qHead, qAxis(X, face.nod || 0));
  const pivot = add(j.chest, mul(neck, NECK));
  put('head', pivot, qHead);
  const onHead = (name, extraQ = qIdentity(), local = [0, 0, 0], s = [1, 1, 1]) => {
    const r = REST[BI[name]];
    const q = qMul(qHead, qMul(r.q, extraQ));
    put(name, add(add(pivot, qRot(qHead, sub(r.p, P0))), qRot(q, local)), q, s);
  };
  const eyeY = Math.max(0.06, (1 - 0.93 * clamp01(face.blink || 0)) * (1 - 0.35 * clamp01(face.squint || 0)));
  onHead('eyes', qIdentity(), [0, 0, 0], [1, eyeY, 1]);
  const m = clamp01(face.mouth ?? 0.3);
  onHead('mouth', qIdentity(), [0, 0, 0], [1 - 0.12 * m, lerp(0.2, 1.05, m), 1]);
  for (const s of SIDES) onHead(`brow.${s}`, qAxis(Z, SX[s] * (face.browTilt || 0)), [0, face.browRaise || 0, 0]);

  for (const s of SIDES) {
    const qUp = swing(qSpine, sub(J0.elbow[s], J0.shoulder[s]), sub(j.elbow[s], j.shoulder[s]));
    put(`upperArm.${s}`, j.shoulder[s], qUp);
    const qFore = swing(qUp, sub(J0.glove[s], J0.elbow[s]), sub(j.glove[s], j.elbow[s]));
    put(`foreArm.${s}`, j.elbow[s], qFore);
    put(`hand.${s}`, j.glove[s], qFore);
    const hj = hipJoint(j, s);
    const qThigh = swing(qHips, sub(J0.knee[s], hipJoint(J0, s)), sub(j.knee[s], hj));
    put(`thigh.${s}`, hj, qThigh);
    const qShin = swing(qThigh, sub(J0.foot[s], J0.knee[s]), sub(j.foot[s], j.knee[s]));
    put(`shin.${s}`, j.knee[s], qShin);
    put(`foot.${s}`, ankle(j, s), qAxis(Y, yaw * 0.15));
  }
  return T;
}

/** Per-bone skinning matrices (3x3 linear part A and translation t): v' = A v + t. */
export function boneMatrices(model, T) {
  return T.map((tr, i) => {
    const rest = model.bones[i];
    const R = qToMat(tr.q), R0 = qToMat(rest.restQ), s = tr.s;
    // A = R * diag(s) * R0^T
    const A = new Array(9);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        let v = 0;
        for (let k = 0; k < 3; k++) v += R[3 * r + k] * s[k] * R0[3 * c + k];
        A[3 * r + c] = v;
      }
    }
    const p0 = rest.rest;
    const t = [0, 1, 2].map((r) => tr.p[r] - (A[3 * r] * p0[0] + A[3 * r + 1] * p0[1] + A[3 * r + 2] * p0[2]));
    // normal matrix = inverse transpose of A = R * diag(1/s) * R0^T
    const N = new Array(9);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        let v = 0;
        for (let k = 0; k < 3; k++) v += R[3 * r + k] / s[k] * R0[3 * c + k];
        N[3 * r + c] = v;
      }
    }
    return { A, t, N };
  });
}

/** CPU linear-blend skinning (same maths as THREE.SkinnedMesh). Returns {positions, normals}. */
export function skinModel(model, T) {
  const M = boneMatrices(model, T);
  const nv = model.vertexCount;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3);
  const { positions: p, normals: nr, skinIndex: si, skinWeight: sw } = model;
  for (let v = 0; v < nv; v++) {
    const x = p[3 * v], y = p[3 * v + 1], z = p[3 * v + 2];
    const nx = nr[3 * v], ny = nr[3 * v + 1], nz = nr[3 * v + 2];
    let ox = 0, oy = 0, oz = 0, mx = 0, my = 0, mz = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw[4 * v + k];
      if (!w) continue;
      const { A, t, N } = M[si[4 * v + k]];
      ox += w * (A[0] * x + A[1] * y + A[2] * z + t[0]);
      oy += w * (A[3] * x + A[4] * y + A[5] * z + t[1]);
      oz += w * (A[6] * x + A[7] * y + A[8] * z + t[2]);
      mx += w * (N[0] * nx + N[1] * ny + N[2] * nz);
      my += w * (N[3] * nx + N[4] * ny + N[5] * nz);
      mz += w * (N[6] * nx + N[7] * ny + N[8] * nz);
    }
    P[3 * v] = ox; P[3 * v + 1] = oy; P[3 * v + 2] = oz;
    const l = Math.hypot(mx, my, mz) || 1;
    Nn[3 * v] = mx / l; Nn[3 * v + 1] = my / l; Nn[3 * v + 2] = mz / l;
  }
  return { positions: P, normals: Nn };
}

export { BI as BONE_INDEX };
