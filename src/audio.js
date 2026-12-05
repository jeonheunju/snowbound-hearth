/**
 * SNOWBOUND HEARTH v2 — First-Person Procedural WebAudio Engine
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md (Section 4)
 */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.masterGain = null;
    this.whiteNoiseBuffer = null;
    this.brownNoiseBuffer = null;
    this.comboCount = 0;
    this.lastChopTime = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.55;
    this.masterGain.connect(this.ctx.destination);

    this._buildNoiseBuffers();
  }

  _buildNoiseBuffers() {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 1.5;

    this.whiteNoiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const whiteData = this.whiteNoiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      whiteData[i] = Math.random() * 2 - 1;
    }

    this.brownNoiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const brownData = this.brownNoiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      brownData[i] = (lastOut + 0.025 * white) / 1.025;
      lastOut = brownData[i];
      brownData[i] *= 3.2;
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.02);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * 1. 발소리 (playFootstep): 'snow' 바스락거림 vs 'soil' 젖은 흙 둔탁음
   */
  playFootstep(surface = 'snow') {
    this.init();
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer) return;

    const now = this.ctx.currentTime;
    const pitchJitter = 0.92 + Math.random() * 0.16;

    if (surface === 'snow') {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2100 * pitchJitter, now);
      bp.frequency.exponentialRampToValueAtTime(950, now + 0.085);
      bp.Q.setValueAtTime(1.5, now);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain);
      src.start(now, Math.random() * 0.6, 0.11);
    } else {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.075);

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.09);

      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(420, now);

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.06, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

      src.connect(lp);
      lp.connect(nGain);
      nGain.connect(this.masterGain);
      src.start(now, Math.random() * 0.5, 0.07);
    }
  }

  /**
   * 2. 나무 쓰러지는 굉음 (playTreeFall)
   */
  playTreeFall() {
    this.init();
    if (!this.ctx || this.muted) return;

    const now = this.ctx.currentTime;
    // 목재 뒤틀림 끼이익 스윕
    const creak = this.ctx.createOscillator();
    const creakGain = this.ctx.createGain();
    creak.type = 'sawtooth';
    creak.frequency.setValueAtTime(240, now);
    creak.frequency.exponentialRampToValueAtTime(115, now + 0.42);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(680, now);

    creakGain.gain.setValueAtTime(0.01, now);
    creakGain.gain.linearRampToValueAtTime(0.16, now + 0.1);
    creakGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    creak.connect(lp);
    lp.connect(creakGain);
    creakGain.connect(this.masterGain);
    creak.start(now);
    creak.stop(now + 0.46);

    // 0.58초 후 바닥에 묵직하게 떨어지는 쿵 충격음
    const thudTime = now + 0.56;
    const boom = this.ctx.createOscillator();
    const boomGain = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(98, thudTime);
    boom.frequency.exponentialRampToValueAtTime(34, thudTime + 0.24);

    boomGain.gain.setValueAtTime(0.45, thudTime);
    boomGain.gain.exponentialRampToValueAtTime(0.001, thudTime + 0.26);
    boom.connect(boomGain);
    boomGain.connect(this.masterGain);
    boom.start(thudTime);
    boom.stop(thudTime + 0.28);
  }

  /**
   * 3. 물건 집기 / 내려놓기 (playPickup / playDrop)
   */
  playPickup() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(390, now + 0.08);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playDrop() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.11);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playChop(pieces = 2) {
    this.init();
    if (!this.ctx || this.muted) return;

    const now = this.ctx.currentTime;
    if (now - this.lastChopTime < 1.35) {
      this.comboCount = Math.min(8, this.comboCount + 1);
    } else {
      this.comboCount = 0;
    }
    this.lastChopTime = now;
    const semitoneMult = Math.pow(2, this.comboCount / 12);

    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140 * Math.min(1.35, semitoneMult), now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.13);

    oscGain.gain.setValueAtTime(0.55, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);

    if (this.whiteNoiseBuffer) {
      const crackCount = pieces >= 6 ? 2 : 1;
      for (let i = 0; i < crackCount; i++) {
        const offset = i * 0.028;
        const src = this.ctx.createBufferSource();
        src.buffer = this.whiteNoiseBuffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1200 * semitoneMult * (1 + i * 0.18), now + offset);
        filter.Q.setValueAtTime(2.4, now + offset);

        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(0.48, now + offset);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.11);

        src.connect(filter);
        filter.connect(nGain);
        nGain.connect(this.masterGain);
        src.start(now + offset, Math.random() * 0.4, 0.14);
      }
    }
  }

  playCritSplit(pieces = 4) {
    this.playChop(pieces);
    if (!this.ctx || this.muted) return;

    const now = this.ctx.currentTime;
    const freqs = [880, 1320, 1760];
    freqs.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.015);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.985, now + 0.36);

      gain.gain.setValueAtTime(idx === 2 ? 0.12 : 0.22, now + idx * 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.015);
      osc.stop(now + 0.4);
    });
  }

  playThud() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);

    gain.gain.setValueAtTime(0.38, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playStokeFire(isCritPiece = false) {
    this.init();
    if (!this.ctx || this.muted || !this.brownNoiseBuffer) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.brownNoiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(isCritPiece ? 310 : 220, now);
    lp.frequency.linearRampToValueAtTime(140, now + 0.28);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(isCritPiece ? 0.34 : 0.22, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 0.5, 0.32);

    if (this.whiteNoiseBuffer) {
      const tick = this.ctx.createBufferSource();
      tick.buffer = this.whiteNoiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(3400, now + 0.03);

      const tGain = this.ctx.createGain();
      tGain.gain.setValueAtTime(0.16, now + 0.03);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

      tick.connect(hp);
      hp.connect(tGain);
      tGain.connect(this.masterGain);
      tick.start(now + 0.03, Math.random() * 0.5, 0.05);
    }
  }

  playForgeClang() {
    this.init();
    if (!this.ctx || this.muted) return;

    const now = this.ctx.currentTime;
    const carrier = this.ctx.createOscillator();
    const modulator = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const outGain = this.ctx.createGain();

    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(520, now);
    modulator.type = 'sine';
    modulator.frequency.setValueAtTime(520 * 1.414, now);

    modGain.gain.setValueAtTime(360, now);
    modGain.gain.exponentialRampToValueAtTime(8, now + 0.28);

    outGain.gain.setValueAtTime(0.32, now);
    outGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    modulator.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(outGain);
    outGain.connect(this.masterGain);

    modulator.start(now);
    carrier.start(now);
    modulator.stop(now + 0.55);
    carrier.stop(now + 0.55);
  }

  playHeatWave() {
    this.init();
    if (!this.ctx || this.muted || !this.brownNoiseBuffer) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.brownNoiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.setValueAtTime(580, now);
    bp.frequency.exponentialRampToValueAtTime(110, now + 0.85);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.02, now);
    gain.gain.linearRampToValueAtTime(0.55, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, 0, 0.95);
  }

  playExplosion() {
    this.playHeatWave();
    this.playChop(8);
  }
}

export const audio = new SoundEngine();
