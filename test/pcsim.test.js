// End-to-end simulation of PC Joy-Con play: a scripted boxer calibrates, then performs whole
// workouts. Synthetic IMU → gesture detection → timing judge → scorer, exactly like main.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWorkout, WORKOUTS, rng } from '../src/choreography.js';
import { HandTracker, BodyDetector, Calibrator, SparringSession, SPAR, SPAR_PROMPTS, computeTuning, GT } from '../src/gestures.js';
import { judgePunch, judgeBody, blockOk, missDue } from '../src/pcjudge.js';
import { Scorer } from '../src/scoring.js';
import { randomRotation, samples, calibrationScript } from './imusim.js';

function calibrated(seed, jabA = 5) {
  const r = rng(seed);
  const pose = { L: randomRotation(r), R: randomRotation(r) };
  const { moves, end } = calibrationScript(0);
  for (const m of moves) if (m.type === 'punch') m.A = jabA;
  const c = new Calibrator();
  for (const s of samples(moves, pose, 0, end, { seed })) { c.feed(s.hand, s.t, s.a); if (c.step === 'done') break; }
  assert.ok(c.result, 'calibrated');
  return { pose, cal: c.result };
}

/** Turn a choreography into physical moves, with human timing jitter. */
function movesFor(plan, { jitter = 0.04, seed = 3, kindOverride = null, amp = [4, 7] } = {}) {
  const r = rng(seed);
  const j = () => (r() * 2 - 1) * jitter;
  const moves = [];
  for (const ev of plan.events) {
    if (ev.type === 'punch') moves.push({ type: 'punch', hand: ev.hand, kind: kindOverride || ev.kind, tEnd: ev.time + j(), A: amp[0] + r() * (amp[1] - amp[0]) });
    else if (ev.type === 'duck') moves.push({ type: 'duck', tEnd: ev.time - 0.05 + j() });
    else if (ev.type === 'lean') moves.push({ type: 'lean', dir: ev.side === 'L' ? 'R' : 'L', tEnd: ev.time - 0.05 + j() });
    // block: keep the guard still – nothing to do
  }
  return moves;
}

function play(workoutId, { seed = 1, strictKind = false, moveOpts = {}, tuning = GT, calib = null } = {}) {
  const { pose, cal } = calib || calibrated(seed);
  const plan = generateWorkout(workoutId, seed * 7);
  const moves = movesFor(plan, moveOpts);
  const tr = { L: new HandTracker('L', tuning), R: new HandTracker('R', tuning) };
  tr.L.cal = cal.L; tr.R.cal = cal.R;
  const body = new BodyDetector(tuning);
  const scorer = new Scorer();
  let objs = [], next = 0, actions = [];
  const gen = samples(moves, pose, 0, plan.duration, { seed });
  let s = gen.next();
  for (let t = 0; t < plan.duration; t += 1 / 60) {
    while (!s.done && s.value.t <= t) {
      const { hand, t: ts, a } = s.value;
      for (const e of tr[hand].feed(ts, a)) if (e.kind) actions.push(e);
      if (hand === 'R') actions.push(...body.update(ts, tr.L, tr.R));
      s = gen.next();
    }
    while (next < plan.events.length && plan.events[next].time - t <= 2) objs.push({ ev: plan.events[next++], resolved: false });
    for (const a of actions) {
      if (a.type === 'punch') {
        const r = judgePunch(objs, a, { strictKind });
        if (r.result === 'hit') { r.obj.resolved = true; scorer.punchHit(a.speed, r.dt); }
      } else {
        const r = judgeBody(objs, a);
        if (r.result === 'hit') { r.obj.resolved = true; scorer.defenseSuccess(); }
      }
    }
    actions = [];
    const held = Math.min(tr.L.isStill() && tr.L.stillSince !== null ? t - tr.L.stillSince : 0,
      tr.R.isStill() && tr.R.stillSince !== null ? t - tr.R.stillSince : 0);
    for (const o of objs) {
      if (o.resolved) continue;
      if (o.ev.type === 'block' && blockOk(o.ev, t, held)) { o.resolved = true; scorer.defenseSuccess(); }
      else if (missDue(o.ev, t)) { o.resolved = true; o.missed = true; scorer.miss(); }
    }
    objs = objs.filter((o) => !o.resolved);
  }
  return { scorer, plan };
}

