// Animated coach: keyframed poses + 2-bone IK. Pure JS (no Three.js) so it is unit-testable.
//
// Coach space: the coach stands at the origin FACING +Z (toward the player), +Y up.
// The coach is a MIRROR: the arm on screen-left (x < 0) is labelled 'L' (blue) and copies
// the player's left hand, so "left hook" sweeps toward +X exactly like the player's own glove.
// Glove targets are relative to the chest centre; `body` moves the chest.

export const DIM = {
  hipY: 0.98, chestUp: 0.46, shoulderX: 0.19, headUp: 0.3,
  upper: 0.29, fore: 0.28, thigh: 0.45, shin: 0.45, footX: 0.14,
};

const S = { L: -1, R: 1 };
const GUARD = (s) => [s * 0.12, 0.1, 0.24];
const ELBOW_DOWN = (s) => [s * 0.6, -1, -0.2];
const NEUTRAL_BODY = { yaw: 0, dip: 0, shift: 0, tilt: 0 };

/** Keyframe: {t, L:[x,y,z], R:[x,y,z], body:{yaw,dip,shift,tilt}, hint?:{L,R}} */
function kf(t, L, R, body = {}, hint = {}) {
  return { t, L, R, body: { ...NEUTRAL_BODY, ...body }, hint };
}

function punch(kind, side) {
  const s = S[side], o = side === 'L' ? 'R' : 'L', so = S[o];
  const g = GUARD(s), go = GUARD(so);
  const keep = (k) => k; // readability helper
  const pair = (mine, body, hintMine) => {
    const f = { [side]: mine, [o]: go };
    return [f.L, f.R, body, { [side]: hintMine }];
  };
  const yaw = (k) => ({ yaw: -s * k }); // rotate the punching shoulder forward
  if (kind === 'jab' || kind === 'cross') {
    const k = kind === 'jab' ? 0.18 : 0.45;
    const hint = [s * 0.5, -1, -0.3];
    return {
      impact: 0.2,
      frames: [
        kf(0, ...pair(g, {}, hint)),
        kf(0.2, ...pair([s * 0.06, 0.06, 0.74], yaw(k), hint)),
        kf(0.28, ...pair([s * 0.07, 0.07, 0.7], yaw(k * 0.9), hint)),
        kf(0.5, ...pair(g, {}, hint)),
      ].map(keep),
    };
  }
  if (kind === 'hook') {
    // Elbow lifts out to the side to about shoulder height, the forearm stays roughly horizontal
    // (~90° at the elbow) and the hip/shoulder turn carries the glove through a short arc. No wide
    // wind-up. Guard frames keep the default elbow-down hint; samplePose blends the hint in and out.
    const hint = [s * 1, -0.05, -0.2];
    const down = ELBOW_DOWN(s);
    return {
      impact: 0.28,
      frames: [
        kf(0, ...pair(g, {}, down)),
        kf(0.1, ...pair([s * 0.17, 0.1, 0.27], yaw(-0.12), hint)),
        kf(0.2, ...pair([s * 0.13, 0.09, 0.44], yaw(0.3), hint)),
        kf(0.28, ...pair([-s * 0.02, 0.08, 0.47], yaw(0.6), hint)),
        kf(0.36, ...pair([-s * 0.05, 0.08, 0.44], yaw(0.55), hint)),
        kf(0.62, ...pair(g, {}, down)),
      ],
    };
  }
  // uppercut
  const hint = [s * 0.3, -1, 0.2];
  return {
    impact: 0.3,
    frames: [
      kf(0, ...pair(g, {}, hint)),
      kf(0.14, ...pair([s * 0.13, -0.3, 0.3], { ...yaw(0.1), dip: 0.1 }, hint)),
      kf(0.3, ...pair([s * 0.07, 0.16, 0.42], { ...yaw(0.35), dip: -0.02 }, hint)),
      kf(0.38, ...pair([s * 0.07, 0.14, 0.4], yaw(0.3), hint)),
      kf(0.62, ...pair(g, {}, hint)),
    ],
  };
}

