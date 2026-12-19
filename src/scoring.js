// Score, combo, accuracy & calorie tracking. Pure JS.
import { TUNING } from './hitdetect.js';

export class Scorer {
  constructor(tuning = TUNING) {
    this.t = tuning;
    this.reset();
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.misses = 0;
    this.punches = 0;     // successful punches thrown
    this.perfects = 0;
    this.defenses = 0;    // successful blocks / ducks / leans
  }

  get multiplier() {
    if (this.combo >= 30) return 4;
    if (this.combo >= 20) return 3;
    if (this.combo >= 10) return 2;
    return 1;
  }

  get total() { return this.hits + this.misses; }
  get accuracy() { return this.total ? this.hits / this.total : 0; }

  /** @returns {{points:number, perfect:boolean, power:boolean}} */
  punchHit(speed, timingError) {
    const { minSpeed, maxBonusSpeed, powerSpeed, perfectWindow } = this.t;
    const f = Math.min(1, Math.max(0, (speed - minSpeed) / (maxBonusSpeed - minSpeed)));
    const perfect = Math.abs(timingError) <= perfectWindow;
    const power = speed >= powerSpeed;
    let base = 100 + Math.round(100 * f) + (perfect ? 50 : 0);
    if (power) this._bump(); // FitXR-style: only fast punches grow the streak
    const points = base * this.multiplier;
    this.score += points;
    this.hits++;
    this.punches++;
    if (perfect) this.perfects++;
    return { points, perfect, power };
  }

  defenseSuccess() {
    this._bump();
    const points = 100 * this.multiplier;
    this.score += points;
    this.hits++;
    this.defenses++;
    return { points };
  }

  miss() {
    this.misses++;
    this.combo = 0;
  }

  _bump() {
    this.combo++;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
  }
}

/**
 * Calorie estimate. Lab tests of VR boxing (FitXR) measured ~7.9 METs average;
 * we scale MET between 5 (light) and 9 (all-out) by how active the player was.
 * kcal/min = MET * 3.5 * kg / 200
 */
export function caloriesBurned(minutes, weightKg, activity /* 0..1 */) {
  const met = 5 + 4 * Math.min(1, Math.max(0, activity));
  return (met * 3.5 * weightKg / 200) * minutes;
}

/** Letter grade for the results screen. */
export function grade(accuracy) {
  if (accuracy >= 0.95) return 'S';
  if (accuracy >= 0.85) return 'A';
  if (accuracy >= 0.7) return 'B';
  if (accuracy >= 0.5) return 'C';
  return 'D';
}
