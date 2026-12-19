// IMU gesture recognition for Joy-Con play on PC. Pure JS (unit-testable in Node).
//
// The Joy-Con only measures acceleration/rotation, not position, so instead of colliding
// gloves with targets we detect *punch gestures* (with a type and a speed) and *body
// moves* (duck / slip) and judge them against the beat.
//
// The two Joy-Cons have mirrored IMU axes and players hold them differently, so we never
// assume an axis layout. A short calibration learns, per hand and in the controller's own
// frame: UP (gravity while in guard), FORWARD (direction of a jab) and RIGHT (direction of a
// body slip to the right). During play this basis is re-aligned to the current gravity
// direction so wrist tilt doesn't break classification.

export const GT = {
  gravityTau: 0.45,     // s – low-pass for the gravity estimate
  punchOnset: 1.3,      // g of linear accel that starts a punch (personalised by the sparring tune-up)
  punchEnd: 0.5,        // g – punch lobe ends below this
  maxPunchDur: 0.22,    // s
  punchRefractory: 0.12,// s – ignore the stopping jolt right after a punch
  minPunchSpeed: 0.7,   // m/s – weaker flicks are ignored (personalised)
  minDominance: 0.45,   // share of the impulse along the winning axis
  bodyTau: 0.05,        // s – smoothing for body-motion detection
  bodyThresh: 0.28,     // g – both hands must exceed this together
  bodyRefractory: 0.5,  // s
  stillThresh: 0.22,    // g – "holding guard" threshold
  guardAngleDeg: 45,
};

// ---------------------------------------------------------------- small vector helpers
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  /** remove the component of a along unit vector u */
  reject: (a, u) => { const d = a[0] * u[0] + a[1] * u[1] + a[2] * u[2]; return [a[0] - u[0] * d, a[1] - u[1] * d, a[2] - u[2] * d]; },
};

/** Rotate v by the minimal rotation taking unit vector `from` onto unit vector `to` (Rodrigues). */
export function rotateBetween(v, from, to) {
  const c = V.dot(from, to);
  if (c > 0.99999) return v.slice();
  let axis = V.cross(from, to);
  let s = V.len(axis);
  if (s < 1e-6) { // opposite vectors: rotate 180° about any perpendicular axis
    axis = V.norm(Math.abs(from[0]) < 0.9 ? V.cross(from, [1, 0, 0]) : V.cross(from, [0, 1, 0]));
    s = 0;
  } else axis = V.mul(axis, 1 / s);
  const ang = Math.atan2(s, c);
  const cos = Math.cos(ang), sin = Math.sin(ang);
  // v*cos + (k×v)*sin + k*(k·v)*(1-cos)
  return V.add(V.add(V.mul(v, cos), V.mul(V.cross(axis, v), sin)), V.mul(axis, V.dot(axis, v) * (1 - cos)));
}

/**
 * Per-hand calibration in the controller frame.
 * @typedef {{up:number[], fwd:number[], right:number[]}} HandCal
 */

/** Build an orthonormal-ish basis from raw calibration measurements. */
export function makeHandCal(upRaw, fwdRaw, rightRaw) {
  const up = V.norm(upRaw);
  const fwd = V.norm(V.reject(fwdRaw, up));
  let right = V.reject(V.reject(rightRaw, up), fwd);
  if (V.len(right) < 1e-3) right = V.cross(fwd, up); // fallback (assumes right-handed frame)
  return { up, fwd, right: V.norm(right) };
}

/** Classify a punch impulse vector (controller frame) with a calibration aligned to gravity `upNow`. */
export function classifyPunch(lobe, cal, upNow, hand, tuning = GT) {
  const n = V.len(lobe);
  if (!cal || n === 0) return { kind: null, f: 0, u: 0, r: 0 };
  const up = upNow ? V.norm(upNow) : cal.up;
  const fwd = rotateBetween(cal.fwd, cal.up, up);
  const right = rotateBetween(cal.right, cal.up, up);
  const f = V.dot(lobe, fwd) / n, u = V.dot(lobe, up) / n, r = V.dot(lobe, right) / n;
  const inward = hand === 'L' ? r : -r; // left hook travels right, right hook travels left
  const cand = [['jab', f], ['uppercut', u], ['hook', Math.abs(r)]];
  cand.sort((a, b) => b[1] - a[1]);
  const [kind, score] = cand[0];
  if (score < tuning.minDominance) return { kind: null, f, u, r, inward };
  return { kind, f, u, r, inward };
}

