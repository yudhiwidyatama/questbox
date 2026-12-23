// Smoke test: boots src/main.js in Node with a permissive Three.js/DOM/WebAudio mock and
// runs a whole desktop-demo workout through the real game loop, catching runtime errors
// (undefined identifiers, bad calls, state-machine bugs). Requires Node >= 22.15.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// ---- universal mock: any property/call/construct returns another mock
function anything(name = 'mock') {
  const fn = function () {};
  const props = new Map();
  return new Proxy(fn, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === 'then') return undefined;
      if (k === Symbol.iterator) return function* () {};
      if (!props.has(k)) props.set(k, anything(`${name}.${String(k)}`));
      return props.get(k);
    },
    set(t, k, v) { props.set(k, v); return true; },
    has(t, k) { return props.has(k); },
    apply() { return anything(`${name}()`); },
    construct() { return anything(`new ${name}`); },
  });
}

let loop = null;
const MOCK_THREE = `
  const A = globalThis.__anything;
  const handler = { get: (t, k) => k in t ? t[k] : A(String(k)) };
  export class WebGLRenderer { constructor() { this.xr = A('xr'); this.domElement = A('canvas'); }
    setAnimationLoop(f) { globalThis.__loop = f; } setPixelRatio() {} setSize() {} render() {} }
  const ns = new Proxy({ WebGLRenderer }, handler);
  ${['Scene', 'Color', 'PerspectiveCamera', 'HemisphereLight', 'DirectionalLight', 'Group', 'Mesh', 'CircleGeometry',
    'MeshStandardMaterial', 'GridHelper', 'CylinderGeometry', 'BoxGeometry', 'MeshBasicMaterial', 'Fog', 'RingGeometry',
    'SphereGeometry', 'TorusGeometry', 'ConeGeometry', 'Clock', 'Vector3', 'CanvasTexture', 'PlaneGeometry', 'Sprite',
    'SpriteMaterial', 'SkinnedMesh', 'Bone', 'Skeleton', 'Matrix4', 'Quaternion', 'BufferGeometry', 'BufferAttribute', 'PointsMaterial', 'Points', 'SRGBColorSpace', 'MathUtils',
    // beach scenery (src/beach.js)
    'AdditiveBlending', 'BackSide', 'CatmullRomCurve3', 'DataTexture', 'DoubleSide', 'DynamicDrawUsage', 'Euler',
    'Float32BufferAttribute', 'FrontSide', 'IcosahedronGeometry', 'InstancedBufferAttribute', 'InstancedMesh', 'LinearFilter',
    'LinearMipmapLinearFilter', 'MeshLambertMaterial', 'RGBAFormat', 'RepeatWrapping', 'ShaderMaterial',
    // rooftop scenery (src/rooftop.js)
    'MeshPhongMaterial', 'LineSegments', 'TubeGeometry', 'Vector2']
    .map((n) => `export const ${n} = A('${n}');`).join('\n')}
`;

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'three') return { url: 'mock:three', shortCircuit: true };
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url === 'mock:three') return { format: 'module', source: MOCK_THREE, shortCircuit: true };
    return next(url, ctx);
  },
});

