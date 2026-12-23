import { KEY as TOUCH_KEY, TouchDrill, profile, isController } from './touchtuning.js';
// QuestBox – rhythm boxing workout for Meta Quest 3 (WebXR + Three.js)
import * as THREE from 'three';
import { generateWorkout, roundAt, WORKOUTS } from './choreography.js';
import { evaluatePunch, evaluateBlock, evaluateDuck, evaluateLean, requiredDirection } from './hitdetect.js';
import { Scorer, caloriesBurned, grade } from './scoring.js';
import { AudioEngine } from './audio.js';
import { CanvasPanel, roundRect, Popups, Sparks } from './hud.js';
import * as L from './layout.js';
import { PCInput } from './pcmode.js';
import { judgePunch, judgeBody, blockOk, missDue } from './pcjudge.js';
import { Coach, CoachViewer, LESSONS } from './coach.js';
import { moveForEvent } from './coachpose.js';
import { VoiceCoach, WorkoutCaller, FEEDBACK, STREAKS, PRIO, estimateDuration } from './coachvoice.js';
import { ButtonEdges, HoldPad } from './xrinput.js';
import { Beach } from './beach.js';
import { SCENERIES, sceneryKind, resolveScenery, beatPulse } from './beachmath.js';
import { Rooftop } from './rooftop.js';
import { resolveRooftop } from './rooftopmath.js';

const { SPEED, LOOKAHEAD, DEF_WINDOW, MISS_AFTER } = L;
const JOYCON_LATENCY = 0.02; // s – typical Bluetooth input delay, subtracted from Joy-Con actions
const KIND_LABEL = { jab: 'JAB', hook: 'HOOK', uppercut: 'UPPERCUT' };

// ---------------------------------------------------------------- constants
const COLORS = { L: 0x2f8bff, R: 0xff7a1a, block: 0xb05cff, danger: 0xff2a4a };
const CSS = { L: '#4da3ff', R: '#ff8f3a', good: '#7dff8a', perfect: '#ffe14d', bad: '#ff4d6a' };

// ---------------------------------------------------------------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const BG = new THREE.Color(0x0b0f1a);
scene.background = BG;
// far = 1000 so the beach horizon (sea, islands) is not clipped
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 1000);
camera.position.set(0, 1.6, 0);

const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x202030, 1.2);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(1, 3, 2);
scene.add(sun);
// gym lighting, restored when the beach is hidden
const GYM_LIGHT = { sky: hemi.color.clone(), ground: hemi.groundColor.clone(), hemiI: hemi.intensity,
  sun: sun.color.clone(), sunI: sun.intensity, sunPos: sun.position.clone() };

// Tropical beach scenery (default). Hidden in mixed reality so you see your room.
const beach = new Beach({ hemi, sun });
scene.add(beach.group);
let sceneryPref = localStorage.getItem('questbox.scenery') || 'beach-auto';
if (!SCENERIES.includes(sceneryPref)) sceneryPref = 'beach-auto';
let passthrough = false; // true while an immersive-ar session runs
// Rooftop ring above the city at night (alternative scenery). Built on first use to save start-up time and memory.
let rooftop = null;

// Virtual gym (alternative scenery, hidden in mixed reality so you see your room)
const env = new THREE.Group();
scene.add(env);
{
  const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 48), new THREE.MeshStandardMaterial({ color: 0x141a2a, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  env.add(floor);
  const grid = new THREE.GridHelper(24, 48, 0x2a3a66, 0x1a2340);
  grid.position.y = 0.002;
  env.add(grid);
  // boxing ring posts & ropes
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8892a6, metalness: 0.6, roughness: 0.3 });
  const ropeMats = [0xff2a4a, 0xffffff, 0x2f8bff].map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.4 }));
  const S = 2.4;
  const corners = [[-S, -S], [S, -S], [S, S], [-S, S]];
  for (const [x, z] of corners) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.5), postMat);
    p.position.set(x, 0.75, z);
    env.add(p);
  }
  for (let i = 0; i < 4; i++) {
    const [x1, z1] = corners[i], [x2, z2] = corners[(i + 1) % 4];
    const length = Math.hypot(x2 - x1, z2 - z1);
    [0.5, 0.9, 1.3].forEach((h, k) => {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, length), ropeMats[k]);
      rope.position.set((x1 + x2) / 2, h, (z1 + z2) / 2);
      rope.rotation.z = Math.PI / 2;
      rope.rotation.y = Math.atan2(-(z2 - z1), x2 - x1);
      env.add(rope);
    });
  }
  // neon lane lights leading to the player
  for (const x of [-0.9, 0.9]) {
    const lane = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 10), new THREE.MeshBasicMaterial({ color: 0x3a6cff }));
    lane.position.set(x, 0.01, -5);
    env.add(lane);
  }
}
const FOG = new THREE.Fog(0x0b0f1a, 8, 22);
scene.fog = FOG;

/** Show the beach or the rooftop (look from the setting / workout), the gym, or nothing in passthrough. */
function applyScenery() {
  const kind = passthrough ? 'none' : sceneryKind(sceneryPref);
  const beachOn = kind === 'beach';
  const roofOn = kind === 'rooftop';
  if (roofOn && !rooftop) {
    rooftop = new Rooftop({ hemi, sun });
    scene.add(rooftop.group);
  }
  beach.group.visible = beachOn;
  if (rooftop) rooftop.group.visible = roofOn;
  env.visible = kind === 'gym';
  if (beachOn) {
    beach.setPreset(resolveScenery(sceneryPref, state.workoutId));
    scene.background = beach.background;
    scene.fog = beach.fog;
  } else if (roofOn) {
    rooftop.setPreset(resolveRooftop(sceneryPref, state.workoutId));
    scene.background = rooftop.background;
    scene.fog = rooftop.fog;
  } else {
    hemi.color.copy(GYM_LIGHT.sky); hemi.groundColor.copy(GYM_LIGHT.ground); hemi.intensity = GYM_LIGHT.hemiI;
    sun.color.copy(GYM_LIGHT.sun); sun.intensity = GYM_LIGHT.sunI; sun.position.copy(GYM_LIGHT.sunPos);
    scene.background = passthrough ? null : BG;
    scene.fog = passthrough ? null : FOG;
  }
}

// ---------------------------------------------------------------- stage (player-relative frame)
const stage = new THREE.Group();
scene.add(stage);
const playMat = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.5, 48), new THREE.MeshBasicMaterial({ color: 0x3a6cff, transparent: true, opacity: 0.5 }));
playMat.rotation.x = -Math.PI / 2;
playMat.position.y = 0.005;
stage.add(playMat);
const popups = new Popups(stage);
const sparks = new Sparks(stage);

// ---------------------------------------------------------------- shared geometry/materials
const G = {
  orb: new THREE.SphereGeometry(0.14, 24, 16),
  ring: new THREE.TorusGeometry(0.18, 0.012, 8, 32),
  cone: new THREE.ConeGeometry(0.06, 0.13, 16),
  shield: new THREE.BoxGeometry(0.5, 0.36, 0.04),
  bar: new THREE.CylinderGeometry(0.05, 0.05, 1.8, 16),
  wall: new THREE.BoxGeometry(0.85, 1.1, 0.05),
};
const M = {
  L: new THREE.MeshStandardMaterial({ color: COLORS.L, emissive: COLORS.L, emissiveIntensity: 0.55, roughness: 0.35 }),
  R: new THREE.MeshStandardMaterial({ color: COLORS.R, emissive: COLORS.R, emissiveIntensity: 0.55, roughness: 0.35 }),
  white: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  dim: new THREE.MeshStandardMaterial({ color: 0x555a66, transparent: true, opacity: 0.5 }),
  block: new THREE.MeshStandardMaterial({ color: COLORS.block, emissive: COLORS.block, emissiveIntensity: 0.6, transparent: true, opacity: 0.85 }),
  danger: new THREE.MeshStandardMaterial({ color: COLORS.danger, emissive: COLORS.danger, emissiveIntensity: 0.7, transparent: true, opacity: 0.8 }),
};

// ---------------------------------------------------------------- state
const audio = new AudioEngine();
const scorer = new Scorer();
const clock = new THREE.Clock();
const state = {
  mode: 'idle',          // idle | menu | playing | results
  xrMode: null,          // 'ar' | 'vr' | 'demo'
  demo: false,
  height: 1.6,           // standing eye height (calibrated)
  workoutId: localStorage.getItem('questbox.workout') || 'cardio',
  weight: Number(localStorage.getItem('questbox.weight')) || 70,
  plan: null,
  nextEvent: 0,
  objects: [],
  lastRound: null,
  speedSum: 0,
  speedSamples: 0,
  needCalibrate: false,
  menuArmedAt: 0,
  paused: false,
  result: null,
  pc: false,             // PC browser mode (Joy-Con or keyboard), no XR
  actions: [],           // queued PC actions with song time `t`
  pauseMenu: false,      // VR pause menu open
  resumeAt: null,        // clock time when the 3-2-1 resume countdown ends
  coachOn: localStorage.getItem('questbox.coach') !== '0',
};
const pc = new PCInput();

