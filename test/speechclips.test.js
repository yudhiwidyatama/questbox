// Audio-file coach voice: clip lookup/playback (ClipVoice) and backend selection in AudioEngine
// (Quest Browser -> clips; PC -> player's choice; missing clip -> browser speech).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ClipVoice, speechId } from '../src/speechclips.js';
import { AudioEngine } from '../src/audio.js';

const clip = (text, rate = 1.1, hot = true) => ({ id: speechId(text, rate), text, rate, hot });
const MANIFEST = { version: 1, voice: 'test-voice', clips: [clip('Jab, cross'), clip('Rest. Breathe.'), clip('Long lesson text.', 1.0, false)] };

/** Fake fetch serving the manifest + "mp3" bytes; records requests. */
function fakeFetch({ missing = [] } = {}) {
  const requests = [];
  const fetchFn = async (url) => {
    requests.push(url);
    if (url.endsWith('manifest.json')) return missing.includes('manifest') ? { ok: false, status: 404 } : { ok: true, json: async () => MANIFEST };
    const bad = missing.some((m) => url.includes(m));
    return bad ? { ok: false, status: 404 } : { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
  };
  return { fetchFn, requests };
}

/** Minimal Web Audio mock: sources end only when ended()/stop() is called. */
function fakeCtx() {
  const sources = [];
  return {
    sources,
    currentTime: 0,
    decodeAudioData: async () => ({ duration: 1 }),
    createBufferSource() {
      const s = { started: false, stopped: false, connect() {}, disconnect() {}, start() { this.started = true; },
        stop() { this.stopped = true; queueMicrotask(() => this.onended?.()); }, ended() { this.onended?.(); } };
      sources.push(s);
      return s;
    },
    createGain: () => ({ gain: { value: 1, setTargetAtTime() {} }, connect() {} }),
    createBuffer: () => ({ getChannelData: () => new Float32Array(4) }),
    sampleRate: 4, destination: {},
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('ClipVoice: loads manifest, preloads hot clips, plays and reports the end', async () => {
  const { fetchFn, requests } = fakeFetch();
  const cv = new ClipVoice({ baseUrl: 'http://x/audio/speech/', fetchFn });
  const ctx = fakeCtx();
  assert.equal(cv.play(ctx, {}, 'Jab, cross'), false, 'unknown before the manifest is loaded');
  await cv.preload(ctx);
  assert.equal(cv.state, 'ready');
  assert.equal(cv.voice, 'test-voice');
  assert.equal(cv.hotLoaded, 2);
  assert.ok(requests.includes('http://x/audio/speech/manifest.json'));
  assert.ok(requests.includes(`http://x/audio/speech/${speechId('Jab, cross', 1.1)}.mp3`));
  assert.equal(requests.filter((u) => u.includes('long-lesson')).length, 0, 'non-hot clips are not preloaded');
  let ended = 0;
  assert.equal(cv.play(ctx, {}, 'Jab, cross', { rate: 1.1, onEnd: () => ended++ }), true);
  assert.equal(ctx.sources.at(-1).started, true);
  ctx.sources.at(-1).ended();
  assert.equal(ended, 1);
  assert.equal(cv.play(ctx, {}, 'Not a clip'), false);
  assert.equal(cv.play(ctx, {}, 'Jab, cross', { rate: 1.0 }), false, 'rate is part of the clip identity');
});

test('ClipVoice: a new clip cuts the running one; long clips are fetched on demand', async () => {
  const { fetchFn, requests } = fakeFetch();
  const cv = new ClipVoice({ baseUrl: 'http://x/', fetchFn });
  const ctx = fakeCtx();
  await cv.preload(ctx);
  const ends = [];
  cv.play(ctx, {}, 'Jab, cross', { onEnd: () => ends.push('a') });
  cv.play(ctx, {}, 'Rest. Breathe.', { onEnd: () => ends.push('b') });
  await tick();
  assert.equal(ctx.sources[0].stopped, true);
  assert.deepEqual(ends, ['a']);
  assert.equal(cv.play(ctx, {}, 'Long lesson text.', { rate: 1.0, onEnd: () => ends.push('c') }), true);
  await tick();
  assert.ok(requests.some((u) => u.includes('long-lesson-text')), 'fetched on demand');
  assert.equal(ctx.sources.at(-1).started, true);
});

test('ClipVoice: stop() cancels a clip that is still loading; hot clip not yet decoded is skipped', async () => {
  const { fetchFn } = fakeFetch();
  const cv = new ClipVoice({ baseUrl: 'http://x/', fetchFn });
  const ctx = fakeCtx();
  await cv.loadManifest();
  assert.equal(cv.play(ctx, {}, 'Jab, cross'), false, 'hot clip not decoded yet -> caller falls back');
  cv.play(ctx, {}, 'Long lesson text.', { rate: 1.0 });
  cv.stop();
  await tick();
  assert.equal(ctx.sources.length, 0, 'cut off while loading: never started');
});

test('ClipVoice: no manifest -> unavailable', async () => {
  const cv = new ClipVoice({ baseUrl: 'http://x/', fetchFn: fakeFetch({ missing: ['manifest'] }).fetchFn });
  assert.equal(await cv.loadManifest(), false);
  assert.equal(cv.state, 'unavailable');
});

function engine({ ua = '', clipsPref = 'browser', browserSpeech = true } = {}) {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: ua }, configurable: true });
  globalThis.window = globalThis;
  const ctx = fakeCtx();
  globalThis.AudioContext = function () { return ctx; };
  const spoken = [];
  if (browserSpeech) {
    globalThis.SpeechSynthesisUtterance = function (t) { this.text = t; };
    globalThis.speechSynthesis = { speaking: false, pending: false, getVoices: () => [], cancel() {}, speak(u) { spoken.push(u.text); u.onend?.(); }, addEventListener() {} };
  } else { delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance; }
  const a = new AudioEngine();
  a.clips = new ClipVoice({ baseUrl: 'http://x/', fetchFn: fakeFetch().fetchFn });
  a.setVoiceEngine(clipsPref);
  a.init();
  return { a, ctx, spoken };
}