test('main.js boots and completes a demo workout', async () => {
  globalThis.__anything = anything;
  const store = new Map();
  globalThis.window = globalThis;
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const elements = {};
  globalThis.document = {
    createElement: () => anything('el'),
    getElementById: (id) => (elements[id] ??= anything(`#${id}`)),
    addEventListener: () => {},
    dispatchEvent: () => {},
    body: anything('body'),
  };
  globalThis.AudioContext = function () { return anything('ctx'); };
  globalThis.innerWidth = 800; globalThis.innerHeight = 600; globalThis.devicePixelRatio = 1;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  // speech synthesis mock: records what the coach says
  const spoken = [];
  globalThis.SpeechSynthesisUtterance = function (text) { this.text = text; };
  globalThis.speechSynthesis = {
    speaking: false, pending: false, getVoices: () => [{ name: 'Test voice', lang: 'en-US' }],
    cancel() {}, speak(u) { spoken.push(u.text); }, addEventListener() {},
  };

  await import('../src/main.js');
  const qb = globalThis.questbox;
  assert.ok(qb && typeof globalThis.__loop === 'function', 'game loop registered');

  qb.state.workoutId = 'warmup';
  qb.startDemo();
  assert.equal(qb.state.mode, 'playing');
  let t = 0;
  qb.audio.songTime = () => t;
  qb.voice.clock = () => t; // simulated time runs faster than real time
  qb.audio.stopMusic();
  const total = qb.state.plan.duration;
  for (; t <= total + 0.5 && qb.state.mode === 'playing'; t += 1 / 30) globalThis.__loop();
  assert.equal(qb.state.mode, 'results', 'workout finishes and shows results');
  // the coach spoke: round cue, combo call-outs, rest + tip, final summary
  assert.ok(spoken.some((s) => /^Warm-up\. Round 1/.test(s)), `round 1 cue (${spoken.slice(0, 3)})`);
  assert.ok(spoken.some((s) => /^(Jab|Cross|Duck|Left|Right)/.test(s)), 'combo call-outs');
  assert.ok(spoken.includes('Rest. Breathe.'), 'rest cue');
  assert.ok(spoken.some((s) => s.startsWith('Tip:')), 'rest tip');
  assert.ok(/^Workout complete\. \d+ percent accuracy/.test(spoken.at(-1)), `final line: ${spoken.at(-1)}`);
  assert.ok(spoken.length > 20, `${spoken.length} lines spoken`);
  assert.equal(qb.state.nextEvent, qb.state.plan.events.length, 'all events spawned');
  assert.ok(globalThis.__questboxResult, 'result published');
  assert.ok(JSON.parse(localStorage.getItem('questbox.history')).length === 1, 'history saved');
  qb.showMenu();
  assert.equal(qb.state.mode, 'menu');
  for (let i = 0; i < 10; i++) globalThis.__loop();
});

test('PC keyboard mode plays a full workout through the real game loop', () => {
  const qb = globalThis.questbox;
  qb.exitPlay();
  qb.pc.setMode('keyboard');
  qb.pc.guardSince = performance.now() - 5000; // hold Space the whole time
  qb.state.workoutId = 'cardio';
  qb.startPC();
  assert.equal(qb.state.pc, true);
  assert.equal(qb.state.mode, 'playing');
  assert.equal(qb.pc.active, true);
  let t = 0;
  qb.audio.songTime = () => t;
  qb.audio.songTimeAtPerf = () => t;
  qb.audio.stopMusic();
  const events = qb.state.plan.events;
  let i = 0;
  const dt = 1 / 60;
  for (; t <= qb.state.plan.duration + 0.5 && qb.state.mode === 'playing'; t += dt) {
    // press the right key when each object is due (defence a little early)
    while (i < events.length && events[i].time - (events[i].type === 'punch' ? 0 : 0.1) <= t) {
      const ev = events[i++];
      const perf = performance.now();
      if (ev.type === 'punch') qb.pc._emit({ type: 'punch', hand: ev.hand, kind: ev.kind, speed: 3, perf, source: 'keyboard' });
      else if (ev.type === 'duck') qb.pc._emit({ type: 'duck', perf, source: 'keyboard' });
      else if (ev.type === 'lean') qb.pc._emit({ type: 'lean', dir: ev.side === 'L' ? 'R' : 'L', perf, source: 'keyboard' });
    }
    globalThis.__loop();
  }
  assert.equal(qb.state.mode, 'results');
  const res = globalThis.__questboxResult;
  assert.equal(res.misses, 0, `misses ${res.misses}`);
  assert.equal(res.hits, events.length);
  assert.equal(qb.pc.active, false, 'keyboard capture released after the workout');
  qb.exitPlay();
  assert.equal(qb.state.pc, false);
});

