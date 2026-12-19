// Three.js rendering of the animated coach (see coachpose.js for the animation logic).
import * as THREE from 'three';
import { CoachTimeline, solveSkeleton, samplePose, MOVES, moveDuration } from './coachpose.js';

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpD = new THREE.Vector3();

function limb(radius, mat) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.9, 1, 12), mat);
  return m;
}

/** Place a unit-height cylinder between two points. */
function stretch(mesh, a, b) {
  tmpA.set(a[0], a[1], a[2]); tmpB.set(b[0], b[1], b[2]);
  tmpD.subVectors(tmpB, tmpA);
  const l = tmpD.length() || 1e-3;
  mesh.position.copy(tmpA).addScaledVector(tmpD, 0.5);
  mesh.scale.set(1, l, 1);
  mesh.quaternion.setFromUnitVectors(UP, tmpD.multiplyScalar(1 / l));
}

export class Coach {
  constructor({ colorL = 0x2f8bff, colorR = 0xff7a1a } = {}) {
    this.group = new THREE.Group();
    this.timeline = new CoachTimeline();
    const skin = new THREE.MeshStandardMaterial({ color: 0xc89070, roughness: 0.7 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0x1e2a48, roughness: 0.8 });
    const shorts = new THREE.MeshStandardMaterial({ color: 0xd03040, roughness: 0.8 });
    const gloveMat = { L: new THREE.MeshStandardMaterial({ color: colorL, emissive: colorL, emissiveIntensity: 0.35 }),
      R: new THREE.MeshStandardMaterial({ color: colorR, emissive: colorR, emissiveIntensity: 0.35 }) };
    this.torso = limb(0.15, shirt);
    this.pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.2), shorts);
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), skin);
    this.neck = limb(0.045, skin);
    this.parts = { upper: {}, fore: {}, glove: {}, thigh: {}, shin: {}, shoulderBall: {} };
    for (const s of ['L', 'R']) {
      this.parts.upper[s] = limb(0.05, skin);
      this.parts.fore[s] = limb(0.042, skin);
      this.parts.glove[s] = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), gloveMat[s]);
      this.parts.thigh[s] = limb(0.075, shorts);
      this.parts.shin[s] = limb(0.055, skin);
      this.parts.shoulderBall[s] = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), shirt);
    }
    this.group.add(this.torso, this.pelvis, this.head, this.neck);
    for (const k of Object.keys(this.parts)) for (const s of ['L', 'R']) this.group.add(this.parts[k][s]);
    this.current = 'guard';
    this.update(0);
  }

  /** Show a pose (output of samplePose / CoachTimeline). */
  setPose(pose) {
    const j = solveSkeleton(pose);
    stretch(this.torso, j.hip, j.chest);
    this.pelvis.position.set(j.hip[0], j.hip[1], j.hip[2]);
    stretch(this.neck, j.chest, j.head);
    this.head.position.set(j.head[0], j.head[1], j.head[2]);
    for (const s of ['L', 'R']) {
      stretch(this.parts.upper[s], j.shoulder[s], j.elbow[s]);
      stretch(this.parts.fore[s], j.elbow[s], j.glove[s]);
      this.parts.glove[s].position.set(j.glove[s][0], j.glove[s][1], j.glove[s][2]);
      this.parts.shoulderBall[s].position.set(j.shoulder[s][0], j.shoulder[s][1], j.shoulder[s][2]);
      stretch(this.parts.thigh[s], [j.hip[0] + (s === 'L' ? -0.1 : 0.1), j.hip[1], j.hip[2]], j.knee[s]);
      stretch(this.parts.shin[s], j.knee[s], j.foot[s]);
    }
  }

  /** Advance the shadow-boxing timeline to `now` (any clock, e.g. song time). */
  update(now) {
    const { name, pose } = this.timeline.evaluate(now);
    this.current = name;
    this.setPose(pose);
  }

  /** Queue a move so its impact lands at `impactTime` on the same clock passed to update(). */
  schedule(name, impactTime, speed = 1) { this.timeline.schedule(name, impactTime, speed); }
  clear() { this.timeline.clear(); }
}

/**
 * Stand-alone coach in its own small canvas (Learn screen, sparring prompts).
 * loop(name, speed) repeats one move; demo(name) plays it once on demand.
 */
