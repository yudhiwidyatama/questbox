// Spatial layout & timing of gameplay objects in the player's stage frame.
// Pure JS (no Three.js) so gameplay can be simulated in Node tests.

export const SPEED = 4.5;              // m/s object approach speed
export const LOOKAHEAD = 2.0;          // seconds an object is visible before its beat
export const DEF_WINDOW = [-0.18, 0.12]; // defence success window around the beat (s)
export const MISS_AFTER = 0.3;         // punch target is missed this long after its beat

/** Where a punch target sits (x,y) for eye height H. z is filled in by hitZ(). */
export function punchPos(ev, H) {
  const s = ev.hand === 'L' ? -1 : 1;
  if (ev.kind === 'jab') return { x: 0.14 * s, y: H - 0.12, z: 0 };
  if (ev.kind === 'hook') return { x: 0.12 * s, y: H - 0.15, z: 0 };
  return { x: 0.12 * s, y: H - 0.42, z: 0 }; // uppercut
}

/** z-plane where the object should be met (arm's reach for punches). */
export function hitZ(ev, H) {
  if (ev.type === 'punch') return -Math.min(0.6, Math.max(0.4, 0.3 * H));
  if (ev.type === 'block') return -0.32;
  return 0; // duck / lean pass through the head plane
}

/** Base position of any object at its beat. */
export function basePos(ev, H) {
  let p;
  if (ev.type === 'punch') p = punchPos(ev, H);
  else if (ev.type === 'block') p = { x: 0, y: H - 0.08, z: 0 };
  else if (ev.type === 'duck') p = { x: 0, y: H - 0.05, z: 0 };
  else p = { x: ev.side === 'L' ? -0.38 : 0.38, y: H - 0.25, z: 0 };
  p.z = hitZ(ev, H);
  return p;
}

/** z position at song time t. */
export function objectZ(ev, H, t) {
  return hitZ(ev, H) + SPEED * (t - ev.time);
}
