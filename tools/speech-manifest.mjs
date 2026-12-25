// Writes audio/speech/manifest.json: the list of every line the coach can say.
// Usage: node tools/speech-manifest.mjs [--voice en-US-GuyNeural]
// Then render the mp3 files with: python3 tools/gen_speech.py   (npm run speech does both)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { buildManifest, extractLessons } from '../src/speechlines.js';

const arg = process.argv.indexOf('--voice');
const voice = arg > 0 ? process.argv[arg + 1] : process.env.SPEECH_VOICE || 'en-US-GuyNeural';
const lessons = extractLessons(readFileSync(new URL('../src/coach.js', import.meta.url), 'utf8'));
const manifest = buildManifest(lessons, { voice });
const dir = new URL('../audio/speech/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('manifest.json', dir), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`manifest.json: ${manifest.clips.length} clips (${manifest.clips.filter((c) => c.hot).length} real-time), voice ${voice}`);
