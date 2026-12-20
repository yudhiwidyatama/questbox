// Coach Kai: the skinned character model, its rig and face animation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCoachModel, poseCoach, skinModel, defaultFace, EXPRESSIONS, FaceAnimator, BONE_INDEX as BI, J0 } from '../src/coachmodel.js';
import { solveSkeleton, samplePose, MOVES, moveDuration } from '../src/coachpose.js';

const model = buildCoachModel();
const FACE_BONES = new Set([BI.eyes, BI.mouth, BI['brow.L'], BI['brow.R']]);
const vertsOf = (bone, minW = 0.999) => {
  const out = [];
  for (let v = 0; v < model.vertexCount; v++) {
    for (let k = 0; k < 4; k++) if (model.skinIndex[4 * v + k] === bone && model.skinWeight[4 * v + k] >= minW) { out.push(v); break; }
  }
  return out;
};
const centroid = (P, vs) => {
  const c = [0, 0, 0];
  for (const v of vs) for (let k = 0; k < 3; k++) c[k] += P[3 * v + k] / vs.length;
  return c;
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const pose = (name, t) => samplePose(MOVES[name], t);
const skinAt = (p, face = defaultFace()) => skinModel(model, poseCoach(solveSkeleton(p), p, face));

test('model is a valid, Quest-friendly single mesh', () => {
  assert.equal(model.bones.length, 19);
  assert.ok(model.vertexCount < 30000, `${model.vertexCount} vertices`);
  assert.ok(model.triangleCount < 60000, `${model.triangleCount} triangles`);
  for (const i of model.index) assert.ok(i < model.vertexCount);
  for (let v = 0; v < model.vertexCount; v++) {
    let s = 0;
    for (let k = 0; k < 4; k++) { s += model.skinWeight[4 * v + k]; assert.ok(model.skinIndex[4 * v + k] < 19); }
    assert.ok(Math.abs(s - 1) < 1e-5, `weights of vertex ${v} sum to ${s}`);
  }
  for (const a of [model.positions, model.normals]) for (const x of a) assert.ok(Number.isFinite(x));
  for (const c of model.colors) assert.ok(c >= 0 && c <= 1);
  // feet on the floor, head about 1.9–2.0 m
  let minY = Infinity, maxY = -Infinity;
  for (let v = 0; v < model.vertexCount; v++) { minY = Math.min(minY, model.positions[3 * v + 1]); maxY = Math.max(maxY, model.positions[3 * v + 1]); }
  assert.ok(minY > -0.02 && minY < 0.02, `soles at ${minY}`);
  assert.ok(maxY > 1.85 && maxY < 2.05, `top of hair at ${maxY}`);
});

test('the guard pose reproduces the bind pose exactly', () => {
  const sk = skinAt(pose('guard', 0));
  let worst = 0;
  for (let v = 0; v < model.vertexCount; v++) {
    let face = false;
    for (let k = 0; k < 4; k++) if (model.skinWeight[4 * v + k] > 0 && FACE_BONES.has(model.skinIndex[4 * v + k])) face = true;
    if (face) continue;
    for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(sk.positions[3 * v + k] - model.positions[3 * v + k]));
  }
  assert.ok(worst < 1e-5, `max deviation ${worst}`);
});

test('every move: gloves land on the IK targets and the mesh never tears', () => {
  // rest edge lengths
  const I = model.index, P0 = model.positions;
  const edge = (P, a, b) => Math.hypot(P[3 * a] - P[3 * b], P[3 * a + 1] - P[3 * b + 1], P[3 * a + 2] - P[3 * b + 2]);
  const gloveVerts = { L: vertsOf(BI['hand.L']), R: vertsOf(BI['hand.R']) };
  const restOffset = { L: dist(centroid(P0, gloveVerts.L), J0.glove.L), R: dist(centroid(P0, gloveVerts.R), J0.glove.R) };
  for (const [name, move] of Object.entries(MOVES)) {
    const dur = moveDuration(move);
    for (let i = 0; i <= 8; i++) {
      const p = pose(name, dur * i / 8);
      const j = solveSkeleton(p);
      const T = poseCoach(j, p, defaultFace());
      for (const t of T) for (const x of [...t.p, ...t.q, ...t.s]) assert.ok(Number.isFinite(x), `${name}: NaN`);
      const sk = skinModel(model, T);
      for (const s of ['L', 'R']) {
        assert.ok(dist(T[BI[`hand.${s}`]].p, j.glove[s]) < 1e-9);
        const off = dist(centroid(sk.positions, gloveVerts[s]), j.glove[s]);
        assert.ok(Math.abs(off - restOffset[s]) < 1e-4, `${name} t=${i}: ${s} glove drifted (${off} vs ${restOffset[s]})`);
      }
      let worst = 0;
      for (let k = 0; k < I.length; k += 3) {
        for (const [a, b] of [[I[k], I[k + 1]], [I[k + 1], I[k + 2]], [I[k + 2], I[k]]]) {
          const r0 = edge(P0, a, b);
          if (r0 > 1e-4) worst = Math.max(worst, edge(sk.positions, a, b) / r0);
        }
      }
      assert.ok(worst < 3, `${name} t=${i}: an edge stretched ×${worst.toFixed(2)}`);
    }
  }
});

