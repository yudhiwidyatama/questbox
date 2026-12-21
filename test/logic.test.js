// Run with: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWorkout, roundAt, WORKOUTS, COMBOS, tokenToEvent, LEAD_IN_BEATS } from '../src/choreography.js';
import { evaluatePunch, evaluateBlock, evaluateDuck, evaluateLean, TUNING } from '../src/hitdetect.js';
import { Scorer, caloriesBurned, grade } from '../src/scoring.js';

test('every combo token is valid', () => {
  for (const pool of Object.values(COMBOS)) for (const c of pool) for (const [tok] of c.steps) tokenToEvent(tok, 0);
});

for (const id of Object.keys(WORKOUTS)) {
  test(`workout ${id} is well formed`, () => {
    const w = WORKOUTS[id];
    const p = generateWorkout(id, 42);
    assert.equal(p.duration, w.minutes * 60);
    assert.ok(p.events.length > w.minutes * 30, `enough events (${p.events.length})`);
    // events sorted, inside work rounds, after lead-in, not overlapping
    let prev = -1;
    for (const e of p.events) {
      assert.ok(e.time >= LEAD_IN_BEATS * p.beat - 1e-9);
      assert.ok(e.time >= prev);
      prev = e.time;
      const r = roundAt(p.rounds, e.time);
      assert.ok(r && r.type === 'work', `event at ${e.time} is in a work round`);
    }
    // rounds contiguous and cover the session
    for (let i = 1; i < p.rounds.length; i++) assert.equal(p.rounds[i].start, p.rounds[i - 1].end);
    assert.equal(p.rounds.at(-1).end, p.duration);
    assert.ok(p.rounds.some((r) => r.type === 'rest'), 'has rest periods');
  });
}

test('generation is deterministic per seed', () => {
  assert.deepEqual(generateWorkout('cardio', 7).events, generateWorkout('cardio', 7).events);
  assert.notDeepEqual(generateWorkout('cardio', 7).events, generateWorkout('cardio', 8).events);
});

test('harder workouts contain more variety', () => {
  const kinds = (id) => new Set(generateWorkout(id, 3).events.map((e) => e.kind || e.type));
  assert.ok(kinds('hiit').size >= 5);
  assert.ok(kinds('warmup').size <= kinds('hiit').size);
});

const T = { pos: { x: 0, y: 1.5, z: -0.5 } };
test('jab: correct hand, direction and speed hit', () => {
  const r = evaluatePunch({ ...T, kind: 'jab', hand: 'L' }, { hand: 'L', pos: { x: 0, y: 1.5, z: -0.45 }, vel: { x: 0.2, y: 0, z: -3 } });
  assert.equal(r.hit, true);
});
test('jab: rejects wrong hand / slow / sideways / far', () => {
  const tgt = { ...T, kind: 'jab', hand: 'L' };
  assert.equal(evaluatePunch(tgt, { hand: 'R', pos: T.pos, vel: { x: 0, y: 0, z: -3 } }).reason, 'wrong-hand');
  assert.equal(evaluatePunch(tgt, { hand: 'L', pos: T.pos, vel: { x: 0, y: 0, z: -0.5 } }).reason, 'too-slow');
  assert.equal(evaluatePunch(tgt, { hand: 'L', pos: T.pos, vel: { x: 3, y: 0, z: 0 } }).reason, 'wrong-direction');
  assert.equal(evaluatePunch(tgt, { hand: 'L', pos: { x: 1, y: 1.5, z: -0.5 }, vel: { x: 0, y: 0, z: -3 } }).reason, 'no-contact');
});
test('hooks must travel inward, uppercuts upward', () => {
  const left = { ...T, kind: 'hook', hand: 'L' }, right = { ...T, kind: 'hook', hand: 'R' };
  assert.equal(evaluatePunch(left, { hand: 'L', pos: T.pos, vel: { x: 3, y: 0, z: -1 } }).hit, true);
  assert.equal(evaluatePunch(left, { hand: 'L', pos: T.pos, vel: { x: -3, y: 0, z: -1 } }).hit, false);
  assert.equal(evaluatePunch(right, { hand: 'R', pos: T.pos, vel: { x: -3, y: 0, z: -1 } }).hit, true);
  const up = { ...T, kind: 'uppercut', hand: 'R' };
  assert.equal(evaluatePunch(up, { hand: 'R', pos: T.pos, vel: { x: 0, y: 3, z: -1 } }).hit, true);
  assert.equal(evaluatePunch(up, { hand: 'R', pos: T.pos, vel: { x: 0, y: -3, z: -1 } }).hit, false);
});
test('defence checks', () => {
  const s = { x: 0, y: 1.5, z: -0.3 };
  assert.equal(evaluateBlock(s, { x: -0.08, y: 1.5, z: -0.3 }, { x: 0.08, y: 1.5, z: -0.3 }), true);
  assert.equal(evaluateBlock(s, { x: -0.08, y: 1.5, z: -0.3 }, { x: 0.6, y: 1.0, z: -0.3 }), false);
  assert.equal(evaluateDuck({ x: 0, y: 1.3, z: 0 }, 1.6), true);
  assert.equal(evaluateDuck({ x: 0, y: 1.55, z: 0 }, 1.6), false);
  assert.equal(evaluateLean({ x: 0.2, y: 1.6, z: 0 }, 'L'), true);
  assert.equal(evaluateLean({ x: -0.2, y: 1.6, z: 0 }, 'L'), false);
  assert.equal(evaluateLean({ x: -0.2, y: 1.6, z: 0 }, 'R'), true);
});

test('scoring: speed bonus, perfect, combo & multiplier', () => {
  const s = new Scorer();
  const slow = s.punchHit(1.6, 0.3);
  assert.equal(slow.power, false);
  assert.equal(s.combo, 0, 'slow hit does not grow combo');
  const fast = s.punchHit(5, 0);
  assert.equal(fast.points, 250);
  assert.equal(s.combo, 1);
  for (let i = 0; i < 9; i++) s.punchHit(3, 0);
  assert.equal(s.multiplier, 2);
  s.miss();
  assert.equal(s.combo, 0);
  assert.equal(s.maxCombo, 10);
  assert.equal(s.total, 12);
  assert.ok(Math.abs(s.accuracy - 11 / 12) < 1e-9);
  assert.equal(TUNING.powerSpeed <= 2.5, true);
});

test('calories & grade', () => {
  // 30 min, 60 kg at ~7.9 MET -> ~8.3 kcal/min (in line with lab data for VR boxing)
  const kcal = caloriesBurned(30, 60, (7.94 - 5) / 4);
  assert.ok(Math.abs(kcal / 30 - 8.34) < 0.05, `kcal/min ${kcal / 30}`);
  assert.equal(grade(0.97), 'S');
  assert.equal(grade(0.4), 'D');
});

test('Mitt Drills repeats one complete pad sequence per work round without defensive obstacles', () => {
  const plan = generateWorkout('mitts', 42);
  const work = plan.rounds.filter(r => r.type === 'work');
  assert.equal(work.length, 3);
  const expected = ['12', '123', '5632'];
  work.forEach((round, i) => {
    const reps = new Map();
    for (const e of plan.events.filter(e => e.time >= round.start && e.time < round.end)) {
      assert.equal(e.type, 'punch');
      reps.set(e.combo, (reps.get(e.combo) || '') + e.token);
    }
    assert.ok(reps.size > 1);
    assert.deepEqual([...new Set(reps.values())], [expected[i]]);
  });
});