test('AudioEngine: PC defaults to browser speech; Meta Quest Browser always uses the audio files', async () => {
  const pc = engine({ ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130' });
  assert.equal(pc.a.voiceEngine, 'browser');
  pc.a.speak('Jab, cross');
  assert.deepEqual(pc.spoken, ['Jab, cross']);
  assert.equal(pc.ctx.sources.length, 0);

  const q = engine({ ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 OculusBrowser/38.0 SamsungBrowser/4.0 Chrome/130 VR Safari/537.36' });
  assert.equal(q.a.isQuestBrowser(), true);
  assert.equal(q.a.voiceEngine, 'clips');
  await q.a.clips.preload(q.ctx);
  let ended = 0;
  assert.equal(q.a.speak('Jab, cross', { rate: 1.1, onEnd: () => ended++ }), true);
  assert.equal(q.ctx.sources.at(-1).started, true, 'clip played through Web Audio');
  assert.deepEqual(q.spoken, [], 'browser speech not used');
  q.ctx.sources.at(-1).ended();
  assert.equal(ended, 1);
  // a line without a clip falls back to browser speech
  q.a.speak('Brand new line');
  assert.deepEqual(q.spoken, ['Brand new line']);
});

test('AudioEngine: PC player can choose the audio files; headset sessions force them', async () => {
  const e = engine({ ua: 'Chrome/130', clipsPref: 'clips' });
  assert.equal(e.a.voiceEngine, 'clips');
  await e.a.clips.preload(e.ctx);
  e.a.speak('Rest. Breathe.');
  assert.equal(e.ctx.sources.length, 1);
  e.a.setVoiceEngine('browser');
  assert.equal(e.a.voiceEngine, 'browser');
  e.a.setXRActive(true);
  assert.equal(e.a.voiceEngine, 'clips', 'an immersive session uses audio files');
  e.a.stopSpeech();
  assert.equal(e.ctx.sources.at(-1).stopped, true);
});

test('AudioEngine: without Web Speech and without clips the line is simply skipped (captions remain)', () => {
  const e = engine({ ua: 'Chrome/130', browserSpeech: false });
  let ended = 0;
  assert.equal(e.a.speak('Jab, cross', { onEnd: () => ended++ }), false);
  assert.equal(ended, 1);
  assert.equal(e.a.speechSupported, false);
});
