// Procedural workout music + SFX using the Web Audio API (no licensed music needed).

// Four-bit masks, least significant bit = first beat of the bar.
const GROOVES = {
  warmup: { kick: 5, offHat: 10, bass: 5 },
  cardio: { kick: 15, offHat: 15, bass: 15 },
  hiit:   { kick: 15, offHat: 15, bass: 13 },
  mitts:  { kick: 5, offHat: 0, bass: 1 }, // leave room for the spoken combinations
};
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.playing = false;
    this.nextBeat = 0;
    this.beatIndex = 0;
    this.startAt = 0;
    this.bpm = 120;
    this.restFn = () => false;
    this._timer = null;
    this._noise = null;
  }

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.55;
    this.musicGain.connect(this.master);
    // white noise buffer for hats/snares
    const len = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this._noise = buf;
  }

  get now() { return this.ctx ? this.ctx.currentTime : performance.now() / 1000; }

  /** Song time in seconds (frozen while the context is suspended). */
  songTime() { return this.now - this.startAt; }

  /**
   * Song time the player was *hearing* at performance.now() == perfMs.
   * Uses getOutputTimestamp() so audio output latency is compensated.
   */
  songTimeAtPerf(perfMs) {
    const ts = this.ctx?.getOutputTimestamp?.();
    if (ts && typeof ts.contextTime === 'number' && typeof ts.performanceTime === 'number' && ts.performanceTime > 0) {
      return ts.contextTime + (perfMs - ts.performanceTime) / 1000 - this.startAt;
    }
    return this.songTime() - (performance.now() - perfMs) / 1000 - (this.ctx?.outputLatency || this.ctx?.baseLatency || 0);
  }

  /**
   * Start the beat. `restFn(songTime)` returns true during rest rounds (softer music).
   * Song time 0 is `delay` seconds from now.
   */
  startMusic(bpm, restFn, delay = 0.3, workout = 'cardio') {
    this.stopMusic();
    this.bpm = bpm;
    this.groove = GROOVES[workout] || GROOVES.cardio;
    this.restFn = restFn || (() => false);
    this.startAt = this.now + delay;
    this.nextBeat = this.startAt;
    this.beatIndex = 0;
    this.playing = true;
    this._timer = setInterval(() => this._schedule(), 25);
    this._schedule();
  }

  stopMusic() {
    this.playing = false;
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  suspend() { this.ctx?.suspend(); }
  resume() { this.ctx?.resume(); }

  _schedule() {
    if (!this.playing || !this.ctx) return;
    const spb = 60 / this.bpm;
    while (this.nextBeat < this.now + 0.15) {
      const t = this.nextBeat;
      const i = this.beatIndex;
      const rest = this.restFn(t - this.startAt);
      const bar = Math.floor(i / 4);
      if (i < 8) {
        // count-in: rim clicks, accent on bar starts
        this._click(t, i % 4 === 0 ? 1400 : 1000);
      } else if (rest) {
        if (i % 2 === 0) this._kick(t, 0.5);
        this._pad(t, spb * 2, bar);
      } else {
        const mask = 1 << (i % 4);
        if (this.groove.kick & mask) this._kick(t, 1);
        if (i % 4 === 1 || i % 4 === 3) this._snare(t);
        if (this.groove.offHat & mask) this._hat(t + spb / 2, 0.25);
        this._hat(t, 0.12);
        if (this.groove.bass & mask) this._bass(t, spb * 0.9, bar, i % 4);
      }
      this.nextBeat += spb;
      this.beatIndex++;
    }
  }

  _env(gainNode, t, peak, decay) {
    gainNode.gain.setValueAtTime(0.0001, t);
    gainNode.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  }

  _kick(t, vol) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    this._env(g, t, 0.9 * vol, 0.25);
    o.connect(g).connect(this.musicGain);
    o.start(t); o.stop(t + 0.3);
  }

  _noiseHit(t, vol, decay, type, freq) {
    const s = this.ctx.createBufferSource();
    s.buffer = this._noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq;
    const g = this.ctx.createGain();
    this._env(g, t, vol, decay);
    s.connect(f).connect(g).connect(this.musicGain);
    s.start(t, Math.random() * 0.5); s.stop(t + decay + 0.05);
  }

  _hat(t, vol) { this._noiseHit(t, vol, 0.05, 'highpass', 7000); }
  _snare(t) { this._noiseHit(t, 0.5, 0.18, 'bandpass', 1800); }

  _click(t, freq) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square'; o.frequency.value = freq;
    this._env(g, t, 0.25, 0.05);
    o.connect(g).connect(this.musicGain);
    o.start(t); o.stop(t + 0.08);
  }

  _bass(t, dur, bar, step) {
    // i - VI - III - VII progression in A minor
    const roots = [55, 43.65, 65.41, 49];
    const f = roots[bar % 4] * (step === 2 ? 2 : 1);
    const o = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = f;
    flt.type = 'lowpass'; flt.frequency.value = 600;
    this._env(g, t, 0.35, dur);
    o.connect(flt).connect(g).connect(this.musicGain);
    o.start(t); o.stop(t + dur + 0.05);
  }

  _pad(t, dur, bar) {
    const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
    for (const f of chords[Math.floor(bar / 2) % 4]) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.05, t + dur * 0.3);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.musicGain);
      o.start(t); o.stop(t + dur + 0.05);
    }
  }

  // ---- SFX (played immediately) ----
  hit(power, perfect) {
    if (!this.ctx) return;
    const t = this.now;
    this._noiseHit(t, power ? 0.9 : 0.5, 0.12, 'lowpass', power ? 2500 : 1500);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(perfect ? 880 : 660, t);
    o.frequency.exponentialRampToValueAtTime(perfect ? 1320 : 440, t + 0.1);
    this._env(g, t, 0.25, 0.15);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.2);
  }

  miss() {
    if (!this.ctx) return;
    const t = this.now;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.2);
    this._env(g, t, 0.18, 0.22);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.25);
  }

  ui() {
    if (!this.ctx) return;
    this._click(this.now, 1800);
  }

  // ---- coach voice (Web Speech API speech synthesis) ----

  /** True if the browser exposes speech synthesis (voices may still be missing – see speechVoices()). */
  get speechSupported() {
    return typeof globalThis.speechSynthesis !== 'undefined' && typeof globalThis.SpeechSynthesisUtterance === 'function';
  }

  /** English voices first, preferring natural / network voices. */
  speechVoices() {
    if (!this.speechSupported) return [];
    const all = globalThis.speechSynthesis.getVoices?.() || [];
    const score = (v) => (/^en/i.test(v.lang) ? 10 : 0) + (/natural|neural|google|samantha|aria|jenny|guy/i.test(v.name) ? 3 : 0)
      + (/en[-_]US/i.test(v.lang) ? 1 : 0);
    return [...all].sort((a, b) => score(b) - score(a));
  }

  /** Pick a voice by name ('' = automatic). */
  setVoice(name) { this.voiceName = name || ''; }

  /**
   * Speak `text`. interrupt=true cuts off the current line. onEnd fires when this line finishes
   * (or fails). Music is ducked while the coach talks. Returns false if speech is unavailable.
   */
  speak(text, { interrupt = false, rate = 1.1, onEnd = () => {} } = {}) {
    if (!this.speechSupported) { onEnd(); return false; }
    try {
      const synth = globalThis.speechSynthesis;
      const u = new globalThis.SpeechSynthesisUtterance(text);
      const voices = this.speechVoices();
      const v = voices.find((x) => x.name === this.voiceName) || voices[0];
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
      u.rate = rate; u.pitch = 1.0; u.volume = 1.0;
      const finish = () => { if (this._utt === u) { this._utt = null; this._duck(false); } onEnd(); };
      u.onend = finish; u.onerror = finish;
      if (interrupt || synth.speaking || synth.pending) synth.cancel();
      this._utt = u; // keep a reference: Chrome may garbage-collect it and never fire onend
      this._duck(true);
      synth.speak(u);
      return true;
    } catch { onEnd(); return false; }
  }

  stopSpeech() { try { if (this.speechSupported) globalThis.speechSynthesis.cancel(); } catch { /* ignore */ } this._duck(false); }

  _duck(on) {
    if (!this.musicGain || !this.ctx) return;
    try { this.musicGain.gain.setTargetAtTime(on ? 0.25 : 0.55, this.ctx.currentTime, 0.08); } catch { /* ignore */ }
  }

  /** Back-compat: immediate interrupting line. */
  say(text) { this.speak(text, { interrupt: true }); }
}
