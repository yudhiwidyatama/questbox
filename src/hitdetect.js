// Punch / defence validation. Pure JS – vectors are plain {x,y,z} objects in the
// player's "stage" frame: player faces -Z, +X is right, +Y is up, origin at the feet.

export const TUNING = {
  targetRadius: 0.14,
  gloveRadius: 0.08,
  minSpeed: 1.5,        // m/s – slower touches don't count
  powerSpeed: 2.0,      // m/s – needed to grow the combo
  maxBonusSpeed: 5.0,   // m/s – speed bonus caps here
  jabDot: 0.45,         // min cos(angle) between velocity and required direction
  hookDot: 0.3,
  uppercutDot: 0.4,
  blockRadius: 0.2,     // gloves must be up in front of the face, not resting at chest
  duckDepth: 0.18,      // head must be this much below standing height
  leanOffset: 0.12,     // head must be this far sideways
  perfectWindow: 0.12,  // seconds
};

const len = (v) => Math.hypot(v.x, v.y, v.z);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Required punch direction (unit vector) for a punch kind & hand. */
export function requiredDirection(kind, hand) {
  switch (kind) {
    case 'jab': return { x: 0, y: 0, z: -1 };
    // left hook travels left->right (+X), right hook right->left (-X)
    case 'hook': return { x: hand === 'L' ? 1 : -1, y: 0, z: 0 };
    case 'uppercut': return { x: 0, y: 1, z: 0 };
    default: throw new Error(`bad kind ${kind}`);
  }
}

/**
 * Evaluate a glove touching a punch target.
 * @param target {kind, hand, pos}
 * @param glove  {hand, pos, vel}
 * @returns {{hit:boolean, reason:string, speed:number}}
 */
export function evaluatePunch(target, glove, tuning = TUNING) {
  const d = dist(target.pos, glove.pos);
  const speed = len(glove.vel);
  if (d > tuning.targetRadius + tuning.gloveRadius) return { hit: false, reason: 'no-contact', speed };
  if (glove.hand !== target.hand) return { hit: false, reason: 'wrong-hand', speed };
  if (speed < tuning.minSpeed) return { hit: false, reason: 'too-slow', speed };
  const dir = requiredDirection(target.kind, target.hand);
  const dot = (glove.vel.x * dir.x + glove.vel.y * dir.y + glove.vel.z * dir.z) / speed;
  const need = target.kind === 'jab' ? tuning.jabDot
    : target.kind === 'hook' ? tuning.hookDot : tuning.uppercutDot;
  if (dot < need) return { hit: false, reason: 'wrong-direction', speed, dot };
  return { hit: true, reason: 'ok', speed, dot };
}

/** Block succeeds if both gloves are close to the shield centre. */
export function evaluateBlock(shieldPos, leftPos, rightPos, tuning = TUNING) {
  return !!leftPos && !!rightPos
    && dist(shieldPos, leftPos) <= tuning.blockRadius
    && dist(shieldPos, rightPos) <= tuning.blockRadius;
}

/** Duck succeeds if the head is low enough. */
export function evaluateDuck(headPos, standingHeight, tuning = TUNING) {
  return headPos.y <= standingHeight - tuning.duckDepth;
}

/**
 * Lean succeeds if the head is on the open side.
 * @param wallSide 'L' (wall covers left -> lean right) or 'R'
 */
export function evaluateLean(headPos, wallSide, tuning = TUNING) {
  return wallSide === 'L' ? headPos.x >= tuning.leanOffset : headPos.x <= -tuning.leanOffset;
}
