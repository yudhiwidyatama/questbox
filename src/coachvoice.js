// Spoken coach: what to say and when. Pure JS (no DOM / Web Audio) so it is unit-testable.
//
// VoiceCoach decides whether a line is spoken right now:
//   * verbosity level: 'off' (captions only, at Essential level) | 'essential' (rounds, countdowns, mistakes)
//     | 'full' (+ combo call-outs, streaks, tips)
//   * priority: 3 critical (rounds, sparring prompts) interrupts anything; 2 combo call-outs; 1 feedback/encouragement
//   * per-key cooldowns so the same correction is not nagged
//   * a line that cannot be spoken immediately waits in a single pending slot until it expires,
//     so call-outs are never late (a late "hook!" is worse than none)
// WorkoutCaller walks a workout plan and calls the upcoming combo, round changes and rest tips.

export const PRIO = { feedback: 1, combo: 2, critical: 3 };
const LEVELS = { off: 0, essential: 1, full: 2 };

/** Spoken name of one move, as a trainer would call it (orthodox stance). */
export function moveWord(ev) {
  if (ev.type === 'punch') {
    if (ev.kind === 'jab') return ev.hand === 'L' ? 'jab' : 'cross';
    return `${ev.hand === 'L' ? 'left' : 'right'} ${ev.kind}`;
  }
  if (ev.type === 'block') return 'block';
  if (ev.type === 'duck') return 'duck';
  if (ev.type === 'lean') return ev.side === 'L' ? 'slip right' : 'slip left'; // move away from the wall
  return '';
}

