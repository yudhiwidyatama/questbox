// In-VR system controls that don't need the Meta menu. Pure JS (unit-testable).
//
// Quest Touch controllers in the Quest Browser use the 'xr-standard' gamepad mapping:
//   buttons[0] trigger, [1] squeeze, [3] thumbstick press, [4] A / X, [5] B / Y.
// The left controller's ≡ menu button and the Meta button are reserved by the system
// (≡ leaves the WebXR session, a long press of Meta recenters the view), so the game's
// pause menu is opened with A/B/X/Y – or, with hand tracking, by holding a glove on the
// pause pad by your left hip.

export const PAUSE_BUTTONS = [4, 5]; // A/X and B/Y

/** Rising-edge detector for the pause buttons on any number of gamepads. */
export class ButtonEdges {
  constructor(buttons = PAUSE_BUTTONS) {
    this.buttons = buttons;
    this.prev = new Map(); // key -> bool
  }

  /**
   * @param pads iterable of [key, Gamepad|null]
   * @returns true if any pause button went from released to pressed this frame
   */
  update(pads) {
    let fired = false;
    for (const [key, gp] of pads) {
      const down = !!gp && this.buttons.some((i) => gp.buttons?.[i]?.pressed);
      if (down && !this.prev.get(key)) fired = true;
      this.prev.set(key, down);
    }
    return fired;
  }

  reset() { this.prev.clear(); }
}

/**
 * A pad you must keep a glove on for `hold` seconds (so a stray punch can't trigger it).
 * update(now, inside) → true once when the hold completes; leave and re-enter to fire again.
 */
export class HoldPad {
  constructor(hold = 0.6) {
    this.hold = hold;
    this.since = null;
    this.fired = false;
  }

  update(now, inside) {
    if (!inside) { this.since = null; this.fired = false; return false; }
    if (this.since === null) this.since = now;
    if (!this.fired && now - this.since >= this.hold) { this.fired = true; return true; }
    return false;
  }

  /** 0..1 fill for the pad's progress ring. */
  progress(now) { return this.since === null || this.fired ? 0 : Math.min(1, (now - this.since) / this.hold); }
}
