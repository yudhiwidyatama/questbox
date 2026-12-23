import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RING_HALF, APRON, ROOF, ROOF_Y, ROOF_H, STREET_Y, ROPE_HEIGHTS, TRUSS_HALF, BLOCK, ROAD, CITY_RADIUS,
  HIGHWAY_X, HIGHWAY_Z, MONUMENT, HERO_TOWERS, SELF_TOWER, PARK_BLOCK,
  axisRoadDist, onRoad, footprintClear, cityLayout, inViewCorridor, ROOFTOP_PRESETS, rooftopPresetForWorkout,
  resolveRooftop, billboardContent, blinkOn, windowHash, rng,
} from '../src/rooftopmath.js';
import { SCENERIES, sceneryKind, resolveScenery } from '../src/beachmath.js';
import { punchPos, LOOKAHEAD, SPEED } from '../src/layout.js';

const city = cityLayout();
const mainTowers = city.filter((t) => !t.roofBox && !t.tier && !t.self);

test('the ring is a pro-size ring on the roof, with the coach and the player inside the ropes', () => {
  assert.ok(RING_HALF * 2 >= 6.1 && RING_HALF * 2 <= 7.4, 'ring 20–24 ft inside the ropes');
  // player at the centre with room to move, coach 3 m ahead at x 1.25
  for (const [x, z] of [[0, 0], [0.75, 0.75], [1.25, -3.0]]) assert.ok(Math.max(Math.abs(x), Math.abs(z)) < RING_HALF - 0.4);
  assert.ok(ROPE_HEIGHTS.every((h, i) => i === 0 || h > ROPE_HEIGHTS[i - 1]));
  assert.ok(ROPE_HEIGHTS.at(-1) < 1.5, 'top rope below face height');
  // targets are punched at arm's reach, well inside the ring
  const p = punchPos({ hand: 'R', kind: 'jab' }, 1.6);
  assert.ok(Math.abs(p.x) < RING_HALF - 1);
  assert.ok(LOOKAHEAD * SPEED > RING_HALF, 'targets fly in from outside the ring');
});

test('the roof holds the ring and the truss, and the street is far below', () => {
  const E = RING_HALF + APRON;
  assert.ok(ROOF.x0 < -TRUSS_HALF - 1 && ROOF.x1 > TRUSS_HALF + 1 && ROOF.z0 < -TRUSS_HALF - 1 && ROOF.z1 > TRUSS_HALF + 1);
  assert.ok(ROOF.z0 > -E - 8, 'front edge close enough to look down past the ring');
  assert.ok(ROOF_Y < 0 && ROOF_Y > -1.2);
  assert.ok(Math.abs(STREET_Y - (ROOF_Y - ROOF_H)) < 1e-9);
  assert.ok(TRUSS_HALF > E, 'truss towers stand outside the ring');
});

test('road grid: centre lines at BLOCK/2 + k*BLOCK, our building and the highways follow it', () => {
  assert.equal(axisRoadDist(BLOCK / 2), 0);
  assert.equal(axisRoadDist(-BLOCK / 2), 0);
  assert.equal(axisRoadDist(0), BLOCK / 2);
  assert.ok(onRoad(BLOCK / 2, 7) && onRoad(3, -BLOCK / 2) && !onRoad(0, 0));
  assert.equal(axisRoadDist(HIGHWAY_X), 0, 'toll road runs above a street');
  assert.equal(axisRoadDist(HIGHWAY_Z), 0, 'toll road runs above a street');
  assert.ok(footprintClear(SELF_TOWER.x, SELF_TOWER.z, SELF_TOWER.w, SELF_TOWER.d), 'our tower sits inside its block');
});

test('the city layout is deterministic, on the grid, off the roads and inside the city radius', () => {
  assert.deepEqual(cityLayout().map((t) => t.h), city.map((t) => t.h));
  assert.ok(mainTowers.length > 300, `${mainTowers.length} towers`);
  for (const t of mainTowers) {
    assert.ok(footprintClear(t.x, t.z, t.w, t.d), `tower at ${t.x.toFixed(0)},${t.z.toFixed(0)} crosses a road`);
    assert.ok(Math.hypot(t.x, t.z) < CITY_RADIUS + BLOCK, 'inside the city');
    assert.ok(t.h >= 12 && t.h <= 330, `height ${t.h}`);
    assert.ok(t.base === STREET_Y);
    assert.ok(!(Math.abs(t.x - MONUMENT.x) < BLOCK / 2 && Math.abs(t.z - MONUMENT.z) < BLOCK / 2), 'park block stays free');
  }
  // towers never overlap each other on the street
  for (let i = 0; i < mainTowers.length; i++) {
    for (let j = i + 1; j < mainTowers.length; j++) {
      const a = mainTowers[i], b = mainTowers[j];
      const overlap = Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 0.01 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 0.01;
      assert.ok(!overlap, `towers ${i} and ${j} overlap`);
    }
  }
  // setback tiers and roof boxes sit on top of a tower
  for (const t of city.filter((o) => o.tier || o.roofBox)) assert.ok(t.base > STREET_Y);
});

