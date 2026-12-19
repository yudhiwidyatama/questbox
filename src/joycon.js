// Minimal Nintendo Joy-Con driver over WebHID (desktop Chrome / Edge / Opera).
// Protocol reference: dekuNukem/Nintendo_Switch_Reverse_Engineering
//   - bluetooth_hid_notes.md (output 0x01 subcommands, output 0x10 rumble, input 0x30)
//   - imu_sensor_notes.md (IMU bytes 13-48, 3 samples 5 ms apart, 0.000244 G/LSB)
// Note: WebHID strips the report-ID byte, so offsets here are "doc offset - 1".

export const NINTENDO_VID = 0x057e;
export const PRODUCT = { L: 0x2006, R: 0x2007 };
export const ACC_G_PER_LSB = 0.000244;
export const GYRO_DPS_PER_LSB = 0.06103;
export const IMU_SAMPLE_DT = 0.005; // s between the 3 samples in one report
const NEUTRAL_RUMBLE = [0x00, 0x01, 0x40, 0x40];

export const hidSupported = () => typeof navigator !== 'undefined' && !!navigator.hid;

/**
 * Encode one Joy-Con rumble side (4 bytes).
 * Formulae from rumble_data_table.md: encoded = round(log2(f/10)*32).
 * amp is clamped to the documented safe range [0, 1].
 */
export function encodeRumble(hiFreq = 320, loFreq = 160, amp = 0) {
  const a = Math.min(1, Math.max(0, amp));
  if (a === 0 && hiFreq === 320 && loFreq === 160) return [...NEUTRAL_RUMBLE];
  const encF = (f) => Math.round(Math.log2(f / 10) * 32);
  const hf = (encF(Math.min(1252, Math.max(82, hiFreq))) - 0x60) * 4;
  const lf = encF(Math.min(626, Math.max(41, loFreq))) - 0x40;
  let encA = 0;
  if (a > 0.23) encA = Math.round(Math.log2(a * 8.7) * 32);
  else if (a > 0.12) encA = Math.round(Math.log2(a * 17) * 16);
  else if (a > 0) encA = Math.round(((Math.log2(a) * 32) - 96) / (4 - 2 * a));
  encA = Math.max(0, Math.min(100, encA)); // 100 == amplitude 1.0
  const hfAmp = encA * 2;
  const lfAmp = Math.floor(encA / 2) + 0x40;
  return [hf & 0xff, ((hf >> 8) & 0xff) + hfAmp, lf + ((lfAmp >> 8) & 0xff), lfAmp & 0xff];
}

/**
 * Parse a standard full-mode input report (ID 0x30).
 * @param {number} reportId
 * @param {DataView} data  report body WITHOUT the report-ID byte
 * @returns {null | {battery:number, buttons:object, samples:{a:number[], g:number[]}[]}}
 */
export function parseInputReport(reportId, data) {
  if (reportId !== 0x30 || data.byteLength < 48) return null;
  const r = data.getUint8(2), s = data.getUint8(3), l = data.getUint8(4);
  const buttons = {
    y: !!(r & 0x01), x: !!(r & 0x02), b: !!(r & 0x04), a: !!(r & 0x08),
    srR: !!(r & 0x10), slR: !!(r & 0x20), r: !!(r & 0x40), zr: !!(r & 0x80),
    minus: !!(s & 0x01), plus: !!(s & 0x02), rStick: !!(s & 0x04), lStick: !!(s & 0x08),
    home: !!(s & 0x10), capture: !!(s & 0x20),
    down: !!(l & 0x01), up: !!(l & 0x02), right: !!(l & 0x04), left: !!(l & 0x08),
    srL: !!(l & 0x10), slL: !!(l & 0x20), l: !!(l & 0x40), zl: !!(l & 0x80),
  };
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const o = 12 + i * 12;
    const v = (k) => data.getInt16(o + k * 2, true);
    samples.push({
      a: [v(0) * ACC_G_PER_LSB, v(1) * ACC_G_PER_LSB, v(2) * ACC_G_PER_LSB],
      g: [v(3) * GYRO_DPS_PER_LSB, v(4) * GYRO_DPS_PER_LSB, v(5) * GYRO_DPS_PER_LSB],
    });
  }
  return { battery: data.getUint8(1) >> 4, buttons, samples };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One physical Joy-Con. Emits 'imu' ({side, t, a, g}) and 'buttons' events. */
