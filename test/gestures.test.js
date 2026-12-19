import test from 'node:test';
import assert from 'node:assert/strict';
import { Calibrator, HandTracker, BodyDetector, V, rotateBetween, makeHandCal, classifyPunch } from '../src/gestures.js';
import { rng } from '../src/choreography.js';
import { W, randomRotation, toDevice, tiltX, samples, calibrationScript } from './imusim.js';

/** Run the guided calibration with a scripted player; returns {cal, pose}. */
export function calibrate(seed = 1) {
  const r = rng(seed);
  const pose = { L: randomRotation(r), R: randomRotation(r) };
  const { moves, end } = calibrationScript(0);
  const c = new Calibrator();
  for (const s of samples(moves, pose, 0, end, { seed })) {
    c.feed(s.hand, s.t, s.a);
    if (c.step === 'done') break;
  }
  return { cal: c.result, pose, calibrator: c };
}

test('rotateBetween maps from→to and preserves length', () => {
  const from = V.norm([0.2, 1, 0.1]), to = V.norm([0.5, 0.8, -0.3]);
  const out = rotateBetween(from, from, to);
  assert.ok(V.dot(out, to) > 0.9999);
  const v = [1, 2, 3];
  assert.ok(Math.abs(V.len(rotateBetween(v, from, to)) - V.len(v)) < 1e-9);
  assert.ok(V.dot(rotateBetween([0, 1, 0], [0, 1, 0], [0, -1, 0]), [0, -1, 0]) > 0.9999);
});

test('makeHandCal builds an orthonormal basis', () => {
  const c = makeHandCal([0, 2, 0.1], [0.1, 0.3, -1], [1, 0.2, 0.2]);
  assert.ok(Math.abs(V.dot(c.up, c.fwd)) < 1e-9 && Math.abs(V.dot(c.up, c.right)) < 1e-9 && Math.abs(V.dot(c.fwd, c.right)) < 1e-9);
});

for (const seed of [1, 2, 3, 4, 5, 6]) {
  test(`calibration recovers the controller frame (random grip #${seed}, mirrored left axes)`, () => {
    const { cal, pose, calibrator } = calibrate(seed);
    assert.ok(cal, `calibration finished (stuck at ${calibrator.step}: ${calibrator.message})`);
    for (const h of ['L', 'R']) {
      const m = h === 'L';
      const expUp = V.norm(toDevice(pose[h], W.up, m));
      const expFwd = V.norm(toDevice(pose[h], W.fwd, m));
      const expRight = V.norm(toDevice(pose[h], W.right, m));
      assert.ok(V.dot(cal[h].up, expUp) > 0.99, `${h} up`);
      assert.ok(V.dot(cal[h].fwd, expFwd) > 0.95, `${h} forward ${V.dot(cal[h].fwd, expFwd)}`);
      assert.ok(V.dot(cal[h].right, expRight) > 0.9, `${h} right ${V.dot(cal[h].right, expRight)}`);
    }
  });
}

/** Feed moves through calibrated trackers and collect actions. */
function detect(moves, pose, cal, t1, seed = 9) {
  const tr = { L: new HandTracker('L'), R: new HandTracker('R') };
  tr.L.cal = cal.L; tr.R.cal = cal.R;
  const body = new BodyDetector();
  const out = [];
  for (const s of samples(moves, pose, 0, t1, { seed })) {
    out.push(...tr[s.hand].feed(s.t, s.a));
    if (s.hand === 'R') out.push(...body.update(s.t, tr.L, tr.R));
  }
  return out;
}

test('punch types are classified for both hands', () => {
  const { cal, pose } = calibrate(2);
  const kinds = ['jab', 'hook', 'uppercut'];
  const moves = [];
  let t = 1.0;
  for (let i = 0; i < 18; i++) {
    moves.push({ type: 'punch', hand: i % 2 ? 'R' : 'L', kind: kinds[Math.floor(i / 2) % 3], tEnd: t });
    t += 0.7;
  }
  const ev = detect(moves, pose, cal, t + 1).filter((e) => e.type === 'punch');
  assert.equal(ev.length, moves.length, 'one detection per punch (no double-counting retractions)');
  moves.forEach((m, i) => {
    assert.equal(ev[i].hand, m.hand);
    assert.equal(ev[i].kind, m.kind, `punch ${i} ${m.hand} ${m.kind}`);
    assert.ok(Math.abs(ev[i].t - m.tEnd) < 0.03, 'timestamp near the moment of extension');
    assert.ok(ev[i].speed > 1.5 && ev[i].speed < 4, `speed ${ev[i].speed}`);
  });
});

test('classification survives wrist tilt after calibration', () => {
  const { cal, pose } = calibrate(3);
  const tilted = { L: tiltX(pose.L, 20), R: tiltX(pose.R, -15) };
  const moves = [
    { type: 'punch', hand: 'L', kind: 'jab', tEnd: 1 }, { type: 'punch', hand: 'R', kind: 'uppercut', tEnd: 1.7 },
    { type: 'punch', hand: 'L', kind: 'hook', tEnd: 2.4 }, { type: 'punch', hand: 'R', kind: 'jab', tEnd: 3.1 },
  ];
  const ev = detect(moves, tilted, cal, 4).filter((e) => e.type === 'punch');
  assert.deepEqual(ev.map((e) => e.kind), moves.map((m) => m.kind));
});

test('body moves: duck and slips both directions, no false punches', () => {
  const { cal, pose } = calibrate(4);
  const moves = [
    { type: 'duck', tEnd: 1.5 }, { type: 'lean', dir: 'R', tEnd: 3 }, { type: 'lean', dir: 'L', tEnd: 4.5 }, { type: 'duck', tEnd: 6 },
  ];
  const ev = detect(moves, pose, cal, 7.5);
  assert.equal(ev.filter((e) => e.type === 'punch').length, 0);
  const body = ev.filter((e) => e.type !== 'punch');
  assert.deepEqual(body.map((e) => e.type + (e.dir || '')), ['duck', 'leanR', 'leanL', 'duck']);
  body.forEach((e, i) => assert.ok(e.t < moves[i].tEnd && e.t > moves[i].tEnd - 0.4, 'detected before the beat'));
});

test('fast double jab (half a beat at 140 BPM) gives two punches', () => {
  const { cal, pose } = calibrate(5);
  const moves = [{ type: 'punch', hand: 'L', kind: 'jab', tEnd: 1 }, { type: 'punch', hand: 'L', kind: 'jab', tEnd: 1 + 60 / 140 / 2 }];
  const ev = detect(moves, pose, cal, 2).filter((e) => e.type === 'punch');
  assert.equal(ev.length, 2);
});

test('holding guard is "still"; light flicks are not punches', () => {
  const { cal, pose } = calibrate(6);
  const tr = new HandTracker('R'); tr.cal = cal.R;
  let still = false;
  for (const s of samples([{ type: 'punch', hand: 'R', kind: 'jab', tEnd: 1, A: 1.2 }], pose, 0, 2)) {
    if (s.hand !== 'R') continue;
    const e = tr.feed(s.t, s.a);
    assert.equal(e.length, 0, 'weak flick ignored');
    if (s.t > 1.9) still = tr.isStill();
  }
  assert.ok(still);
});

test('classifyPunch returns null for backward pulls', () => {
  const cal = makeHandCal([0, 1, 0], [0, 0, -1], [1, 0, 0]);
  assert.equal(classifyPunch([0, 0, 1], cal, [0, 1, 0], 'L').kind, null);
  assert.equal(classifyPunch([0, -1, 0], cal, [0, 1, 0], 'L').kind, null);
});
