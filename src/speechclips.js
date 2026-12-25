// Pre-rendered coach voice: plays mp3 clips (generated offline with edge-tts, see
// tools/gen_speech.py) instead of the browser's speechSynthesis, which is silent in the
// Meta Quest Browser. Pure JS + Web Audio, no DOM, so it is unit-testable with mocks.
//
// audio/speech/manifest.json lists every clip:
//   { version, voice, clips: [{ id, text, rate, hot }] }
// A clip is found by the exact text the game asks to speak plus the speech rate.
//   hot  = real-time lines (combo call-outs, round cues, corrections) – decoded up front so
//          they start instantly; if one is not ready yet it is skipped (caller falls back).
//   !hot = long / rare lines (lessons, workout summary) – fetched + decoded when needed.

/** Stable clip id for a line: readable slug + FNV-1a hash of "rate|text" (also used by the generator). */
export function speechId(text, rate = 1.1) {
  const key = `${Number(rate).toFixed(2)}|${text}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return `${slug || 'clip'}-${h.toString(16).padStart(8, '0')}`;
}

const LRU_SIZE = 8; // decoded buffers of non-hot clips kept in memory

export class ClipVoice extends EventTarget {
  /** @param baseUrl folder holding manifest.json + <id>.mp3  @param fetchFn (url) => Promise<Response> */
  constructor({ baseUrl = new URL('../audio/speech/', import.meta.url).href, fetchFn = (u) => globalThis.fetch(u) } = {}) {
    super();
    this.baseUrl = baseUrl;
    this.fetchFn = fetchFn;
    this.state = 'idle';       // 'idle' | 'loading' | 'ready' (manifest found) | 'unavailable'
    this.voice = '';
    this.entries = new Map();  // id -> {id, text, rate, hot}
    this.hotTotal = 0;
    this.hotLoaded = 0;
    this._buffers = new Map(); // id -> AudioBuffer (decoded)
    this._pending = new Map(); // id -> Promise<AudioBuffer>
    this._manifest = null;
    this._preloading = null;
    this._token = 0;
    this._current = null;
  }

  _setState(s) { this.state = s; this.dispatchEvent(new Event('state')); }

  /** Load manifest.json once. Resolves true when clips are available. */
  loadManifest() {
    if (this._manifest) return this._manifest;
    this._setState('loading');
    this._manifest = (async () => {
      try {
        const res = await this.fetchFn(`${this.baseUrl}manifest.json`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const m = await res.json();
        for (const c of m.clips || []) this.entries.set(c.id, c);
        this.voice = m.voice || '';
        this.hotTotal = [...this.entries.values()].filter((e) => e.hot).length;
        this._setState(this.entries.size ? 'ready' : 'unavailable');
        return this.entries.size > 0;
      } catch {
        this._setState('unavailable');
        return false;
      }
    })();
    return this._manifest;
  }

  get available() { return this.state === 'ready'; }

  entry(text, rate = 1.1) { return this.entries.get(speechId(text, rate)) || null; }
  has(text, rate = 1.1) { return !!this.entry(text, rate); }

  async _fetchDecode(ctx, e) {
    const res = await this.fetchFn(`${this.baseUrl}${e.id}.mp3`);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${e.id}`);
    return ctx.decodeAudioData(await res.arrayBuffer());
  }

  _load(ctx, e) {
    const have = this._buffers.get(e.id);
    if (have) return Promise.resolve(have);
    if (this._pending.has(e.id)) return this._pending.get(e.id);
    const p = this._fetchDecode(ctx, e).then((buf) => {
      this._pending.delete(e.id);
      this._buffers.set(e.id, buf);
      if (!e.hot) { // LRU for the long clips: drop the oldest decoded non-hot buffer
        const cold = [...this._buffers.keys()].filter((id) => !this.entries.get(id)?.hot);
        while (cold.length > LRU_SIZE) this._buffers.delete(cold.shift());
      }
      return buf;
    }, (err) => { this._pending.delete(e.id); throw err; });
    this._pending.set(e.id, p);
    return p;
  }

  /** Decode all hot clips (4 at a time). Needs an AudioContext (created from a user gesture). */
  preload(ctx) {
    if (!ctx) return Promise.resolve();
    if (this._preloading) return this._preloading; // already running: share it
    this._preloading = (async () => {
      try {
        if (!(await this.loadManifest())) return;
        const todo = [...this.entries.values()].filter((e) => e.hot && !this._buffers.has(e.id));
        this.hotLoaded = this.hotTotal - todo.length;
        let next = 0;
        const worker = async () => {
          while (next < todo.length) {
            const e = todo[next++];
            try { await this._load(ctx, e); } catch { /* missing clip: that line falls back to captions / browser speech */ }
            this.hotLoaded++;
            this.dispatchEvent(new Event('progress'));
          }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
      } finally { this._preloading = null; }
    })();
    return this._preloading;
  }

  /**
   * Play the clip for `text`. Returns false if there is no (ready) clip so the caller can fall back.
   * Starting a clip always cuts the previous one (like speechSynthesis.cancel()). onEnd fires when the
   * clip ends, is cut off, or fails.
   */
  play(ctx, dest, text, { rate = 1.1, onEnd = () => {} } = {}) {
    const e = this.entry(text, rate);
    if (!e || !ctx) return false;
    const buf = this._buffers.get(e.id);
    if (!buf && e.hot) { this._load(ctx, e).catch(() => {}); return false; } // too late for a real-time line
    this.stop();
    const token = ++this._token;
    const start = (b) => {
      if (token !== this._token) return;
      let done = false;
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(dest);
      const finish = () => {
        if (done) return;
        done = true;
        if (this._current === src) this._current = null;
        try { src.disconnect(); } catch { /* ignore */ }
        onEnd();
      };
      src.onended = finish;
      this._current = src;
      try { src.start(); } catch { finish(); }
    };
    if (buf) { start(buf); return true; }
    // long clip not decoded yet: fetch it (a few hundred ms) and then play, unless cut off meanwhile
    this._load(ctx, e).then(start, () => { if (token === this._token) onEnd(); });
    return true;
  }

  stop() {
    this._token++;
    const src = this._current;
    this._current = null;
    if (src) { try { src.stop(); } catch { /* already stopped */ } }
  }
}
