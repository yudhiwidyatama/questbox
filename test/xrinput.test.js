// In-VR pause controls: controller button edges and the hold-to-pause hip pad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ButtonEdges, HoldPad } from '../src/xrinput.js';

const pad = (...pressed) => ({ buttons: Array.from({ length: 7 }, (_, i) => ({ pressed: pressed.includes(i) })) });

test('A/B/X/Y fire once per press; trigger and grip are ignored', () => {
  const e = new ButtonEdges();
  assert.equal(e.update([['L', pad()], ['R', pad()]]), false);
  assert.equal(e.update([['L', pad(0, 1)], ['R', pad()]]), false, 'trigger + squeeze (punching) never pause');
  assert.equal(e.update([['L', pad()], ['R', pad(4)]]), true, 'A pressed');
  assert.equal(e.update([['L', pad()], ['R', pad(4)]]), false, 'held, no repeat');
  assert.equal(e.update([['L', pad()], ['R', pad()]]), false, 'released');
  assert.equal(e.update([['L', pad(5)], ['R', null]]), true, 'Y on the left controller');
  assert.equal(e.update([['L', null], ['R', null]]), false, 'controllers gone (hand tracking)');
});

test('hip pad needs a deliberate 0.6 s hold, fires once, and resets when you leave', () => {
  const h = new HoldPad(0.6);
  assert.equal(h.update(0, true), false);
  assert.equal(h.update(0.3, true), false);
  assert.ok(Math.abs(h.progress(0.3) - 0.5) < 1e-9);
  assert.equal(h.update(0.35, false), false, 'a passing punch resets the hold');
  assert.equal(h.update(1.0, true), false);
  assert.equal(h.update(1.61, true), true, 'held long enough');
  assert.equal(h.update(2.5, true), false, 'only once per hold');
  h.update(2.6, false);
  h.update(3.0, true);
  assert.equal(h.update(3.7, true), true, 'works again after leaving');
});
