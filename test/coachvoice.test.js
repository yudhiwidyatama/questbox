// Spoken coach: wording, priorities/cooldowns and timing of combo call-outs over whole workouts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { moveWord, comboText, estimateDuration, VoiceCoach, WorkoutCaller, PRIO, FEEDBACK } from '../src/coachvoice.js';
import { generateWorkout, tokenToEvent, WORKOUTS } from '../src/choreography.js';

const ev = (tok) => tokenToEvent(tok, 0);

/** VoiceCoach with a fake clock and a recording backend. */
function rig(level = 'full') {
  const clock = { t: 0 };
  const lines = [];
  const voice = new VoiceCoach({ level, clock: () => clock.t, speak: (text, o) => lines.push({ t: clock.t, text, interrupt: o.interrupt }) });
  return { clock, lines, voice };
}

test('moves are named like a trainer calls them', () => {
  assert.equal(comboText(['1', '2', '3'].map(ev)), 'Jab, cross, left hook');
  assert.equal(comboText(['D', '1', '2'].map(ev)), 'Duck, jab, cross');
  assert.equal(moveWord(ev('6')), 'right uppercut');
  assert.equal(moveWord(ev('SR')), 'slip right'); // wall on the left → move right
  assert.equal(moveWord(ev('SL')), 'slip left');
  assert.equal(comboText(['1', '2', '3', '4', '5', '6'].map(ev)), 'one, two, three, four, five, six'); // long combos use numbers
  assert.ok(estimateDuration('Jab, cross, left hook', 1.1) < 1.5);
});

test('levels filter lines; cooldowns stop nagging', () => {
  const { voice, lines, clock } = rig('essential');
  assert.equal(voice.say('Jab, cross', { prio: PRIO.combo, min: 'full' }), false, 'combo calls need Full');
  assert.equal(voice.say(FEEDBACK['hand-L'], { key: 'hand', cooldown: 7 }), true);
  clock.t = 3;
  assert.equal(voice.say(FEEDBACK['hand-R'], { key: 'hand', cooldown: 7 }), false, 'same mistake type within cooldown');
  clock.t = 8;
  assert.equal(voice.say(FEEDBACK['hand-R'], { key: 'hand', cooldown: 7 }), true);
  voice.setLevel('off'); // captions only: decided + captioned, never sent to the speech backend
  clock.t = 20;
  assert.equal(voice.say('Round 1', { prio: PRIO.critical }), true);
  assert.equal(voice.say('Jab, cross', { prio: PRIO.combo, min: 'full' }), false);
  assert.equal(voice.history.at(-1).text, 'Round 1');
  assert.equal(lines.length, 2);
});

test('priorities: critical interrupts, lower lines wait and expire', () => {
  const { voice, lines, clock } = rig();
  voice.say('Jab, cross, left hook', { prio: PRIO.combo, min: 'full' });
  clock.t = 0.2;
  assert.equal(voice.say('Left hand!', { prio: PRIO.feedback, expiresIn: 3 }), false, 'feedback waits for the call-out');
  clock.t = 0.3;
  voice.tick();
  assert.equal(lines.length, 1, 'still busy');
  clock.t = 2.0;
  voice.tick();
  assert.equal(lines.at(-1).text, 'Left hand!', 'pending line plays when free');
  // expired pending lines are dropped
  voice.say('Cross, left hook', { prio: PRIO.combo, min: 'full' });
  clock.t = 2.1;
  voice.say('Guard up!', { prio: PRIO.feedback, expiresIn: 0.2 });
  clock.t = 5; voice.tick();
  assert.notEqual(lines.at(-1).text, 'Guard up!');
  // critical interrupts immediately
  voice.say('Duck, jab, cross', { prio: PRIO.combo, min: 'full' });
  clock.t = 5.1;
  assert.equal(voice.say('Final round!', { prio: PRIO.critical }), true);
  assert.equal(lines.at(-1).interrupt, true);
});

test('backend end-of-speech frees the coach early', () => {
  const clock = { t: 0 };
  let end = null;
  const voice = new VoiceCoach({ clock: () => clock.t, speak: (text, o) => { end = o.onEnd; } });
  voice.say('Ten seconds! Push!', { prio: PRIO.combo });
  voice.say('Right hand!', { prio: PRIO.feedback, expiresIn: 2 });
  clock.t = 0.5;
  end(); // speech finished sooner than estimated → pending plays right away
  assert.equal(voice.history.at(-1).text, 'Right hand!');
});

for (const id of Object.keys(WORKOUTS)) {
  test(`${id}: combo call-outs finish before the combo starts, round cues and tips are spoken`, () => {
    const plan = generateWorkout(id, 11);
    const { voice, lines, clock } = rig();
    const caller = new WorkoutCaller(plan, voice);
    for (let t = -0.5; t <= plan.duration; t += 1 / 60) { clock.t = t; caller.update(t); }
    const combos = caller.combos;
    const comboLines = voice.history.filter((l) => l.meta?.comboStart !== undefined);
    // every call-out ends (estimated) before the first move of the combo it announces
    for (const l of comboLines) {
      assert.ok(l.t + estimateDuration(l.text, voice.rate) <= l.meta.comboStart - 0.05,
        `"${l.text}" at ${l.t.toFixed(2)} ends after combo start ${l.meta.comboStart.toFixed(2)}`);
    }
    assert.equal(comboLines.length, lines.filter((l) => !/Round|Rest|Tip|Ten seconds|Final|Cool down/.test(l.text)).length);
    const coverage = comboLines.length / combos.length;
    assert.ok(coverage >= 0.45, `called ${comboLines.length}/${combos.length} combos`);
    const work = plan.rounds.filter((r) => r.type === 'work').length;
    assert.equal(lines.filter((l) => /Round \d|Final round/.test(l.text)).length, work, 'every round announced');
    assert.ok(lines.some((l) => l.text.startsWith('Tip:')) || work === 1, 'rest tip');
    // no overlapping speech except deliberate interrupts
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].interrupt) continue;
      assert.ok(lines[i].t >= lines[i - 1].t + estimateDuration(lines[i - 1].text, voice.rate) - 1e-6,
        `"${lines[i].text}" overlaps "${lines[i - 1].text}"`);
    }
  });
}

test('essential level: no combo call-outs, still rounds', () => {
  const plan = generateWorkout('cardio', 3);
  const { voice, lines, clock } = rig('essential');
  const caller = new WorkoutCaller(plan, voice);
  for (let t = -0.5; t <= plan.duration; t += 1 / 60) { clock.t = t; caller.update(t); }
  assert.ok(lines.every((l) => /Round|Rest|Ten seconds|Final|Cool down|Cardio/.test(l.text)), lines.map((l) => l.text).join(' | '));
  assert.ok(lines.length >= 5);
});
