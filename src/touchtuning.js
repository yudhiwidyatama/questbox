import { TUNING } from './hitdetect.js';

// Deliberately separate from Joy-Con accelerometer tuning: XR speeds are in m/s.
export const KEY = 'questbox.touch.minSpeed.v1';
export const isController = s => !!s?.gamepad && !s.hand && s.targetRayMode === 'tracked-pointer';
export function profile(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0.45 && n <= TUNING.minSpeed ? { ...TUNING, minSpeed: n } : TUNING;
}

// Alternate hands. Arm after a quiet guard, then measure one forward stroke,
// never its return. Use the middle sample for each hand to reject outliers.
export class TouchDrill {
  peaks = []; quiet = 0; peak = 0;
  get hand() { return this.peaks.length % 2 ? 'R' : 'L'; }
  sample(dt, forward, speed) {
    if (this.peaks.length === 6) return;
    if (!(dt > 0 && dt < 0.1 && Number.isFinite(forward) && Number.isFinite(speed) && speed < 10)) {
      this.quiet = this.peak = 0; return;
    }
    if (this.quiet < 0.25) { this.quiet = speed < 0.25 ? this.quiet + dt : 0; return; }
    if (forward > 0.35 && forward >= speed * 0.6) { this.peak = Math.max(this.peak, speed); return; }
    if (this.peak && forward < 0.2) {
      this.peaks.push(this.peak); this.quiet = this.peak = 0;
      if (this.peaks.length === 6) {
        const median = parity => this.peaks.filter((_, i) => i % 2 === parity).sort((a,b) => a-b)[1];
        return profile(Math.max(0.45, Math.min(TUNING.minSpeed, 0.65 * Math.min(median(0), median(1)))));
      }
    }
  }
}