export class JoyConDevice extends EventTarget {
  constructor(device) {
    super();
    this.device = device;
    this.side = device.productId === PRODUCT.L ? 'L' : 'R';
    this.counter = 0;
    this.buttons = {};
    this.battery = 0;
    this._rumbleTimer = null;
    this._onReport = (e) => this._handle(e);
  }

  get name() { return this.device.productName || `Joy-Con (${this.side})`; }

  async open() {
    if (!this.device.opened) await this.device.open();
    this.device.removeEventListener('inputreport', this._onReport);
    this.device.addEventListener('inputreport', this._onReport);
    await this.subcommand(0x03, [0x30]); // standard full input mode (IMU @ ~60 Hz x3)
    await this.subcommand(0x40, [0x01]); // enable IMU
    await this.subcommand(0x48, [0x01]); // enable vibration
    await this.subcommand(0x30, [this.side === 'L' ? 0x01 : 0x08]); // player light
  }

  async subcommand(id, args = []) {
    const data = new Uint8Array([this.counter++ & 0x0f, ...NEUTRAL_RUMBLE, ...NEUTRAL_RUMBLE, id, ...args]);
    await this.device.sendReport(0x01, data);
    await sleep(40);
  }

  /** Short haptic buzz. amp 0..1 */
  async rumble(amp = 0.6, ms = 60, hi = 320, lo = 160) {
    try {
      const side = encodeRumble(hi, lo, amp);
      await this.device.sendReport(0x10, new Uint8Array([this.counter++ & 0x0f, ...side, ...side]));
      clearTimeout(this._rumbleTimer);
      this._rumbleTimer = setTimeout(() => {
        this.device.sendReport(0x10, new Uint8Array([this.counter++ & 0x0f, ...NEUTRAL_RUMBLE, ...NEUTRAL_RUMBLE])).catch(() => {});
      }, ms);
    } catch { /* device asleep / disconnected */ }
  }

  _handle(e) {
    const parsed = parseInputReport(e.reportId, e.data);
    if (!parsed) return;
    const now = performance.now();
    this.battery = parsed.battery;
    const prev = this.buttons;
    this.buttons = parsed.buttons;
    for (const [k, v] of Object.entries(parsed.buttons)) {
      if (v && !prev[k]) this.dispatchEvent(new CustomEvent('button', { detail: { side: this.side, button: k } }));
    }
    // samples are chronological, 5 ms apart; the newest arrives "now"
    parsed.samples.forEach((s, i) => {
      const t = now - (2 - i) * IMU_SAMPLE_DT * 1000;
      this.dispatchEvent(new CustomEvent('imu', { detail: { side: this.side, t, a: s.a, g: s.g } }));
    });
  }

  async close() {
    try { this.device.removeEventListener('inputreport', this._onReport); await this.device.close(); } catch { /* ignore */ }
  }
}

/** Show the browser's HID chooser filtered to Joy-Cons (must run in a click handler). */
export async function requestJoyCon() {
  const filters = [{ vendorId: NINTENDO_VID, productId: PRODUCT.L }, { vendorId: NINTENDO_VID, productId: PRODUCT.R }];
  const devices = await navigator.hid.requestDevice({ filters });
  return devices.filter((d) => d.vendorId === NINTENDO_VID && (d.productId === PRODUCT.L || d.productId === PRODUCT.R));
}

/** Joy-Cons the user already granted on a previous visit. */
export async function grantedJoyCons() {
  if (!hidSupported()) return [];
  const devices = await navigator.hid.getDevices();
  return devices.filter((d) => d.vendorId === NINTENDO_VID && (d.productId === PRODUCT.L || d.productId === PRODUCT.R));
}