test('the view straight ahead stays open: nothing in the corridor rises above our roof', () => {
  for (const t of mainTowers) {
    if (inViewCorridor(t.x, t.z)) assert.ok(STREET_Y + t.h < ROOF_Y - 10, `tower at ${t.x},${t.z} blocks the view`);
  }
  assert.ok(!inViewCorridor(0, 0) && inViewCorridor(0, -120));
});

test('hero towers: billboards face the player at eye level, a supertall, a pool below us', () => {
  const ids = HERO_TOWERS.map((h) => h.id);
  assert.deepEqual(ids, ['billboard-left', 'billboard-right', 'supertall', 'pool-neighbour']);
  for (const h of HERO_TOWERS) assert.ok(footprintClear(h.x, h.z, h.w, h.d), `${h.id} on a road`);
  for (const h of HERO_TOWERS.filter((o) => o.billboard)) {
    const y = STREET_Y + h.billboard.y;
    assert.ok(y > -15 && y < 25, `${h.id} screen near eye level (${y.toFixed(1)} m)`);
    assert.ok(h.billboard.y + h.billboard.h / 2 < h.h, 'screen fits on the facade');
    assert.ok(h.z + h.d / 2 < -40, 'screen in front of the player');
    const ang = Math.abs(Math.atan2(h.x, -(h.z + h.d / 2))) * 180 / Math.PI;
    assert.ok(ang > 25 && ang < 70, `${h.id} off to the side (${ang.toFixed(0)}°), not behind the targets`);
  }
  const pool = HERO_TOWERS.find((h) => h.pool);
  assert.ok(STREET_Y + pool.h < ROOF_Y - 30, 'pool roof well below us');
  assert.ok(city.some((t) => t.self) && city.filter((t) => t.hero).length === HERO_TOWERS.length);
  assert.deepEqual([MONUMENT.x / BLOCK, MONUMENT.z / BLOCK], PARK_BLOCK);
});

test('looks are complete and use valid colours; auto follows the workout', () => {
  const colours = ['moonColor', 'moonDisc', 'skyTop', 'skyHorizon', 'glow', 'cloudLit', 'cloudShade', 'facade',
    'hemiSky', 'hemiGround', 'light', 'accent', 'accent2'];
  const numbers = ['glowStrength', 'stars', 'cloudCover', 'fogNear', 'fogFar', 'lit', 'facadeLight', 'glassSky',
    'hemiIntensity', 'lightIntensity', 'rain', 'wet', 'traffic', 'moonSize'];
  for (const p of Object.values(ROOFTOP_PRESETS)) {
    for (const k of colours) assert.match(p[k], /^#[0-9a-f]{6}$/i, `${p.id}.${k}`);
    for (const k of numbers) assert.equal(typeof p[k], 'number', `${p.id}.${k}`);
    assert.ok(p.fogFar > p.fogNear && p.lit > 0 && p.lit < 0.6);
  }
  assert.equal(ROOFTOP_PRESETS.rain.rain, 1);
  assert.equal(ROOFTOP_PRESETS.night.rain, 0);
  assert.equal(rooftopPresetForWorkout('warmup'), 'dusk');
  assert.equal(rooftopPresetForWorkout('cardio'), 'night');
  assert.equal(rooftopPresetForWorkout('hiit'), 'rain');
  assert.equal(resolveRooftop('rooftop-auto', 'hiit'), 'rain');
  assert.equal(resolveRooftop('rooftop-night', 'warmup'), 'night');
  assert.equal(resolveRooftop('beach-auto', 'warmup'), null);
});

test('scenery settings: every rooftop setting resolves, beach and gym are unaffected', () => {
  for (const s of SCENERIES) {
    const kind = sceneryKind(s);
    if (kind === 'rooftop') { assert.ok(ROOFTOP_PRESETS[resolveRooftop(s, 'cardio')], s); assert.equal(resolveScenery(s, 'cardio'), null); }
    if (kind === 'beach') assert.equal(resolveRooftop(s, 'cardio'), null);
  }
  assert.equal(sceneryKind('gym'), 'gym');
  assert.equal(sceneryKind(undefined), 'beach');
  assert.ok(SCENERIES.filter((s) => sceneryKind(s) === 'rooftop').length === 4);
});

test('billboards show the game state and change only when needed', () => {
  assert.equal(billboardContent({ playing: false }).mode, 'idle');
  assert.equal(billboardContent({ playing: true, rest: true, combo: 25 }).title, 'BREATHE');
  assert.equal(billboardContent({ playing: true, rest: false, combo: 2 }).key, 'fight');
  const c = billboardContent({ playing: true, rest: false, combo: 23 });
  assert.equal(c.title, '23 COMBO');
  assert.equal(c.sub, 'MULTIPLIER x3');
  assert.equal(billboardContent({ playing: true, rest: false, combo: 7 }).sub, 'KEEP IT UP');
  assert.notEqual(c.key, billboardContent({ playing: true, rest: false, combo: 24 }).key);
});

test('aviation lights blink a quarter of the time; window hash and rng are deterministic', () => {
  let on = 0;
  for (let i = 0; i < 1000; i++) on += blinkOn(i * 0.0137, 1.5);
  assert.ok(on > 200 && on < 300, `${on}`);
  assert.equal(windowHash(0.3, 1, 5, 7), windowHash(0.3, 1, 5, 7));
  const a = rng(3), b = rng(3);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});
