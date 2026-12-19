# 🥊 QuestBox – VR Boxing Workout for Meta Quest 3

A rhythm-boxing fitness game for **Meta Quest 3**, inspired by **BOXVR / FitXR Boxing**.
Built with **WebXR + Three.js**, so it runs right in the **Meta Quest Browser**: no Unity build,
no sideloading, no store submission.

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

### Run locally

```bash
npm start            # serves on http://localhost:8080
```
To test on the headset from your PC, use `adb reverse tcp:8080 tcp:8080` over USB
(localhost counts as a secure context), or use any HTTPS tunnel.
On a desktop browser, **Desktop demo (auto-play)** runs a bot boxer through the selected workout.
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
test/                   unit tests, full-workout simulation, headless smoke test
```

## Tests

```bash
npm test             # Node >= 22.15
```
* `logic.test.js`: choreography validity and determinism, hit rules, scoring, calories.
* `simulation.test.js`: replays every workout at 72 fps with an ideal boxer at 3 heights
  (≥ 98 % accuracy expected), an idle player (0 points) and a wrong-hand player.
* `smoke.test.js`: boots `main.js` with mocked Three.js/DOM/audio and runs a full demo workout through the real game loop.

## Tuning

Hit thresholds are in `src/hitdetect.js` (`TUNING`), and object speed and timing windows are in `src/layout.js`.
Workouts and combos are in `src/choreography.js`.

## Health note

This is a game, not medical advice. Calorie numbers are estimates based on METs (about 7.9 MET measured for VR boxing). Warm up, stay hydrated, and stop if you feel unwell.

## License

MIT
