// Three.js rendering of the animated coach ("Coach Kai", see coachmodel.js for the character
// and coachpose.js for the animation logic).
import * as THREE from 'three';
import { CoachTimeline, solveSkeleton, samplePose, MOVES, moveDuration } from './coachpose.js';
import { buildCoachModel, poseCoach, FaceAnimator } from './coachmodel.js';

const MODEL_CACHE = new Map(); // geometry arrays are shared between coaches with the same gloves

export class Coach {
  constructor({ colorL = 0x2f8bff, colorR = 0xff7a1a } = {}) {
    this.group = new THREE.Group();
    this.timeline = new CoachTimeline();
    const key = `${colorL}|${colorR}`;
    if (!MODEL_CACHE.has(key)) MODEL_CACHE.set(key, buildCoachModel({ colorL, colorR }));
    const m = MODEL_CACHE.get(key);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(m.colors, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(m.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinWeight, 4));
    geo.setIndex(new THREE.BufferAttribute(m.index, 1));
    // Flat rig: every bone is a direct child of the mesh and is posed in coach space.
    this.bones = m.bones.map((b) => {
      const bone = new THREE.Bone();
      bone.name = b.name;
      bone.position.set(b.rest[0], b.rest[1], b.rest[2]);
      bone.quaternion.set(b.restQ[0], b.restQ[1], b.restQ[2], b.restQ[3]);
      return bone;
    });
    const inverses = m.bones.map((b) => new THREE.Matrix4().compose(
      new THREE.Vector3(b.rest[0], b.rest[1], b.rest[2]),
      new THREE.Quaternion(b.restQ[0], b.restQ[1], b.restQ[2], b.restQ[3]),
      new THREE.Vector3(1, 1, 1)).invert());
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
    this.mesh = new THREE.SkinnedMesh(geo, mat);
    for (const bone of this.bones) this.mesh.add(bone);
    this.mesh.bind(new THREE.Skeleton(this.bones, inverses), new THREE.Matrix4());
    this.mesh.frustumCulled = false; // skinned bounds move with the pose
    this.mesh.name = 'coach';
    this.group.add(this.mesh);
    this.faceAnim = new FaceAnimator();
    this.clock = () => (globalThis.performance?.now?.() ?? Date.now()) / 1000;
    this.current = 'guard';
    this.update(0);
  }

  /** Show a pose (output of samplePose / CoachTimeline). */
  setPose(pose) {
    const j = solveSkeleton(pose);
    const T = poseCoach(j, pose, this.faceAnim.update(this.clock()));
    this.lastJoints = j;
    for (let i = 0; i < T.length; i++) {
      const b = this.bones[i], t = T[i];
      b.position.set(t.p[0], t.p[1], t.p[2]);
      b.quaternion.set(t.q[0], t.q[1], t.q[2], t.q[3]);
      b.scale.set(t.s[0], t.s[1], t.s[2]);
    }
  }

  /** Facial expression for a few seconds: 'happy' | 'focus' | 'shout' | 'neutral'. */
  express(name, seconds = 1.5) { this.faceAnim.express(name, seconds, this.clock()); }
  /** Default expression (e.g. 'focus' during workouts). */
  setMood(name) { this.faceAnim.setBase(name); }
  /** Animate the mouth while a line is spoken. */
  talk(seconds) { this.faceAnim.talk(seconds, this.clock()); }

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
    this.camera.position.set(0.6, 1.25, 3.5);
    this.camera.lookAt(0, 0.98, 0);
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
