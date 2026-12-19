# QuestBox – Game Design Document

A rhythm-boxing fitness game for **Meta Quest 3**, built with **WebXR + Three.js** so it runs
directly in the Quest Browser (no build step, no store submission, no sideloading).

## 1. Reference games

| Game | What we borrow |
|------|----------------|
| **BOXVR** (FitXR, 2017–2019) | Targets fly toward you in lanes on the beat. **Colour = hand** (blue = left, orange = right), **shape = punch** (circle = jab/cross, side arc = hook, upward curve = uppercut). Horizontal barriers = **duck/squat**, vertical barriers = **weave/lean**. Points scale with **punch speed**. Sessions from short warm-ups to long endurance workouts; calories, accuracy and streaks are tracked. |
| **FitXR – Boxing studio** (Quest) | Trainer-designed combos of jabs, hooks, uppercuts plus **defensive moves (slips, blocks, ducks)**; workouts built from work intervals and **rest periods**; streak/combo only counts if you punch **fast enough**; **mixed-reality (passthrough) mode on Quest 3**; standing, small-footprint play. |
| **Supernatural / Thrill of the Fight** (genre) | Strong haptics & audio feedback on impact, clear results screen. |

Published lab measurements of a FitXR boxing workout show ~7.9 METs average, which we use
for the calorie estimate.

## 2. Core loop

1. Pick a workout (Warm-up / Cardio Boxing / Knockout HIIT) – by punching a menu pad in VR
   or clicking in the 2D page.
2. Short calibration: stand in guard; the game reads your head height and positions all
   targets relative to you.
3. Targets & obstacles arrive on the beat of a generated soundtrack. Hit / dodge them.
4. Work rounds alternate with rest rounds (targets stop, "BREATHE" countdown).
5. Results screen: score, accuracy, max combo, punches thrown, calories, time. Best
   score per workout stored locally.

## 3. Objects

| Object | Visual | Required action | Success test |
|--------|--------|-----------------|--------------|
| Jab / Cross | Sphere, blue (L) / orange (R), ring marker | Straight punch with matching hand | glove touches target, speed ≥ min, velocity mostly **forward (−Z)** |
| Hook | Sphere with side chevron | Horizontal swing inward | velocity mostly **toward body centre (±X)** |
| Uppercut | Sphere with up chevron, lower position | Upward punch | velocity mostly **up (+Y)** |
| Block | Purple shield at face height | Both gloves up in guard in front of face when it arrives | both gloves within 30 cm of shield centre |
| Duck bar | Red horizontal bar at head height | Squat / duck | head below bar when it passes |
| Lean wall | Red vertical wall covering left or right half | Weave to the other side | head on the open side when it passes |

Wrong hand or too-slow / wrong-direction punches do **not** count; the target flies past
and is a miss.

## 4. Scoring

* Base points per target: 100. Speed bonus: up to +100 linearly from 1.5 m/s to 5 m/s.
* Perfect timing (hit within ±0.12 s of the beat) +50.
* Combo increases on every success; multiplier ×1 / ×2 (10+) / ×3 (20+) / ×4 (30+).
* A combo only grows if the punch speed ≥ 2.0 m/s ("power hit", inspired by FitXR);
  slow-but-valid hits score but hold the combo.
* Miss, getting hit by a barrier, or failing a block resets the combo.
* Accuracy = successes / total objects.
* Calories ≈ MET × 3.5 × weightKg / 200 × minutes, with MET scaled 5 → 9 by intensity
  (activity ratio) – default weight 70 kg, editable.

## 5. Workouts

| Workout | Length | BPM | Rounds (work/rest) | Content |
|---------|--------|-----|--------------------|---------|
| Warm-up | 3 min | 100 | 40 s / 15 s | jabs, crosses, few hooks, ducks |
| Cardio Boxing | 8 min | 120 | 50 s / 15 s | + hooks, uppercuts, leans, blocks |
| Knockout HIIT | 12 min | 140 | 60 s / 15 s | dense combos, all obstacle types |

Choreography is generated from a library of real boxing combos (1-2, 1-2-3, 1-1-2,
2-3-2, 3-4, 5-6, 1-2-5-6, slip-counter, duck-counter, block-counter …) with a seeded
RNG so each workout is repeatable.

## 6. Comfort & safety

* Stationary play, ~1.5 × 1.5 m area; targets never require stepping.
* Mixed-reality (passthrough) mode by default on Quest 3 so you see your room.
* Rest periods every round; pause on headset removal (`visibilitychange`).
* No artificial locomotion – no motion sickness triggers.

## 7. PC mode (Joy-Con / keyboard)

Joy-Cons have motion sensors but no positional tracking, so PC play judges **actions by
timing** instead of glove collisions:

| Object | PC success condition |
|--------|----------------------|
| Punch target | A punch with the correct hand within ±0.2 s of the beat. Optional strict mode: the type must also match. |
| Block | Guard held still (both hands) for ≥ 0.18 s at the beat |
| Duck | A duck move starting 0.5 s before to 0.2 s after the beat |
| Slip | A body shift away from the wall in the same window |

Gesture pipeline (per Joy-Con, 200 Hz):

1. A gravity low-pass filter gives the linear acceleration.
2. A punch starts when the acceleration exceeds 1.6 g. The first acceleration lobe is integrated to get direction and speed.
3. The direction is classified as jab, uppercut or hook using the calibrated forward, up and right axes, re-aligned to the current gravity.
4. Both hands accelerating together (≥ 0.28 g) count as a duck or slip.
5. Calibration learns the axes per controller, so any grip and the mirrored left/right IMU axes work.

## 8. Tech

* Three.js r170 via import-map (CDN), WebXR `immersive-ar` (passthrough) or `immersive-vr`.
* Controller grips → glove meshes; per-frame velocity for speed & direction.
* Procedural music & SFX via Web Audio (no licensed music).
* Haptic pulses on hit via `gamepad.hapticActuators`.
* Pure-logic modules (`choreography.js`, `scoring.js`, `hitdetect.js`) have no Three.js
  dependency and are unit-tested with Node.
