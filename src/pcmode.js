// PC browser input: Nintendo Joy-Cons over WebHID (motion gestures) or keyboard.
// Emits 'action' events consumed by main.js:
//   {type:'punch', hand:'L'|'R', kind, speed, perf}   perf = performance.now() ms of the action
//   {type:'duck', perf} | {type:'lean', dir:'L'|'R', perf}
// and 'pause', 'status' events.
import { JoyConDevice, requestJoyCon, grantedJoyCons, hidSupported } from './joycon.js';
import { HandTracker, BodyDetector, Calibrator, V } from './gestures.js';

export const KEYMAP = {
  KeyF: ['L', 'jab'], KeyD: ['L', 'hook'], KeyS: ['L', 'uppercut'],
  KeyJ: ['R', 'jab'], KeyK: ['R', 'hook'], KeyL: ['R', 'uppercut'],
};
const CAL_KEY = 'questbox.joyconCalibration';

export class PCInput extends EventTarget {
  constructor() {
    super();
    this.mode = null;            // 'joycon' | 'keyboard'
    this.devices = { L: null, R: null };
    this.trackers = { L: new HandTracker('L'), R: new HandTracker('R') };
    this.body = new BodyDetector();
    this.calibrator = null;
    this.cal = null;
    this.guardSince = null;      // keyboard guard (Space)
    this.active = false;         // true while a workout is running (keyboard capture)
    this.strictKind = localStorage.getItem('questbox.strictKind') === '1';
    try { this.setCalibration(JSON.parse(localStorage.getItem(CAL_KEY) || 'null')); } catch { /* ignore */ }
    this._onKeyDown = (e) => this._key(e, true);
    this._onKeyUp = (e) => this._key(e, false);
    if (hidSupported()) {
      navigator.hid.addEventListener('disconnect', (e) => {
        for (const s of ['L', 'R']) if (this.devices[s]?.device === e.device) this.devices[s] = null;
        this._status();
      });
      navigator.hid.addEventListener('connect', (e) => { this._attach(e.device).catch(() => {}); });
    }
  }

  get hidSupported() { return hidSupported(); }
  get bothConnected() { return !!(this.devices.L && this.devices.R); }
  get calibrated() { return !!this.cal; }
  get ready() { return this.mode === 'keyboard' || (this.bothConnected && this.calibrated); }

  setMode(mode) {
    this.mode = mode;
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    this._status();
  }

  setCalibration(cal) {
    if (!cal || !cal.L || !cal.R) return;
    this.cal = cal;
    this.trackers.L.cal = cal.L;
    this.trackers.R.cal = cal.R;
  }

  /** Must be called from a click handler (browser HID chooser). */
  async connect() {
    const list = await requestJoyCon();
    for (const d of list) await this._attach(d);
  }

  async reconnectGranted() {
    for (const d of await grantedJoyCons()) await this._attach(d).catch(() => {});
  }

  async _attach(device) {
    const jc = new JoyConDevice(device);
    if (this.devices[jc.side]?.device === device) return;
    await jc.open();
    jc.addEventListener('imu', (e) => this._imu(e.detail));
    jc.addEventListener('button', (e) => {
      const b = e.detail.button;
      if (b === 'plus' || b === 'minus' || b === 'home') this.dispatchEvent(new Event('pause'));
    });
    this.devices[jc.side] = jc;
    this.trackers[jc.side].reset();
    jc.rumble(0.5, 120);
    this._status();
  }

  _status() { this.dispatchEvent(new Event('status')); }

  _emit(detail) {
    this.dispatchEvent(new CustomEvent('action', { detail }));
  }

  _imu({ side, t, a }) {
    if (this.mode !== 'joycon') return;
    const ts = t / 1000;
    if (this.calibrator) {
      this.calibrator.feed(side, ts, a);
      if (this.calibrator.step === 'done') {
        this.setCalibration(this.calibrator.result);
        localStorage.setItem(CAL_KEY, JSON.stringify(this.cal));
        this.calibrator = null;
        this.devices.L?.rumble(0.7, 150); this.devices.R?.rumble(0.7, 150);
        this.dispatchEvent(new Event('calibrated'));
      }
      return;
    }
    for (const ev of this.trackers[side].feed(ts, a)) {
      if (ev.kind) this._emit({ type: 'punch', hand: ev.hand, kind: ev.kind, speed: ev.speed, perf: ev.t * 1000, source: 'joycon' });
    }
    if (side === 'R') {
      for (const ev of this.body.update(ts, this.trackers.L, this.trackers.R)) {
        this._emit({ ...ev, perf: ev.t * 1000, source: 'joycon' });
      }
    }
  }

  startCalibration() {
    this.calibrator = new Calibrator();
    this.trackers.L.reset(); this.trackers.R.reset();
  }

  cancelCalibration() { this.calibrator = null; }

  /** Seconds the guard has been held (still, both hands) at time `perfMs`. */
  guardHeldFor(perfMs) {
    if (this.mode === 'keyboard') return this.guardSince === null ? 0 : (perfMs - this.guardSince) / 1000;
    const L = this.trackers.L, R = this.trackers.R;
    if (!L.isStill() || !R.isStill() || L.stillSince === null || R.stillSince === null) return 0;
    return perfMs / 1000 - Math.max(L.stillSince, R.stillSince);
  }

  /** Live motion level (g) for the setup meters. */
  level(hand) {
    const tr = this.calibrator ? this.calibrator.trackers : this.trackers;
    return V.len(tr[hand].lin);
  }

  rumble(hand, amp, ms) { this.devices[hand]?.rumble(amp, ms); }

  _key(e, down) {
    if (this.mode !== 'keyboard' && !['Escape', 'KeyP'].includes(e.code)) return;
    if (!this.active) return;
    const handled = ['Space', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape', 'KeyP', ...Object.keys(KEYMAP)];
    if (!handled.includes(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    const perf = performance.now();
    if (e.code === 'Space') { this.guardSince = down ? perf : null; return; }
    if (!down) return;
    if (e.code === 'Escape' || e.code === 'KeyP') { this.dispatchEvent(new Event('pause')); return; }
    if (KEYMAP[e.code]) {
      const [hand, kind] = KEYMAP[e.code];
      this._emit({ type: 'punch', hand, kind, speed: 3.0, perf, source: 'keyboard' });
    } else if (e.code === 'ArrowDown') this._emit({ type: 'duck', perf, source: 'keyboard' });
    else if (e.code === 'ArrowLeft') this._emit({ type: 'lean', dir: 'L', perf, source: 'keyboard' });
    else if (e.code === 'ArrowRight') this._emit({ type: 'lean', dir: 'R', perf, source: 'keyboard' });
  }
}
