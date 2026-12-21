// Workout definitions and choreography generator.
// Pure JS (no Three.js) so it can be unit-tested with Node.

/**
 * Boxing number system used by trainers (orthodox stance):
 *   1 = left jab, 2 = right cross, 3 = left hook, 4 = right hook,
 *   5 = left uppercut, 6 = right uppercut
 * Defensive tokens:
 *   B = block (both gloves up), D = duck under bar,
 *   SL = slip/lean left (wall on the right), SR = slip/lean right (wall on the left)
 */
export const PUNCHES = {
  '1': { kind: 'jab', hand: 'L' },
  '2': { kind: 'jab', hand: 'R' },
  '3': { kind: 'hook', hand: 'L' },
  '4': { kind: 'hook', hand: 'R' },
  '5': { kind: 'uppercut', hand: 'L' },
  '6': { kind: 'uppercut', hand: 'R' },
};

// Combo = list of [token, beatOffset]. `len` = beats the combo occupies incl. recovery.
const C = (str, len) => {
  // "1 2 . 3" -> tokens per half-beat? We use explicit beat offsets: tokens separated by
  // spaces are one beat apart, tokens joined with '+' are half a beat apart.
  const steps = [];
  let beat = 0;
  for (const group of str.trim().split(/\s+/)) {
    const parts = group.split('+');
    parts.forEach((tok, i) => {
      if (tok !== '.') steps.push([tok, beat + i * 0.5]);
    });
    beat += 1;
  }
  return { steps, len: len ?? beat + 1 };
};

export const COMBOS = {
  easy: [
    C('1 2'), C('1 1 2'), C('2 1'), C('1 2 1 2'), C('D'), C('1 . 2'), C('3 4'),
  ],
  medium: [
    C('1 2 3'), C('1 2 3 2'), C('3 4'), C('5 6'), C('1 2 5 6'), C('D 1 2'),
    C('SL 2'), C('SR 1'), C('B 2 3'), C('1+1 2'), C('2 3 2'), C('6 3 2'),
  ],
  hard: [
    C('1+2 3+2'), C('1 2 3 4 5 6'), C('1+1 2 3+2'), C('5+6 3+4'), C('D 3 4'),
    C('SL SR 1+2'), C('B 5+6'), C('1+2 D 2+3'), C('3+4 3+4'), C('2 3 6 3'),
    C('SR 1 SL 2 1+2'), C('1+2 1+2 3 4'),
  ],
};

// A mitt holder repeats a combination so the player can correct the next rep.
const MITT_SETS = [C('1 2'), C('1 2 3'), C('5 6 3 2')];
export const WORKOUTS = {

  warmup: {
    id: 'warmup', name: 'Warm-up', minutes: 3, bpm: 100,
    work: 40, rest: 15, pools: { easy: 1 }, density: 0.55, intensity: 0.5,
  },
  cardio: {
    id: 'cardio', name: 'Cardio Boxing', minutes: 8, bpm: 120,
    work: 50, rest: 15, pools: { easy: 0.35, medium: 0.65 }, density: 0.7, intensity: 0.75,
  },
  hiit: {
    id: 'hiit', name: 'Knockout HIIT', minutes: 12, bpm: 140,
    work: 60, rest: 15, pools: { medium: 0.5, hard: 0.5 }, density: 0.85, intensity: 1.0,
  },
  mitts: {
    id: 'mitts', name: 'Mitt Drills', minutes: 3, bpm: 96,
    work: 45, rest: 20, intensity: 0.6, density: 1,
  },
};

export const LEAD_IN_BEATS = 8; // count-in before the first target

/** Small deterministic PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickPool(pools, r) {
  const x = r();
  let acc = 0;
  for (const [name, w] of Object.entries(pools)) {
    acc += w;
    if (x <= acc) return name;
  }
  return Object.keys(pools)[0];
}

/** Convert a combo token into a game event. */
export function tokenToEvent(tok, time) {
  if (PUNCHES[tok]) return { time, type: 'punch', ...PUNCHES[tok], token: tok };
  if (tok === 'B') return { time, type: 'block', token: tok };
  if (tok === 'D') return { time, type: 'duck', token: tok };
  if (tok === 'SL') return { time, type: 'lean', side: 'R', token: tok }; // wall on right -> lean left
  if (tok === 'SR') return { time, type: 'lean', side: 'L', token: tok }; // wall on left -> lean right
  throw new Error(`Unknown token ${tok}`);
}

/**
 * Generate a full workout.
 * @returns {{workout, bpm, beat, duration, rounds: {type,start,end}[], events: object[]}}
 */
export function generateWorkout(workoutId, seed = 1) {
  const w = WORKOUTS[workoutId];
  if (!w) throw new Error(`Unknown workout ${workoutId}`);
  const r = rng(seed);
  const beat = 60 / w.bpm;
  const leadIn = LEAD_IN_BEATS * beat;
  const total = w.minutes * 60;
  const rounds = [];
  let t = leadIn;
  while (t < total) {
    const workEnd = Math.min(t + w.work, total);
    rounds.push({ type: 'work', start: t, end: workEnd });
    t = workEnd;
    if (t >= total) break;
    const restEnd = Math.min(t + w.rest, total);
    if (total - restEnd < 10) { // not worth another round – finish with cooldown rest
      rounds.push({ type: 'rest', start: t, end: total });
      t = total;
      break;
    }
    rounds.push({ type: 'rest', start: t, end: restEnd });
    t = restEnd;
  }

  const events = [];
  let comboIdx = 0, workIndex = -1;
  for (const round of rounds) {
    if (round.type !== 'work') continue;
    workIndex++;
    // first full beat strictly inside the round (avoids float edge cases at the boundary)
    let b = Math.floor(round.start / beat + 1e-6) + 1;
    const lastBeat = Math.floor((round.end - 1) / beat);
    while (b < lastBeat) {
      let combo;
      if (w.id === 'mitts') combo = MITT_SETS[workIndex % MITT_SETS.length];
      else {
        const pool = COMBOS[pickPool(w.pools, r)];
        combo = pool[Math.floor(r() * pool.length)];
      }
      const comboEnd = b + combo.len;
      if (comboEnd > lastBeat) break;
      for (const [tok, off] of combo.steps) {
        events.push({ ...tokenToEvent(tok, (b + off) * beat), combo: comboIdx });
      }
      comboIdx++;
      // gap between combos shrinks with density
      const gap = r() < w.density ? 0 : 1 + Math.floor(r() * 2);
      b = comboEnd + gap;
    }
  }
  events.sort((a, b2) => a.time - b2.time);
  events.forEach((e, i) => { e.id = i; });
  return { workout: w, bpm: w.bpm, beat, duration: total, rounds, events };
}

/** Which round is active at song time t? */
export function roundAt(rounds, t) {
  for (const r of rounds) if (t >= r.start && t < r.end) return r;
  return null;
}