test('VR pause menu: pause, 3-2-1 resume, restart and quit', () => {
  const qb = globalThis.questbox;
  qb.exitPlay();
  qb.state.workoutId = 'warmup';
  qb.startDemo();
  let t = 0;
  qb.audio.songTime = () => t;
  qb.audio.stopMusic();
  for (; t < 5; t += 1 / 30) globalThis.__loop();
  qb.openPauseMenu();
  assert.equal(qb.state.paused, true);
  assert.equal(qb.state.pauseMenu, true);
  assert.ok(qb.pausePads.slice(0, 3).every((p) => p.panel.mesh.visible === true), 'resume/restart/quit pads shown');
  const next = qb.state.nextEvent;
  for (let i = 0; i < 30; i++) { t += 1 / 30; globalThis.__loop(); }
  assert.equal(qb.state.nextEvent, next, 'no targets spawn while paused');
  // Resume → 3 s countdown, still paused, then play continues
  qb.pausePads[0].action();
  assert.equal(qb.state.pauseMenu, false);
  assert.equal(qb.state.paused, true, 'countdown before resuming');
  assert.ok(qb.state.resumeAt !== null);
  qb.state.resumeAt = 0; // fast-forward the countdown
  globalThis.__loop();
  assert.equal(qb.state.paused, false, 'resumed after countdown');
  assert.equal(qb.state.mode, 'playing');
  // Restart from the pause menu
  qb.openPauseMenu();
  qb.pausePads[1].action();
  assert.equal(qb.state.mode, 'playing');
  assert.equal(qb.state.paused, false);
  assert.equal(qb.state.pauseMenu, false);
  assert.equal(qb.scorer.total, 0, 'restarted with a fresh score');
  // Quit to the workout menu
  qb.openPauseMenu();
  qb.pausePads[2].action();
  assert.equal(qb.state.mode, 'menu');
  assert.equal(qb.state.paused, false);
  assert.equal(qb.state.pauseMenu, false);
  qb.exitPlay();
});

test('pausing in PC mode freezes judging', () => {
  const qb = globalThis.questbox;
  qb.pc.setMode('keyboard');
  qb.state.workoutId = 'warmup';
  qb.startPC();
  qb.pc.dispatchEvent(new Event('pause'));
  assert.equal(qb.state.paused, true);
  qb.pc._emit({ type: 'punch', hand: 'L', kind: 'jab', speed: 3, perf: performance.now(), source: 'keyboard' });
  assert.equal(qb.state.actions.length, 0, 'actions ignored while paused');
  qb.pc.dispatchEvent(new Event('pause'));
  assert.equal(qb.state.paused, false);
  qb.exitPlay();
});

test('rooftop scenery: built on demand, follows the workout and runs a workout', () => {
  const qb = globalThis.questbox;
  qb.exitPlay();
  assert.equal(qb.rooftop, null, 'rooftop is only built when chosen');
  qb.setScenery('rooftop-auto');
  assert.ok(qb.rooftop, 'rooftop built');
  assert.equal(qb.rooftop.group.visible, true);
  assert.equal(qb.beach.group.visible, false);
  assert.equal(localStorage.getItem('questbox.scenery'), 'rooftop-auto');
  qb.state.workoutId = 'hiit';
  qb.startDemo();
  assert.equal(qb.rooftop.presetId, 'rain', 'Knockout HIIT = rainy night');
  let t = 0;
  qb.audio.songTime = () => t;
  qb.audio.stopMusic();
  for (; t < 40; t += 1 / 30) globalThis.__loop();
  assert.equal(qb.state.mode, 'playing');
  qb.exitPlay();
  qb.setScenery('rooftop-dusk');
  assert.equal(qb.rooftop.presetId, 'dusk');
  qb.setScenery('not-a-scenery');
  assert.equal(qb.rooftop.group.visible, false, 'unknown settings fall back to the beach');
  assert.equal(qb.beach.group.visible, true);
});