/**
 * Tracks one Joy-Con: gravity estimate, linear acceleration, punch detection.
 * feed() returns punch events: {type:'punch', hand, t, kind, speed, lobe}
 * (`kind` is null when uncalibrated – used by the calibrator).
 */
export class HandTracker {
  constructor(hand, tuning = GT) {
    this.hand = hand;
    this.T = tuning;
    this.cal = null;
    this.reset();
  }

  reset() {
    this.g = null;            // specific force at rest ≈ "up" * 1g, controller frame
    this.lin = [0, 0, 0];
    this.linSmooth = [0, 0, 0];
    this.lastT = null;
    this.active = false;
    this.onsetDir = null;
    this.lobe = [0, 0, 0];
    this.punchStart = 0;
    this.peak = 0;
    this.lastPunchEnd = -1e9;
    this.stillSince = null;
  }

  /** Current gravity-aligned basis components of a controller-frame vector. */
  project(v) {
    if (!this.cal || !this.g) return { f: 0, u: 0, r: 0 };
    const up = V.norm(this.g);
    const fwd = rotateBetween(this.cal.fwd, this.cal.up, up);
    const right = rotateBetween(this.cal.right, this.cal.up, up);
    return { f: V.dot(v, fwd), u: V.dot(v, up), r: V.dot(v, right) };
  }

  /** True if the hand is held still in (roughly) the calibrated guard orientation. */
  isStill() {
    if (!this.g) return false;
    if (V.len(this.linSmooth) > this.T.stillThresh) return false;
    if (!this.cal) return true;
    const cosA = V.dot(V.norm(this.g), this.cal.up);
    return cosA >= Math.cos(this.T.guardAngleDeg * Math.PI / 180);
  }

  feed(t, a) {
    const T = this.T;
    const events = [];
    if (this.g === null) { this.g = a.slice(); this.lastT = t; return events; }
    const dt = Math.min(0.05, Math.max(0, t - this.lastT));
    this.lastT = t;
    const lin = V.sub(a, this.g);
    const linMag = V.len(lin);
    // gravity tracking: only while not punching and either quiet or static at 1 g
    if (!this.active && (linMag < 0.45 || Math.abs(V.len(a) - 1) < 0.1)) {
      const k = Math.min(1, dt / T.gravityTau);
      this.g = V.add(this.g, V.mul(V.sub(a, this.g), k));
    }
    this.lin = lin;
    const ks = Math.min(1, dt / T.bodyTau);
    this.linSmooth = V.add(this.linSmooth, V.mul(V.sub(lin, this.linSmooth), ks));
    if (V.len(this.linSmooth) < T.stillThresh) { if (this.stillSince === null) this.stillSince = t; } else this.stillSince = null;

    if (!this.active) {
      if (linMag > T.punchOnset && t - this.lastPunchEnd > T.punchRefractory) {
        this.active = true;
        this.punchStart = t;
        this.onsetDir = V.mul(lin, 1 / linMag);
        this.lobe = V.mul(lin, dt);
        this.peak = linMag;
      }
    } else {
      const along = V.dot(lin, this.onsetDir);
      const ended = along <= 0 || linMag < T.punchEnd || t - this.punchStart > T.maxPunchDur;
      if (!ended) { this.lobe = V.add(this.lobe, V.mul(lin, dt)); this.peak = Math.max(this.peak, linMag); }
      if (ended) {
        this.active = false;
        this.lastPunchEnd = t;
        const speed = V.len(this.lobe) * 9.81;
        if (speed >= T.minPunchSpeed) {
          const c = classifyPunch(this.lobe, this.cal, this.g, this.hand, T);
          events.push({ type: 'punch', hand: this.hand, t, kind: c.kind, speed, peak: this.peak, lobe: this.lobe.slice() });
        }
      }
    }
    return events;
  }
}