for (const id of Object.keys(WORKOUTS)) {
  test(`Joy-Con boxer clears ${id} (lenient punch types)`, () => {
    const { scorer, plan } = play(id, { seed: 2 });
    assert.equal(scorer.total, plan.events.length);
    assert.ok(scorer.accuracy >= 0.95, `accuracy ${scorer.accuracy.toFixed(3)}`);
  });
  test(`Joy-Con boxer clears ${id} (strict punch types)`, () => {
    const { scorer } = play(id, { seed: 3, strictKind: true });
    assert.ok(scorer.accuracy >= 0.9, `accuracy ${scorer.accuracy.toFixed(3)}`);
  });
}

test('strict mode rejects wrong punch types, lenient accepts them', () => {
  const strict = play('cardio', { seed: 4, strictKind: true, moveOpts: { kindOverride: 'uppercut' } });
  const lenient = play('cardio', { seed: 4, strictKind: false, moveOpts: { kindOverride: 'uppercut' } });
  assert.ok(lenient.scorer.punches > strict.scorer.punches * 2, `${lenient.scorer.punches} vs ${strict.scorer.punches}`);
});

test('badly timed boxer (≈0.5 s late) scores poorly', () => {
  const plan = generateWorkout('warmup', 14);
  const late = { ...plan, events: plan.events.map((e) => ({ ...e, time: e.time + 0.5 })) };
  const { scorer } = (() => {
    const { pose, cal } = calibrated(5);
    const moves = movesFor(late, { jitter: 0 });
    const tr = { L: new HandTracker('L'), R: new HandTracker('R') };
    tr.L.cal = cal.L; tr.R.cal = cal.R;
    const sc = new Scorer();
    const objs = plan.events.map((ev) => ({ ev, resolved: false }));
    for (const s of samples(moves, pose, 0, plan.duration)) {
      for (const e of tr[s.hand].feed(s.t, s.a)) {
        if (!e.kind) continue;
        const r = judgePunch(objs, e, { strictKind: false });
        if (r.result === 'hit') { r.obj.resolved = true; sc.punchHit(e.speed, r.dt); }
      }
    }
    return { scorer: sc };
  })();
  const punches = plan.events.filter((e) => e.type === 'punch').length;
  assert.ok(scorer.punches < punches * 0.2, `${scorer.punches}/${punches} late punches counted`);
});

test('keyboard-perfect play scores 100%', () => {
  const plan = generateWorkout('hiit', 9);
  const sc = new Scorer();
  let objs = plan.events.map((ev) => ({ ev, resolved: false }));
  for (const ev of plan.events) {
    if (ev.type === 'punch') {
      const r = judgePunch(objs, { hand: ev.hand, kind: ev.kind, t: ev.time + 0.03 }, { strictKind: true });
      assert.equal(r.result, 'hit'); r.obj.resolved = true; sc.punchHit(3, r.dt);
    } else if (ev.type === 'block') {
      assert.ok(blockOk(ev, ev.time, 0.5)); objs.find((o) => o.ev === ev).resolved = true; sc.defenseSuccess();
    } else {
      const a = ev.type === 'duck' ? { type: 'duck', t: ev.time - 0.1 } : { type: 'lean', dir: ev.side === 'L' ? 'R' : 'L', t: ev.time - 0.1 };
      const r = judgeBody(objs, a);
      assert.equal(r.result, 'hit'); r.obj.resolved = true; sc.defenseSuccess();
    }
  }
  assert.equal(sc.accuracy, 1);
});