// Shadow-boxing coach: stands off to the side and mirrors every upcoming move on the beat.
const arenaCoach = new Coach();
arenaCoach.group.position.set(1.25, 0, -3.0);
arenaCoach.group.rotation.y = Math.atan2(-1.25, 3.0); // turn to face the player
arenaCoach.group.visible = false;
stage.add(arenaCoach.group);

// ---------------------------------------------------------------- coach voice + captions
// Speech bubble above the coach: shows every spoken line (and is the fallback when the
// browser has no speech synthesis, e.g. if a headset browser lacks voices).
const caption = new CanvasPanel(1.5, 0.26, 600);
caption.mesh.position.set(1.15, 2.2, -2.9);
caption.mesh.rotation.y = arenaCoach.group.rotation.y;
caption.mesh.visible = false;
stage.add(caption.mesh);
let captionUntil = 0;
function wrapLines(ctx, text, maxW) {
  const lines = [];
  let line = '';
  for (const w of text.split(' ')) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}
const CHEERS = new Set([...Object.values(STREAKS), 'Rest. Breathe.']);
const CORRECTIONS = new Set(Object.values(FEEDBACK));
/** The coach's face reacts to what it says: cheers smile, corrections shout. */
function coachMoodFor(text) {
  if (CHEERS.has(text) || /^(Workout complete|Done!)/.test(text)) return 'happy';
  if (CORRECTIONS.has(text)) return 'shout';
  return null;
}
function showCaption(text) {
  arenaCoach.talk(estimateDuration(text, voice.rate));
  const mood = coachMoodFor(text);
  if (mood) arenaCoach.express(mood, Math.max(1.2, estimateDuration(text, voice.rate) + 0.4));
  if (state.mode !== 'playing') return;
  captionUntil = clock.elapsedTime + Math.max(1.6, estimateDuration(text, voice.rate) + 0.6);
  caption.mesh.visible = true;
  caption.draw(text, (ctx, W, H) => {
    roundRect(ctx, 4, 4, W - 8, H - 8, 26, 'rgba(8,12,26,0.85)', '#ffe14d');
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
    ctx.font = 'bold 44px system-ui, sans-serif';
    const lines = wrapLines(ctx, text, W - 60);
    const lh = 50, y0 = H / 2 - (lines.length - 1) * lh / 2 + 15;
    lines.forEach((l, i) => ctx.fillText(l, W / 2, y0 + i * lh));
  });
}

const voice = new VoiceCoach({
  speak: (text, o) => audio.speak(text, o),
  clock: () => performance.now() / 1000,
  level: localStorage.getItem('questbox.voiceLevel') || 'full',
  rate: 1.1,
  onLine: (text) => showCaption(text),
});
audio.setVoice(localStorage.getItem('questbox.voiceName') || '');
let caller = null;      // WorkoutCaller for the running workout
let missRun = 0;        // consecutive misses (for a calm "find the beat" reminder)

/** Spoken correction, throttled per mistake type. */
function coachFeedback(key) {
  voice.say(FEEDBACK[key], { prio: PRIO.feedback, key: key.split('-')[0], cooldown: 7, expiresIn: 1 });
}

// ---------------------------------------------------------------- gloves
const gloveGeo = new THREE.SphereGeometry(1, 20, 14);
const cuffGeo = new THREE.CylinderGeometry(0.045, 0.05, 0.09, 16);
function makeGlove(hand) {
  const g = new THREE.Group();
  const fist = new THREE.Mesh(gloveGeo, hand === 'L' ? M.L : M.R);
  fist.scale.set(0.075, 0.07, 0.09);
  g.add(fist);
  const cuff = new THREE.Mesh(cuffGeo, M.white);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.z = 0.1;
  g.add(cuff);
  return g;
}

const gloves = {
  L: { hand: 'L', source: null, obj: null, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), valid: false },
  R: { hand: 'R', source: null, obj: null, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), valid: false },
};

for (let i = 0; i < 2; i++) {
  const grip = renderer.xr.getControllerGrip(i);
  grip.addEventListener('connected', (e) => {
    const hand = e.data.handedness === 'left' ? 'L' : 'R';
    grip.userData.hand = hand;
    gloves[hand].source = e.data;
    gloves[hand].obj = grip;
    gloves[hand].valid = false;
    if (!grip.userData.mesh) grip.userData.mesh = makeGlove(hand);
    grip.add(grip.userData.mesh);
  });
  grip.addEventListener('disconnected', () => {
    const hand = grip.userData.hand;
    if (hand && gloves[hand].obj === grip) { gloves[hand].obj = null; gloves[hand].source = null; }
    if (grip.userData.mesh) grip.remove(grip.userData.mesh);
  });
  scene.add(grip);
}

// Demo (desktop) gloves are driven by a bot directly in stage space
const demoGloves = { L: makeGlove('L'), R: makeGlove('R') };
demoGloves.L.visible = demoGloves.R.visible = false;
stage.add(demoGloves.L, demoGloves.R);

function haptic(hand, intensity, ms) {
  if (state.pc) { pc.rumble(hand, intensity * 0.8, ms); return; }
  const src = gloves[hand].source;
  try { src?.gamepad?.hapticActuators?.[0]?.pulse?.(intensity, ms); } catch { /* ignore */ }
}

// ---------------------------------------------------------------- head tracking helpers
const tmpV = new THREE.Vector3();
const headLocal = new THREE.Vector3();
// While presenting, three.js copies the XR head pose into `camera` every frame.
function viewCamera() { return camera; }
function updateHead() {
  viewCamera().getWorldPosition(tmpV);
  headLocal.copy(stage.worldToLocal(tmpV));
}

/** Put the stage under the player's feet, facing where they look. */
function calibrate() {
  const cam = viewCamera();
  const p = new THREE.Vector3();
  cam.getWorldPosition(p);
  const dir = new THREE.Vector3();
  cam.getWorldDirection(dir);
  stage.position.set(p.x, 0, p.z);
  stage.rotation.set(0, Math.atan2(-dir.x, -dir.z), 0);
  stage.updateMatrixWorld(true);
  state.height = THREE.MathUtils.clamp(p.y, 1.1, 2.1);
  layoutUI();
}

// ---------------------------------------------------------------- UI panels
const hud = new CanvasPanel(1.6, 0.42, 400);
const banner = new CanvasPanel(1.4, 0.35, 400);
const titlePanel = new CanvasPanel(1.2, 0.3, 800);
const resultsPanel = new CanvasPanel(1.0, 0.75, 800);
stage.add(hud.mesh, banner.mesh, titlePanel.mesh, resultsPanel.mesh);

let touchTuning = profile(localStorage.getItem(TOUCH_KEY));
let drill;
function touchMenu(message) {
  drill = null;
  showMenu();
  if (message) { titlePanel.mesh.visible = false; showBanner(message, 'Choose a workout'); }
}
function beginDrill() {
  drill = new TouchDrill();
  state.mode = 'tuning'; setVisible('tuning');
}
function tickDrill(dt) {
  const hand = drill.hand, g = gloves[hand];
  const tracked = g.valid && isController(g.source);
  const result = drill.sample(tracked ? dt : 0, -g.vel.z, g.vel.length());
  if (result) {
    touchTuning = result;
    localStorage.setItem(TOUCH_KEY, String(result.minSpeed));
    touchMenu(`Hit speed: ${result.minSpeed.toFixed(2)} m/s`);
  } else {
    const side = drill.hand === 'L' ? 'Left' : 'Right';
    showBanner(`${side} jab · ${drill.peaks.length + 1}/6`,
      !isController(gloves[drill.hand].source) ? 'Pick up both Touch controllers' : 'Hold guard still, then jab forward and return');
  }
}
const pads = []; // punchable buttons
function makePad(label, sub, color, action) {
  const panel = new CanvasPanel(0.32, 0.22, 1000);
  panel.draw(label + sub, (ctx, W, H) => {
    roundRect(ctx, 6, 6, W - 12, H - 12, 30, 'rgba(10,14,30,0.85)', color);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.fillText(label, W / 2, H * 0.42);
    ctx.font = '28px system-ui, sans-serif'; ctx.fillStyle = '#b8c4e0';
    ctx.fillText(sub, W / 2, H * 0.72);
  });
  stage.add(panel.mesh);
  const pad = { panel, action, w: 0.32, h: 0.22, group: null };
  pads.push(pad);
  return pad;
}

const menuPads = Object.values(WORKOUTS).map((w) => makePad(w.name, `${w.minutes} min · ${w.bpm} BPM`, '#3a6cff', () => startWorkout(w.id)));
const tunePad = makePad('TUNE', 'Touch punches', '#7dff8a', beginDrill);
const cancelPad = makePad('BACK', 'keep tuning', '#4da3ff', () => touchMenu());
const resetPad = makePad('RESET', 'default speed', '#ffe14d', () => {
  touchTuning = profile(null); localStorage.removeItem(TOUCH_KEY); touchMenu('Default hit speed');
});
const resultPads = [makePad('AGAIN', 'punch to restart', '#7dff8a', () => startWorkout(state.workoutId)),
  makePad('MENU', 'choose workout', '#4da3ff', () => showMenu())];