/**
 * Detects whole-body moves from both hands moving together while in guard:
 * duck (both hands accelerate down) and slip/lean (both hands accelerate sideways).
 * Returns events {type:'duck'|'lean', dir?:'L'|'R', t}
 */
export class BodyDetector {
  constructor(tuning = GT) {
    this.T = tuning;
    this.last = -1e9;
  }

  update(t, left, right) {
    const T = this.T;
    if (!left.cal || !right.cal || left.active || right.active) return [];
    if (t - this.last < T.bodyRefractory) return [];
    const pl = left.project(left.linSmooth), pr = right.project(right.linSmooth);
    const th = T.bodyThresh;
    // a body move moves both hands the same way; punches move one hand much more
    if (V.len(left.lin) > T.punchOnset || V.len(right.lin) > T.punchOnset) return [];
    if (pl.u < -th && pr.u < -th) { this.last = t; return [{ type: 'duck', t }]; }
    if (pl.r > th && pr.r > th) { this.last = t; return [{ type: 'lean', dir: 'R', t }]; }
    if (pl.r < -th && pr.r < -th) { this.last = t; return [{ type: 'lean', dir: 'L', t }]; }
    return [];
  }
}

/**
 * Guided calibration. Steps: 'guard' → 'jab' → 'slip' → 'done'.
 * Feed every IMU sample via feed(hand, t, a); poll `step`, `progress`, `message`.
 */
export class Calibrator {
  constructor(tuning = GT) {
    this.T = tuning;
    // permissive punch detection so softer punchers can calibrate too
    const soft = { ...tuning, punchOnset: 0.8, punchEnd: 0.3, minPunchSpeed: 0.3 };
    this.trackers = { L: new HandTracker('L', soft), R: new HandTracker('R', soft) };
    this.slipPeak = 0;
    this.step = 'guard';
    this.upSum = { L: [0, 0, 0], R: [0, 0, 0] };
    this.upN = 0;
    this.stillStart = null;
    this.jabs = { L: [], R: [] };
    this.slips = [];
    this.slipQuietSince = null;
    this.pendingSlip = null;
    this.result = null;
    this.error = '';
  }

  static JABS_PER_HAND = 3;
  static SLIPS = 2;

  get progress() {
    if (this.step === 'guard') return Math.min(1, this.upN / 120);
    if (this.step === 'jab') return (Math.min(3, this.jabs.L.length) + Math.min(3, this.jabs.R.length)) / 6;
    if (this.step === 'slip') return this.slips.length / Calibrator.SLIPS;
    return 1;
  }

  get message() {
    return {
      guard: 'Stand in your boxing guard and hold both Joy-Cons still…',
      jab: `Throw straight jabs: ${Math.min(3, this.jabs.L.length)}/3 left, ${Math.min(3, this.jabs.R.length)}/3 right`,
      slip: `Keep your guard up and shift your whole body to the RIGHT, then back (${this.slips.length}/${Calibrator.SLIPS})`,
      done: 'Calibration complete!',
    }[this.step] + (this.error ? ` – ${this.error}` : '');
  }

  feed(hand, t, a) {
    const tr = this.trackers[hand];
    const ev = tr.feed(t, a);
    if (this.step === 'guard') {
      const both = this.trackers.L.g && this.trackers.R.g;
      const still = (h) => Math.abs(V.len(this.trackers[h].lin)) < 0.08 && Math.abs(V.len(a) - 1) < 0.15;
      if (hand === 'R' && both) {
        if (still('L') && still('R')) {
          this.upSum.L = V.add(this.upSum.L, this.trackers.L.g);
          this.upSum.R = V.add(this.upSum.R, this.trackers.R.g);
          this.upN++;
          if (this.upN >= 120) { this.step = 'jab'; this.error = ''; }
        } else if (this.upN > 0 && V.len(this.trackers.L.lin) > 0.3) {
          this.upSum = { L: [0, 0, 0], R: [0, 0, 0] }; this.upN = 0; this.error = 'keep still';
        }
      }
    } else if (this.step === 'jab') {
      this._lastJab = this._lastJab || { L: -1e9, R: -1e9 };
      for (const e of ev) {
        const list = this.jabs[hand];
        // the softer calibration thresholds also see the arm's pull-back right after the jab – skip it
        if (e.t - this._lastJab[hand] < 0.35) continue;
        this._lastJab[hand] = e.t;
        if (list.length < Calibrator.JABS_PER_HAND) list.push(V.norm(e.lobe));
      }
      if (this.jabs.L.length >= 3 && this.jabs.R.length >= 3) {
        // consistency check: every jab within ~60° of the mean
        for (const h of ['L', 'R']) {
          const mean = V.norm(this.jabs[h].reduce((s, v) => V.add(s, v), [0, 0, 0]));
          if (this.jabs[h].some((v) => V.dot(v, mean) < 0.5)) {
            this.jabs = { L: [], R: [] };
            this.error = 'jabs were inconsistent, try again with straight punches';
            return;
          }
        }
        this.error = '';
        this.step = 'slip';
      }
    } else if (this.step === 'slip') {
      this._slip(t);
    }
  }

