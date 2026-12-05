/**
 * SNOWBOUND HEARTH v2 — First-Person Procedural WebAudio Engine
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md (Section 4)
 */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 1.0;
    this.masterGain = null;
    this.whiteNoiseBuffer = null;
    this.brownNoiseBuffer = null;
    this.comboCount = 0;
    this.lastChopTime = 0;
    this.lastPickupTime = 0;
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
    this.masterGain.gain.value = this.muted ? 0 : 0.55 * this.volume;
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
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.55 * this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setVolume(ratio) {
    this.volume = Math.max(0, Math.min(1, Number(ratio) || 0));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.55 * this.volume, this.ctx.currentTime, 0.02);
    }
    return this.volume;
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
   * 3. 물건 집기 / 내려놓기 (playPickup / playDrop) — 8비트 전자음 배제, 건조한 목재 부딪힘 '딱-탁'
   */
  playPickup() {
    this.init();
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer) return;

    const now = this.ctx.currentTime;
    if (now - this.lastPickupTime < 0.055) return;
    this.lastPickupTime = now;

    const jitter = 0.93 + Math.random() * 0.14;

    // 1) 고역 마른 나무껍질 클릭 (2100Hz bandpass, 26ms)
    const clickSrc = this.ctx.createBufferSource();
    clickSrc.buffer = this.whiteNoiseBuffer;
    const clickBp = this.ctx.createBiquadFilter();
    clickBp.type = 'bandpass';
    clickBp.frequency.setValueAtTime(2100 * jitter, now);
    clickBp.Q.setValueAtTime(3.0, now);
    const clickGain = this.ctx.createGain();
    clickGain.gain.setValueAtTime(0.24, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    clickSrc.connect(clickBp);
    clickBp.connect(clickGain);
    clickGain.connect(this.masterGain);
    clickSrc.start(now, Math.random() * 0.6, 0.032);

    // 2) 건조한 장작 공명 '딱-탁' 듀얼 목재 노크 (480Hz / 720Hz)
    const knockFreqs = [480 * jitter, 720 * jitter];
    knockFreqs.forEach((freq, idx) => {
      const t = now + idx * 0.018;
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq, t);
      bp.Q.setValueAtTime(5.2, t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(idx === 0 ? 0.28 : 0.19, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.038);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain);
      src.start(t, Math.random() * 0.5, 0.045);
    });
  }

  playDrop() {
    this.init();
    if (!this.ctx || this.muted || !this.brownNoiseBuffer) return;

    const now = this.ctx.currentTime;
    const body = this.ctx.createBufferSource();
    body.buffer = this.brownNoiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(280, now);
    const bGain = this.ctx.createGain();
    bGain.gain.setValueAtTime(0.32, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    body.connect(lp);
    lp.connect(bGain);
    bGain.connect(this.masterGain);
    body.start(now, Math.random() * 0.4, 0.095);

    if (this.whiteNoiseBuffer) {
      const bark = this.ctx.createBufferSource();
      bark.buffer = this.whiteNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1150, now);
      bp.Q.setValueAtTime(2.6, now);
      const kGain = this.ctx.createGain();
      kGain.gain.setValueAtTime(0.18, now);
      kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
      bark.connect(bp);
      bp.connect(kGain);
      kGain.connect(this.masterGain);
      bark.start(now, Math.random() * 0.5, 0.05);
    }
  }

  /**
   * 4. 도끼질 & 장작 분할 (playChop / playCritSplit) — 날카로운 나무결 파열 어택 + 묵직한 모탕 울림
   */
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
    const pitchMult = Math.min(1.22, Math.pow(2, this.comboCount / 18));

    // 짧은 모탕 임팩트 (둔탁한 저음 전자음 비중 축소: 96Hz -> 54Hz, 60ms)
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(96 * pitchMult, now);
    osc.frequency.exponentialRampToValueAtTime(54, now + 0.055);
    oscGain.gain.setValueAtTime(0.22, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.062);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);

    // 모탕 바디 공명 (240Hz lowpass brown noise)
    if (this.brownNoiseBuffer) {
      const stump = this.ctx.createBufferSource();
      stump.buffer = this.brownNoiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(240, now);
      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.38, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      stump.connect(lp);
      lp.connect(sGain);
      sGain.connect(this.masterGain);
      stump.start(now, Math.random() * 0.4, 0.085);
    }

    // 날카로운 나무결 파열 노이즈 어택 (950Hz+ highpass + 1450/2650Hz 듀얼 포먼트)
    if (this.whiteNoiseBuffer) {
      const snap = this.ctx.createBufferSource();
      snap.buffer = this.whiteNoiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(950, now);
      const hpGain = this.ctx.createGain();
      hpGain.gain.setValueAtTime(0.36, now);
      hpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
      snap.connect(hp);
      hp.connect(hpGain);
      hpGain.connect(this.masterGain);
      snap.start(now, Math.random() * 0.5, 0.03);

      const crackCount = pieces >= 4 ? 2 : 1;
      for (let i = 0; i < crackCount; i++) {
        const offset = i * 0.024;
        [1450, 2650].forEach((bandFreq, bIdx) => {
          const src = this.ctx.createBufferSource();
          src.buffer = this.whiteNoiseBuffer;
          const bp = this.ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(bandFreq * pitchMult * (1 + i * 0.12), now + offset);
          bp.Q.setValueAtTime(bIdx === 0 ? 2.2 : 2.8, now + offset);
          const nGain = this.ctx.createGain();
          nGain.gain.setValueAtTime(bIdx === 0 ? 0.34 : 0.24, now + offset);
          nGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.075);
          src.connect(bp);
          bp.connect(nGain);
          nGain.connect(this.masterGain);
          src.start(now + offset, Math.random() * 0.4, 0.085);
        });
      }
    }
  }

  playCritSplit(pieces = 4) {
    this.playChop(pieces);
    if (!this.ctx || this.muted) return;

    const now = this.ctx.currentTime;
    // 아케이드 3화음 대신 단단한 송진 원목의 탄력 있는 공명 타격 (580Hz / 870Hz 120ms 감쇠 + 3600Hz 파열 스냅)
    [580, 870].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.01);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.86, now + 0.11);
      gain.gain.setValueAtTime(idx === 0 ? 0.2 : 0.14, now + idx * 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.01);
      osc.stop(now + 0.13);
    });

    if (this.whiteNoiseBuffer) {
      const resinSnap = this.ctx.createBufferSource();
      resinSnap.buffer = this.whiteNoiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(3600, now);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      resinSnap.connect(hp);
      hp.connect(gain);
      gain.connect(this.masterGain);
      resinSnap.start(now, Math.random() * 0.5, 0.09);
    }
  }

  playThud() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.055);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.062);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.07);

    if (this.whiteNoiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1350, now);
      bp.Q.setValueAtTime(2.5, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.24, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      src.start(now, Math.random() * 0.5, 0.055);
    }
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