// leave VR from inside the headset (the Quest system menu isn't needed)
const exitPads = { menu: makePad('EXIT VR', 'back to browser', '#ff4d6a', () => exitXR()),
  results: makePad('EXIT VR', 'back to browser', '#ff4d6a', () => exitXR()) };
// in-workout pause menu (A/B/X/Y, the hip pad, or opening the Meta menu)
const pausePads = [
  makePad('RESUME', '3-2-1 then go', '#7dff8a', () => resumeFromMenu()),
  makePad('RESTART', 'same workout', '#ffe14d', () => { closePauseMenu(); startWorkout(state.workoutId); }),
  makePad('QUIT', 'choose workout', '#4da3ff', () => { closePauseMenu(); setPaused(false); showMenu(); }),
  makePad('EXIT VR', 'back to browser', '#ff4d6a', () => { closePauseMenu(); exitXR(); }),
];
const pausePanel = new CanvasPanel(1.0, 0.24, 800);
pausePanel.draw('paused', (ctx, W, H) => {
  roundRect(ctx, 4, 4, W - 8, H - 8, 30, 'rgba(10,14,30,0.85)', '#ffe14d');
  ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
  ctx.font = 'bold 90px system-ui, sans-serif';
  ctx.fillText('PAUSED', W / 2, H * 0.55);
  ctx.font = '36px system-ui, sans-serif'; ctx.fillStyle = '#b8c4e0';
  ctx.fillText('Punch a pad · A / B / X / Y resumes', W / 2, H * 0.86);
});
stage.add(pausePanel.mesh);
// small pad by the left hip: hold a glove on it to pause (works with hand tracking too)
const hipPad = new CanvasPanel(0.16, 0.16, 800);
const hipHold = new HoldPad(0.6);
function drawHipPad(fill) {
  hipPad.draw(`hip${Math.round(fill * 10)}`, (ctx, W, H) => {
    ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,14,30,0.75)'; ctx.fill();
    ctx.lineWidth = 10; ctx.strokeStyle = '#26324f'; ctx.stroke();
    if (fill > 0) { ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 6, -Math.PI / 2, -Math.PI / 2 + fill * Math.PI * 2); ctx.strokeStyle = '#ffe14d'; ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.fillRect(W * 0.36, H * 0.3, W * 0.09, H * 0.4); ctx.fillRect(W * 0.55, H * 0.3, W * 0.09, H * 0.4);
  });
}
drawHipPad(0);
hipPad.mesh.visible = false;
stage.add(hipPad.mesh);
const pauseButtons = new ButtonEdges();

function layoutUI() {
  const H = state.height;
  hud.mesh.position.set(0, H + 0.55, -3);
  hud.mesh.scale.setScalar(1.3);
  banner.mesh.position.set(0, H + 0.1, -2.2);
  titlePanel.mesh.position.set(0, H + 0.12, -1.1);
  resultsPanel.mesh.position.set(0, H + 0.12, -1.2);
  menuPads.forEach((p, i) => { p.panel.mesh.position.set((i - 1) * 0.38, H - 0.32, -0.5); p.panel.mesh.rotation.x = -0.35; });
  resultPads.forEach((p, i) => { p.panel.mesh.position.set((i - 0.5) * 0.42, H - 0.36, -0.5); p.panel.mesh.rotation.x = -0.35; });
  tunePad.panel.mesh.position.set(-0.2, H - 0.6, -0.45);
  cancelPad.panel.mesh.position.set(-0.2, H - 0.65, -0.42);
  resetPad.panel.mesh.position.set(0.2, H - 0.65, -0.42);
  exitPads.menu.panel.mesh.position.set(0.2, H - 0.6, -0.45); exitPads.menu.panel.mesh.rotation.x = -0.5;
  exitPads.results.panel.mesh.position.set(0, H - 0.64, -0.45); exitPads.results.panel.mesh.rotation.x = -0.5;
  pausePanel.mesh.position.set(0, H + 0.12, -1.1);
  pausePads.forEach((p, i) => { p.panel.mesh.position.set((i - 1.5) * 0.36, H - 0.32, -0.5); p.panel.mesh.rotation.x = -0.35; });
  // left hip, angled up toward the player – away from every target lane
  hipPad.mesh.position.set(-0.42, H - 0.78, -0.22); hipPad.mesh.rotation.set(-1.0, 0.5, 0);
}
layoutUI();

titlePanel.draw('title', (ctx, W, H) => {
  roundRect(ctx, 4, 4, W - 8, H - 8, 30, 'rgba(10,14,30,0.8)', '#3a6cff');
  ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
  ctx.font = 'bold 110px system-ui, sans-serif';
  ctx.fillText('QUESTBOX', W / 2, H * 0.5);
  ctx.font = '44px system-ui, sans-serif'; ctx.fillStyle = '#b8c4e0';
  ctx.fillText('Punch a workout below to start', W / 2, H * 0.78);
});

function setVisible(mode) {
  const menu = mode === 'menu', play = mode === 'playing', res = mode === 'results';
  titlePanel.mesh.visible = menu;
  menuPads.forEach((p) => { p.panel.mesh.visible = menu; });
  resultPads.forEach((p) => { p.panel.mesh.visible = res && !state.pc; });
  resultsPanel.mesh.visible = res;
  hud.mesh.visible = play;
  banner.mesh.visible = false;
  const xr = renderer.xr.isPresenting === true;
  tunePad.panel.mesh.visible = false; // refreshed each menu frame as controllers connect
  cancelPad.panel.mesh.visible = resetPad.panel.mesh.visible = mode === 'tuning';
  exitPads.menu.panel.mesh.visible = menu && xr;
  exitPads.results.panel.mesh.visible = res && xr;
  const pm = mode === 'paused';
  pausePanel.mesh.visible = pm;
  pausePads.forEach((p) => { p.panel.mesh.visible = pm; });
  pausePads[3].panel.mesh.visible = pm && xr;
  hipPad.mesh.visible = play && xr;
}

// ---------------------------------------------------------------- pause menu (VR)
function openPauseMenu() {
  if (state.mode !== 'playing' || state.pc || state.pauseMenu) return;
  state.resumeAt = null;
  setPaused(true);
  state.pauseMenu = true;
  state.menuArmedAt = clock.elapsedTime + 0.6; // the glove that paused can't instantly hit a pad
  setVisible('paused');
  voice.say('Paused.', { prio: PRIO.critical });
}

function closePauseMenu() {
  state.pauseMenu = false;
  state.resumeAt = null;
  setVisible(state.mode);
}

/** Close the menu and count 3-2-1 before the music and targets continue. */
function resumeFromMenu() {
  if (!state.pauseMenu) return;
  closePauseMenu();
  state.resumeAt = clock.elapsedTime + 3;
  voice.say('Three, two, one.', { prio: PRIO.critical });
}

function exitXR() {
  const s = renderer.xr.getSession?.();
  if (s) s.end().catch(() => {}); else exitPlay();
}

/** A/B/X/Y toggles the pause menu while presenting. */
function pollXRButtons() {
  if (renderer.xr.isPresenting !== true) return;
  const pressed = pauseButtons.update(['L', 'R'].map((h) => [h, gloves[h].source?.gamepad || null]));
  if (!pressed) return;
  if (state.pauseMenu) resumeFromMenu();
  else if (state.mode === 'playing' && !state.paused) openPauseMenu();
}

/** Hold a glove on the hip pad for 0.6 s to pause. */
function updateHipPad(now) {
  if (!hipPad.mesh.visible || state.paused) { hipHold.update(now, false); return; }
  let inside = false;
  for (const g of Object.values(gloves)) {
    if (!g.valid) continue;
    const local = hipPad.mesh.worldToLocal(stage.localToWorld(g.pos.clone()));
    if (Math.hypot(local.x, local.y) < 0.11 && Math.abs(local.z) < 0.12) inside = true;
  }
  if (hipHold.update(now, inside)) { haptic('L', 0.6, 60); openPauseMenu(); }
  drawHipPad(hipHold.progress(now));
}

function checkPads(now) {
  if (now < state.menuArmedAt) return;
  for (const pad of pads) {
    if (!pad.panel.mesh.visible) continue;
    const m = pad.panel.mesh;
    for (const g of Object.values(gloves)) {
      if (!g.valid) continue;
      const local = m.worldToLocal(stage.localToWorld(g.pos.clone()));
      if (Math.abs(local.x) < pad.w / 2 + 0.03 && Math.abs(local.y) < pad.h / 2 + 0.03 && Math.abs(local.z) < 0.09) {
        audio.ui();
        haptic(g.hand, 0.6, 40);
        state.menuArmedAt = now + 1.0;
        pad.action();
        return;
      }
    }
  }
}

// ---------------------------------------------------------------- objects
const toV3 = (p) => new THREE.Vector3(p.x, p.y, p.z);
function punchPos(ev) { return toV3(L.punchPos(ev, state.height)); }
function hitZ(ev) { return L.hitZ(ev, state.height); }

