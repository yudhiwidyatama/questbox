// Animated coach: keyframes, IK and beat-synced timeline (pure logic, no WebGL).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVES, DIM, samplePose, moveDuration, solveSkeleton, ik2, moveForEvent, CoachTimeline } from '../src/coachpose.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const at = (name, t) => solveSkeleton(samplePose(MOVES[name], t));
const impact = (name) => at(name, MOVES[name].impact);
const guard = solveSkeleton(samplePose(MOVES.guard, 0));

test('two-bone IK reaches reachable targets and preserves bone lengths', () => {
  const root = [0, 1.4, 0];
  for (const target of [[0.2, 1.3, 0.4], [-0.1, 1.6, 0.3], [0.3, 1.0, 0.1]]) {
    const { mid, end } = ik2(root, target, 0.3, 0.28, [0, -1, 0]);
    assert.ok(Math.abs(dist(root, mid) - 0.3) < 1e-6);
    assert.ok(Math.abs(dist(mid, end) - 0.28) < 1e-6);
    assert.ok(dist(end, target) < 1e-3);
  }
  // out of reach: arm straight toward target
  const { end } = ik2(root, [0, 1.4, 2], 0.3, 0.28, [0, -1, 0]);
  assert.ok(Math.abs(dist(root, end) - 0.58) < 1e-3);
});

test('every move starts and ends in guard and has a sane impact time', () => {
  const g = samplePose(MOVES.guard, 0);
  for (const [name, move] of Object.entries(MOVES)) {
    const d = moveDuration(move);
    assert.ok(d > 0 && move.impact >= 0 && move.impact <= d, name);
    for (const t of [0, d]) {
      const p = samplePose(move, t);
      for (const s of ['L', 'R']) assert.ok(dist(p[s], g[s]) < 0.05, `${name} ${s} at ${t}`);
    }
    const sk = at(name, move.impact);
    for (const s of ['L', 'R']) {
      assert.ok(Math.abs(dist(sk.shoulder[s], sk.elbow[s]) - DIM.upper) < 1e-6, `${name} upper arm`);
      assert.ok(Math.abs(dist(sk.elbow[s], sk.glove[s]) - DIM.fore) < 1e-6, `${name} forearm`);
      for (const v of Object.values(sk.glove[s])) assert.ok(Number.isFinite(v));
    }
  }
});

test('jab/cross extend toward the player (+Z), only the punching hand', () => {
  for (const [name, s, o] of [['jab-L', 'L', 'R'], ['cross-R', 'R', 'L']]) {
    const sk = impact(name);
    assert.ok(sk.glove[s][2] - guard.glove[s][2] > 0.25, `${name} reaches forward`);
    assert.ok(Math.abs(sk.glove[s][1] - guard.glove[s][1]) < 0.15, `${name} stays at head height`);
    assert.ok(Math.abs(sk.glove[o][2] - guard.glove[o][2]) < 0.1, `${name} other hand stays home`);
  }
});

test('hooks travel sideways across the body; uppercuts rise', () => {
  // coach is a mirror: 'L' is on screen-left (−X) and hooks across toward +X
  const hl = impact('hook-L'), hr = impact('hook-R');
  assert.ok(hl.glove.L[0] - guard.glove.L[0] > 0.12, 'left hook sweeps to the right');
  assert.ok(guard.glove.R[0] - hr.glove.R[0] > 0.12, 'right hook sweeps to the left');
  for (const s of ['L', 'R']) {
    const mid = MOVES[`uppercut-${s}`].impact;
    const low = Math.min(...[0.3, 0.5, 0.7].map((k) => at(`uppercut-${s}`, mid * k).glove[s][1]));
    assert.ok(impact(`uppercut-${s}`).glove[s][1] - low > 0.12, `uppercut-${s} rises`);
  }
});

test('hook form: elbow up at shoulder height, ~90° bend, no wide wind-up, no elbow snap', () => {
  for (const s of ['L', 'R']) {
    const name = `hook-${s}`, sx = s === 'L' ? -1 : 1;
    const j = impact(name);
    const sh = j.shoulder[s], el = j.elbow[s], gl = j.glove[s];
    assert.ok(Math.abs(el[1] - sh[1]) < 0.08, `${name}: elbow ${el[1].toFixed(2)} vs shoulder ${sh[1].toFixed(2)}`);
    const u = [el[0] - sh[0], el[1] - sh[1], el[2] - sh[2]], f = [gl[0] - el[0], gl[1] - el[1], gl[2] - el[2]];
    const cos = (u[0] * f[0] + u[1] * f[1] + u[2] * f[2]) / (Math.hypot(...u) * Math.hypot(...f));
    const bend = Math.acos(cos) * 180 / Math.PI; // 0 = straight arm
    assert.ok(bend > 60 && bend < 115, `${name}: elbow bend ${bend.toFixed(0)}°`);
    assert.ok(Math.abs(f[1]) < 0.12, `${name}: forearm roughly horizontal`);
    // the glove never swings out wider than ~0.2 m beyond its guard position
    const guardX = at('guard', 0).glove[s][0];
    let prevElbow = null;
    for (let t = 0; t <= moveDuration(MOVES[name]); t += 1 / 120) {
      const k = at(name, t);
      assert.ok((k.glove[s][0] - guardX) * sx < 0.2, `${name} t=${t.toFixed(2)}: wind-up too wide`);
      if (prevElbow) assert.ok(dist(prevElbow, k.elbow[s]) < 0.06, `${name} t=${t.toFixed(2)}: elbow jumped`);
      prevElbow = k.elbow[s];
    }
  }
});

test('defence moves: duck lowers the head, slips move it sideways', () => {
  assert.ok(guard.head[1] - impact('duck').head[1] > 0.15);
  assert.ok(impact('slip-R').head[0] - guard.head[0] > 0.08);
  assert.ok(guard.head[0] - impact('slip-L').head[0] > 0.08);
});

test('events map to moves (mirror), timeline lands impact on the beat', () => {
  assert.equal(moveForEvent({ type: 'punch', hand: 'L', kind: 'hook' }), 'hook-L');
  assert.equal(moveForEvent({ type: 'lean', side: 'L' }), 'slip-R');
  assert.equal(moveForEvent({ type: 'block' }), 'block');
  for (const ev of [{ type: 'punch', hand: 'R', kind: 'uppercut' }, { type: 'duck' }]) assert.ok(MOVES[moveForEvent(ev)]);
  const tl = new CoachTimeline();
  tl.schedule('jab-L', 10, 1.5);
  assert.equal(tl.evaluate(5).name, 'guard');
  const hit = tl.evaluate(10);
  assert.equal(hit.name, 'jab-L');
  const sk = solveSkeleton(hit.pose);
  assert.ok(sk.glove.L[2] - guard.glove.L[2] > 0.25, 'fully extended exactly on the beat');
  assert.equal(tl.evaluate(20).name, 'guard');
  assert.equal(tl.queue.length, 0, 'finished moves are dropped');
});