test('a jab visibly extends the glove toward the player', () => {
  const vs = vertsOf(BI['hand.L']);
  const guard = centroid(skinAt(pose('guard', 0)).positions, vs);
  const jab = centroid(skinAt(pose('jab-L', MOVES['jab-L'].impact)).positions, vs);
  assert.ok(jab[2] - guard[2] > 0.3, `glove moved ${jab[2] - guard[2]} m forward`);
});

test('face rig: blink closes the eyes, the mouth opens, brows tilt', () => {
  const g = pose('guard', 0);
  const height = (P, vs) => { let lo = Infinity, hi = -Infinity; for (const v of vs) { lo = Math.min(lo, P[3 * v + 1]); hi = Math.max(hi, P[3 * v + 1]); } return hi - lo; };
  const eyes = vertsOf(BI.eyes), mouth = vertsOf(BI.mouth), brow = vertsOf(BI['brow.L']);
  const open = height(skinAt(g, { ...defaultFace(), blink: 0 }).positions, eyes);
  const shut = height(skinAt(g, { ...defaultFace(), blink: 1 }).positions, eyes);
  assert.ok(shut < open * 0.15, `eyes ${open} → ${shut}`);
  const m0 = height(skinAt(g, { ...defaultFace(), mouth: 0 }).positions, mouth);
  const m1 = height(skinAt(g, { ...defaultFace(), mouth: 1 }).positions, mouth);
  assert.ok(m1 > m0 * 3, `mouth ${m0} → ${m1}`);
  // focused brows: the inner end (toward the nose, +x for the screen-left brow) drops
  const inner = (P) => { let best = null; for (const v of brow) if (!best || P[3 * v] > P[3 * best]) best = v; return P[3 * best + 1]; };
  const calm = inner(skinAt(g, { ...defaultFace(), browTilt: 0 }).positions);
  const angry = inner(skinAt(g, { ...defaultFace(), ...EXPRESSIONS.focus }).positions);
  assert.ok(angry < calm - 0.003, `inner brow ${calm} → ${angry}`);
});

test('the coach keeps facing the player while the body rotates', () => {
  const p = pose('cross-R', MOVES['cross-R'].impact);
  assert.ok(Math.abs(p.body.yaw) > 0.3);
  const T = poseCoach(solveSkeleton(p), p, defaultFace());
  const q = T[BI.head].q;
  const fwdZ = 1 - 2 * (q[0] * q[0] + q[1] * q[1]); // rotated +Z, z component
  const fwdX = 2 * (q[0] * q[2] + q[1] * q[3]);
  assert.ok(Math.abs(Math.atan2(fwdX, fwdZ)) < Math.abs(p.body.yaw) * 0.4, 'head counter-rotates toward the player');
});

test('face animator: talking moves the mouth, blinks happen, expressions time out', () => {
  const f = new FaceAnimator();
  f.setBase('focus');
  let blinked = false;
  const mouths = [];
  f.talk(2, 0);
  for (let t = 0; t < 8; t += 1 / 60) {
    const face = f.update(t);
    if (face.blink > 0.5) blinked = true;
    if (t > 0.3 && t < 2) mouths.push(face.mouth);
  }
  assert.ok(blinked, 'blinks within 8 s');
  assert.ok(Math.max(...mouths) - Math.min(...mouths) > 0.3, 'mouth flaps while talking');
  const after = f.update(8.1);
  assert.ok(Math.abs(after.mouth - EXPRESSIONS.focus.mouth) < 0.05, 'mouth settles after talking');
  f.express('happy', 1, 9);
  for (let t = 9; t < 9.5; t += 1 / 60) f.update(t);
  assert.ok(f.face.squint > 0.4, 'happy squint');
  for (let t = 9.5; t < 11; t += 1 / 60) f.update(t);
  assert.ok(Math.abs(f.face.browTilt - EXPRESSIONS.focus.browTilt) < 0.02, 'back to the base mood');
});