function spawn(ev) {
  const group = new THREE.Group();
  const base = toV3(L.basePos(ev, state.height));
  if (ev.type === 'punch') {
    group.add(new THREE.Mesh(G.orb, M[ev.hand]));
    const dir = requiredDirection(ev.kind, ev.hand);
    if (ev.kind === 'jab') {
      group.add(new THREE.Mesh(G.ring, M.white));
    } else {
      const cone = new THREE.Mesh(G.cone, M.white);
      // place cone on the side the glove comes from, pointing in punch direction
      cone.position.set(-dir.x * 0.22, -dir.y * 0.22, 0);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dir.x, dir.y, dir.z));
      group.add(cone);
    }
  } else if (ev.type === 'block') {
    group.add(new THREE.Mesh(G.shield, M.block));
  } else if (ev.type === 'duck') {
    const bar = new THREE.Mesh(G.bar, M.danger);
    bar.rotation.z = Math.PI / 2;
    group.add(bar);
  } else { // lean
    group.add(new THREE.Mesh(G.wall, M.danger));
  }
  group.position.copy(base);
  stage.add(group);
  state.objects.push({ ev, group, base, resolved: false, success: false, hinted: false });
  // the coach demonstrates the move so its impact lands on the same beat
  if (state.coachOn) arenaCoach.schedule(moveForEvent(ev), ev.time, Math.max(1, 0.55 / state.plan.beat));
}

function removeObj(o) {
  o.removed = true;
  stage.remove(o.group);
}

function feedback(text, color, pos) { popups.show(text, color, pos.clone().add(new THREE.Vector3(0, 0.18, 0))); }

function onSuccess(o, info, hand) {
  o.resolved = true; o.success = true;
  const p = o.group.position;
  if (o.ev.type === 'punch') {
    const r = scorer.punchHit(info.speed, info.timingError);
    const label = r.perfect ? 'PERFECT' : r.power ? 'POWER' : 'GOOD';
    if (r.perfect) arenaCoach.express('happy', 0.7);
    feedback(`${label} +${r.points}`, r.perfect ? CSS.perfect : r.power ? CSS.good : '#ffffff', p);
    sparks.burst(p, o.ev.hand === 'L' ? COLORS.L : COLORS.R, r.power ? 22 : 12);
    haptic(hand, r.power ? 1.0 : 0.6, r.power ? 70 : 40);
    audio.hit(r.power, r.perfect);
    removeObj(o);
    missRun = 0;
    if (STREAKS[scorer.combo]) voice.say(STREAKS[scorer.combo], { prio: PRIO.feedback, min: 'full', expiresIn: 1.5 });
  } else {
    missRun = 0;
    const r = scorer.defenseSuccess();
    const label = { block: 'BLOCKED', duck: 'DUCKED', lean: 'SLIPPED' }[o.ev.type];
    feedback(`${label} +${r.points}`, CSS.good, o.ev.type === 'block' ? p : new THREE.Vector3(0, state.height - 0.3, -0.8));
    if (o.ev.type === 'block') { sparks.burst(p, COLORS.block, 18); haptic('L', 0.7, 50); haptic('R', 0.7, 50); removeObj(o); }
    audio.hit(false, false);
  }
}

function onMiss(o, why) {
  o.resolved = true;
  scorer.miss();
  const where = o.ev.type === 'punch' || o.ev.type === 'block'
    ? o.group.position : new THREE.Vector3(0, state.height - 0.3, -0.8);
  feedback(why, CSS.bad, where);
  audio.miss();
  if (o.ev.type === 'duck' || o.ev.type === 'lean') { haptic('L', 1, 120); haptic('R', 1, 120); }
  if (o.ev.type === 'punch') o.group.children[0].material = M.dim; // greyed fly-by
  missRun++;
  if (o.ev.type !== 'punch') coachFeedback(o.ev.type);
  else if (missRun >= 3 && !o.hinted) { coachFeedback('misses'); missRun = 0; }
}

function updateObjects(t) {
  const plan = state.plan;
  // spawn upcoming
  while (state.nextEvent < plan.events.length && plan.events[state.nextEvent].time - t <= LOOKAHEAD) {
    spawn(plan.events[state.nextEvent++]);
  }
  const keep = [];
  for (const o of state.objects) {
    const ev = o.ev;
    const dtBeat = t - ev.time;
    o.group.position.z = o.base.z + SPEED * dtBeat;
    if (!o.resolved) {
      if (ev.type === 'punch') {
        for (const g of Object.values(gloves)) {
          if (!g.valid) continue;
          const r = evaluatePunch({ kind: ev.kind, hand: ev.hand, pos: o.group.position }, g, !state.demo && isController(g.source) ? touchTuning : undefined);
          if (r.hit) { onSuccess(o, { speed: r.speed, timingError: dtBeat }, g.hand); break; }
          if (r.reason === 'wrong-hand' && !o.hinted) { o.hinted = true; feedback(ev.hand === 'L' ? 'LEFT HAND' : 'RIGHT HAND', CSS[ev.hand], o.group.position); coachFeedback(`hand-${ev.hand}`); }
          if (r.reason === 'too-slow' && !o.hinted) { o.hinted = true; feedback('FASTER!', '#ffffff', o.group.position); coachFeedback('slow'); }
        }
        if (!o.resolved && dtBeat > MISS_AFTER) onMiss(o, 'MISS');
      } else if (dtBeat >= DEF_WINDOW[0]) {
        let ok = false;
        if (ev.type === 'block') ok = gloves.L.valid && gloves.R.valid && evaluateBlock(o.group.position, gloves.L.pos, gloves.R.pos);
        else if (ev.type === 'duck') ok = evaluateDuck(headLocal, state.height);
        else ok = evaluateLean(headLocal, ev.side);
        if (ok) onSuccess(o, {}, 'L');
        else if (dtBeat > DEF_WINDOW[1]) onMiss(o, ev.type === 'block' ? 'GUARD UP!' : 'OUCH!');
      }
    }
    const gone = o.removed || o.group.position.z > 1.5;
    if (gone) removeObj(o); else keep.push(o);
  }
  state.objects = keep;
}

function clearObjects() {
  state.objects.forEach(removeObj);
  state.objects = [];
}

// ---------------------------------------------------------------- PC mode (Joy-Con / keyboard)
// No hand positions on PC: actions are judged by timing (see pcjudge.js).
const pcAnim = { L: { t0: -9, target: new THREE.Vector3() }, R: { t0: -9, target: new THREE.Vector3() } };
const bodyAnim = { t0: -9, type: null, dir: null };
const pcCamBase = new THREE.Vector3();

function defaultPunchTarget(hand, kind) {
  return punchPos({ type: 'punch', hand, kind }).setZ(hitZ({ type: 'punch' }));
}

function animatePunch(hand, target) {
  pcAnim[hand].t0 = clock.elapsedTime;
  pcAnim[hand].target.copy(target);
}

function updateObjectsPC(t) {
  const plan = state.plan;
  while (state.nextEvent < plan.events.length && plan.events[state.nextEvent].time - t <= LOOKAHEAD) {
    spawn(plan.events[state.nextEvent++]);
  }
  const tNow = audio.songTimeAtPerf(performance.now());
  for (const a of state.actions.splice(0)) {
    if (a.type === 'punch') {
      const r = judgePunch(state.objects, a, { strictKind: a.source === 'keyboard' || pc.strictKind });
      animatePunch(a.hand, r.result === 'hit' ? r.obj.group.position : defaultPunchTarget(a.hand, a.kind));
      if (r.result === 'hit') onSuccess(r.obj, { speed: a.speed, timingError: r.dt }, a.hand);
      else if (r.obj && !r.obj.hinted) {
        r.obj.hinted = true;
        if (r.result === 'wrong-kind') { feedback(`${KIND_LABEL[r.obj.ev.kind]}!`, '#ffffff', r.obj.group.position); coachFeedback(`kind-${r.obj.ev.kind}`); }
        else { feedback(r.obj.ev.hand === 'L' ? 'LEFT HAND' : 'RIGHT HAND', CSS[r.obj.ev.hand], r.obj.group.position); coachFeedback(`hand-${r.obj.ev.hand}`); }
      }
    } else {
      bodyAnim.t0 = clock.elapsedTime; bodyAnim.type = a.type; bodyAnim.dir = a.dir;
      const r = judgeBody(state.objects, a);
      if (r.result === 'hit') onSuccess(r.obj, {}, 'L');
      else if (r.result === 'wrong-side' && !r.obj.hinted) { r.obj.hinted = true; feedback('OTHER WAY!', CSS.bad, new THREE.Vector3(0, state.height - 0.3, -0.8)); coachFeedback('lean'); }
    }
  }
  const held = pc.guardHeldFor(performance.now());
  const keep = [];
  for (const o of state.objects) {
    o.group.position.z = o.base.z + SPEED * (t - o.ev.time);
    if (!o.resolved) {
      if (o.ev.type === 'block' && blockOk(o.ev, tNow, held)) onSuccess(o, {}, 'L');
      else if (missDue(o.ev, tNow)) onMiss(o, o.ev.type === 'punch' ? 'MISS' : o.ev.type === 'block' ? 'GUARD UP!' : 'OUCH!');
    }
    if (o.removed || o.group.position.z > 1.5) removeObj(o); else keep.push(o);
  }
  state.objects = keep;
}

