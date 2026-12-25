// Settings for the coach's voice source (index.html, "Coach voice" row):
//   * Meta Quest Browser / headset: speechSynthesis is silent there, so the pre-rendered audio files
//     (audio/speech/*.mp3, made with edge-tts) are always used – the choice is hidden.
//   * PC: the player picks Web Speech API ("Browser speech") or the audio files.
// Loaded after main.js, which exposes window.questbox.audio.
const KEY = 'questbox.voiceEngine';
const $ = (id) => document.getElementById(id);

export function initVoiceSource(audio, { storage = globalThis.localStorage } = {}) {
  const select = $('voice-engine'), wrap = $('voice-engine-wrap'), status = $('voice-source-status'), pick = $('voice-name')?.closest('label');
  const headset = audio.isQuestBrowser();
  const saved = storage.getItem(KEY) === 'clips' ? 'clips' : 'browser';
  audio.setVoiceEngine(saved);
  if (select) select.value = saved;
  if (wrap) wrap.hidden = headset;

  const refresh = () => {
    const clips = audio.voiceEngine === 'clips';
    if (pick) pick.hidden = clips; // the browser voice list only matters for Web Speech
    if (!status) return;
    if (!clips) { status.textContent = ''; return; }
    const c = audio.clips;
    const where = headset ? 'Meta Quest Browser: the coach speaks from recorded audio files (browser speech is silent here).'
      : 'Coach speaks from recorded audio files.';
    if (c.state === 'unavailable') {
      status.textContent = headset
        ? 'Coach audio files not found (audio/speech/) – only captions are shown. Generate them with "npm run speech".'
        : 'Coach audio files not found (audio/speech/) – using browser speech instead. Generate them with "npm run speech".';
    } else if (c.state === 'ready' && c.hotTotal && c.hotLoaded < c.hotTotal) {
      status.textContent = `${where} Loading ${c.hotLoaded}/${c.hotTotal}…`;
    } else if (c.state === 'ready') status.textContent = `${where} ${c.entries.size} clips (${c.voice || 'edge-tts'}).`;
    else status.textContent = `${where} Loading…`;
  };

  select?.addEventListener('change', () => {
    const v = select.value === 'clips' ? 'clips' : 'browser';
    storage.setItem(KEY, v);
    audio.setVoiceEngine(v);
    audio.stopSpeech();
    refresh();
  });
  audio.clips.addEventListener('state', refresh);
  audio.clips.addEventListener('progress', refresh);
  // an immersive session (any headset browser) can't be trusted with speechSynthesis either
  if (typeof MutationObserver === 'function' && globalThis.document?.body) {
    new MutationObserver(() => { audio.setXRActive(document.body.classList.contains('in-xr')); refresh(); })
      .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  refresh();
  return { refresh };
}

if (globalThis.questbox?.audio && globalThis.document) initVoiceSource(globalThis.questbox.audio);