function defence(kind, side) {
  const gL = GUARD(-1), gR = GUARD(1);
  if (kind === 'block') {
    const bl = [-0.07, 0.2, 0.17], br = [0.07, 0.2, 0.17];
    return { impact: 0.15, frames: [kf(0, gL, gR), kf(0.12, bl, br), kf(0.45, bl, br), kf(0.65, gL, gR)] };
  }
  if (kind === 'duck') {
    return {
      impact: 0.3,
      frames: [kf(0, gL, gR), kf(0.28, gL, gR, { dip: 0.34 }), kf(0.42, gL, gR, { dip: 0.34 }), kf(0.8, gL, gR)],
    };
  }
  // slip: move toward `side` ('L' = screen-left, 'R' = screen-right)
  const s = S[side];
  return {
    impact: 0.25,
    frames: [kf(0, gL, gR), kf(0.25, gL, gR, { shift: s * 0.22, tilt: s * 0.22, dip: 0.06 }),
      kf(0.4, gL, gR, { shift: s * 0.22, tilt: s * 0.22, dip: 0.06 }), kf(0.75, gL, gR)],
  };
}

/** All moves the coach knows, keyed by name. */
export const MOVES = {
  guard: { impact: 0, frames: [kf(0, GUARD(-1), GUARD(1)), kf(1, GUARD(-1), GUARD(1))] },
  'jab-L': punch('jab', 'L'),
  'cross-R': punch('cross', 'R'),
  'jab-R': punch('cross', 'R'),
  'hook-L': punch('hook', 'L'),
  'hook-R': punch('hook', 'R'),
  'uppercut-L': punch('uppercut', 'L'),
  'uppercut-R': punch('uppercut', 'R'),
  block: defence('block'),
  duck: defence('duck'),
  'slip-L': defence('slip', 'L'),
  'slip-R': defence('slip', 'R'),
};

/** Map a choreography event to the coach move that demonstrates it. */
export function moveForEvent(ev) {
  if (ev.type === 'punch') return `${ev.kind}-${ev.hand}`;
  if (ev.type === 'block') return 'block';
  if (ev.type === 'duck') return 'duck';
  if (ev.type === 'lean') return ev.side === 'L' ? 'slip-R' : 'slip-L'; // move away from the wall
  return 'guard';
}

const smooth = (x) => x * x * (3 - 2 * x);
const lerp = (a, b, k) => a + (b - a) * k;
const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

/** Pose of `move` at time t (seconds since the move started; clamps at the ends). */
export function samplePose(move, t) {
  const f = move.frames;
  if (t <= f[0].t) return poseOf(f[0]);
  for (let i = 1; i < f.length; i++) {
    if (t <= f[i].t) {
      const a = f[i - 1], b = f[i];
      const k = smooth((t - a.t) / (b.t - a.t));
      const body = {};
      for (const key of Object.keys(NEUTRAL_BODY)) body[key] = lerp(a.body[key], b.body[key], k);
      return {
        L: lerp3(a.L, b.L, k), R: lerp3(a.R, b.R, k), body,
        // blend the elbow bend direction too, so the elbow never snaps between keyframes
        hint: {
          L: lerp3(a.hint.L || ELBOW_DOWN(-1), b.hint.L || ELBOW_DOWN(-1), k),
          R: lerp3(a.hint.R || ELBOW_DOWN(1), b.hint.R || ELBOW_DOWN(1), k),
        },
      };
    }
  }
  return poseOf(f[f.length - 1]);
}
function poseOf(k) {
  return { L: k.L.slice(), R: k.R.slice(), body: { ...k.body }, hint: { L: k.hint.L || ELBOW_DOWN(-1), R: k.hint.R || ELBOW_DOWN(1) } };
}
export const moveDuration = (move) => move.frames[move.frames.length - 1].t;

// ---------------------------------------------------------------- vector helpers + IK
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * Analytic two-bone IK. Returns the middle joint position (elbow/knee) for a chain
 * root→mid→end with lengths a, b reaching toward `target`, bending toward `hint`.
 * If the target is out of reach, the end is placed as far as possible along the line.
 */