/** Animate the on-screen gloves and camera from PC actions. */
function updatePCVisuals(t) {
  const H = state.height;
  const now = clock.elapsedTime;
  const blockNear = state.objects.some((o) => o.ev.type === 'block' && !o.resolved && Math.abs(t - o.ev.time) < 0.35);
  const guarding = pc.guardHeldFor(performance.now()) > 0.05;
  for (const hand of ['L', 'R']) {
    const g = demoGloves[hand];
    const rest = blockNear && guarding ? new THREE.Vector3(hand === 'L' ? -0.08 : 0.08, H - 0.08, -0.3) : guardPos(hand);
    const p = (now - pcAnim[hand].t0) / 0.24;
    if (p >= 0 && p < 1) {
      const k = p < 0.35 ? Math.sin((p / 0.35) * Math.PI / 2) : 1 - (p - 0.35) / 0.65;
      g.position.copy(rest).lerp(pcAnim[hand].target, k);
    } else g.position.lerp(rest, 0.3);
  }
  const bp = (now - bodyAnim.t0) / 0.6;
  const bump = bp >= 0 && bp < 1 ? Math.sin(bp * Math.PI) : 0;
  camera.position.copy(pcCamBase);
  if (bodyAnim.type === 'duck') camera.position.y -= 0.28 * bump;
  if (bodyAnim.type === 'lean') camera.position.x += (bodyAnim.dir === 'R' ? 0.25 : -0.25) * bump;
}

pc.addEventListener('action', (e) => {
  if (!state.pc || state.mode !== 'playing' || state.paused) return;
  const a = e.detail;
  const t = audio.songTimeAtPerf(a.perf) - (a.source === 'joycon' ? JOYCON_LATENCY : 0);
  state.actions.push({ ...a, t });
});
pc.addEventListener('pause', () => {
  if (!state.pc || state.mode !== 'playing') return;
  setPaused(!state.paused);
  document.body.classList.toggle('paused', state.paused);
});

// ---------------------------------------------------------------- HUD
const fmt = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

function activity() { return state.speedSamples ? Math.min(1, (state.speedSum / state.speedSamples) / 1.6) : 0; }

function drawHud(t) {
  const plan = state.plan;
  const kcal = caloriesBurned(Math.max(0, t) / 60, state.weight, activity());
  const remain = plan.duration - t;
  const key = `${scorer.score}|${scorer.combo}|${Math.floor(remain)}|${Math.floor(kcal)}|${scorer.hits}|${scorer.misses}`;
  hud.draw(key, (ctx, W, H) => {
    roundRect(ctx, 4, 4, W - 8, H - 8, 28, 'rgba(8,12,26,0.75)', '#2a3a66');
    const cols = [['SCORE', String(scorer.score), '#fff'],
      ['COMBO', `${scorer.combo} ×${scorer.multiplier}`, scorer.multiplier > 1 ? CSS.perfect : '#fff'],
      ['ACC', `${Math.round(scorer.accuracy * 100)}%`, '#fff'],
      ['TIME', fmt(remain), '#fff']];
    const cw = (W - 40) / cols.length;
    ctx.textAlign = 'center';
    cols.forEach(([label, val, color], i) => {
      const x = 20 + cw * (i + 0.5);
      ctx.font = 'bold 24px system-ui'; ctx.fillStyle = '#8fa3cf'; ctx.fillText(label, x, 46);
      ctx.font = 'bold 44px system-ui'; ctx.fillStyle = color; ctx.fillText(val, x, 96);
    });
    ctx.font = 'bold 28px system-ui'; ctx.fillStyle = CSS.R;
    ctx.fillText(`${Math.floor(kcal)} kcal burned`, W / 2, 146);
  });
}

function showBanner(text, sub) {
  banner.mesh.visible = true;
  banner.draw(text + sub, (ctx, W, H) => {
    roundRect(ctx, 4, 4, W - 8, H - 8, 28, 'rgba(8,12,26,0.7)', '#3a6cff');
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    ctx.font = 'bold 64px system-ui'; ctx.fillText(text, W / 2, H * 0.5);
    ctx.font = '30px system-ui'; ctx.fillStyle = '#b8c4e0'; ctx.fillText(sub, W / 2, H * 0.82);
  });
}

function updateRounds(t) {
  const plan = state.plan;
  const beat = plan.beat;
  const workRounds = plan.rounds.filter((r) => r.type === 'work');
  const r = roundAt(plan.rounds, t);
  if (t < (workRounds[0]?.start ?? 0)) {
    const n = Math.ceil((workRounds[0].start - t) / (beat * 2));
    showBanner(n > 0 ? String(n) : 'GO!', 'Guard up · blue = left, orange = right');
  } else if (r && r.type === 'rest') {
    showBanner(`REST ${fmt(r.end - t)}`, 'Breathe · shake out your arms');
  } else if (r && r.type === 'work' && t - r.start < 1.2) {
    showBanner(`ROUND ${workRounds.indexOf(r) + 1}/${workRounds.length}`, 'FIGHT!');
  } else {
    banner.mesh.visible = false;
  }
  state.lastRound = r; // spoken round cues come from the WorkoutCaller (coachvoice.js)
}

// ---------------------------------------------------------------- flow
function showMenu() {
  audio.stopMusic();
  audio.stopSpeech();
  caller = null;
  state.pauseMenu = false; state.resumeAt = null;
  if (state.paused) setPaused(false);
  clearObjects();
  state.mode = 'menu';
  state.menuArmedAt = clock.elapsedTime + 0.8;
  setVisible('menu');
}

function startWorkout(id) {
  state.workoutId = id;
  localStorage.setItem('questbox.workout', id);
  if (state.pc) setupPCView(); else calibrate();
  clearObjects();
  scorer.reset();
  arenaCoach.clear();
  arenaCoach.setMood('focus');
  state.actions = [];
  state.pauseMenu = false; state.resumeAt = null;
  if (state.paused) setPaused(false);
  state.paused = false;
  pc.active = state.pc;
  document.body.classList.remove('paused');
  state.plan = generateWorkout(id, Date.now() % 100000);
  applyScenery(); // time of day follows the workout ('beach-auto')
  state.nextEvent = 0;
  state.speedSum = 0; state.speedSamples = 0;
  state.lastRound = null;
  state.mode = 'playing';
  setVisible('playing');
  missRun = 0;
  audio.stopSpeech();
  caller = new WorkoutCaller(state.plan, voice);
  audio.startMusic(state.plan.bpm, (st) => roundAt(state.plan.rounds, st)?.type === 'rest', 0.5);
}

function finishWorkout() {
  audio.stopMusic();
  pc.active = false;
  caller = null;
  voice.say(`Workout complete. ${Math.round(scorer.accuracy * 100)} percent accuracy. Great job!`, { prio: PRIO.critical });
  clearObjects();
  const w = WORKOUTS[state.workoutId];
  const kcal = caloriesBurned(state.plan.duration / 60, state.weight, activity());
  const key = `questbox.best.${w.id}`;
  const best = Number(localStorage.getItem(key)) || 0;
  const newBest = scorer.score > best;
  if (newBest) localStorage.setItem(key, String(scorer.score));
  const hist = JSON.parse(localStorage.getItem('questbox.history') || '[]');
  hist.unshift({ date: new Date().toISOString(), workout: w.id, score: scorer.score, accuracy: scorer.accuracy, kcal: Math.round(kcal), maxCombo: scorer.maxCombo });
  localStorage.setItem('questbox.history', JSON.stringify(hist.slice(0, 50)));
  state.result = { score: scorer.score, accuracy: scorer.accuracy, kcal, newBest, best: Math.max(best, scorer.score) };
  window.__questboxResult = { ...state.result, hits: scorer.hits, misses: scorer.misses, maxCombo: scorer.maxCombo };
  state.mode = 'results';
  state.menuArmedAt = clock.elapsedTime + 1.5;
  setVisible('results');
  resultsPanel.draw(`res${Date.now()}`, (ctx, W, H) => {
    roundRect(ctx, 4, 4, W - 8, H - 8, 34, 'rgba(8,12,26,0.85)', '#3a6cff');
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    ctx.font = 'bold 46px system-ui'; ctx.fillText(`${w.name} complete`, W / 2, 70);
    ctx.font = 'bold 110px system-ui'; ctx.fillStyle = CSS.perfect; ctx.fillText(grade(scorer.accuracy), W / 2, 185);
    ctx.textAlign = 'left'; ctx.font = '34px system-ui';
    const rows = [
      ['Score', `${scorer.score}${newBest ? '  ★ NEW BEST' : ''}`],
      ['Best', String(Math.max(best, scorer.score))],
      ['Accuracy', `${Math.round(scorer.accuracy * 100)}%  (${scorer.hits}/${scorer.total})`],
      ['Max combo', String(scorer.maxCombo)],
      ['Punches landed', `${scorer.punches}  (${scorer.perfects} perfect)`],
      ['Defence', String(scorer.defenses)],
      ['Calories (est.)', `${Math.round(kcal)} kcal`],
    ];
    rows.forEach(([a, b], i) => {
      ctx.fillStyle = '#8fa3cf'; ctx.fillText(a, 60, 260 + i * 48);
      ctx.fillStyle = '#fff'; ctx.fillText(b, 380, 260 + i * 48);
    });
  });
  document.dispatchEvent(new CustomEvent('questbox:results', { detail: window.__questboxResult }));
}