  _upFwd(h) {
    const up = V.norm(this.upSum[h]);
    const fwd = V.norm(V.reject(this.jabs[h].reduce((s, v) => V.add(s, v), [0, 0, 0]), up));
    return { up, fwd };
  }

  _slip(t) {
    const L = this.trackers.L, R = this.trackers.R;
    const quiet = V.len(L.linSmooth) < 0.12 && V.len(R.linSmooth) < 0.12;
    if (quiet) { if (this.slipQuietSince === null) this.slipQuietSince = t; } else this.slipQuietSince = null;
    const lat = (h) => {
      const { up, fwd } = this._upFwd(h);
      return V.reject(V.reject(this.trackers[h].linSmooth, up), fwd);
    };
    const l = lat('L'), r = lat('R');
    if (this.pendingSlip) {
      // integrate the first lobe (the push to the right) until it fades
      if (V.len(l) > 0.1 && V.len(r) > 0.1) {
        this.pendingSlip.L = V.add(this.pendingSlip.L, l);
        this.pendingSlip.R = V.add(this.pendingSlip.R, r);
        this.slipPeak = Math.max(this.slipPeak, Math.min(V.len(l), V.len(r)));
      } else {
        this.slips.push(this.pendingSlip);
        this.pendingSlip = null;
        if (this.slips.length >= Calibrator.SLIPS) this._finish();
      }
    } else if (this._armed && V.len(l) > 0.2 && V.len(r) > 0.2) {
      this.pendingSlip = { L: l, R: r };
      this._armed = false;
    } else if (this.slipQuietSince !== null && t - this.slipQuietSince >= 0.35) {
      // need a quiet moment before each slip so we capture the push, not the return
      this._armed = true;
    }
  }

  _finish() {
    const cal = {};
    for (const h of ['L', 'R']) {
      const { up, fwd } = this._upFwd(h);
      const dirs = this.slips.map((s) => V.norm(s[h]));
      const mean = dirs.reduce((s, v) => V.add(s, v), [0, 0, 0]);
      if (dirs.some((d) => V.dot(d, V.norm(mean)) < 0.3)) {
        this.slips = [];
        this.error = 'slips were inconsistent – shift to the RIGHT each time';
        return;
      }
      cal[h] = makeHandCal(up, fwd, mean);
    }
    cal.bodyPeak = this.slipPeak; // typical whole-body move strength (g), used by the tune-up
    this.result = cal;
    this.error = '';
    this.step = 'done';
  }
}

// ---------------------------------------------------------------- sparring tune-up
// A ~25 s guided round that measures how hard this player actually punches and derives
// personal detection thresholds (lower for soft punchers, capped for hard hitters).

export const SPAR_PROMPTS = [
  ['L', 'jab'], ['R', 'jab'], ['L', 'jab'], ['R', 'jab'], ['L', 'hook'], ['R', 'hook'],
  ['L', 'uppercut'], ['R', 'uppercut'], ['L', 'jab'], ['R', 'jab'], ['L', 'hook'], ['R', 'hook'],
];
export const SPAR = {
  guardTime: 1.5,      // s holding guard to measure sensor noise
  lead: 0.5,           // s before the first prompt
  interval: 1.4,       // s between prompts
  window: [0.08, 1.1], // reaction window after a prompt
  tail: 1.2,           // s after the last prompt
};

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Personal thresholds from sparring measurements.
 * @param m {peaks:number[] (g), speeds:number[] (m/s), noise:number (g), bodyPeak:number (g)}
 * @returns {null | {punchOnset, punchEnd, minPunchSpeed, bodyThresh}}
 */
