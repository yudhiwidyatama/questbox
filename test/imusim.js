// Synthetic Joy-Con IMU generator used by the gesture tests.
// World frame: +X right, +Y up, -Z forward. Accelerometers measure specific force,
// so a controller at rest reads +1 g along world "up" expressed in its own frame.
import { rng } from '../src/choreography.js';

export const W = { up: [0, 1, 0], fwd: [0, 0, -1], right: [1, 0, 0] };

/** Random rotation matrix (rows = device axes expressed in world). */
export function randomRotation(r) {
  // random unit quaternion
  const u1 = r(), u2 = r(), u3 = r();
  const q = [Math.sqrt(1 - u1) * Math.sin(2 * Math.PI * u2), Math.sqrt(1 - u1) * Math.cos(2 * Math.PI * u2),
    Math.sqrt(u1) * Math.sin(2 * Math.PI * u3), Math.sqrt(u1) * Math.cos(2 * Math.PI * u3)];
  const [x, y, z, w] = q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}

/** Rotation about world X by `deg` (used to tilt the wrist during play). */
export function tiltX(R, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const Rx = [[1, 0, 0], [0, c, -s], [0, s, c]];
  // device->world = Rx * R
  return Rx.map((row) => [0, 1, 2].map((j) => row[0] * R[0][j] + row[1] * R[1][j] + row[2] * R[2][j]));
}

/**
 * Convert a world vector to a device reading. R maps device->world (columns = device axes).
 * mirror=true flips the device X axis (the two Joy-Cons have one axis reversed each).
 */
export function toDevice(R, v, mirror) {
  const d = [0, 1, 2].map((j) => R[0][j] * v[0] + R[1][j] * v[1] + R[2][j] * v[2]);
  if (mirror) d[0] = -d[0];
  return d;
}

const lobe = (t, t0, dur) => (t >= t0 && t <= t0 + dur ? Math.sin(Math.PI * (t - t0) / dur) : 0);

/**
 * A motion script: list of moves. Each move contributes world linear accel (in g).
 * punch: {type:'punch', hand, kind, tEnd, A}
 * body:  {type:'duck'|'lean', dir, tEnd}
 */
export function worldAccel(moves, hand, t) {
  const out = [0, 0, 0];
  const addv = (v, k) => { out[0] += v[0] * k; out[1] += v[1] * k; out[2] += v[2] * k; };
  for (const m of moves) {
    if (t < m.tEnd - 0.6 || t > m.tEnd + 0.6) continue;
    if (m.type === 'punch' && m.hand === hand) {
      let dir;
      if (m.kind === 'jab') dir = [0, 0.15, -1];
      else if (m.kind === 'uppercut') dir = [0, 1, -0.35];
      else dir = [hand === 'L' ? 1 : -1, 0.05, -0.3];
      const n = Math.hypot(...dir); dir = dir.map((x) => x / n);
      const A = m.A ?? 5;
      addv(dir, A * lobe(t, m.tEnd - 0.08, 0.08));          // accelerate toward target
      addv(dir, -1.4 * A * lobe(t, m.tEnd, 0.07));          // stop at extension
      const back = Math.min(1.2, 0.35 * A);                  // softer punchers pull back softer
      addv(dir, -back * lobe(t, m.tEnd + 0.1, 0.12));       // pull back
      addv(dir, back * lobe(t, m.tEnd + 0.22, 0.12));       // settle in guard
    } else if (m.type === 'duck' || m.type === 'lean') {
      const dir = m.type === 'duck' ? [0, -1, 0] : [m.dir === 'R' ? 1 : -1, 0, 0];
      const A = m.A ?? 0.6;
      addv(dir, A * lobe(t, m.tEnd - 0.25, 0.2));
      addv(dir, -A * lobe(t, m.tEnd - 0.05, 0.2));
      addv(dir, -0.4 * A * lobe(t, m.tEnd + 0.3, 0.25)); // return to centre (slower)
      addv(dir, 0.4 * A * lobe(t, m.tEnd + 0.55, 0.25));
    }
  }
  return out;
}

/**
 * Generate interleaved IMU samples for both hands between t0 and t1 at 200 Hz.
 * @param pose {L:R, R:R} device->world rotations (optionally a function of t)
 */
export function* samples(moves, pose, t0, t1, { noise = 0.02, seed = 5 } = {}) {
  const r = rng(seed);
  const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += r(); return (s - 3) * 0.7; };
  for (let t = t0; t < t1; t += 0.005) {
    for (const hand of ['L', 'R']) {
      const R = typeof pose[hand] === 'function' ? pose[hand](t) : pose[hand];
      const w = worldAccel(moves, hand, t);
      const sf = [w[0], w[1] + 1, w[2]]; // specific force
      const d = toDevice(R, sf, hand === 'L');
      yield { hand, t, a: d.map((x) => Math.max(-8, Math.min(8, x + gauss() * noise))) };
    }
  }
}

/** Calibration routine performed by a scripted player. Returns {moves, end}. */
export function calibrationScript(t0 = 0) {
  const moves = [];
  let t = t0 + 2.0; // guard hold
  for (let i = 0; i < 3; i++) {
    moves.push({ type: 'punch', hand: 'L', kind: 'jab', tEnd: t });
    moves.push({ type: 'punch', hand: 'R', kind: 'jab', tEnd: t + 0.6 });
    t += 1.2;
  }
  t += 0.8;
  for (let i = 0; i < 2; i++) {
    moves.push({ type: 'lean', dir: 'R', tEnd: t });
    t += 2.0;
  }
  return { moves, end: t + 0.5 };
}