// ---------------------------------------------------------------- demo bot (desktop preview)
const demoHead = new THREE.Vector3();
function guardPos(hand) { return new THREE.Vector3(hand === 'L' ? -0.17 : 0.17, state.height - 0.25, -0.25); }

function updateDemo(t, dt) {
  const H = state.height;
  const targetHead = new THREE.Vector3(0, H, 0);
  for (const hand of ['L', 'R']) {
    const g = demoGloves[hand];
    let goal = guardPos(hand);
    let snap = false;
    for (const o of state.objects) {
      const ev = o.ev;
      if (o.resolved) continue;
      const dtb = t - ev.time;
      if (ev.type === 'punch' && ev.hand === hand && dtb > -0.14 && dtb < 0.1) {
        const p = Math.min(1, (dtb + 0.14) / 0.14);
        const d = requiredDirection(ev.kind, ev.hand);
        const hit = punchPos(ev); hit.z = hitZ(ev);
        goal = hit.addScaledVector(new THREE.Vector3(d.x, d.y, d.z), -0.32 * (1 - p));
        snap = true; break;
      }
      if (ev.type === 'block' && dtb > -0.35 && dtb < 0.15) {
        goal = new THREE.Vector3(hand === 'L' ? -0.08 : 0.08, H - 0.08, -0.3);
      }
    }
    if (snap) g.position.copy(goal); else g.position.lerp(goal, Math.min(1, dt * 12));
  }
  for (const o of state.objects) {
    const dtb = t - o.ev.time;
    if (dtb < -0.45 || dtb > 0.2) continue;
    if (o.ev.type === 'duck') targetHead.y = H - 0.3;
    if (o.ev.type === 'lean') targetHead.x = o.ev.side === 'L' ? 0.22 : -0.22;
  }
  demoHead.lerp(targetHead, Math.min(1, dt * 10));
  camera.position.copy(stage.localToWorld(demoHead.clone()));
}

// ---------------------------------------------------------------- per-frame glove sampling
function updateGloves(dt) {
  for (const hand of ['L', 'R']) {
    const g = gloves[hand];
    let obj = state.demo ? demoGloves[hand] : g.obj;
    if (!obj || (!state.demo && (!renderer.xr.isPresenting || obj.visible === false))) { g.valid = false; continue; }
    obj.getWorldPosition(tmpV);
    const local = stage.worldToLocal(tmpV);
    if (g.valid && dt > 0 && dt < 0.1) {
      const raw = local.clone().sub(g.prev).divideScalar(dt);
      g.vel.lerp(raw, 0.6);
    } else {
      g.vel.set(0, 0, 0);
    }
    g.prev.copy(local);
    g.pos.copy(local);
    g.valid = true;
    if (state.mode === 'playing') { state.speedSum += g.vel.length(); state.speedSamples++; }
  }
}

// ---------------------------------------------------------------- main loop
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (state.needCalibrate && renderer.xr.isPresenting) {
    viewCamera().getWorldPosition(tmpV);
    if (tmpV.y > 0.5) { state.needCalibrate = false; calibrate(); }
  }
  let t = 0;
  if (state.mode === 'playing') {
    t = audio.songTime();
    if (state.demo) updateDemo(t, dt);
    if (state.pc) updatePCVisuals(t);
  }
  arenaCoach.group.visible = state.coachOn && state.mode === 'playing';
  if (arenaCoach.group.visible) arenaCoach.update(t);
  if (beach.group.visible || rooftop?.group.visible) {
    let pulse = 0, rest = true;
    const playing = state.mode === 'playing' && !!state.plan && !state.paused;
    if (playing) {
      rest = roundAt(state.plan.rounds, t)?.type !== 'work';
      if (!rest) pulse = beatPulse(t, state.plan.beat);
    }
    const music = { pulse, rest, combo: scorer.combo, playing };
    if (beach.group.visible) beach.update(dt, clock.elapsedTime, music);
    else rooftop.update(dt, clock.elapsedTime, music);
  }
  updateHead();
  updateGloves(dt);
  if (state.mode === 'menu') tunePad.panel.mesh.visible = renderer.xr.isPresenting === true && (isController(gloves.L.source) || isController(gloves.R.source));
  if (state.mode === 'tuning') { tickDrill(dt); if (drill) checkPads(clock.elapsedTime); }
  if (state.mode === 'menu' || state.mode === 'results' || state.pauseMenu) checkPads(clock.elapsedTime);
  pollXRButtons();
  if (state.mode === 'playing') updateHipPad(clock.elapsedTime);
  if (state.resumeAt !== null && state.mode === 'playing') {
    const left = state.resumeAt - clock.elapsedTime;
    if (left <= 0) { state.resumeAt = null; banner.mesh.visible = false; setPaused(false); }
    else showBanner(String(Math.ceil(left)), 'Guard up');
  }
  if (caption.mesh.visible && (clock.elapsedTime > captionUntil || state.mode !== 'playing')) caption.mesh.visible = false;
  if (state.mode === 'playing' && !state.paused) {
    if (state.pc) updateObjectsPC(t); else updateObjects(t);
    caller?.update(t);
    updateRounds(t);
    drawHud(t);
    if (t >= state.plan.duration) finishWorkout();
  }
  popups.update(dt);
  sparks.update(dt);
  pcSetupTick?.();
  renderer.render(scene, camera);
}
applyScenery();
renderer.setAnimationLoop(frame);

// ---------------------------------------------------------------- session handling / DOM
function setPaused(p) {
  state.paused = p;
  if (p) { audio.suspend(); audio.stopSpeech(); } else audio.resume();
}

async function enterXR(kind) {
  audio.init();
  audio.resume();
  const sessionType = kind === 'ar' ? 'immersive-ar' : 'immersive-vr';
  const session = await navigator.xr.requestSession(sessionType, {
    requiredFeatures: ['local-floor'],
    optionalFeatures: ['hand-tracking'],
  });
  state.xrMode = kind;
  state.demo = false;
  state.pc = false;
  demoGloves.L.visible = demoGloves.R.visible = false;
  passthrough = kind === 'ar';
  applyScenery();
  await renderer.xr.setSession(session);
  // Meta button (short press) opens the system menu and blurs/hides our session:
  // pause and show the pause menu; the player resumes when ready (no surprise restart).
  session.addEventListener('visibilitychange', () => {
    if (session.visibilityState === 'visible') return;
    if (state.mode === 'tuning') touchMenu();
    if (state.mode === 'playing' && !state.pauseMenu) openPauseMenu();
    else if (state.pauseMenu) audio.suspend();
  });
  // Meta button (long press) recenters the view: re-anchor targets in front of the player.
  try {
    renderer.xr.getReferenceSpace()?.addEventListener?.('reset', () => { state.needCalibrate = true; if (state.mode === 'tuning') touchMenu(); });
  } catch { /* ignore */ }
  session.addEventListener('end', () => {
    audio.stopMusic();
    audio.stopSpeech();
    caller = null;
    state.pauseMenu = false; state.resumeAt = null; state.paused = false;
    pauseButtons.reset();
    clearObjects();
    state.mode = 'idle';
    setVisible('idle');
    passthrough = false;
    applyScenery();
    document.body.classList.remove('in-xr');
  });
  document.body.classList.add('in-xr');
  state.needCalibrate = true;
  showMenu();
}

function startDemo() {
  audio.init();
  audio.resume();
  state.demo = true;
  state.pc = false;
  state.xrMode = 'demo';
  demoGloves.L.visible = demoGloves.R.visible = true;
  camera.position.set(0, 1.6, 0);
  camera.rotation.set(-0.08, 0, 0);
  camera.updateMatrixWorld(true);
  demoHead.set(0, 1.6, 0);
  startWorkout(state.workoutId);
}

/** Fixed third-person view for PC play. */
function setupPCView() {
  stage.position.set(0, 0, 0);
  stage.rotation.set(0, 0, 0);
  stage.updateMatrixWorld(true);
  state.height = 1.6;
  layoutUI();
  pcCamBase.set(0, state.height + 0.2, 1.1);
  camera.position.copy(pcCamBase);
  camera.lookAt(0, state.height - 0.25, -2);
  camera.updateMatrixWorld(true);
}