export class CoachViewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(canvas.width, canvas.height, false);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xdde6ff, 0x303040, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(1.5, 3, 3);
    this.scene.add(key);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32), new THREE.MeshStandardMaterial({ color: 0x1a2340 }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    this.camera = new THREE.PerspectiveCamera(32, canvas.width / canvas.height, 0.1, 20);
    this.camera.position.set(0.55, 1.35, 3.1);
    this.camera.lookAt(0, 1.0, 0);
    this.coach = new Coach();
    this.scene.add(this.coach.group);
    this.mode = null;
    this.name = 'guard';
    this.speed = 0.5;
    this.t0 = performance.now() / 1000;
    this.running = false;
    this._tick = () => this._frame();
  }

  start() { if (!this.running) { this.running = true; requestAnimationFrame(this._tick); } }
  stop() { this.running = false; }

  /** Repeat a move with a pause in between (Learn screen). */
  loop(name, speed = this.speed) { this.mode = 'loop'; this.name = name; this.speed = speed; this.t0 = performance.now() / 1000; this.start(); }

  /** Play a move once, right now (sparring prompt). */
  demo(name, speed = 1) {
    this.mode = 'once'; this.name = name; this.speed = speed;
    this.coach.clear();
    const now = performance.now() / 1000;
    this.coach.schedule(name, now + (MOVES[name]?.impact || 0) / speed, speed);
    this.start();
  }

  _frame() {
    if (!this.running) return;
    const now = performance.now() / 1000;
    if (this.mode === 'loop') {
      const move = MOVES[this.name];
      const period = moveDuration(move) / this.speed + 0.8;
      const local = ((now - this.t0) % period) * this.speed;
      this.coach.setPose(samplePose(move, local));
    } else {
      this.coach.update(now);
    }
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(this._tick);
  }
}

/** Short coaching notes shown on the Learn screen. */
export const LESSONS = [
  { id: 'jab-L', title: 'Jab (1)', what: 'Lead-hand (left) straight punch. Your fastest, most-used punch: measures distance and sets up everything else.',
    tips: ['Extend the lead arm straight out from your chin – no loop.', 'Turn the fist so the palm faces down at full extension.',
      'Keep the elbow in line behind the fist, not flared out.', 'Snap it straight back to guard – fast out, fast back.',
      'Rear hand stays glued to your face.'] },
  { id: 'cross-R', title: 'Cross (2)', what: 'Rear-hand (right) straight punch – your power shot, usually right after the jab (the "1-2").',
    tips: ['Push off and pivot the rear foot ("squash a bug").', 'Turn hips and shoulders so the rear shoulder comes through.',
      'Punch in a straight line, palm turning down at impact.', 'Don\'t lean or lunge forward – rotate instead.', 'Lead hand stays up the whole time.'] },
  { id: 'hook-L', title: 'Hook (3 / 4)', what: 'A curved punch that travels in a short horizontal arc from the side. Left hook sweeps to the right, right hook sweeps to the left.',
    tips: ['Elbow bent about 90°, raised to roughly shoulder height.', 'Pivot the foot on the punching side and rotate the hips – the arm just carries the force.',
      'Keep the arc tight – it is not a wide swing, and don\'t wind up first.', 'Keep the other hand home on your face and bring the fist straight back.'] },
  { id: 'hook-R', title: 'Rear hook (4)', what: 'Same as the lead hook with the right hand: heavier but slower. In QuestBox the arrow shows the swing direction.',
    tips: ['Rotate the rear foot and hip hard.', 'Elbow bent and level with the fist.', 'Recover to guard immediately.'] },
  { id: 'uppercut-L', title: 'Uppercut (5 / 6)', what: 'A rising punch up the middle – you already know this one!',
    tips: ['Small dip in the knees, not a bow at the waist.', 'Drive up through the legs with the palm facing you.',
      'Elbow stays tight to the ribs on the way up.', 'Keep it short and the chin covered.'] },
  { id: 'block', title: 'Block', what: 'Purple shield: bring both gloves up in front of your face and hold them still.',
    tips: ['Gloves at your forehead/cheeks, elbows tucked.', 'Chin down, eyes over the gloves.'] },
  { id: 'duck', title: 'Duck', what: 'Red bar: drop under it by bending your knees.',
    tips: ['Squat with the legs – keep your back fairly straight.', 'Guard stays up while you go down.'] },
  { id: 'slip-R', title: 'Slip', what: 'Red wall: move your head to the open side to evade a straight punch.',
    tips: ['Shift your weight and head sideways a few centimetres – small and quick.', 'Keep your eyes forward and hands up, then come back to centre.'] },
];