export function computeTuning(m, base = GT) {
  if (!m || m.peaks.length < 4) return null;
  // never so low that guard jitter or a body move (duck/slip) looks like a punch
  const floor = Math.max(0.8, 3 * (m.noise || 0), 1.4 * (m.bodyPeak || 0));
  const punchOnset = clamp(0.55 * median(m.peaks), floor, Math.max(floor, 1.6));
  const minPunchSpeed = clamp(0.45 * median(m.speeds), 0.3, 0.9);
  const punchEnd = Math.min(base.punchEnd, 0.4 * punchOnset);
  const bodyThresh = m.bodyPeak ? clamp(0.5 * m.bodyPeak, 0.15, base.bodyThresh) : base.bodyThresh;
  return { punchOnset, punchEnd, minPunchSpeed, bodyThresh };
}

/**
 * Feed IMU samples with feed(hand, t, a). Returns {prompts, hits}: new prompts to show and
 * punches matched to open prompts. When `done`, read `report`.
 */
export class SparringSession {
  constructor(cal, opts = {}) {
    this.S = { ...SPAR, ...opts };
    this.prompts = (opts.prompts || SPAR_PROMPTS).map(([hand, kind]) => ({ hand, kind, t: null, hit: null }));
    const soft = { ...GT, punchOnset: 0.6, punchEnd: 0.3, minPunchSpeed: 0.25 };
    this.trackers = { L: new HandTracker('L', soft), R: new HandTracker('R', soft) };
    this.trackers.L.cal = cal.L; this.trackers.R.cal = cal.R;
    this.bodyPeak = cal.bodyPeak || 0;
    this.start = null;
    this.next = 0;
    this.noise = 0;
    this.done = false;
    this.report = null;
  }

  get duration() { return this.S.guardTime + this.S.lead + (this.prompts.length - 1) * this.S.interval + this.S.tail; }
  progress(t) { return this.start === null ? 0 : Math.min(1, (t - this.start) / this.duration); }
  get phase() { return this.next === 0 ? 'guard' : 'punch'; }

  feed(hand, t, a) {
    const out = { prompts: [], hits: [] };
    if (this.done) return out;
    if (this.start === null) this.start = t;
    const el = t - this.start;
    const tr = this.trackers[hand];
    const events = tr.feed(t, a);
    if (el < this.S.guardTime) {
      if (el > 0.4) this.noise = Math.max(this.noise, V.len(tr.lin));
      return out;
    }
    while (this.next < this.prompts.length && el >= this.S.guardTime + this.S.lead + this.next * this.S.interval) {
      const p = this.prompts[this.next++];
      p.t = t;
      out.prompts.push(p);
    }
    for (const e of events) {
      // match to the oldest open prompt for this hand whose reaction window contains the punch
      const p = this.prompts.find((q) => q.t !== null && !q.hit && q.hand === e.hand
        && e.t - q.t >= this.S.window[0] && e.t - q.t <= this.S.window[1]);
      if (p) { p.hit = e; out.hits.push({ prompt: p, punch: e, kindOk: e.kind === p.kind }); }
    }
    if (this.next >= this.prompts.length && el >= this.duration) this._finish();
    return out;
  }

  _finish() {
    this.done = true;
    const hits = this.prompts.filter((p) => p.hit);
    const measured = { peaks: hits.map((p) => p.hit.peak), speeds: hits.map((p) => p.hit.speed), noise: this.noise, bodyPeak: this.bodyPeak };
    this.report = {
      total: this.prompts.length,
      detected: hits.length,
      kindCorrect: hits.filter((p) => p.hit.kind === p.kind).length,
      medianPeak: median(measured.peaks),
      medianSpeed: median(measured.speeds),
      noise: this.noise,
      tuning: computeTuning(measured),
    };
  }
}