function startPC() {
  audio.init();
  audio.resume();
  state.pc = true;
  state.demo = false;
  state.xrMode = 'pc';
  demoGloves.L.visible = demoGloves.R.visible = true;
  startWorkout(state.workoutId);
}

function exitPlay() {
  audio.stopMusic(); clearObjects();
  caller = null; voice.pending = null; audio.stopSpeech();
  state.pauseMenu = false; state.resumeAt = null;
  state.mode = 'idle'; state.demo = false; state.pc = false; pc.active = false;
  setPaused(false);
  setVisible('idle'); demoGloves.L.visible = demoGloves.R.visible = false;
  camera.position.set(0, 1.6, 0); camera.rotation.set(0, 0, 0);
  document.body.classList.remove('in-demo', 'paused', 'show-results', 'pc-play');
}

// expose for automation / debugging
window.questbox = { state, scorer, startDemo, startPC, startWorkout, showMenu, setPaused, exitPlay, audio, pc, voice,
  openPauseMenu, resumeFromMenu, pausePads, exitPads, gloves, renderer, setScenery, get rooftop() { return rooftop; }, beach };

document.addEventListener('visibilitychange', () => {
  if (state.mode !== 'playing') return;
  if (state.demo) setPaused(document.hidden);
  else if (state.pc && document.hidden) { setPaused(true); document.body.classList.add('paused'); } // resume with Esc/P/+
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/** Change the VR scenery setting (saved in the browser). */
function setScenery(value) {
  sceneryPref = SCENERIES.includes(value) ? value : 'beach-auto';
  localStorage.setItem('questbox.scenery', sceneryPref);
  applyScenery();
}

// DOM wiring
const $ = (id) => document.getElementById(id);
function initDom() {
  const list = $('workouts');
  if (!list) return;
  for (const w of Object.values(WORKOUTS)) {
    const best = Number(localStorage.getItem(`questbox.best.${w.id}`)) || 0;
    const el = document.createElement('label');
    el.className = 'card';
    el.innerHTML = `<input type="radio" name="workout" value="${w.id}" ${w.id === state.workoutId ? 'checked' : ''}>
      <b>${w.name}</b><span>${w.minutes} min · ${w.bpm} BPM · ${w.work}s rounds / ${w.rest}s rest</span>
      <small>Best: ${best}</small>`;
    el.querySelector('input').addEventListener('change', () => { state.workoutId = w.id; localStorage.setItem('questbox.workout', w.id); applyScenery(); });
    list.appendChild(el);
  }
  const scenery = $('scenery');
  if (scenery) {
    scenery.value = sceneryPref;
    scenery.addEventListener('change', () => setScenery(scenery.value));
  }
  const weight = $('weight');
  weight.value = state.weight;
  weight.addEventListener('change', () => {
    state.weight = THREE.MathUtils.clamp(Number(weight.value) || 70, 30, 250);
    weight.value = state.weight;
    localStorage.setItem('questbox.weight', String(state.weight));
  });
  const msg = $('status');
  const arBtn = $('enter-ar'), vrBtn = $('enter-vr'), demoBtn = $('demo');
  arBtn.disabled = vrBtn.disabled = true;
  if (navigator.xr) {
    navigator.xr.isSessionSupported('immersive-ar').then((ok) => { arBtn.disabled = !ok; }).catch(() => {});
    navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
      vrBtn.disabled = !ok;
      if (!ok) msg.textContent = 'WebXR VR not available here – open this page in the Meta Quest Browser, or use "Play on PC" with Joy-Cons or the keyboard.';
    }).catch(() => {});
  } else {
    msg.textContent = window.isSecureContext ? 'WebXR not supported in this browser – open in the Meta Quest Browser.' : 'WebXR requires HTTPS (or localhost).';
  }
  const guard = (fn) => () => fn().catch((e) => { msg.textContent = `Could not start XR: ${e.message}`; });
  arBtn.addEventListener('click', guard(() => enterXR('ar')));
  vrBtn.addEventListener('click', guard(() => enterXR('vr')));
  demoBtn.addEventListener('click', () => { document.body.classList.add('in-demo'); startDemo(); });
  $('exit-demo')?.addEventListener('click', () => exitPlay());
  const coachOn = $('coach-on');
  if (coachOn) {
    coachOn.checked = state.coachOn;
    coachOn.addEventListener('change', () => { state.coachOn = coachOn.checked; localStorage.setItem('questbox.coach', state.coachOn ? '1' : '0'); });
  }
  initLearnDom();
  initVoiceDom();
  document.addEventListener('questbox:results', () => {
    if (state.demo) setTimeout(() => { if (state.mode === 'results' && state.demo) exitPlay(); }, 6000);
    if (state.pc) document.body.classList.add('show-results');
  });
  initPCDom();
}

// ---------------------------------------------------------------- PC setup screen
function initPCDom() {
  const setup = $('pc-setup');
  if (!setup) return;
  const show = (el, on) => { if (el) el.hidden = !on; };
  const main = $('main-panel');
  const jcSec = $('jc-section'), kbSec = $('kb-section');
  const startBtn = $('pc-start'), jcStatus = $('jc-status'), calStatus = $('cal-status');
  const calBtn = $('jc-calibrate'), connectBtn = $('jc-connect'), strict = $('strict');

  function refresh() {
    const dev = (s) => pc.devices[s] ? `${s} ✔ (battery ${pc.devices[s].battery}/8)` : `${s} – not connected`;
    jcStatus.textContent = `${dev('L')} · ${dev('R')}`;
    calBtn.disabled = !pc.bothConnected;
    if (!pc.calibrator) calStatus.textContent = pc.calibrated ? 'Calibrated ✔ (recalibrate if you change grip)' : 'Not calibrated yet';
    startBtn.disabled = !pc.ready;
  }

  $('open-pc').addEventListener('click', () => {
    audio.init();
    show(main, false); show(setup, true);
    if (!pc.hidSupported) $('jc-unsupported').hidden = false;
    pc.reconnectGranted().then(refresh).catch(() => {});
    refresh();
  });
  $('pc-back').addEventListener('click', () => {
    pc.cancelCalibration();
    if (pc.sparring) { pc.cancelSparring(); $('jc-spar').textContent = 'Sparring tune-up (~25 s)'; show($('spar-box'), false); }
    show(setup, false); show(main, true);
  });
  $('pc-joycon').addEventListener('click', () => { pc.setMode('joycon'); show(jcSec, true); show(kbSec, false); refresh(); });
  $('pc-keyboard').addEventListener('click', () => { pc.setMode('keyboard'); show(kbSec, true); show(jcSec, false); refresh(); });
  $('pc-joycon').disabled = !pc.hidSupported;
  connectBtn.addEventListener('click', () => pc.connect().then(refresh).catch((e) => { jcStatus.textContent = `Could not connect: ${e.message}`; }));
  calBtn.addEventListener('click', () => { pc.startCalibration(); refresh(); });
  strict.checked = pc.strictKind;
  strict.addEventListener('change', () => { pc.strictKind = strict.checked; localStorage.setItem('questbox.strictKind', strict.checked ? '1' : '0'); });
  pc.addEventListener('status', refresh);
  pc.addEventListener('calibrated', refresh);
  startBtn.addEventListener('click', () => {
    if (!pc.ready) return;
    document.body.classList.add('in-demo', 'pc-play');
    startPC();
  });
  $('res-again').addEventListener('click', () => { document.body.classList.remove('show-results'); startWorkout(state.workoutId); });
  $('res-menu').addEventListener('click', () => { exitPlay(); });

  // ---- sparring tune-up: coach shows each punch, we measure how hard you really punch
  const sparBtn = $('jc-spar'), sparBox = $('spar-box'), sparStatus = $('spar-status');
  const sparPrompt = $('spar-prompt'), sparFb = $('spar-feedback');
  let sparViewer = null;
  const KIND_NAME = { jab: 'JAB', hook: 'HOOK', uppercut: 'UPPERCUT' };
  const refreshSpar = () => { if (sparBtn) sparBtn.disabled = !(pc.bothConnected && pc.calibrated) || !!pc.calibrator; };
  sparBtn?.addEventListener('click', () => {
    if (pc.sparring) { pc.cancelSparring(); sparBtn.textContent = 'Sparring tune-up (~25 s)'; show(sparBox, false); return; }
    try { pc.startSparring(); } catch (e) { sparStatus.textContent = e.message; return; }
    sparBtn.textContent = 'Stop sparring';
    show(sparBox, true);
    sparPrompt.textContent = 'Hold your guard still…'; sparPrompt.className = 'spar-prompt';
    sparFb.textContent = 'Then throw each punch the coach shows, at your normal workout effort.';
    if (!sparViewer) { try { sparViewer = new CoachViewer($('spar-coach')); } catch { sparViewer = null; } }
    sparViewer?.loop('guard', 1);
    voice.say('Hold your guard still. Then throw each punch I show you.', { prio: PRIO.critical });
  });
  pc.addEventListener('sparprompt', (e) => {
    const p = e.detail;
    const name = moveForEvent({ type: 'punch', hand: p.hand, kind: p.kind });
    sparPrompt.textContent = `${p.hand === 'L' ? 'LEFT' : 'RIGHT'} ${KIND_NAME[p.kind] || p.kind}`;
    sparPrompt.className = `spar-prompt ${p.hand}`;
    sparFb.textContent = '';
    audio.ui?.();
    sparViewer?.demo(name, 1.4);
    voice.say(`${p.hand === 'L' ? 'Left' : 'Right'} ${p.kind}!`, { prio: PRIO.critical });
  });
  pc.addEventListener('sparhit', (e) => {
    const { punch, kindOk } = e.detail;
    sparFb.textContent = `✔ ${punch.peak.toFixed(2)} g · ${punch.speed.toFixed(1)} m/s${kindOk ? '' : ` (read as ${punch.kind || 'unclear'})`}`;
  });
  pc.addEventListener('sparred', (e) => {
    const r = e.detail;
    sparBtn.textContent = 'Sparring tune-up (~25 s)';
    sparViewer?.stop();
    show(sparBox, false);
    voice.say(r.tuning ? `Done! ${r.detected} of ${r.total} punches counted. Your thresholds are set.`
      : `Only ${r.detected} punches counted. Let's try again with a bit more snap.`, { prio: PRIO.critical });
    if (!r.tuning) {
      sparStatus.textContent = `Only ${r.detected}/${r.total} punches registered – not enough to tune. Try again with a little more snap, or raise the sensitivity slider.`;
    } else {
      const kindPct = r.detected ? Math.round(r.kindCorrect / r.detected * 100) : 0;
      sparStatus.textContent = `Tuned ✔ ${r.detected}/${r.total} punches · typical ${r.medianPeak.toFixed(2)} g · start threshold now ${r.tuning.punchOnset.toFixed(2)} g`
        + ` · punch type recognised ${kindPct}%${kindPct >= 85 ? ' – you could switch on "strict punch type".' : ''}`;
    }
    refreshSpar();
  });

  // ---- sensitivity slider + reset
  const sens = $('sens'), sensVal = $('sens-val');
  if (sens) {
    sens.value = String(pc.sensitivity);
    const label = () => { sensVal.textContent = `${Number(sens.value).toFixed(2)}× (start ${pc.tuning.punchOnset.toFixed(2)} g)`; };
    sens.addEventListener('input', () => { pc.setSensitivity(Number(sens.value)); label(); });
    label();
    $('tune-reset')?.addEventListener('click', () => { pc.resetTuning(); pc.setSensitivity(1); sens.value = '1'; label(); sparStatus.textContent = 'Personal tuning cleared – using defaults.'; });
  }
  pc.addEventListener('status', refreshSpar);
  pc.addEventListener('calibrated', refreshSpar);
  refreshSpar();

  // live meters + calibration progress (driven from the render loop, ~10 Hz)
  let lastTick = 0;
  pcSetupTick = () => {
    if (setup.hidden || performance.now() - lastTick < 100) return;
    lastTick = performance.now();
    for (const s of ['L', 'R']) {
      const m = $(`meter-${s}`);
      if (m) m.style.width = `${Math.min(100, pc.level(s) / 4 * 100)}%`;
    }
    if (pc.calibrator) {
      calStatus.textContent = pc.calibrator.message;
      $('cal-progress').style.width = `${Math.round(pc.calibrator.progress * 100)}%`;
    } else $('cal-progress').style.width = pc.calibrated ? '100%' : '0%';
    const ss = pc.sparState;
    if (ss && $('spar-progress')) $('spar-progress').style.width = `${Math.round(ss.progress * 100)}%`;
    const lp = pc.lastPunch, lpEl = $('last-punch');
    if (lpEl) lpEl.textContent = lp ? `Last punch: ${lp.hand === 'L' ? 'left' : 'right'} ${lp.kind || '(type unclear)'} · peak ${lp.peak.toFixed(2)} g · ${lp.speed.toFixed(1)} m/s`
      + ` · needs ≥ ${pc.tuning.punchOnset.toFixed(2)} g` : 'Throw a punch to see its strength here.';
  };
}

