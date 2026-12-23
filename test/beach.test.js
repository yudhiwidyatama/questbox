import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SEA_LEVEL, SAND_TOP, SHORE_S, sandBase, sandHeight, waterDepth, shoreCoord, PRESETS, presetForWorkout,
  resolveScenery, SCENERIES, sceneryKind, beatPulse, NEAR_PALMS, blocksView, sunDirection, fbm, valueNoise,
} from '../src/beachmath.js';

test('the deck area is dry sand just below the floor', () => {
  // deck spans x ±2.2, z -3.8 … 2.2 (the coach stands at x 1.25, z -3)
  for (const [x, z] of [[0, 0], [2, 2], [-2, -2], [2.5, -2.5], [1.25, -3], [2.2, -3.8], [-2.2, 2.2]]) {
    const h = sandHeight(x, z);
    assert.ok(h < 0 && h > SEA_LEVEL, `sand at ${x},${z} = ${h}`);
    assert.ok(Math.abs(h - SAND_TOP) < 0.05);
  }
});

test('the waterline lies ahead of the player, at SHORE_S along the beach', () => {
  assert.ok(SHORE_S > 8 && SHORE_S < 14, `shore at ${SHORE_S} m`);
  assert.ok(Math.abs(sandBase(0, -SHORE_S) - SEA_LEVEL) < 1e-9);
  assert.ok(waterDepth(0, -(SHORE_S + 5)) > 0.3, 'sea in front');
  assert.ok(waterDepth(0, 10) < 0, 'land behind');
});

test('the beach slopes down monotonically toward the sea', () => {
  let prev = Infinity;
  for (let z = -3; z > -40; z -= 0.5) {
    const h = sandBase(0, z);
    assert.ok(h <= prev + 1e-12);
    prev = h;
  }
});

test('the land sinks under the sea at the island edge', () => {
  assert.ok(waterDepth(0, 300) > 1);
  assert.ok(waterDepth(260, 40) > 1);
});

test('shoreline curls toward the player at the sides (bay)', () => {
  assert.ok(shoreCoord(30, 0) > shoreCoord(0, 0));
});

test('presets are complete and use valid colours', () => {
  const keys = ['skyTop', 'skyHorizon', 'sunColor', 'sunDisc', 'cloudLit', 'cloudShade', 'seaDeep', 'seaShallow',
    'hemiSky', 'hemiGround', 'light', 'lane'];
  for (const p of Object.values(PRESETS)) {
    for (const k of keys) assert.match(p[k], /^#[0-9a-f]{6}$/i, `${p.id}.${k}`);
    for (const k of ['cloudCover', 'fogNear', 'fogFar', 'waves', 'hemiIntensity', 'lightIntensity', 'torch']) {
      assert.equal(typeof p[k], 'number', `${p.id}.${k}`);
    }
    assert.ok(p.fogFar > p.fogNear);
    assert.ok(p.sun.elevation > 0 && p.sun.elevation < 90);
  }
});

test('time of day follows the workout and the scenery setting', () => {
  assert.equal(presetForWorkout('warmup'), 'sunrise');
  assert.equal(presetForWorkout('cardio'), 'day');
  assert.equal(presetForWorkout('hiit'), 'sunset');
  assert.equal(resolveScenery('beach-auto', 'warmup'), 'sunrise');
  assert.equal(resolveScenery('beach-sunset', 'warmup'), 'sunset');
  assert.equal(resolveScenery('beach-day', 'hiit'), 'day');
  assert.equal(resolveScenery('gym', 'hiit'), null);
  assert.equal(resolveScenery(undefined, 'cardio'), 'day');
  assert.equal(resolveScenery('rooftop-night', 'cardio'), null);
  for (const s of SCENERIES) assert.ok(sceneryKind(s) !== 'beach' || PRESETS[resolveScenery(s, 'cardio')]);
});

test('beat pulse peaks on the beat and decays', () => {
  assert.equal(beatPulse(-1, 0.5), 0);
  assert.equal(beatPulse(1, 0), 0);
  assert.ok(Math.abs(beatPulse(2.0, 0.5) - 1) < 1e-9);
  assert.ok(beatPulse(2.25, 0.5) < 0.2);
  assert.ok(beatPulse(2.05, 0.5) > beatPulse(2.2, 0.5));
});

test('near palms stand on dry sand and out of the view toward the targets', () => {
  for (const [x, z] of NEAR_PALMS) {
    assert.ok(!blocksView(x, z), `palm at ${x},${z} blocks the view`);
    assert.ok(waterDepth(x, z) < -0.1, `palm at ${x},${z} is in the water`);
    assert.ok(Math.max(Math.abs(x), Math.abs(z)) > 3, `palm at ${x},${z} is on the deck`);
  }
});

test('sun direction is a unit vector (azimuth 0 = straight ahead)', () => {
  const [x, y, z] = sunDirection(10, 0);
  assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-9);
  assert.ok(z < 0 && Math.abs(x) < 1e-9 && y > 0);
  assert.ok(sunDirection(10, 30)[0] > 0, 'positive azimuth is to the right');
});

test('noise is bounded and tiles with its period', () => {
  for (let i = 0; i < 200; i++) {
    const v = fbm(i * 0.37, i * 0.11, 4);
    assert.ok(v >= 0 && v <= 1);
  }
  assert.ok(Math.abs(valueNoise(0.3, 0.7, 8) - valueNoise(8.3, 0.7, 8)) < 1e-12);
});
