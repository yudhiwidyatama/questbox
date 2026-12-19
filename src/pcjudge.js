// Timing-based judging for PC play (Joy-Con gestures or keyboard). Pure JS.
// In VR a glove must physically touch a target; on PC there is no hand position,
// so an action counts if it is the right action, with the right hand, near the beat.

export const PCW = {
  punch: 0.2,             // ± seconds around the beat for a punch to count
  defense: [-0.5, 0.2],   // duck/slip must start in this window (moves begin before the beat)
  block: [-0.06, 0.12],   // guard must be held (still) at some point in this window
  blockHold: 0.18,        // … and have been held at least this long
};

/**
 * Find the target a punch action hits.
 * @param objs   objects with {ev, resolved}
 * @param action {hand, kind, t}
 * @param opts   {strictKind: boolean} – if false, any punch type with the correct hand counts
 * @returns {{result:'hit'|'wrong-kind'|'wrong-hand'|'none', obj?, dt?}}
 */
export function judgePunch(objs, action, opts = { strictKind: true }, win = PCW) {
  let best = null, bestDt = Infinity, wrongKind = null, wrongHand = null;
  for (const o of objs) {
    if (o.resolved || o.ev.type !== 'punch') continue;
    const dt = action.t - o.ev.time;
    if (Math.abs(dt) > win.punch) continue;
    const handOk = o.ev.hand === action.hand;
    const kindOk = !opts.strictKind || o.ev.kind === action.kind;
    if (handOk && kindOk) {
      if (Math.abs(dt) < bestDt) { best = o; bestDt = Math.abs(dt); }
    } else if (handOk) wrongKind ??= o;
    else wrongHand ??= o;
  }
  if (best) return { result: 'hit', obj: best, dt: action.t - best.ev.time };
  if (wrongKind) return { result: 'wrong-kind', obj: wrongKind };
  if (wrongHand) return { result: 'wrong-hand', obj: wrongHand };
  return { result: 'none' };
}

/** Duck / slip actions. Slip direction must be AWAY from the wall. */
export function judgeBody(objs, action, win = PCW) {
  for (const o of objs) {
    if (o.resolved) continue;
    const ev = o.ev;
    const dt = action.t - ev.time;
    if (dt < win.defense[0] || dt > win.defense[1]) continue;
    if (action.type === 'duck' && ev.type === 'duck') return { result: 'hit', obj: o, dt };
    if (action.type === 'lean' && ev.type === 'lean') {
      const need = ev.side === 'L' ? 'R' : 'L';
      if (action.dir === need) return { result: 'hit', obj: o, dt };
      return { result: 'wrong-side', obj: o };
    }
  }
  return { result: 'none' };
}

/** Block succeeds if the guard has been held for blockHold s at a moment inside the window. */
export function blockOk(ev, t, guardHeldFor, win = PCW) {
  const dt = t - ev.time;
  return dt >= win.block[0] && dt <= win.block[1] && guardHeldFor >= win.blockHold;
}

/** Has this object's window closed without success? */
export function missDue(ev, t, win = PCW) {
  const dt = t - ev.time;
  if (ev.type === 'punch') return dt > win.punch;
  if (ev.type === 'block') return dt > win.block[1];
  return dt > win.defense[1];
}
