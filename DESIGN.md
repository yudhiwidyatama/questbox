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
* Rest periods every round; pause on headset removal or system menu (`visibilitychange`). No auto-resume: the pause menu stays up.
* In-VR pause: A/B/X/Y (`buttons[4]/[5]`, edge-triggered) or a 0.6 s hold on a hip pad, which works for hand tracking.
  The menu has Resume (3‑2‑1 countdown), Restart, Quit and Exit VR (`XRSession.end()`). Exit VR pads also appear on the menu and results screens.
* Meta long-press = system recenter → `reset` on the reference space → re-calibrate the stage to the new head pose.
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
2. A punch starts when the acceleration exceeds 1.3 g by default, or the personal value from the sparring tune-up.
   The first acceleration lobe is integrated to get direction and speed (minimum 0.7 m/s by default).
3. The direction is classified as jab, uppercut or hook using the calibrated forward, up and right axes, re-aligned to the current gravity.
4. Both hands accelerating together (≥ 0.28 g) count as a duck or slip.
5. Calibration learns the axes per controller, so any grip and the mirrored left/right IMU axes work.

**Sparring tune-up** (about 25 s) personalises the thresholds:
- 1.5 s of still guard measures the sensor noise.
- Then 12 prompts, 1.4 s apart: L/R jab ×2, hook ×2 and uppercut ×1. Punches are recorded with very permissive detection.
- Personal values:
  - onset = 0.55 × median punch peak, clamped to [floor, 1.6 g]
  - floor = max(0.8 g, 3 × noise, 1.4 × the body-move peak measured during calibration), so ducks and slips never become punches
  - min speed = 0.45 × median speed, clamped to [0.3, 0.9] m/s
- A sensitivity slider (0.6–1.8×) divides the thresholds afterwards.

## 7b. Coach

