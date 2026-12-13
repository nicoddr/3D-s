export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  isMuted() {
    return this.muted;
  }

  #ensureContext() {
    if (this.muted) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.#buildNoiseBuffer(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  #buildNoiseBuffer(ctx) {
    const length = Math.floor(ctx.sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  unlock() {
    this.#ensureContext();
  }

  playWhoosh() {
    const ctx = this.#ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.6, now);
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(1150, now + 0.08);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.24);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    src.start(now);
    src.stop(now + 0.27);
  }

  playImpact(intensity = 0.6, profile = 'porcelain') {
    const ctx = this.#ensureContext();
    if (!ctx) return;

    const power = Math.max(0.06, Math.min(1.0, intensity));
    const now = ctx.currentTime;

    // 1. Low weighted thud
    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    const baseFreq = profile === 'obsidian' ? 118 : profile === 'gold' ? 148 : 138;
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(baseFreq * (0.94 + power * 0.2), now);
    thudOsc.frequency.exponentialRampToValueAtTime(42, now + 0.085);

    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.linearRampToValueAtTime(0.24 * power, now + 0.004);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    thudOsc.connect(thudGain);
    thudGain.connect(ctx.destination);
    thudOsc.start(now);
    thudOsc.stop(now + 0.12);

    // 2. Surface contact transient click
    if (this.noiseBuffer) {
      const clickSrc = ctx.createBufferSource();
      clickSrc.buffer = this.noiseBuffer;

      const clickFilter = ctx.createBiquadFilter();
      clickFilter.type = 'bandpass';
      clickFilter.Q.setValueAtTime(2.4, now);
      clickFilter.frequency.setValueAtTime(
        profile === 'crystal' ? 2400 : profile === 'gold' ? 1950 : profile === 'obsidian' ? 980 : 1550,
        now,
      );

      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(0.0001, now);
      clickGain.gain.linearRampToValueAtTime(0.14 * power, now + 0.003);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

      clickSrc.connect(clickFilter);
      clickFilter.connect(clickGain);
      clickGain.connect(ctx.destination);
      clickSrc.start(now);
      clickSrc.stop(now + 0.05);
    }

    // 3. Material-specific subtle resonant overtone
    if (profile === 'crystal' || profile === 'gold' || profile === 'porcelain') {
      const tone = ctx.createOscillator();
      const toneGain = ctx.createGain();
      const ringFreq =
        profile === 'crystal'
          ? 1820 + Math.random() * 140
          : profile === 'gold'
            ? 1240 + Math.random() * 90
            : 890 + Math.random() * 70;
      const decay = profile === 'crystal' ? 0.14 : profile === 'gold' ? 0.17 : 0.075;

      tone.type = 'triangle';
      tone.frequency.setValueAtTime(ringFreq, now);
      toneGain.gain.setValueAtTime(0.0001, now);
      toneGain.gain.linearRampToValueAtTime((profile === 'porcelain' ? 0.032 : 0.055) * power, now + 0.003);
      toneGain.gain.exponentialRampToValueAtTime(0.0001, now + decay);

      tone.connect(toneGain);
      toneGain.connect(ctx.destination);
      tone.start(now);
      tone.stop(now + decay + 0.02);
    }
  }

  playSettleChime() {
    const ctx = this.#ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Delicate crystalline C6 - G6 - D7 major-9th bell partials
    const notes = [1046.5, 1567.98, 2349.32];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.036;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.045 / (idx * 0.45 + 1), start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.56);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.58);
    });
  }

  playUiTick() {
    const ctx = this.#ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.016);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.035, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.022);
  }
}
