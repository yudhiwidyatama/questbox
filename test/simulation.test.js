// Headless gameplay simulation: replays whole workouts at Quest 3 frame rate with
// scripted players to validate timing windows, hit tuning and scoring end-to-end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWorkout, WORKOUTS } from '../src/choreography.js';
import { evaluatePunch, evaluateBlock, evaluateDuck, evaluateLean, requiredDirection } from '../src/hitdetect.js';
import { Scorer } from '../src/scoring.js';
import { basePos, punchPos, hitZ, objectZ, LOOKAHEAD, DEF_WINDOW, MISS_AFTER } from '../src/layout.js';

const FPS = 72;
const add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
const lerp = (a, b, f) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f });

/** Ideal boxer: same motion model as the in-game desktop demo bot. */
function idealPlayer(objects, t, H, dt, st) {
  for (const hand of ['L', 'R']) {
    let goal = { x: hand === 'L' ? -0.17 : 0.17, y: H - 0.25, z: -0.25 };
    let snap = false;
    for (const o of objects) {
      if (o.resolved) continue;
      const ev = o.ev, dtb = t - ev.time;
      if (ev.type === 'punch' && ev.hand === hand && dtb > -0.14 && dtb < 0.1) {
        const p = Math.min(1, (dtb + 0.14) / 0.14);
        const hit = punchPos(ev, H); hit.z = hitZ(ev, H);
        goal = add(hit, requiredDirection(ev.kind, ev.hand), -0.32 * (1 - p));
        snap = true; break;
      }
      if (ev.type === 'block' && dtb > -0.35 && dtb < 0.15) goal = { x: hand === 'L' ? -0.08 : 0.08, y: H - 0.08, z: -0.3 };
    }
    st.glove[hand] = snap ? goal : lerp(st.glove[hand], goal, Math.min(1, dt * 12));
  }
  let head = { x: 0, y: H, z: 0 };
  for (const o of objects) {
    const dtb = t - o.ev.time;
    if (dtb < -0.45 || dtb > 0.2) continue;
    if (o.ev.type === 'duck') head.y = H - 0.3;
    if (o.ev.type === 'lean') head.x = o.ev.side === 'L' ? 0.22 : -0.22;
  }
  st.head = lerp(st.head, head, Math.min(1, dt * 10));
}

/** Same rules as main.js updateObjects(). */
function simulate(workoutId, player, { H = 1.65, seed = 11, swapHands = false } = {}) {
  const plan = generateWorkout(workoutId, seed);
  const scorer = new Scorer();
  const st = { glove: { L: { x: -0.17, y: H - 0.25, z: -0.25 }, R: { x: 0.17, y: H - 0.25, z: -0.25 } }, head: { x: 0, y: H, z: 0 } };
  const prev = { L: null, R: null }, vel = { L: { x: 0, y: 0, z: 0 }, R: { x: 0, y: 0, z: 0 } };
  let objects = [], next = 0;
  const dt = 1 / FPS;
  for (let t = 0; t < plan.duration; t += dt) {
    while (next < plan.events.length && plan.events[next].time - t <= LOOKAHEAD) {
      const ev = plan.events[next++];
      objects.push({ ev, pos: basePos(ev, H), resolved: false });
    }
    player(objects, t, H, dt, st);
    for (const h of ['L', 'R']) {
      const p = st.glove[h];
      if (prev[h]) vel[h] = lerp(vel[h], { x: (p.x - prev[h].x) / dt, y: (p.y - prev[h].y) / dt, z: (p.z - prev[h].z) / dt }, 0.6);
      prev[h] = { ...p };
    }
    const gloves = ['L', 'R'].map((h) => ({ hand: swapHands ? (h === 'L' ? 'R' : 'L') : h, pos: st.glove[h], vel: vel[h] }));
    for (const o of objects) {
      if (o.resolved) continue;
      const ev = o.ev, dtb = t - ev.time;
      o.pos.z = objectZ(ev, H, t);
      if (ev.type === 'punch') {
        for (const g of gloves) {
          const r = evaluatePunch({ kind: ev.kind, hand: ev.hand, pos: o.pos }, g);
          if (r.hit) { scorer.punchHit(r.speed, dtb); o.resolved = true; break; }
        }
        if (!o.resolved && dtb > MISS_AFTER) { scorer.miss(); o.resolved = true; }
      } else if (dtb >= DEF_WINDOW[0]) {
        let ok;
        if (ev.type === 'block') ok = evaluateBlock(o.pos, st.glove.L, st.glove.R);
        else if (ev.type === 'duck') ok = evaluateDuck(st.head, H);
        else ok = evaluateLean(st.head, ev.side);
        if (ok) { scorer.defenseSuccess(); o.resolved = true; } else if (dtb > DEF_WINDOW[1]) { scorer.miss(); o.resolved = true; }
      }
    }
    objects = objects.filter((o) => !o.resolved);
  }
  return { scorer, plan };
}

for (const id of Object.keys(WORKOUTS)) {
  test(`ideal player clears ${id} with ~100% accuracy`, () => {
    for (const H of [1.45, 1.65, 1.85]) {
      const { scorer, plan } = simulate(id, idealPlayer, { H });
      assert.equal(scorer.total, plan.events.length, 'every object resolved exactly once');
      assert.ok(scorer.accuracy >= 0.98, `accuracy ${scorer.accuracy} at height ${H}`);
      assert.ok(scorer.perfects / scorer.punches > 0.8, 'mostly on-beat hits');
      assert.ok(scorer.maxCombo > 20, `combo builds (${scorer.maxCombo})`);
    }
  });
}

test('idle player scores nothing', () => {
  const { scorer, plan } = simulate('cardio', () => {});
  assert.equal(scorer.score, 0);
  assert.equal(scorer.misses, plan.events.length);
});

test('using the wrong hands fails all punches', () => {
  const { scorer } = simulate('cardio', idealPlayer, { swapHands: true });
  assert.equal(scorer.punches, 0);
});
