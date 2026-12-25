// Every line the coach can say, so each one can be pre-rendered to an mp3 (tools/gen_speech.py).
// Pure JS (no DOM / Three.js). A unit test replays whole workouts and checks that every spoken
// line is in this list, so a new call-out can never silently end up without audio.
import { FEEDBACK, STREAKS, REST_TIPS, comboText } from './coachvoice.js';
import { COMBOS, WORKOUTS, generateWorkout, tokenToEvent } from './choreography.js';
import { speechId } from './speechclips.js';

export const COACH_RATE = 1.1;   // VoiceCoach rate in main.js
export const LESSON_RATE = 1.0;  // Learn-the-moves read-aloud rate in main.js

/** coach.js imports Three.js (browser-only), so the lesson texts are read from its source. */
export function extractLessons(source) {
  const marker = 'export const LESSONS =';
  const i = source.indexOf(marker);
  if (i < 0) throw new Error('LESSONS not found in coach.js');
  const body = source.slice(i + marker.length).trim().replace(/;\s*$/, '');
  return new Function(`return (${body});`)(); // plain array literal, last statement of coach.js
}

/** Same clean-up main.js applies before reading a lesson line aloud. */
export const lessonSpoken = (s) => s.replace(/\s*\([^)]*\)/g, '').replace(/–/g, ',').replace(/°/g, ' degrees');

/** Spoken name of every combo in the pool (what WorkoutCaller says before it arrives). */
export function comboLines() {
  const set = new Set(['Again!']);
  for (const pool of Object.values(COMBOS)) {
    for (const c of pool) set.add(comboText(c.steps.map(([tok]) => tokenToEvent(tok, 0))));
  }
  return [...set];
}

/** Round / rest cues of WorkoutCaller for every workout (same wording as coachvoice.js). */
export function roundLines() {
  const set = new Set(['Final round. Give it everything!', 'Ten seconds! Push!', 'Rest. Breathe.', 'Cool down. Great work.']);
  for (const w of Object.values(WORKOUTS)) {
    const work = generateWorkout(w.id, 1).rounds.filter((r) => r.type === 'work').length;
    set.add(`${w.name}. Round 1. Guard up!`);
    for (let n = 2; n <= work; n++) set.add(`Round ${n}. Guard up!`);
  }
  return [...set];
}

/**
 * All clips: [{ id, text, rate, hot }]. hot = real-time lines that are decoded up front.
 * @param lessons LESSONS from coach.js (see extractLessons)
 */
export function allSpeechClips(lessons = []) {
  const clips = new Map();
  const add = (text, rate, hot) => {
    const id = speechId(text, rate);
    const prev = clips.get(id);
    if (prev && prev.text !== text) throw new Error(`clip id collision: "${prev.text}" / "${text}"`);
    if (!prev) clips.set(id, { id, text, rate, hot });
    else prev.hot = prev.hot || hot;
  };
  // real-time lines (VoiceCoach, rate 1.1)
  for (const t of comboLines()) add(t, COACH_RATE, true);
  for (const t of roundLines()) add(t, COACH_RATE, true);
  for (const t of Object.values(FEEDBACK)) add(t, COACH_RATE, true);
  for (const t of Object.values(STREAKS)) add(t, COACH_RATE, true);
  for (const t of REST_TIPS) add(t, COACH_RATE, true);
  for (const t of ['Paused.', 'Three, two, one.']) add(t, COACH_RATE, true);
  // rarer / longer lines, fetched on demand
  add("Hi, I'm your coach. Jab, cross, left hook!", COACH_RATE, false);          // "Test voice" button
  add('Hold your guard still. Then throw each punch I show you.', COACH_RATE, false); // Joy-Con sparring
  for (const hand of ['Left', 'Right']) for (const kind of ['jab', 'hook', 'uppercut']) add(`${hand} ${kind}!`, COACH_RATE, false);
  for (let pct = 0; pct <= 100; pct++) add(`Workout complete. ${pct} percent accuracy. Great job!`, COACH_RATE, false);
  // Learn the moves: title + description on select, tips on "Read tips aloud" (rate 1.0)
  const lines = [];
  for (const l of lessons) lines.push(l.title, l.what, ...l.tips);
  lines.push('Rear uppercut', 'Slip (other side)'); // mirror-image buttons in main.js
  for (const l of lines) add(lessonSpoken(l), LESSON_RATE, false);
  return [...clips.values()].sort((a, b) => Number(b.hot) - Number(a.hot));
}

export function buildManifest(lessons, { voice = 'en-US-GuyNeural' } = {}) {
  return { version: 1, voice, clips: allSpeechClips(lessons) };
}