// ---------------------------------------------------------------- Learn the moves (coach)
function initLearnDom() {
  const panel = $('learn-panel'), main = $('main-panel');
  if (!panel || !$('open-learn')) return;
  let viewer = null;
  let current = LESSONS[0];
  const speed = $('learn-speed');
  // read a lesson aloud line by line (short utterances: some network voices stop after ~15 s)
  let readToken = 0;
  const spoken = (s) => s.replace(/\s*\([^)]*\)/g, '').replace(/–/g, ',').replace(/°/g, ' degrees');
  const readAloud = (lines) => {
    const token = ++readToken;
    const next = (i) => {
      if (token !== readToken || i >= lines.length || voice.level === 'off') return;
      viewer?.coach.talk(estimateDuration(spoken(lines[i]), 1.0));
      audio.speak(spoken(lines[i]), { interrupt: i === 0, rate: 1.0, onEnd: () => setTimeout(() => next(i + 1), 250) });
    };
    next(0);
  };
  const stopReading = () => { readToken++; audio.stopSpeech(); };
  $('learn-speak')?.addEventListener('click', () => readAloud([current.title, current.what, ...current.tips]));
  const select = (lesson) => {
    if (current !== lesson && voice.level !== 'off') readAloud([lesson.title, lesson.what]);
    current = lesson;
    $('learn-title').textContent = lesson.title;
    $('learn-what').textContent = lesson.what;
    const ul = $('learn-tips');
    ul.innerHTML = '';
    for (const tip of lesson.tips) { const li = document.createElement('li'); li.textContent = tip; ul.appendChild(li); }
    for (const b of $('learn-moves').children) b.classList.toggle('sel', b.dataset.id === lesson.id);
    viewer?.loop(lesson.id, Number(speed.value));
  };
  const moves = $('learn-moves');
  for (const l of LESSONS) {
    const b = document.createElement('button');
    b.className = 'alt'; b.dataset.id = l.id; b.textContent = l.title;
    b.addEventListener('click', () => select(l));
    moves.appendChild(b);
  }
  // mirror-image variants for the one-sided lessons
  for (const [id, title] of [['uppercut-R', 'Rear uppercut'], ['slip-L', 'Slip (other side)']]) {
    const base = LESSONS.find((l) => l.id.split('-')[0] === id.split('-')[0]);
    const b = document.createElement('button');
    b.className = 'alt'; b.dataset.id = id; b.textContent = title;
    b.addEventListener('click', () => select({ ...base, id, title }));
    moves.appendChild(b);
  }
  speed.addEventListener('input', () => viewer?.loop(current.id, Number(speed.value)));
  $('open-learn').addEventListener('click', () => {
    main.hidden = true; panel.hidden = false;
    if (!viewer) { try { viewer = new CoachViewer($('learn-canvas')); } catch { viewer = null; } }
    select(current);
  });
  $('learn-back').addEventListener('click', () => { stopReading(); viewer?.stop(); panel.hidden = true; main.hidden = false; });
}

// ---------------------------------------------------------------- coach voice settings
function initVoiceDom() {
  const level = $('voice-level'), pick = $('voice-name'), status = $('voice-status');
  if (!level) return;
  level.value = voice.level;
  level.addEventListener('change', () => { voice.setLevel(level.value); localStorage.setItem('questbox.voiceLevel', level.value); if (level.value === 'off') audio.stopSpeech(); });
  const fill = () => {
    const vs = audio.speechVoices();
    const saved = localStorage.getItem('questbox.voiceName') || '';
    pick.innerHTML = '';
    const auto = document.createElement('option'); auto.value = ''; auto.textContent = 'Automatic';
    pick.appendChild(auto);
    for (const v of vs) {
      const o = document.createElement('option'); o.value = v.name; o.textContent = `${v.name} (${v.lang})`;
      pick.appendChild(o);
    }
    pick.value = vs.some((v) => v.name === saved) ? saved : '';
    if (!audio.speechSupported) status.textContent = 'This browser has no speech synthesis – the coach\'s lines are shown as captions above the coach instead.';
    else if (!vs.length) status.textContent = 'No speech voices found yet – if none appear, captions are shown instead.';
    else status.textContent = `${vs.length} voice${vs.length > 1 ? 's' : ''} available.`;
  };
  pick.addEventListener('change', () => { audio.setVoice(pick.value); localStorage.setItem('questbox.voiceName', pick.value); });
  if (audio.speechSupported) {
    try { globalThis.speechSynthesis.addEventListener?.('voiceschanged', fill); } catch { /* ignore */ }
  }
  fill();
  $('voice-test')?.addEventListener('click', () => {
    audio.init();
    if (!audio.speechSupported) { fill(); return; }
    status.textContent = 'Speaking…';
    audio.speak("Hi, I'm your coach. Jab, cross, left hook!", { interrupt: true,
      onEnd: () => { status.textContent = 'Done. Heard nothing? This browser has no usable voice – the coach\'s lines are shown as captions in-game.'; } });
  });
}
let pcSetupTick = null;
setVisible('idle');
initDom();
