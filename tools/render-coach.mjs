// Dev tool: renders preview images of the coach with a tiny CPU rasterizer (no browser / GPU).
//   node tools/render-coach.mjs [out.png]
// Uses the exact same CPU skinning as the unit tests (src/coachmodel.js).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { buildCoachModel, poseCoach, skinModel, EXPRESSIONS, defaultFace } from '../src/coachmodel.js';
import { solveSkeleton, samplePose, MOVES } from '../src/coachpose.js';

// ---------------------------------------------------------------- PNG writer
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function writePNG(file, W, H, rgb) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) rgb.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}

// ---------------------------------------------------------------- rasterizer
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Render into a linear RGB float buffer of size W×H. */
function render(model, skinned, { W, H, eye, target, fov = 30 }) {
  const fw = norm(sub(target, eye)), rt = norm(cross(fw, [0, 1, 0])), up = cross(rt, fw);
  const f = 1 / Math.tan((fov * Math.PI / 180) / 2);
  const P = skinned.positions, N = skinned.normals, Cc = model.colors, I = model.index;
  const nv = model.vertexCount;
  const sx = new Float32Array(nv), sy = new Float32Array(nv), sz = new Float32Array(nv);
  for (let v = 0; v < nv; v++) {
    const d = sub([P[3 * v], P[3 * v + 1], P[3 * v + 2]], eye);
    const z = dot(d, fw);
    sz[v] = z;
    sx[v] = (W / 2) + (dot(d, rt) / z) * f * (H / 2);
    sy[v] = (H / 2) - (dot(d, up) / z) * f * (H / 2);
  }
  const zbuf = new Float32Array(W * H).fill(Infinity);
  const img = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y / H, o = 3 * (y * W + x);
    img[o] = 0.012 + 0.03 * k; img[o + 1] = 0.018 + 0.04 * k; img[o + 2] = 0.05 + 0.06 * k;
  }
  const key = norm([0.45, 0.8, 0.6]), rim = norm([-0.6, 0.3, -0.7]);
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i], b = I[i + 1], c = I[i + 2];
    const area = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sx[c] - sx[a]) * (sy[b] - sy[a]);
    if (area >= 0) continue; // back-facing (screen y points down)
    const minX = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[c]))), maxX = Math.min(W - 1, Math.ceil(Math.max(sx[a], sx[b], sx[c])));
    const minY = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[c]))), maxY = Math.min(H - 1, Math.ceil(Math.max(sy[a], sy[b], sy[c])));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((sx[b] - px) * (sy[c] - py) - (sx[c] - px) * (sy[b] - py)) / area;
        const w1 = ((sx[c] - px) * (sy[a] - py) - (sx[a] - px) * (sy[c] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * sz[a] + w1 * sz[b] + w2 * sz[c];
        const o = y * W + x;
        if (z >= zbuf[o]) continue;
        zbuf[o] = z;
        const n = norm([0, 1, 2].map((k) => w0 * N[3 * a + k] + w1 * N[3 * b + k] + w2 * N[3 * c + k]));
        const p = [0, 1, 2].map((k) => w0 * P[3 * a + k] + w1 * P[3 * b + k] + w2 * P[3 * c + k]);
        const col = [0, 1, 2].map((k) => w0 * Cc[3 * a + k] + w1 * Cc[3 * b + k] + w2 * Cc[3 * c + k]);
        const v = norm(sub(eye, p));
        const diff = Math.max(0, (dot(n, key) + 0.25) / 1.25);
        const hemi = 0.5 + 0.5 * n[1];
        const h = norm([key[0] + v[0], key[1] + v[1], key[2] + v[2]]);
        const spec = 0.18 * Math.max(0, dot(n, h)) ** 40;
        const fres = 0.35 * (1 - Math.max(0, dot(n, v))) ** 3 * Math.max(0, dot(n, rim) + 0.6);
        for (let k = 0; k < 3; k++) img[3 * o + k] = col[k] * (1.05 * diff + 0.28 * hemi + 0.08) + spec + fres * 0.6;
      }
    }
  }
  return img;
}

/** Downsample a supersampled linear image into an sRGB panel of the sheet. */
function blit(sheet, SW, img, W, H, ss, ox, oy) {
  const w = W / ss, h = H / ss;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const acc = [0, 0, 0];
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const o = 3 * ((y * ss + j) * W + x * ss + i); acc[0] += img[o]; acc[1] += img[o + 1]; acc[2] += img[o + 2]; }
    const o = 3 * ((oy + y) * SW + ox + x);
    for (let k = 0; k < 3; k++) {
      const c = acc[k] / (ss * ss), t = c / (1 + c * 0.35);
      sheet[o + k] = Math.round(255 * Math.min(1, t) ** (1 / 2.2));
    }
  }
}

// ---------------------------------------------------------------- contact sheet
const model = buildCoachModel();
const panel = Number(process.env.PANEL) || 360, ss = 2, cols = 3, rows = 2;
const SW = panel * cols, SH = panel * rows;
const sheet = Buffer.alloc(SW * SH * 3);
const at = (name, t) => samplePose(MOVES[name], t);
const face = (e, extra = {}) => ({ ...defaultFace(), ...EXPRESSIONS[e], ...extra });
const shots = [
  { pose: at('guard', 0), face: face('neutral'), eye: [0.9, 1.35, 3.3], target: [0, 1.0, 0], fov: 34 },
  { pose: at('cross-R', 0.2), face: face('focus'), eye: [-1.6, 1.45, 2.9], target: [0, 1.05, 0.1], fov: 34 },
  { pose: at('hook-L', 0.3), face: face('shout'), eye: [1.2, 1.6, 2.9], target: [0, 1.05, 0.1], fov: 34 },
  { pose: at('guard', 0), face: face('happy'), eye: [0.25, 1.75, 1.05], target: [0, 1.66, 0], fov: 30 },
  { pose: at('uppercut-R', 0.3), face: face('focus', { blink: 1 }), eye: [-0.9, 1.1, 2.9], target: [0, 1.0, 0.1], fov: 36 },
  { pose: at('duck', 0.35), face: face('focus'), eye: [2.2, 1.3, 2.1], target: [0, 0.85, 0], fov: 36 },
];
shots.forEach((s, i) => {
  const T = poseCoach(solveSkeleton(s.pose), s.pose, s.face);
  const img = render(model, skinModel(model, T), { W: panel * ss, H: panel * ss, eye: s.eye, target: s.target, fov: s.fov });
  blit(sheet, SW, img, panel * ss, panel * ss, ss, (i % cols) * panel, Math.floor(i / cols) * panel);
});
const out = process.argv[2] || 'coach-preview.png';
writePNG(out, SW, SH, sheet);
console.log(`${out}: ${model.vertexCount} vertices, ${model.triangleCount} triangles, ${model.bones.length} bones`);
