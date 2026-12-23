# 🥊 QuestBox – VR Boxing Workout for Meta Quest 3

A rhythm-boxing fitness game for **Meta Quest 3**, inspired by **BOXVR / FitXR Boxing**.
Built with **WebXR + Three.js**, so it runs right in the **Meta Quest Browser**: no Unity build,
no sideloading, no store submission.

![modes](https://img.shields.io/badge/Quest%203-Mixed%20Reality%20%7C%20VR-3a6cff) ![tech](https://img.shields.io/badge/WebXR-Three.js%20r170-ff8f3a)

## Gameplay

| You see | Do this |
|---|---|
| 🔵 Blue orb | Punch with your **left** hand |
| 🟠 Orange orb | Punch with your **right** hand |
| Orb with a ring | Straight **jab / cross** |
| Orb with a side arrow | **Hook**, swinging in the direction of the arrow |
| Orb with an up arrow (lower) | **Uppercut** |
| 🟣 Purple shield | **Block**: both gloves up in front of your face |
| 🟥 Red horizontal bar | **Duck / squat** |
| 🟥 Red wall on one side | **Slip**: lean your head to the open side |

* Targets arrive **on the beat** of a generated workout soundtrack.
* **Speed matters**: faster punches score more (up to +100). Combos only grow on **power punches** (≥ 2 m/s).
* Hit within ±0.12 s of the beat for **PERFECT** (+50).
* Combo multiplier: ×2 at 10, ×3 at 20, ×4 at 30. Any miss resets it.
* Workouts are split into **work rounds and rest periods**. A coach voice calls rounds.
* Results show grade, score, accuracy, max combo, punches, defence and **estimated calories**.
  Best scores and history are saved on the headset (localStorage).

### Workouts

| Workout | Length | BPM | Rounds | Content |
|---|---|---|---|---|
| Warm-up | 3 min | 100 | 40 s work / 15 s rest | jabs, crosses, light hooks, ducks |
| Cardio Boxing | 8 min | 120 | 50 s / 15 s | + hooks, uppercuts, slips, blocks |
| Knockout HIIT | 12 min | 140 | 60 s / 15 s | fast combos, every obstacle type |

Choreography is built from standard boxing combos (1-2, 1-2-3, 1-2-5-6, 3-4, slip-counter, duck-counter …).
See [DESIGN.md](DESIGN.md) for the full design and the reference games it is based on.

## Play on Quest 3

WebXR needs **HTTPS**. The easiest option is GitHub Pages:

1. In this repo go to **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   then pick `main` and `/ (root)` and click Save.
2. After about a minute, open `https://<your-user>.github.io/questbox/` in the **Meta Quest Browser**.
3. Pick a workout and body weight, then tap **Enter Mixed Reality** (passthrough, recommended) or **Enter VR Gym**.
4. In the headset, **punch one of the floating pads** to start. Stand in guard facing forward. The game calibrates to your height and facing when the workout starts.

Clear about 1.5 m × 1.5 m around you. You can play with controllers (recommended, for haptics) or hand tracking.

### Touch punch sensitivity (VR and Mixed Reality)

Before a workout, touch **TUNE** with a controller. Hold guard still, then throw the prompted straight jab at comfortable workout speed and return to guard. Alternate hands for **6 jabs**. The headset browser saves the minimum hit speed; **BACK** discards unfinished samples and **RESET** restores **1.5 m/s**. This changes Touch hit detection only: hand tracking, PC inputs, direction checks and the **2.0 m/s** power-combo rule are unchanged.

### Pausing, quitting and leaving VR

| You want to… | Do this |
|---|---|
| **Pause** mid-workout | Press **A, B, X or Y**, *or* hold either glove on the small **⏸ pad at your left hip** for about 0.6 s |
| Resume | Punch **RESUME** in the pause menu. A 3‑2‑1 countdown runs before targets move again |
| Start the workout over | **RESTART** in the pause menu |
| End the workout | **QUIT** in the pause menu, which returns you to the workout menu |
| Leave VR / back to the web page | **EXIT VR** pad (pause menu, workout menu, results screen), or the **left ≡ menu button**, or a left‑hand palm pinch with hand tracking |
| Open the Quest system menu | **Short press** the Meta (Oculus) button. The game pauses automatically and shows the pause menu when you return |
| Recenter | **Hold** the Meta button. This is Quest's recenter gesture, not the menu. The game re‑anchors the targets in front of you |

Trigger and grip are never used for pausing, so a tight fist while punching won't pause the game by accident.

### VR scenery

Pick the place you box in with **VR scenery** on the start page (saved in the browser). Mixed Reality always shows your room.

| Scenery | Look |
|---|---|
| Tropical beach (default) | Teak deck on a Bali / Lombok beach. Time of day follows the workout: sunrise, midday, sunset |
| Rooftop ring | A pro boxing ring on a skyscraper roof above a Jakarta-style city at night. Look follows the workout: Warm-up = dusk, Cardio Boxing = night, Knockout HIIT = rainy night. Or pick one |
| Neon gym | The original gym |

On the rooftop, the LED strips, par cans and light beams pulse on the beat, the billboards on the towers ahead show your combo, and
searchlights over the city brighten as your combo grows. See [DESIGN.md](DESIGN.md#7e-scenery-rooftop-ring-city-at-night) for what's in the scene.

## Play on a PC / laptop (no headset)

Click **Play on PC (Joy-Con / keyboard)** on the start page. The Quest VR/MR modes are unchanged.
The PC view is a fixed third-person 3D scene: targets fly toward you and on-screen gloves animate
your punches. Without a headset there are no hand positions, so each action is judged on
**timing**: the right action, with the right hand, within ±0.2 s of the beat.

### Nintendo Joy-Cons (motion controls)

Requires **desktop Chrome, Edge or Opera** (WebHID) over HTTPS or localhost. Firefox and Safari don't have WebHID.

1. Pair both Joy-Cons with the computer's Bluetooth. Hold the small sync button on the rail until the lights run.
2. **Use Joy-Cons → Connect Joy-Cons** and pick a Joy-Con in the browser dialog, then repeat for the other one.
   Previously granted Joy-Cons reconnect automatically.
3. Hold one in each hand like a fist (**wear the wrist straps**) and click **Calibrate** (about 15 s):
   - hold your guard still
   - throw 3 straight jabs with each hand
   - shift your body to the **right** twice
4. *(Recommended)* Click **Sparring tune-up (~25 s)**. Hold your guard for a moment, then throw the
   12 punches the coach shows (left/right jab, hook and uppercut) at your normal workout effort.
   QuestBox measures how hard you actually punch and sets **your own** punch thresholds. They're saved in the browser.
   - **Punch sensitivity** slider: higher = easier to trigger. Lower it if ducks or slips register as punches.
   - **Reset tuning** returns to the defaults.
   - The line under the slider shows every punch's strength (g, m/s) and the current threshold.
5. Click **Start workout**.

| Action | Joy-Con move |
|---|---|
| Jab / cross | Punch straight toward the screen |
| Hook | Swing across your body |
| Uppercut | Punch upward |
| Duck | Squat quickly with your guard up |
| Slip | Shift your body sideways, away from the red wall |
| Block | Hold your guard **still** as the shield arrives |
| Pause | **+**, **−** or **Home** button |

* By default any punch type counts if it's thrown with the correct hand. Tick **Strict punch types** to require jab, hook or uppercut to match.
* Joy-Cons rumble on hits and misses.
* How it works: `src/joycon.js` is a small WebHID driver (full-mode reports with 3 IMU samples per packet, rumble).
  `src/gestures.js` learns each controller's up, forward and right directions during calibration.
  This handles the mirrored IMU axes of left and right Joy-Cons and any grip.
  It re-aligns that frame to gravity, so wrist tilt is tolerated, and detects punches from the first acceleration lobe,
  with type and speed. Body moves are detected when both hands accelerate together.
  Timing uses `AudioContext.getOutputTimestamp()`, so audio output latency is compensated.

### Learn the moves (animated coach)

New to boxing? Click **🥊 Learn the moves** on the start screen. A 3D coach loops each move in slow motion,
with form tips: jab, cross, lead and rear hook, uppercut, block, duck and slip. The speed slider goes down to ¼ speed.
The coach faces you like a mirror: the **blue** glove is your left hand, the **orange** glove your right.

During workouts, the coach stands to the side and **shadow-boxes every upcoming move on the beat**, so you can copy it.
This works in Quest VR/MR, PC and demo modes. Untick *Show shadow-boxing coach* to hide it.

**Coach Kai** is an original stylised character made for QuestBox. It has a big friendly head, a simple expressive face, a sweatband, a tank top and real boxing gloves.
It is generated entirely in code (`src/coachmodel.js`), so there are no model files or licences to manage. It is one smooth skinned mesh: about 20k vertices,
40k triangles, 19 bones and **one draw call**.
* **Face**: blinks every few seconds and moves its lips while it speaks. Its expression changes with the workout: focused while you box,
  a smile on PERFECT hits and streaks, and a shout ("Guard up!") on corrections.
* **Body**: punches, hooks, ducks and slips bend smoothly at the shoulders, elbows and knees. The head keeps facing you while the body rotates.
* `node tools/render-coach.mjs preview.png` renders a contact sheet of poses and expressions in Node with a small CPU rasterizer. No browser or GPU is needed.

### Coach voice

The coach talks to you, using the browser's built-in speech synthesis (Web Speech API):

| Level | What you hear |
|---|---|
| **Full** (default) | Everything in Essential, plus each upcoming combo called before it arrives ("Jab, cross, left hook", "Again!", long punch combos as "one, two, three…"), streak cheers (10/20/30/50), a technique tip in every rest |
| **Essential** | Round starts, "Ten seconds! Push!", rest, final score, corrections ("Left hand!", "Faster! Snap it out and back.", "That's a hook!", "Guard up!", "Duck! Bend your knees.", "Slip away from the wall!") |
| **Off** | Captions only |

* Call-outs are timed to **finish before the first move** of the combo. If one can't fit, it is skipped rather than said late.
  Corrections are rate-limited (at most once per 7 s per mistake type). Round cues take priority, and the music ducks while the coach speaks.
* Every line is also shown as a **caption bubble above the coach**. This is the fallback if a browser has no speech voices.
* The sparring tune-up speaks each prompt ("Left hook!"). **Learn the moves** reads the move name when you pick it,
  and **🔊 Read tips aloud** reads all its tips.
* Pick the level and voice on the start screen and use **🔊 Test voice** to check it works. Desktop Chrome and Edge have voices built in.
  Speech in the Meta Quest Browser is not confirmed. If you hear nothing on the headset, the captions still show every line.

### Keyboard

| Action | Keys |
|---|---|
| Left jab / hook / uppercut | `F` `D` `S` |
| Right jab / hook / uppercut | `J` `K` `L` |
| Block (hold) | `Space` |
| Duck / slip left / slip right | `↓` `←` `→` |
| Pause | `Esc` or `P` |

### Run locally

```bash
npm start            # serves on http://localhost:8080
```
To test on the headset from your PC, use `adb reverse tcp:8080 tcp:8080` over USB
(localhost counts as a secure context), or use any HTTPS tunnel.
On a desktop browser, **Watch demo (auto-play)** runs a bot boxer through the selected workout.
You can also use the [Immersive Web Emulator](https://github.com/meta-quest/immersive-web-emulator) extension.

## Project layout

```
index.html              2D landing page, import map (Three.js from CDN)
src/main.js             scene, XR session, gloves, spawning, HUD, menus, demo bot
src/choreography.js     workouts, combo library, seeded choreography generator
src/hitdetect.js        punch/block/duck/slip validation (speed + direction)
src/scoring.js          score, combo, multiplier, accuracy, calories, grade
src/layout.js           object positions & timing relative to the player
src/audio.js            procedural music, SFX and coach call-outs (Web Audio)
src/hud.js              canvas text panels, popups, particles
src/joycon.js           Joy-Con WebHID driver (report parsing, subcommands, rumble)
src/gestures.js         IMU calibration + punch / duck / slip / guard detection
src/pcjudge.js          timing-based judging for PC play
src/pcmode.js           PC input: Joy-Cons or keyboard → game actions, sparring tune-up, sensitivity
src/coachpose.js        coach keyframes, 2-bone IK, beat-synced timeline (pure logic)
src/coach.js            Three.js coach (skinned mesh wrapper), small canvas viewer, technique tips
src/coachmodel.js       Coach Kai: procedural character mesh, skin weights, rig, face animation, CPU skinning (pure logic)
tools/render-coach.mjs  preview renderer for the coach (CPU rasterizer → PNG)
src/coachvoice.js       spoken coach: phrases, combo call-out timing, priorities/cooldowns (pure logic)
src/xrinput.js          in-VR pause controls: A/B/X/Y edge detection, hold-to-pause hip pad (pure logic)
src/beach.js            tropical beach scenery (sky, sea, sand, palms, deck, boats)
src/beachmath.js        beach terrain, time-of-day presets, scenery settings (pure logic)
src/rooftop.js          rooftop ring scenery: the Rooftop class (looks, per-frame animation)
src/rooftopkit.js       rooftop helpers: GLSL snippets, merged-geometry builders, truss, canvas textures
src/rooftopcity.js      rooftop city: night sky, streets with traffic, lit towers, elevated toll roads
src/rooftopring.js      rooftop within reach: deck, ring, ropes, truss, penthouse, tanks, helipad, cranes, glass
src/rooftopfx.js        rooftop lights: beat-pulsing LEDs, beams, searchlights, billboards, aircraft, rain
src/rooftopmath.js      rooftop ring and city layout, night looks, billboard content (pure logic)
test/                   unit tests, full-workout simulations (VR + synthetic Joy-Con IMU), smoke tests
```

## Tests

```bash
npm test
```
* `logic.test.js`: choreography validity and determinism, hit rules, scoring, calories.
* `simulation.test.js`: replays every workout at 72 fps with an ideal boxer at 3 heights
  (≥ 98 % accuracy expected), an idle player (0 points) and a wrong-hand player.
* `joycon.test.js`: HID report parsing (buttons, IMU scaling, sample order) and rumble encoding.
* `gestures.test.js`: calibration with random grips and mirrored axes, classification of all punch types, wrist tilt,
  duck and slip in both directions, fast double jabs, and ignoring weak flicks.
* `pcsim.test.js`: a scripted Joy-Con boxer (synthetic 200 Hz IMU with noise and timing jitter) calibrates, then plays every workout.
  Expected accuracy is ≥ 95 % lenient and ≥ 90 % strict, and late or wrong punches are rejected.
  Sparring tune-up: a weak puncher (1.0–1.5 g) scores about 11 % with the defaults and 100 % after the tune-up, with ducks and slips still clean.
  A strong puncher's threshold stays capped at 1.6 g.
* `coachmodel.test.js`: mesh validity and budget, the bind pose matches exactly, gloves stay on the IK targets and no edge over-stretches in
  every move, the face rig (blink, mouth, brows), the head facing the player, and the face animator (lip movement, blinks, expressions timing out).
* `coach.test.js`: IK bone lengths and reach, every move starting and ending in guard, jab and cross extending,
  hooks sweeping sideways, uppercuts rising, and impact landing exactly on the scheduled beat.
* `coachvoice.test.js`: move wording, verbosity levels, cooldowns, priorities (interrupt / wait / expire),
  and for every workout: each combo call-out finishes before its combo starts, there's no overlapping speech, and every round is announced.
* `smoke.test.js`: boots `main.js` with mocked Three.js, DOM, audio and speech. It runs a full demo workout (checking the spoken
  round cue, call-outs, rest tip and final summary) and a full PC keyboard workout (100 % expected) through the real game loop, plus pause handling
  and the VR pause menu (pause, 3‑2‑1 resume, restart, quit).
* `beach.test.js` / `rooftop.test.js`: scenery layout and looks. For the rooftop: ring size and rope heights, the coach and targets inside the
  ropes, the city on the street grid (no tower on a road or overlapping another), the view straight ahead kept open, billboards at eye level
  off to the side, and every scenery setting resolving to a look. `smoke.test.js` also builds the rooftop on demand and runs a workout on it.
* `xrinput.test.js`: pause buttons fire once per press (trigger/grip ignored), and the hip pad needs a deliberate hold.

The Joy-Con tests use simulated sensor data. Thresholds in `GT` (`src/gestures.js`) and `PCW`
(`src/pcjudge.js`) may need tuning after playing with real Joy-Cons.

## Tuning

Hit thresholds are in `src/hitdetect.js` (`TUNING`), and object speed and timing windows are in `src/layout.js`.
Workouts and combos are in `src/choreography.js`.

## Health note

This is a game, not medical advice. Calorie numbers are estimates based on METs (about 7.9 MET measured for VR boxing). Warm up, stay hydrated, and stop if you feel unwell.

## License

MIT
