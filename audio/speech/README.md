# Coach speech (pre-rendered with edge-tts)

The Meta Quest Browser exposes `speechSynthesis` but plays no sound, so the spoken coach is
pre-rendered to mp3 files with [edge-tts](https://github.com/rany2/edge-tts) (Microsoft Edge neural voices).

* **Meta Quest / headset sessions:** always play these files.
* **PC:** *Coach voice → Voice source* lets the player choose *Browser speech* (Web Speech API, default)
  or *Audio files*.
* A line without a clip (for example a brand-new call-out) falls back to browser speech; the caption
  above the coach is always shown.

## Generate / refresh the files

```bash
pip install -r tools/requirements.txt
npm run speech          # = node tools/speech-manifest.mjs && python3 tools/gen_speech.py --prune
```

* `manifest.json` lists every line (`id`, `text`, `rate`, `hot`). It is built from the coach's own word lists
  (`src/coachvoice.js`, `src/choreography.js`, lessons in `src/coach.js`, `src/speechlines.js`), so
  re-run `npm run speech` whenever you add a combo, correction, tip or lesson. `npm test` fails if a
  line the coach can say is missing from the manifest list.
* Files are named `<slug>-<hash>.mp3`; only missing files are rendered (`--force` re-renders all,
  `--voice en-US-AriaNeural` changes the voice; list voices with `edge-tts --list-voices`).
* The GitHub Action *Generate coach speech* does the same and commits the result.
* `hot` clips (combo call-outs, round cues, corrections, tips) are decoded at start-up so they play
  instantly; long/rare ones (lessons, workout summary) are fetched when needed.
