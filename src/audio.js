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
    this.sfxBus = null;
    this.uiBus = null;
    this.limiter = null;
    this.whiteNoiseBuffer = null;
    this.brownNoiseBuffer = null;
    this.comboCount = 0;
    this.lastChopTime = 0;
    this.lastPickupTime = 0;
    this._lastVariationIdx = new Map();
  }

  _computeMasterGain() {
    if (this.muted || this.volume <= 0) return 0;
    // dB 체감에 맞춘 제곱 커브 (0..1 슬라이더 전 구간에서 자연스러운 음량 변화)
    return 0.62 * (this.volume * this.volume);
  }

  _nextVariation(key, pitchSpread = 0.14) {
    const prevIdx = this._lastVariationIdx.get(key) ?? -1;
    let idx = Math.floor(Math.random() * 4);
    if (idx === prevIdx) idx = (idx + 1 + Math.floor(Math.random() * 2)) % 4;
    this._lastVariationIdx.set(key, idx);
    const slotOffsets = [-1.0, -0.35, 0.35, 1.0];
    const jitter = (Math.random() - 0.5) * 0.25;
    return {
      pitch: 1 + (slotOffsets[idx] + jitter) * (pitchSpread * 0.5),
      vol: 0.9 + Math.random() * 0.2,
    };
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
    this.masterGain.gain.value = this._computeMasterGain();

    // 마스터 클리핑 방지 리미터 (0 dBFS 초과 피크 억제)
    if (typeof this.ctx.createDynamicsCompressor === 'function') {
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.setValueAtTime(-3.0, this.ctx.currentTime);
      this.limiter.knee.setValueAtTime(6.0, this.ctx.currentTime);
      this.limiter.ratio.setValueAtTime(12.0, this.ctx.currentTime);
      this.limiter.attack.setValueAtTime(0.003, this.ctx.currentTime);
      this.limiter.release.setValueAtTime(0.15, this.ctx.currentTime);
      this.masterGain.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);
    } else {
      this.masterGain.connect(this.ctx.destination);
    }

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 1.0;
    this.sfxBus.connect(this.masterGain);

    this.uiBus = this.ctx.createGain();
    this.uiBus.gain.value = 0.85;
    this.uiBus.connect(this.masterGain);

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
      this.masterGain.gain.setTargetAtTime(this._computeMasterGain(), this.ctx.currentTime, 0.02);
    }
  }

  setVolume(ratio) {
    this.volume = Math.max(0, Math.min(1, Number(ratio) || 0));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this._computeMasterGain(), this.ctx.currentTime, 0.02);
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
    const { pitch: pitchJitter, vol: volJitter } = this._nextVariation(`foot_${surface}`, 0.18);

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
      gain.gain.linearRampToValueAtTime(0.14 * volJitter, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.sfxBus);
      src.start(now, Math.random() * 0.6, 0.11);
    } else {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92 * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.075);

      gain.gain.setValueAtTime(0.15 * volJitter, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain);
      gain.connect(this.sfxBus);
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
      nGain.connect(this.sfxBus || this.masterGain);
      src.start(now, Math.random() * 0.5, 0.07);
    }
  }

  /**
   * 2. 나무 쓰러지는 굉음 (playTreeFall) — 저음 전자음 제거, 건조한 목재 크랙 연쇄 + 지면 노이즈 충격
   */
  playTreeFall() {
    this.init();
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer) return;

    const now = this.ctx.currentTime;
    const crackSteps = [
      { delay: 0.0, freq: 1450, dur: 0.036, vol: 0.24 },
      { delay: 0.065, freq: 1850, dur: 0.032, vol: 0.28 },
      { delay: 0.14, freq: 2200, dur: 0.04, vol: 0.3 },
      { delay: 0.225, freq: 2600, dur: 0.035, vol: 0.34 },
      { delay: 0.31, freq: 2950, dur: 0.046, vol: 0.38 },
    ];
    for (const step of crackSteps) {
      const t = now + step.delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(step.freq * (0.94 + Math.random() * 0.12), t);
      bp.Q.setValueAtTime(2.6, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(step.vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + step.dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxBus || this.masterGain);
      src.start(t, Math.random() * 0.5, step.dur + 0.01);
    }

    // 0.56초 후 지면 충격: 초단기 로우패스 노이즈 쿵 + 가지 부서짐 스냅
    const thudTime = now + 0.56;
    if (this.brownNoiseBuffer) {
      const thud = this.ctx.createBufferSource();
      thud.buffer = this.brownNoiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(155, thudTime);
      const tGain = this.ctx.createGain();
      tGain.gain.setValueAtTime(0.46, thudTime);
      tGain.gain.exponentialRampToValueAtTime(0.001, thudTime + 0.115);
      thud.connect(lp);
      lp.connect(tGain);
      tGain.connect(this.sfxBus || this.masterGain);
      thud.start(thudTime, Math.random() * 0.4, 0.125);
    }

    const crunch = this.ctx.createBufferSource();
    crunch.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, thudTime);
    bp.Q.setValueAtTime(1.8, thudTime);
    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.24, thudTime);
    cGain.gain.exponentialRampToValueAtTime(0.001, thudTime + 0.08);
    crunch.connect(bp);
    bp.connect(cGain);
    cGain.connect(this.sfxBus || this.masterGain);
    crunch.start(thudTime, Math.random() * 0.5, 0.09);
  }

  /**
   * 2-1. 나무 바닥 착지 충격 & 눈보라 분산 (playTreeLanded)
   */
  playTreeLanded() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const { pitch: jitter } = this._nextVariation('tree_land', 0.14);

    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(78 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.18);
    oGain.gain.setValueAtTime(0.42, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(oGain);
    oGain.connect(this.sfxBus || this.masterGain);
    osc.start(now);
    osc.stop(now + 0.23);

    if (this.brownNoiseBuffer) {
      const impact = this.ctx.createBufferSource();
      impact.buffer = this.brownNoiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(165 * jitter, now);
      const iGain = this.ctx.createGain();
      iGain.gain.setValueAtTime(0.55, now);
      iGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      impact.connect(lp);
      lp.connect(iGain);
      iGain.connect(this.sfxBus || this.masterGain);
      impact.start(now, Math.random() * 0.4, 0.26);
    }

    if (this.whiteNoiseBuffer) {
      const snowSpray = this.ctx.createBufferSource();
      snowSpray.buffer = this.whiteNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1650 * jitter, now + 0.02);
      bp.frequency.exponentialRampToValueAtTime(680, now + 0.28);
      bp.Q.setValueAtTime(1.2, now + 0.02);
      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.26, now + 0.02);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      snowSpray.connect(bp);
      bp.connect(sGain);
      sGain.connect(this.sfxBus || this.masterGain);
      snowSpray.start(now + 0.02, Math.random() * 0.5, 0.31);
    }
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

    const { pitch: jitter } = this._nextVariation('pickup', 0.16);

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
    clickGain.connect(this.sfxBus || this.masterGain);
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
      gain.connect(this.sfxBus || this.masterGain);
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
    bGain.connect(this.sfxBus || this.masterGain);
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
      kGain.connect(this.sfxBus || this.masterGain);
      bark.start(now, Math.random() * 0.5, 0.05);
    }
  }

  /**
   * 4. 도끼질 & 장작 분할 (playChop / playCritSplit) — 3단 레이어(저음 쿵 + 나무결 쩌억 + 조각 달그락) + ±8% 랜덤 피치
   */
  playChop(pieces = 2, opts = {}) {
    this.init();
    if (!this.ctx || this.muted) return;

    const now = this.ctx.currentTime;
    if (now - this.lastChopTime < 1.35) {
      this.comboCount = Math.min(8, this.comboCount + 1);
    } else {
      this.comboCount = 0;
    }
    this.lastChopTime = now;
    const { pitch: jitter } = this._nextVariation('chop', 0.16);
    const comboSemitone = (opts.combo || 0) > 1
      ? Math.pow(2, Math.min(12, opts.combo - 1) / 12)
      : Math.min(1.18, Math.pow(2, this.comboCount / 18));
    const pitchMult = comboSemitone * jitter;
    const tierBoost = 1 + Math.min(3, opts.axeTier || 0) * 0.08;

    // [레이어 1] 묵직한 저음 ('쿵') — 사인파 바디 펀치 + 로우패스 브라운 노이즈 공명
    const bodyOsc = this.ctx.createOscillator();
    const bodyGain = this.ctx.createGain();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(108 * jitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(40, now + 0.075);
    bodyGain.gain.setValueAtTime(0.28 * tierBoost, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(this.sfxBus || this.masterGain);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.09);

    if (this.brownNoiseBuffer) {
      const stump = this.ctx.createBufferSource();
      stump.buffer = this.brownNoiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(215 * jitter, now);
      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.42 * tierBoost, now);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.078);
      stump.connect(lp);
      lp.connect(sGain);
      sGain.connect(this.sfxBus || this.masterGain);
      stump.start(now, Math.random() * 0.4, 0.085);
    }

    // [레이어 2] 나무결 찢어지는 소리 ('쩌억') — 밴드패스 스윕 + 고역 섬유질 파열 포먼트
    if (this.whiteNoiseBuffer) {
      const tearSrc = this.ctx.createBufferSource();
      tearSrc.buffer = this.whiteNoiseBuffer;
      const tearBp = this.ctx.createBiquadFilter();
      tearBp.type = 'bandpass';
      tearBp.frequency.setValueAtTime(950 * pitchMult, now);
      tearBp.frequency.exponentialRampToValueAtTime(2450 * pitchMult, now + 0.048);
      tearBp.Q.setValueAtTime(2.0, now);
      const tearGain = this.ctx.createGain();
      tearGain.gain.setValueAtTime(0.46, now);
      tearGain.gain.exponentialRampToValueAtTime(0.001, now + 0.058);
      tearSrc.connect(tearBp);
      tearBp.connect(tearGain);
      tearGain.connect(this.sfxBus || this.masterGain);
      tearSrc.start(now, Math.random() * 0.5, 0.065);

      const crackCount = pieces >= 4 ? 2 : 1;
      for (let i = 0; i < crackCount; i++) {
        const offset = i * 0.022;
        [1700, 3200].forEach((bandFreq, bIdx) => {
          const src = this.ctx.createBufferSource();
          src.buffer = this.whiteNoiseBuffer;
          const bp = this.ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(bandFreq * pitchMult * (1 + i * 0.12), now + offset);
          bp.Q.setValueAtTime(bIdx === 0 ? 2.2 : 2.9, now + offset);
          const nGain = this.ctx.createGain();
          nGain.gain.setValueAtTime(bIdx === 0 ? 0.36 : 0.28, now + offset);
          nGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.072);
          src.connect(bp);
          bp.connect(nGain);
          nGain.connect(this.sfxBus || this.masterGain);
          src.start(now + offset, Math.random() * 0.4, 0.08);
        });
      }

      // [레이어 3] 쪼개진 조각 굴러떨어지는 소리 ('달그락') — 지연된 건조 목재 노크 연쇄
      const clatterSteps = [
        { delay: 0.068, freq: 560, vol: 0.22 },
        { delay: 0.132, freq: 790, vol: 0.16 },
        { delay: 0.205, freq: 940, vol: 0.11 },
      ];
      for (const step of clatterSteps) {
        const t = now + step.delay;
        const clSrc = this.ctx.createBufferSource();
        clSrc.buffer = this.whiteNoiseBuffer;
        const clBp = this.ctx.createBiquadFilter();
        clBp.type = 'bandpass';
        clBp.frequency.setValueAtTime(step.freq * jitter, t);
        clBp.Q.setValueAtTime(5.4, t);
        const clGain = this.ctx.createGain();
        clGain.gain.setValueAtTime(step.vol, t);
        clGain.gain.exponentialRampToValueAtTime(0.001, t + 0.036);
        clSrc.connect(clBp);
        clBp.connect(clGain);
        clGain.connect(this.sfxBus || this.masterGain);
        clSrc.start(t, Math.random() * 0.5, 0.042);
      }
    }
  }

  playCritSplit(pieces = 4, opts = {}) {
    this.playChop(pieces, opts);
    if (!this.ctx || this.muted) return;

    const now = this.ctx.currentTime;
    const { pitch: jitter } = this._nextVariation('crit_split', 0.16);
    const comboSemitone = (opts.combo || 0) > 1
      ? Math.pow(2, Math.min(12, opts.combo - 1) / 12)
      : 1.0;
    const critPitch = jitter * comboSemitone;
    [580, 870].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * critPitch, now + idx * 0.01);
      osc.frequency.exponentialRampToValueAtTime(freq * critPitch * 0.86, now + 0.11);
      gain.gain.setValueAtTime(idx === 0 ? 0.2 : 0.14, now + idx * 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(this.sfxBus || this.masterGain);
      osc.start(now + idx * 0.01);
      osc.stop(now + 0.13);
    });

    if (this.whiteNoiseBuffer) {
      const resinSnap = this.ctx.createBufferSource();
      resinSnap.buffer = this.whiteNoiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(3800 * jitter, now);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      resinSnap.connect(hp);
      hp.connect(gain);
      gain.connect(this.sfxBus || this.masterGain);
      resinSnap.start(now, Math.random() * 0.5, 0.095);
    }
  }

  playThud(opts = {}) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const { pitch: jitter } = this._nextVariation('thud', 0.16);
    const tierBoost = 1 + Math.min(3, opts.axeTier || 0) * 0.09;

    // [레이어 1] 묵직한 저음 ('쿵')
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(116 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(44, now + 0.068);
    oGain.gain.setValueAtTime(0.24 * tierBoost, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.076);
    osc.connect(oGain);
    oGain.connect(this.sfxBus || this.masterGain);
    osc.start(now);
    osc.stop(now + 0.082);

    if (this.brownNoiseBuffer) {
      const body = this.ctx.createBufferSource();
      body.buffer = this.brownNoiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(210 * jitter, now);
      const bGain = this.ctx.createGain();
      bGain.gain.setValueAtTime(0.34 * tierBoost, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      body.connect(lp);
      lp.connect(bGain);
      bGain.connect(this.sfxBus || this.masterGain);
      body.start(now, Math.random() * 0.4, 0.072);
    }

    // [레이어 2] 나무결 찢어지는 소리 ('쩌억')
    if (this.whiteNoiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(980 * jitter, now);
      bp.frequency.exponentialRampToValueAtTime(2250 * jitter, now + 0.044);
      bp.Q.setValueAtTime(2.3, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.32, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.054);
      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.sfxBus || this.masterGain);
      src.start(now, Math.random() * 0.5, 0.06);

      if (opts.kind === 'round' || opts.kind === 'trunk' || opts.kind === 'tree') {
        const crackStrength = 0.16 + 0.14 * Math.min(1, opts.damageRatio || 0);
        const impulses = [
          { delay: 0.014, freq: 1950 },
          { delay: 0.034, freq: 2550 },
        ];
        for (let i = 0; i < impulses.length; i++) {
          const imp = impulses[i];
          const t = now + imp.delay;
          const cSrc = this.ctx.createBufferSource();
          cSrc.buffer = this.whiteNoiseBuffer;
          const cBp = this.ctx.createBiquadFilter();
          cBp.type = 'bandpass';
          cBp.frequency.setValueAtTime(imp.freq * jitter, t);
          cBp.Q.setValueAtTime(3.2, t);
          const cGain = this.ctx.createGain();
          cGain.gain.setValueAtTime(crackStrength * (1 - i * 0.2), t);
          cGain.gain.exponentialRampToValueAtTime(0.001, t + 0.026);
          cSrc.connect(cBp);
          cBp.connect(cGain);
          cGain.connect(this.sfxBus || this.masterGain);
          cSrc.start(t, Math.random() * 0.5, 0.032);
        }
      }

      // [레이어 3] 파편/목재 떨어지는 소리 ('달그락')
      const chipClatter = [
        { delay: 0.064, freq: 620, vol: 0.14 },
        { delay: 0.125, freq: 860, vol: 0.09 },
      ];
      for (const chip of chipClatter) {
        const t = now + chip.delay;
        const cSrc = this.ctx.createBufferSource();
        cSrc.buffer = this.whiteNoiseBuffer;
        const cBp = this.ctx.createBiquadFilter();
        cBp.type = 'bandpass';
        cBp.frequency.setValueAtTime(chip.freq * jitter, t);
        cBp.Q.setValueAtTime(5.2, t);
        const cGain = this.ctx.createGain();
        cGain.gain.setValueAtTime(chip.vol, t);
        cGain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
        cSrc.connect(cBp);
        cBp.connect(cGain);
        cGain.connect(this.sfxBus || this.masterGain);
        cSrc.start(t, Math.random() * 0.5, 0.036);
      }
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
    gain.connect(this.sfxBus || this.masterGain);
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
      tGain.connect(this.sfxBus || this.masterGain);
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
    outGain.connect(this.sfxBus || this.masterGain);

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
    gain.connect(this.sfxBus || this.masterGain);
    src.start(now, 0, 0.95);
  }

  playExplosion() {
    this.playHeatWave();
    this.playChop(8);
  }

  /**
   * 돌/고철 광물 도끼 채굴 타격음 & 파쇄음 ('깡! 깡!')
   */
  playMineralStrike(propType = 'stone', isBreak = false) {
    this.init();
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer) return;

    const now = this.ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;
    const isScrap = propType === 'scrap';

    // 고음 석재/금속 울림 ('깡!' 높은 bandpass 공명, 저음 사인파 없음)
    const freqs = isScrap ? [2250 * jitter, 3450 * jitter] : [1850 * jitter, 2750 * jitter];
    for (let i = 0; i < freqs.length; i++) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freqs[i], now);
      bp.Q.setValueAtTime(isScrap ? 10.5 : 5.5, now);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(isBreak ? 0.42 : 0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isScrap ? 0.14 : 0.075));
      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.sfxBus || this.masterGain);
      src.start(now, Math.random() * 0.4, isScrap ? 0.16 : 0.085);
    }

    // 표면 충돌 스냅
    const click = this.ctx.createBufferSource();
    click.buffer = this.whiteNoiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2900 * jitter, now);
    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.32, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.024);
    click.connect(hp);
    hp.connect(cGain);
    cGain.connect(this.sfxBus || this.masterGain);
    click.start(now, Math.random() * 0.5, 0.03);

    if (isBreak) {
      // 완파 시 돌/철 파편 부서지는 연쇄음
      for (let k = 0; k < 3; k++) {
        const t = now + 0.025 + k * 0.032;
        const sh = this.ctx.createBufferSource();
        sh.buffer = this.whiteNoiseBuffer;
        const sBp = this.ctx.createBiquadFilter();
        sBp.type = 'bandpass';
        sBp.frequency.setValueAtTime((isScrap ? 3200 : 1550) * (0.9 + k * 0.18), t);
        sBp.Q.setValueAtTime(isScrap ? 7.0 : 2.8, t);
        const sGain = this.ctx.createGain();
        sGain.gain.setValueAtTime(0.28, t);
        sGain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
        sh.connect(sBp);
        sBp.connect(sGain);
        sGain.connect(this.sfxBus || this.masterGain);
        sh.start(t, Math.random() * 0.4, 0.075);
      }
    }
  }

  /**
   * 빗맞은 타격 / 현장 절단 튕김 사운드 (얕고 둔탁한 목재 튕김)
   */
  playGlanceBounce() {
    this.init();
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer) return;

    const now = this.ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(340 * jitter, now);
    bp.Q.setValueAtTime(2.4, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxBus || this.masterGain);
    src.start(now, Math.random() * 0.5, 0.065);

    const tap = this.ctx.createBufferSource();
    tap.buffer = this.whiteNoiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1100 * jitter, now + 0.015);
    hp.Q.setValueAtTime(3.0, now + 0.015);
    const tGain = this.ctx.createGain();
    tGain.gain.setValueAtTime(0.12, now + 0.015);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    tap.connect(hp);
    hp.connect(tGain);
    tGain.connect(this.sfxBus || this.masterGain);
    tap.start(now + 0.015, Math.random() * 0.5, 0.032);
  }

  /**
   * 10. 도끼 휘두름 바람 가르기 (스윙 시작 시점)
   */
  playSwingWhoosh(mode = 'overhead_strike') {
    this.init();
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer) return;

    const now = this.ctx.currentTime;
    const dur = mode === 'horizontal_chop' ? 0.14 : 0.11;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(mode === 'horizontal_chop' ? 420 : 540, now);
    bp.frequency.exponentialRampToValueAtTime(mode === 'horizontal_chop' ? 190 : 240, now + dur);
    bp.Q.setValueAtTime(1.4, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxBus || this.masterGain);
    src.start(now + 0.03, Math.random() * 0.4, dur + 0.02);
  }
}

export const audio = new SoundEngine();