New players often know only one punch, so a 3D coach demonstrates the moves (similar to FitXR's instructor):
- **Learn screen**: each move loops in slow motion (¼–1×) with form cues.
- **In workouts**: the coach stands front-right and performs every upcoming object's move so that its impact lands on the beat.
- The coach mirrors you: the blue glove is on the screen-left and copies your left hand. A slip toward the open side is shown away from the wall.
- Animation is keyframed glove targets relative to the chest, plus body yaw, dip, shift and tilt, solved with analytic two-bone IK for the arms and legs.
- **Character (Coach Kai)**: an original stylised design. The large head gives a friendly, readable silhouette at 3 m, and the face uses simple shapes
  that stay crisp in VR without textures. Everything is generated procedurally as one `SkinnedMesh` with vertex colours
  (≈ 20k vertices, 40k triangles, 1 draw call, well inside Quest's draw-call budget).
  - The rig is flat: 19 bones, each posed directly in coach space from the IK joints.
    Each limb rotation is the shortest "swing" from its parent's frame, so there's no twist flipping and no candy-wrapper joints.
    Bones carry VRM humanoid names.
  - Face bones: the eyes scale for blinks and squints, a hinged "D" mouth opens for speech, and the brows tilt and raise. Presets are neutral, focus, happy and shout.
  - The shoes stay planted on the floor even when the leg IK can't quite reach its target.

Technique cues used:
- **Jab**: lead hand straight out from the chin, fist rotating palm-down, quick snap back, rear hand guarding the face.
- **Cross**: rear foot pivots, hips and shoulders rotate, straight line.
- **Hook**: elbow at about 90° and near shoulder height, power from the hip and foot pivot rather than the arm, tight arc with no wind-up.

## 7c. Coach voice

A real trainer calls the combo *before* you throw it, so the voice is a planner, not a narrator:
- **Combo call-outs** are spoken before each combo. They start at the first move minus (estimated speech time + 0.35 s), at least 1 s before.
  A call-out that can't finish before the first move is dropped.
  A repeated combo is called as "Again!".
  Long all-punch combos use boxing numbers ("one, two, three, four, five, six"). Long mixed combos only call their first four moves.
- **Priorities**:
  - 3: rounds and sparring prompts. These interrupt anything.
  - 2: combo calls and "ten seconds".
  - 1: corrections and cheers.
  A lower line waits in a single slot until it expires, so nothing is ever said late.
- **Corrections** come from the real failure reason: wrong hand, too slow, wrong punch type, missed block/duck/slip,
  or 3 misses in a row. They're throttled to once per 7 s per type.
- **Levels**: Full, Essential or Off. Captions above the coach always show the line, which also covers browsers without speech voices.
- The backend is `speechSynthesis`. It prefers English natural voices, ducks the music while speaking, and reports the end of each line so the next one can start.

## 7d. Scenery: tropical beach

In VR (and the desktop demo / PC mode) you box on a teak deck on a Bali / Lombok-style beach. Mixed reality still shows your room.
The rooftop ring (7e) and the neon gym are kept as options. The setting is stored as `questbox.scenery`:

| Setting | Look |
|---------|------|
| `beach-auto` (default) | Time of day follows the workout: Warm-up = sunrise, Cardio Boxing = midday, Knockout HIIT = sunset |
| `beach-sunrise` / `beach-day` / `beach-sunset` | Fixed time of day |
| `gym` | The original neon gym |

What's in the scene (`src/beach.js`, all generated in code, no downloaded assets):
- **Sky**: a shader dome with a horizon-to-zenith gradient, the sun disc and glow, and clouds from a tiling noise texture that drift slowly.
- **Sea**: a shader on a polar grid (~19k vertices, dense near you). Four travelling waves roll toward the beach and calm down in the shallows.
  It has Fresnel sky reflection, a sun highlight and glitter path, turquoise shallows and deep blue offshore, foam that rolls up the sand,
  a waterline that creeps up and down, and haze to the horizon in the sky's own colour (no seam).
- **Sand**: a ~27k-vertex mesh with ripples, dunes and wet / dry / grassy colours. Shadows of the deck, hut and palms are baked into the
  vertex colours for the current sun direction, so there are no real-time shadow maps.
- **Deck**: 4.4 × 6 m of instanced teak planks at floor height (y = 0). It covers the coach's spot 3 m ahead. Inlaid lane lights replace the gym's neon lanes.
- **Props**: about 60 instanced palms (trunk bend and leaf flutter in the vertex shader), lava rocks at the waterline, shrubs, a bale hut,
  jukung outrigger boats (two beached, three bobbing at sea), tiki torches, gulls and a volcano with islands on the horizon.
- **Comfort**: everything within reach is still. Only distant things move (waves, clouds, boats, birds), and palms are kept out of the view
  toward the targets.

Music reactivity: the deck lane lights, torch flames and sea glitter pulse on every beat during work rounds and calm down in rest rounds.
The torch flames grow with your combo.

Quest 3 budget: about 15 draw calls for the whole beach, Lambert materials, no shadow maps, and two full-screen shaders (sky and sea).
The camera far plane is 1000 m so the horizon is not clipped. The terrain maths (`src/beachmath.js`) is pure JS and unit-tested,
and the sea shader uses the same ground formula (its constants are injected from JS).

## 7e. Scenery: rooftop ring, city at night

A professional ring on the roof of a 150 m tower in a Jakarta-style city. Settings `rooftop-auto` (Warm-up = dusk, Cardio Boxing = night,
Knockout HIIT = rainy night), `rooftop-dusk`, `rooftop-night` and `rooftop-rain`. It is built the first time it is chosen (`src/rooftop.js`, with
`rooftopkit.js`, `rooftopcity.js`, `rooftopring.js` and `rooftopfx.js`),
and the layout, looks and billboard text are pure JS in `src/rooftopmath.js` (unit-tested).

What's in the scene (all generated in code, no downloaded assets):
- **Ring**: 7.4 m inside the ropes, canvas top at floor height (y = 0) with a centre logo, red / blue / neutral corners, scuff marks and a skirt banner.
  Four ropes (0.46 / 0.76 / 1.07 / 1.37 m) with a slight sag, rope spacers, chrome corner posts with turnbuckles, corner pads, LED post caps,
  steps, stools, buckets and a towel on the top rope. Inlaid lane lights replace the gym's neon lanes.
- **Lighting rig**: a square truss (towers + frame, with real lacing) at 5.2 m, 24 par cans aimed at the ring, line-array speakers, and soft
  light beams aimed at the corners, sides and back (never across the targets in front).
- **Roof**: concrete pavers, a glass balustrade on a kerb with a handrail and foot lights, a helipad (markings, green perimeter lights,
  windsock), a stair penthouse with a lit EXIT sign and an antenna mast with microwave dishes and an aviation light, water tanks on a steel
  stand with ladders and pipes, HVAC condensers with fans and a cable tray, planters with frangipani trees, benches, a heavy-bag rack,
  a judges' table with a bell and a TV camera.
- **City**: ~470 towers (~960 instanced boxes with setback tiers and roof plant rooms) on a 120 m street grid, in five facade styles
  (glass curtain wall, office, ribbon windows, apartments, plain). One shader draws the windows: per-floor and per-window lighting,
  warm / cool lights, the odd flickering TV, sky reflections on glass, lit lobbies, LED fins and LED crowns. A supertall with a spire
  has a crown that pulses with the music. A lower neighbour has a lit rooftop pool you can look down on.
- **Streets**: one shader for the whole ground: low-rise roofs with lamps, a park with lit paths around a floodlit monument with a golden
  flame, roads with lane markings, sodium street-lamp pools, and moving head- and tail-lights. Two elevated toll roads (stacked where they
  cross) on piers, with faster traffic and lit parapets.
- **Sky**: gradient with city light pollution, stars that twinkle, a moon with maria, clouds lit from below. Aircraft and a helicopter
  with blinking navigation lights, aviation lights on tall towers, tower cranes that slowly slew, and searchlights sweeping the sky.
- **Billboards**: two LED screens on towers ahead-left and ahead-right (eye level, ~130 m away): FIGHT!, your combo with the multiplier,
  BREATHE in rest rounds, and a music equaliser drawn by the shader. Their canvas is half resolution and redraws at most ~3x a second.
- **Rainy night**: low glowing clouds, closer haze, rain streaks (only outside the ring), and wet surfaces: shinier canvas, pavers and metal,
  and light reflections smeared along the roads.

Music reactivity: LED strips, par cans, lane lights, light beams, the supertall's crown and the billboards pulse on every beat during
work rounds and calm down in rest rounds. Searchlights brighten as your combo grows.

Comfort: everything within reach is still. Only distant things move (traffic, cranes, aircraft, clouds, searchlights). The corridor
straight ahead is kept low so the view opens over the city, the billboards are 25-70° off to the side, and rain never falls inside the ring.

Quest 3 budget: 13 draw calls for the whole rooftop (14 in the rain), ~116k triangles, no shadow maps, no post-processing.
Measured in a full workout frame with the coach, HUD and targets: 27 draw calls and 160k triangles (the beach: 24 and 373k).
Window, street and car patterns fade to their average colour when they get smaller than a pixel (`fwidth`), so the distant city doesn't
shimmer. Fog runs to the horizon colour of the sky, so the city melts into it.

## 8. Tech

* Three.js r170 via import-map (CDN), WebXR `immersive-ar` (passthrough) or `immersive-vr`.
* Controller grips → glove meshes; per-frame velocity for speed & direction.
* Procedural music & SFX via Web Audio (no licensed music).
* Haptic pulses on hit via `gamepad.hapticActuators`.
* Pure-logic modules (`choreography.js`, `scoring.js`, `hitdetect.js`) have no Three.js
  dependency and are unit-tested with Node.
