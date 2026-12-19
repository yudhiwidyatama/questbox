import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeRumble, parseInputReport, ACC_G_PER_LSB } from '../src/joycon.js';

test('rumble: neutral and safe-range encoding', () => {
  assert.deepEqual(encodeRumble(), [0x00, 0x01, 0x40, 0x40]);
  const full = encodeRumble(320, 160, 1);
  assert.ok(full[1] - 0x01 <= 0xc8, 'high-band amplitude within documented 0xC8 max');
  assert.ok(full[3] <= 0x72, 'low-band amplitude within documented safe max 0x72');
  const mid = encodeRumble(320, 160, 0.5);
  assert.ok(mid[1] > 0x01 && mid[1] < full[1]);
  assert.deepEqual(encodeRumble(320, 160, 5), full, 'amplitude is clamped');
});

test('parse standard full report 0x30: buttons + 3 IMU samples', () => {
  const buf = new ArrayBuffer(48);
  const dv = new DataView(buf);
  dv.setUint8(1, 0x8e);           // battery 8 (full)
  dv.setUint8(2, 0x08 | 0x80);    // A + ZR (right byte)
  dv.setUint8(3, 0x02);           // plus
  dv.setUint8(4, 0x02 | 0x40);    // up + L (left byte)
  for (let i = 0; i < 3; i++) {
    const o = 12 + i * 12;
    dv.setInt16(o, 4096 * (i + 1), true);     // ax
    dv.setInt16(o + 2, -4096, true);          // ay
    dv.setInt16(o + 4, 0, true);              // az
    dv.setInt16(o + 6, 1000, true);           // gx
  }
  const r = parseInputReport(0x30, dv);
  assert.equal(r.battery, 8);
  assert.ok(r.buttons.a && r.buttons.zr && r.buttons.plus && r.buttons.up && r.buttons.l);
  assert.ok(!r.buttons.b && !r.buttons.minus && !r.buttons.zl);
  assert.equal(r.samples.length, 3);
  assert.ok(Math.abs(r.samples[0].a[0] - 4096 * ACC_G_PER_LSB) < 1e-9);
  assert.ok(Math.abs(r.samples[2].a[0] - 3 * 4096 * ACC_G_PER_LSB) < 1e-9, 'samples in order');
  assert.ok(Math.abs(r.samples[1].a[1] + 0.999) < 0.01, '-4096 LSB ≈ -1 g');
  assert.ok(Math.abs(r.samples[0].g[0] - 61.03) < 0.01);
  assert.equal(parseInputReport(0x3f, dv), null, 'other report ids ignored');
  assert.equal(parseInputReport(0x30, new DataView(new ArrayBuffer(10))), null, 'short reports ignored');
});