/** "Jab, cross, left hook" – long combos use boxing numbers so the call fits before the first beat. */
export function comboText(events) {
  if (events.length > 4 && events.every((e) => e.type === 'punch' && e.token)) {
    return events.map((e) => ({ 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six' }[e.token])).join(', ');
  }
  // long mixed combos: call the opening moves only – the shadow-boxing coach shows the rest
  const words = events.slice(0, 4).map(moveWord);
  const s = words.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Rough speaking time (s) of a line for a speech rate (1 = normal). */
export function estimateDuration(text, rate = 1) {
  const words = text.split(/[\s,]+/).filter(Boolean).length;
  return (0.25 + words * 0.3) / rate;
}

/** Short corrections, keyed by mistake. Kept to a few words so they finish quickly. */
export const FEEDBACK = {
  'hand-L': 'Left hand!',
  'hand-R': 'Right hand!',
  slow: 'Faster! Snap it out and back.',
  'kind-jab': 'That one is a straight punch!',
  'kind-hook': "That's a hook! Swing across.",
  'kind-uppercut': "That's an uppercut! Punch up.",
  block: 'Guard up! Gloves to your face.',
  duck: 'Duck! Bend your knees.',
  lean: 'Slip away from the wall!',
  misses: 'Stay with me. Find the beat.',
};

export const STREAKS = { 10: 'Ten in a row! Keep it going!', 20: 'Twenty! Multiplier up!', 30: 'Thirty! Maximum power!', 50: 'Fifty! Unstoppable!' };

/** Form reminders read out during rest rounds (see Learn the moves for the sources). */
export const REST_TIPS = [
  'Tip: on the jab, snap the fist straight out from your chin, and straight back.',
  'Tip: keep your rear hand glued to your face while the other hand punches.',
  'Tip: on the hook, bend your elbow to ninety degrees and turn your hips.',
  'Tip: for the cross, pivot your back foot and rotate your shoulders.',
  'Tip: uppercuts come from your legs. Dip a little, then drive up.',
  'Tip: keep your hands up and bring them back fast after every punch.',
  'Tip: breathe out sharply with every punch.',
];

export class VoiceCoach {
  /**
   * @param speak (text, {interrupt, rate}) => void   backend (speech synthesis)
   * @param clock () => seconds   monotonic clock (real time)
   */
  constructor({ speak = () => {}, clock = () => Date.now() / 1000, level = 'full', rate = 1.1, onLine = () => {} } = {}) {
    this.speak = speak;
    this.clock = clock;
    this.level = level;
    this.rate = rate;
    this.onLine = onLine;
    this.busyUntil = 0;
    this.busyPrio = 0;
    this.pending = null;
    this.lastByKey = new Map();
    this.history = [];      // [{t, text, prio}] – for captions / tests
    this._seq = 0;
  }

  setLevel(level) { this.level = LEVELS[level] === undefined ? 'full' : level; }
  /** false = 'off': lines are still decided (at Essential level) and captioned, but not spoken. */
  get enabled() { return LEVELS[this.level] > 0; }

  /** The backend reports the real end of an utterance (more precise than the estimate). */
  ended() { this.busyUntil = 0; this.busyPrio = 0; this.tick(); }

  /**
   * Say `text` now if appropriate. Options:
   *   prio (1..3), min ('essential'|'full'), key + cooldown (s),
   *   expiresIn (s; a waiting line is dropped if it cannot START by then),
   *   finishWithin (s; a waiting line is dropped if it cannot FINISH by then – used for call-outs),
   *   meta (stored in history)
   * @returns true if spoken now
   */
  say(text, { prio = PRIO.feedback, min = 'essential', key = null, cooldown = 0, expiresIn = 1.5, finishWithin = Infinity, meta = null } = {}) {
    if (!text || Math.max(1, LEVELS[this.level]) < LEVELS[min]) return false;
    const now = this.clock();
    if (key && cooldown && now - (this.lastByKey.get(key) ?? -1e9) < cooldown) return false;
    const until = Math.min(now + expiresIn, now + finishWithin - estimateDuration(text, this.rate));
    if (until < now) return false;
    const busy = now < this.busyUntil;
    if (!busy || prio >= PRIO.critical || prio > this.busyPrio) {
      this._speakNow(text, prio, key, now, busy, meta);
      return true;
    }
    // wait for the current line to end, unless something more important is already waiting
    if (!this.pending || prio >= this.pending.prio) this.pending = { text, prio, key, until, meta };
    return false;
  }

  /** Call every frame: plays the pending line once the coach is free. */
  tick() {
    const now = this.clock();
    if (!this.pending) return;
    if (now > this.pending.until) { this.pending = null; return; }
    if (now < this.busyUntil) return;
    const p = this.pending;
    this.pending = null;
    this._speakNow(p.text, p.prio, p.key, now, false, p.meta);
  }

  _speakNow(text, prio, key, now, interrupt, meta = null) {
    const seq = ++this._seq;
    let sync = true; // no speech available → backend ends synchronously; keep estimate-based pacing for captions
    // the backend reports the real end; until then assume the estimate (+ slack for slow voices)
    if (this.enabled) this.speak(text, { interrupt, rate: this.rate, onEnd: () => { if (!sync && seq === this._seq) this.ended(); } });
    sync = false;
    this.busyUntil = now + estimateDuration(text, this.rate) * 1.25;
    this.busyPrio = prio;
    if (key) this.lastByKey.set(key, now);
    this.history.push({ t: now, text, prio, meta });
    if (this.history.length > 1000) this.history.shift();
    this.onLine(text, prio);
  }
}

/**
 * Walks a workout plan (song time) and speaks: the upcoming combo before it arrives, round
 * starts / last 10 seconds / rest with a technique tip / get-ready. Call update(songTime) each frame.
 */
export class WorkoutCaller {
  constructor(plan, voice, { tips = REST_TIPS } = {}) {
    this.plan = plan;
    this.voice = voice;
    this.tips = tips;
    this.combos = [];
    const byId = new Map();
    for (const e of plan.events) {
      const id = e.combo ?? e.id;
      if (!byId.has(id)) { byId.set(id, []); this.combos.push(byId.get(id)); }
      byId.get(id).push(e);
    }
    this.next = 0;
    this.lastText = '';
    this.lastStart = -1e9;
    this.workRounds = plan.rounds.filter((r) => r.type === 'work');
    this.done = new Set();   // round cue keys already spoken
    this.tipIndex = 0;
  }

  /** Seconds before the first move at which a combo is called. */
  lead(text) { return Math.max(1.0, estimateDuration(text, this.voice.rate) + 0.35); }

  update(t) {
    const v = this.voice;
    // ---- rounds
    for (const [i, r] of this.plan.rounds.entries()) {
      const wi = this.workRounds.indexOf(r);
      const last = wi === this.workRounds.length - 1;
      if (r.type === 'work') {
        // announced ~3 s early so it is finished before the first combo call of the round
        this._cue(`start${i}`, t >= r.start - 3 && t < r.start + 1,
          last && wi > 0 ? 'Final round. Give it everything!'
            : wi === 0 ? `${this.plan.workout?.name || "Let's go"}. Round 1. Guard up!` : `Round ${wi + 1}. Guard up!`);
        if (r.end - r.start >= 30) this._cue(`ten${i}`, t >= r.end - 10 && t < r.end - 7, 'Ten seconds! Push!', 'essential', PRIO.combo);
      } else {
        this._cue(`rest${i}`, t >= r.start && t < r.start + 2, r.end >= this.plan.duration - 0.5 ? 'Cool down. Great work.' : 'Rest. Breathe.');
        if (r.end - r.start >= 10 && r.end < this.plan.duration - 0.5) {
          if (this._cue(`tip${i}`, t >= r.start + 2.5 && t < r.start + 5, this.tips[this.tipIndex % this.tips.length], 'full')) this.tipIndex++;
        }
      }
    }
    // ---- upcoming combo
    while (this.next < this.combos.length) {
      const c = this.combos[this.next];
      const start = c[0].time;
      if (start < t + 0.2) { this.next++; continue; }   // too late to call this one
      let text = comboText(c);
      const repeat = text === this.lastText && start - this.lastStart < 12;
      if (repeat) text = 'Again!';
      if (t < start - this.lead(text)) break;
      this.next++;
      this.lastText = repeat ? this.lastText : comboText(c);
      this.lastStart = start;
      // must be finished (with a little margin) before the first move
      v.say(text, { prio: PRIO.combo, min: 'full', expiresIn: 10, finishWithin: start - t - 0.1, meta: { comboStart: start } });
    }
    v.tick();
  }

  _cue(key, when, text, min = 'essential', prio = PRIO.critical) {
    if (!when || this.done.has(key)) return false;
    this.done.add(key);
    return this.voice.say(text, { prio, min, expiresIn: 1.5 });
  }
}