// ---------------------------------------------------------------- sparring tune-up
/** Scripted boxer follows the sparring prompts with punches of strength `amp` (g). */
function spar(calib, amp, seed = 1) {
  const r = rng(seed + 100);
  const moves = SPAR_PROMPTS.map(([hand, kind], i) => ({
    type: 'punch', hand, kind, A: amp[0] + r() * (amp[1] - amp[0]),
    tEnd: SPAR.guardTime + SPAR.lead + i * SPAR.interval + 0.35 + r() * 0.15,
  }));
  const sp = new SparringSession(calib.cal);
  let prompts = 0;
  for (const s of samples(moves, calib.pose, 0, 30, { seed })) {
    prompts += sp.feed(s.hand, s.t, s.a).prompts.length;
    if (sp.done) break;
  }
  assert.ok(sp.done, 'sparring finished');
  assert.equal(prompts, SPAR_PROMPTS.length);
  return sp.report;
}

const WEAK = [1.0, 1.5];
test('weak puncher: defaults miss most punches, sparring tune-up fixes it (with ducks/slips, no false punches)', () => {
  const calib = calibrated(6, 1.3);
  const before = play('cardio', { seed: 6, calib, moveOpts: { amp: WEAK } });
  const report = spar(calib, WEAK, 6);
  assert.ok(report.detected >= 10, `sparring detected ${report.detected}/${report.total}`);
  assert.ok(report.tuning, 'tuning computed');
  assert.ok(report.tuning.punchOnset < GT.punchOnset, `onset ${report.tuning.punchOnset}`);
  const tuning = { ...GT, ...report.tuning };
  const after = play('cardio', { seed: 6, calib, tuning, moveOpts: { amp: WEAK } });
  assert.ok(before.scorer.accuracy < 0.7, `before ${before.scorer.accuracy.toFixed(3)}`);
  assert.ok(after.scorer.accuracy >= 0.9, `after ${after.scorer.accuracy.toFixed(3)}`);
  // ducks and slips still register as body moves, not punches
  const strictAfter = play('cardio', { seed: 6, calib, tuning, strictKind: true, moveOpts: { amp: WEAK } });
  assert.ok(strictAfter.scorer.accuracy >= 0.85, `strict after ${strictAfter.scorer.accuracy.toFixed(3)}`);
});

test('strong puncher: tune-up keeps thresholds sane and play accurate', () => {
  const calib = calibrated(7);
  const report = spar(calib, [4, 7], 7);
  assert.equal(report.detected, report.total);
  assert.ok(report.tuning.punchOnset <= 1.6, `onset ${report.tuning.punchOnset}`);
  const { scorer } = play('hiit', { seed: 7, calib, tuning: { ...GT, ...report.tuning } });
  assert.ok(scorer.accuracy >= 0.95, `accuracy ${scorer.accuracy.toFixed(3)}`);
});

test('computeTuning: bounds and safety floor', () => {
  assert.equal(computeTuning({ peaks: [1, 1, 1], speeds: [1, 1, 1] }), null); // too few punches
  const soft = computeTuning({ peaks: [0.9, 1, 1.1, 1], speeds: [0.4, 0.5, 0.5, 0.6], noise: 0.05, bodyPeak: 0.5 });
  assert.ok(soft.punchOnset >= 0.8 && soft.punchOnset >= 1.4 * 0.5 - 1e-9);
  assert.equal(soft.minPunchSpeed, 0.3);
  const hard = computeTuning({ peaks: [8, 9, 10, 9], speeds: [4, 5, 5, 6], noise: 0.05, bodyPeak: 0.5 });
  assert.equal(hard.punchOnset, 1.6);
  assert.equal(hard.minPunchSpeed, 0.9);
  const noisy = computeTuning({ peaks: [1, 1, 1, 1], speeds: [1, 1, 1, 1], noise: 0.5, bodyPeak: 0 });
  assert.ok(noisy.punchOnset >= 1.5, 'guard jitter raises the floor');
  for (const t of [soft, hard, noisy]) assert.ok(t.punchEnd < t.punchOnset);
});