export function ik2(root, target, a, b, hint) {
  const to = sub(target, root);
  const d = Math.min(Math.max(len(to), 1e-4), a + b - 1e-4);
  const dir = norm(to);
  const cosA = Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  let perp = sub(hint, mul(dir, dot(hint, dir)));
  if (len(perp) < 1e-6) perp = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  perp = norm(sub(perp, mul(dir, dot(perp, dir))));
  const mid = add(root, add(mul(dir, a * cosA), mul(perp, a * sinA)));
  const end = add(root, mul(dir, d));
  return { mid, end };
}

/**
 * Full skeleton for a pose: joint positions in coach space.
 * @returns {{hip, chest, head, shoulder:{L,R}, elbow:{L,R}, glove:{L,R}, knee:{L,R}, foot:{L,R}}}
 */
export function solveSkeleton(pose, dim = DIM) {
  const { yaw, dip, shift, tilt } = pose.body;
  const hip = [shift * 0.5, dim.hipY - dip, 0];
  // torso leans with tilt (roll) and keeps upright otherwise
  const chest = [shift + Math.sin(tilt) * dim.chestUp * 0.3, dim.hipY - dip + dim.chestUp, 0.02 + dip * 0.15];
  const head = [chest[0] + Math.sin(tilt) * dim.headUp, chest[1] + Math.cos(tilt) * dim.headUp, chest[2] + 0.02];
  const rotY = (x, z) => [x * Math.cos(yaw) + z * Math.sin(yaw), -x * Math.sin(yaw) + z * Math.cos(yaw)];
  const out = { hip, chest, head, shoulder: {}, elbow: {}, glove: {}, knee: {}, foot: {} };
  for (const side of ['L', 'R']) {
    const s = S[side];
    const [sx, sz] = rotY(s * dim.shoulderX, 0);
    const shoulder = [chest[0] + sx, chest[1] + s * Math.sin(-tilt) * dim.shoulderX * 0.5, chest[2] + sz];
    const target = add(chest, pose[side]);
    const arm = ik2(shoulder, target, dim.upper, dim.fore, pose.hint[side]);
    out.shoulder[side] = shoulder;
    out.elbow[side] = arm.mid;
    out.glove[side] = arm.end;
    const hipJ = [hip[0] + s * 0.1, hip[1], hip[2]];
    const foot = [s * dim.footX + (side === 'L' ? 0 : 0), 0.05, side === 'L' ? 0.12 : -0.12]; // staggered stance
    const leg = ik2(hipJ, foot, dim.thigh, dim.shin, [0, 0.2, 1]);
    out.knee[side] = leg.mid;
    out.foot[side] = leg.end;
  }
  return out;
}

/**
 * Coach timeline: queue moves at absolute times (e.g. song time) so their impact frame
 * lands on the beat. evaluate(now) returns the current pose (guard with a light bounce otherwise).
 */
export class CoachTimeline {
  constructor() { this.queue = []; }

  clear() { this.queue = []; }

  /** Schedule `name` so its impact happens at `impactTime`. Overlapping moves: later one wins. */
  schedule(name, impactTime, speed = 1) {
    const move = MOVES[name];
    if (!move) return;
    const start = impactTime - move.impact / speed;
    this.queue.push({ name, move, start, speed, end: start + moveDuration(move) / speed });
    this.queue.sort((a, b) => a.start - b.start);
  }

  evaluate(now) {
    this.queue = this.queue.filter((q) => q.end >= now - 0.05);
    let active = null;
    for (const q of this.queue) if (q.start <= now && now <= q.end) active = q; // latest started wins
    if (active) return { name: active.name, pose: samplePose(active.move, (now - active.start) * active.speed) };
    const pose = samplePose(MOVES.guard, 0);
    pose.body.dip = 0.015 * (1 + Math.sin(now * 2 * Math.PI * 1.6)); // light boxer's bounce
    return { name: 'guard', pose };
  }
}
