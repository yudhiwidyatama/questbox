// Every line the coach can say must have a pre-rendered clip (tools/gen_speech.py) – otherwise the
// Meta Quest Browser (no speechSynthesis) would stay silent for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VoiceCoach, WorkoutCaller, FEEDBACK, STREAKS, REST_TIPS } from '../src/coachvoice.js';
import { generateWorkout, WORKOUTS } from '../src/choreography.js';
import { allSpeechClips, extractLessons, lessonSpoken, buildManifest, COACH_RATE, LESSON_RATE } from '../src/speechlines.js';
import { speechId } from '../src/speechclips.js';

const lessons = extractLessons(readFileSync(new URL('../src/coach.js', import.meta.url), 'utf8'));
const clips = allSpeechClips(lessons);
const coachTexts = new Set(clips.filter((c) => c.rate === COACH_RATE).map((c) => c.text));

test('lessons are read from coach.js', () => {
  assert.ok(lessons.length >= 8);
  assert.ok(lessons.every((l) => l.title && l.what && Array.isArray(l.tips)));
});

test('clip ids are stable, unique and depend on text and rate', () => {
  assert.equal(speechId('Jab, cross', 1.1), speechId('Jab, cross', 1.1));
  assert.notEqual(speechId('Duck', 1.1), speechId('Duck', 1.0));
  assert.notEqual(speechId('Jab, cross', 1.1), speechId('Jab, cross!', 1.1));
  assert.match(speechId('Rest. Breathe.', 1.1), /^rest-breathe-[0-9a-f]{8}$/);
  assert.equal(new Set(clips.map((c) => c.id)).size, clips.length);
  assert.ok(clips.every((c) => c.id === speechId(c.text, c.rate)));
});

test('static coach lines have clips', () => {
  for (const t of [...Object.values(FEEDBACK), ...Object.values(STREAKS), ...REST_TIPS, 'Paused.', 'Three, two, one.',
    'Workout complete. 0 percent accuracy. Great job!', 'Workout complete. 100 percent accuracy. Great job!', 'Left hook!', 'Right uppercut!']) {
    assert.ok(coachTexts.has(t), `no clip for "${t}"`);
  }
});

test('every lesson line (as read aloud) has a clip at the lesson rate', () => {
  const lessonTexts = new Set(clips.filter((c) => c.rate === LESSON_RATE).map((c) => c.text));
  for (const l of lessons) for (const s of [l.title, l.what, ...l.tips]) assert.ok(lessonTexts.has(lessonSpoken(s)), `no clip for "${s}"`);
  assert.ok(lessonTexts.has('Rear uppercut') && lessonTexts.has('Slip'));
});

test('real-time clips are flagged hot, long/rare ones are not', () => {
  const byText = (t, rate = COACH_RATE) => clips.find((c) => c.text === t && c.rate === rate);
  assert.equal(byText('Jab, cross').hot, true);
  assert.equal(byText('Rest. Breathe.').hot, true);
  assert.equal(byText('Workout complete. 80 percent accuracy. Great job!').hot, false);
  assert.ok(clips.slice(0, clips.filter((c) => c.hot).length).every((c) => c.hot), 'hot clips are listed first');
  assert.ok(clips.length < 400);
});

for (const id of Object.keys(WORKOUTS)) {
  test(`${id}: every line WorkoutCaller speaks over many seeds has a clip`, () => {
    for (let seed = 1; seed <= 25; seed++) {
      const plan = generateWorkout(id, seed);
      const clock = { t: 0 };
      const said = [];
      const voice = new VoiceCoach({ clock: () => clock.t, speak: (text) => said.push(text) });
      const caller = new WorkoutCaller(plan, voice);
      for (let t = -0.5; t <= plan.duration; t += 1 / 30) { clock.t = t; caller.update(t); }
      for (const s of said) assert.ok(coachTexts.has(s), `${id}/${seed}: no clip for "${s}"`);
      assert.ok(said.length > 5);
    }
  });
}

test('manifest shape', () => {
  const m = buildManifest(lessons);
  assert.equal(m.version, 1);
  assert.equal(m.voice, 'en-US-GuyNeural');
  assert.ok(m.clips.every((c) => c.id && c.text && typeof c.rate === 'number' && typeof c.hot === 'boolean'));
});
