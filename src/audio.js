/**
 * SNOWBOUND HEARTH — Procedural WebAudio Sound Engine
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md (Section 4)
 * External audio assets: ZERO (100% procedural WebAudio synthesis)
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

    // White noise buffer (wood crack / spark ticks)
    this.whiteNoiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const whiteData = this.whiteNoiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      whiteData[i] = Math.random() * 2 - 1;
    }

    // Brown noise buffer (warm hearth roar)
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
   * 1. 장작 쪼개기 (playChop)
   * 저역 펀치 사인파(140Hz -> 45Hz) + 대역통과 필터링 나무 파열 화이트 노이즈(1.2kHz),
   * 연속 콤보 시 반음씩 피치 상승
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
    const semitoneMult = Math.pow(2, this.comboCount / 12);

    // Low punch sine (140Hz -> 45Hz)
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

    // Bandpass wood crack noise (1.2kHz)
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

  /**
   * 2. 결 크리티컬 (playCritSplit)
   * 장작 파열음 위에 맑은 금속성/수지 배음(880Hz + 1320Hz 삼각파 감쇠) 중첩
   */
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

  /**
   * 통나무 타격(아직 쪼개지기 전 내구도 깎일 때) 둔탁한 도끼 박힘음
   */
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

  /**
   * 3. 화로 투입 & 불길 (playStokeFire)
   * 저역 브라운 노이즈(220Hz 로우패스) 스웰 + 불티 튀는 짧은 고주파 틱
   */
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

    // High spark tick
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

  /**
   * 4. 모루 단조 / 개축 / 업그레이드 완료 (playForgeClang)
   * FM 합성 기반의 맑고 묵직한 쇠망치 울림 (520Hz + 비조화 배음)
   */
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

  /**
   * 폭염 파동 방출 사운드 (깊은 열기 충격파)
   */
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
}

export const audio = new SoundEngine();
