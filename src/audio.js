/**
 * SNOWBOUND HEARTH v2 — First-Person Procedural WebAudio Engine
 * Reference: docs/03_ART_VISUAL_AND_AUDIO_SPEC.md (Section 4)
 */

import { BALANCE, getHearthSoundMix, getHearthSoundNear, getTreeSpeciesSpec } from './data/balance.js?v=48';

// 실제 녹음 효과음 (assets/sfx/<이름><번호>.wav). 로드 전이거나 실패하면 기존 합성음으로 재생
const SAMPLE_COUNTS = { tree: 5, log: 4, split: 5, break: 3, fall: 2, land: 1, clatter: 4, thump: 3 };

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.unlocked = false;
    this.hearth = null;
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
    this.samples = {};
    this._lastSampleIdx = {};
  }

  _loadSamples() {
    for (const [bank, count] of Object.entries(SAMPLE_COUNTS)) {
      this.samples[bank] = [];
      for (let i = 1; i <= count; i++) {
        fetch(new URL(`../assets/sfx/${bank}${i}.wav`, import.meta.url))
          .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
          .then((data) => this.ctx.decodeAudioData(data))
          .then((buffer) => this.samples[bank].push(buffer))
          .catch((err) => console.warn(`효과음 로드 실패: ${bank}${i}.wav`, err));
      }
    }
  }

  /** 녹음 효과음 재생. 같은 소리가 연달아 나오지 않게 고르고, 재생할 게 없으면 false */
  _playSample(bank, volume = 1, rate = 1) {
    const list = this.samples[bank];
    if (!list?.length) return false;
    let idx = Math.floor(Math.random() * list.length);
    if (list.length > 1 && idx === this._lastSampleIdx[bank]) idx = (idx + 1) % list.length;
    this._lastSampleIdx[bank] = idx;
    const src = this.ctx.createBufferSource();
    src.buffer = list[idx];
    src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    const gain = this.ctx.createGain();
    gain.gain.value = volume * (0.92 + Math.random() * 0.16);
    src.connect(gain);
    gain.connect(this.sfxBus || this.masterGain);
    src.start();
    return true;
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

  /** 첫 클릭·키 입력에서 호출. 그 전에는 컨텍스트를 만들지 않아 브라우저 자동 재생 차단에 걸리지 않음 */
  unlock() {
    this.unlocked = true;
    this.init();
  }

  /** 탭이 가려지면 지속음까지 멈춤 */
  setSuspended(suspended) {
    if (!this.ctx) return;
    (suspended ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }

  init() {
    if (!this.unlocked) return;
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
      this.limiter.threshold.setValueAtTime(-6.0, this.ctx.currentTime);
      this.limiter.knee.setValueAtTime(6.0, this.ctx.currentTime);
      this.limiter.ratio.setValueAtTime(20.0, this.ctx.currentTime);
      this.limiter.attack.setValueAtTime(0.001, this.ctx.currentTime);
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
    this._buildHearthLayers();
    this._loadSamples();
  }

  /** 이음매가 들리지 않게 끝과 처음을 겹쳐 섞은 긴 노이즈 루프 */
  _makeNoiseLoop(sec, nextSample) {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * sec);
    const fade = Math.floor(rate * 0.5);
    const raw = Float32Array.from({ length: length + fade }, nextSample);
    const buffer = this.ctx.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < length; i++) {
      const k = i / fade;
      data[i] = k < 1 ? raw[i] * Math.sqrt(k) + raw[length + i] * Math.sqrt(1 - k) : raw[i];
      sum += data[i] * data[i];
    }
    const norm = 0.25 / Math.sqrt(sum / length);
    for (let i = 0; i < length; i++) data[i] *= norm;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    return src;
  }

  /** 화로 지속음: 불길 저음(브라운+핑크 노이즈 -> 로우패스)과 경계 해빙음(화이트 -> 하이패스) */
  _buildHearthLayers() {
    const { ctx } = this;
    const bus = ctx.createGain();
    bus.connect(this.masterGain);

    let brown = 0;
    let p0 = 0;
    let p1 = 0;
    let p2 = 0;
    const roarSrc = this._makeNoiseLoop(7, () => {
      const w = Math.random() * 2 - 1;
      brown = (brown + 0.025 * w) / 1.025;
      p0 = 0.99765 * p0 + w * 0.099046;
      p1 = 0.963 * p1 + w * 0.2965164;
      p2 = 0.57 * p2 + w * 1.0526913;
      return brown * 3.2 + (p0 + p1 + p2 + w * 0.1848) * 0.12;
    });
    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'lowpass';
    roarFilter.frequency.value = BALANCE.heatFx.sound.roarCutoffMin;
    roarFilter.Q.value = 0.8;
    // 서로 어긋나는 느린 물결 두 개로 '후우웅' 하고 숨 쉬게 함
    const breath = ctx.createGain();
    breath.gain.value = 0.8;
    for (const [hz, depth] of [[0.17, 0.14], [0.41, 0.08]]) {
      const lfo = ctx.createOscillator();
      const amount = ctx.createGain();
      lfo.frequency.value = hz;
      amount.gain.value = depth;
      lfo.connect(amount);
      amount.connect(breath.gain);
      lfo.start();
    }
    const roarGain = ctx.createGain();
    roarGain.gain.value = 0;
    roarSrc.connect(roarFilter);
    roarFilter.connect(breath);
    breath.connect(roarGain);
    roarGain.connect(bus);
    roarSrc.start();

    const sizzleSrc = this._makeNoiseLoop(5, () => Math.random() * 2 - 1);
    const sizzleFilter = ctx.createBiquadFilter();
    sizzleFilter.type = 'highpass';
    sizzleFilter.frequency.value = 5200;
    const sizzleGain = ctx.createGain();
    sizzleGain.gain.value = 0;
    sizzleSrc.connect(sizzleFilter);
    sizzleFilter.connect(sizzleGain);
    sizzleGain.connect(bus);
    sizzleSrc.start();

    this.hearth = { bus, roarFilter, roarGain, sizzleGain, crackleWait: 0.5, tickWait: 1 };
  }

  /**
   * 매 프레임 화로 소리 갱신.
   * ironStrain = 화력과 무쇠 온도의 차이 (달아오르거나 식는 중일수록 큼), hasIron = 3단계 이상
   */
  updateHearth(dt, { heatRatio, isOverburn, dist, edgeDist, hasIron, ironStrain, isDead }) {
    if (!this.hearth || this.ctx.state !== 'running') return;
    const h = this.hearth;
    const now = this.ctx.currentTime;
    const mix = getHearthSoundMix({ heatRatio, isOverburn, dist, edgeDist, isDead });
    h.roarFilter.frequency.setTargetAtTime(mix.roarCutoff, now, 0.5);
    h.roarGain.gain.setTargetAtTime(mix.roarGain, now, 0.25);
    h.sizzleGain.gain.setTargetAtTime(mix.sizzleGain, now, 0.35);
    if (this.muted || mix.near <= 0.01) return;

    h.crackleWait -= dt;
    if (h.crackleWait <= 0) {
      h.crackleWait = mix.crackleIntervalSec * (0.25 + Math.random() * 1.5);
      this._playCrackle(now, mix.crackleGain);
    }

    const cfg = BALANCE.heatFx.sound;
    if (!hasIron || ironStrain < cfg.tickMinStrain) return;
    h.tickWait -= dt * cfg.tickPerSec * ironStrain;
    if (h.tickWait <= 0) {
      // 평균 1회분을 채울 때마다 울리고, 최소 간격만큼은 항상 쉼
      h.tickWait = 0.4 + Math.random() * 1.2 + cfg.tickMinGapSec * cfg.tickPerSec * ironStrain;
      this._playIronTick(now, mix.near * cfg.tickGain);
    }
  }

  /** 장작이 튀는 '탁'. 가끔 '타닥' 하고 겹침 */
  _playCrackle(now, gain) {
    const taps = Math.random() < 0.3 ? 2 : 1;
    for (let i = 0; i < taps; i++) {
      this._noiseBurst({
        at: now + i * (0.045 + Math.random() * 0.05),
        dur: 0.012 + Math.random() * 0.022,
        vol: gain * (0.3 + Math.random() * 0.9),
        from: 1500 + Math.random() * 3200,
        q: 2.5 + Math.random() * 3,
        out: this.hearth.bus,
      });
    }
  }

  /** 무쇠가 늘고 줄며 내는 얇고 건조한 '틱' */
  _playIronTick(now, gain) {
    const { tickMinHz, tickMaxHz } = BALANCE.heatFx.sound;
    const hz = tickMinHz + Math.random() * (tickMaxHz - tickMinHz);
    const vol = gain * (0.6 + Math.random() * 0.6);
    for (const [type, mult, level, dur] of [['triangle', 1, 1, 0.06], ['sine', 1.83, 0.4, 0.03]]) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = hz * mult;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(vol * level, now + 0.001);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(env);
      env.connect(this.hearth.bus);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    }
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
    if (this._playSample('fall', 0.85)) return;

    const now = this.ctx.currentTime;
    // 드문드문 갈라지다가 점점 촘촘해지며 쓰러짐 (treeFallSec 0.9초에 맞춤)
    const crackSteps = [
      { delay: 0.0, freq: 620, dur: 0.16, vol: 0.3 },
      { delay: 0.2, freq: 780, dur: 0.13, vol: 0.3 },
      { delay: 0.36, freq: 1250, dur: 0.06, vol: 0.3 },
      { delay: 0.48, freq: 1700, dur: 0.045, vol: 0.32 },
      { delay: 0.57, freq: 2150, dur: 0.04, vol: 0.34 },
      { delay: 0.64, freq: 2600, dur: 0.038, vol: 0.36 },
      { delay: 0.7, freq: 2950, dur: 0.046, vol: 0.38 },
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
  }

  /**
   * 2-1. 나무 바닥 착지 충격 & 눈보라 분산 (playTreeLanded)
   */
  playTreeLanded() {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const { pitch: jitter } = this._nextVariation('tree_land', 0.14);
    const sampled = this._playSample('land', 0.65);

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

    if (this.brownNoiseBuffer && !sampled) {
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

      if (sampled) return;
      // 가지 부서짐 스냅
      const crunch = this.ctx.createBufferSource();
      crunch.buffer = this.whiteNoiseBuffer;
      const cBp = this.ctx.createBiquadFilter();
      cBp.type = 'bandpass';
      cBp.frequency.setValueAtTime(920 * jitter, now);
      cBp.Q.setValueAtTime(1.8, now);
      const cGain = this.ctx.createGain();
      cGain.gain.setValueAtTime(0.24, now);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      crunch.connect(cBp);
      cBp.connect(cGain);
      cGain.connect(this.sfxBus || this.masterGain);
      crunch.start(now, Math.random() * 0.5, 0.09);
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

  /** 짊어진 짐을 한꺼번에 내려놓는 '쿵' (개수가 많을수록 크고 낮게) */
  playLoadLanded(count = 1, isTrunk = true) {
    this.init();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const weight = Math.min(1, 0.7 + 0.1 * (count - 1)) * (isTrunk ? 1 : 0.7);
    const { pitch } = this._nextVariation('load_landed', 0.14);
    const sampled = this._playSample('thump', 0.6 * weight, 0.78 * pitch);
    if (isTrunk) this._playSample('land', 0.22 * weight, 1.1);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime((92 - 6 * Math.min(4, count)) * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.16);
    gain.gain.setValueAtTime(0.5 * weight, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.sfxBus || this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);
    if (!sampled) this.playDrop();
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

    // 녹음음은 콤보 음정을 조금만 반영 (많이 올리면 장난감 소리가 남)
    const sampled = this._playSample(opts.type === 'trunk_bucked' ? 'break' : 'split', opts.type === 'trunk_bucked' ? 0.95 : 1.25, Math.pow(comboSemitone, 0.3));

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
    if (sampled) return;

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
    // Perfect 콤보마다 파열음이 반음씩 올라감
    const sampled = this._playSample('break', 0.7, comboSemitone);
    const toneVol = sampled ? 0.5 : 1;
    [580, 870].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * critPitch, now + idx * 0.01);
      osc.frequency.exponentialRampToValueAtTime(freq * critPitch * 0.86, now + 0.11);
      gain.gain.setValueAtTime((idx === 0 ? 0.2 : 0.14) * toneVol, now + idx * 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(this.sfxBus || this.masterGain);
      osc.start(now + idx * 0.01);
      osc.stop(now + 0.13);
    });

    if (this.whiteNoiseBuffer && !sampled) {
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
    const sound = getTreeSpeciesSpec(opts.species).sound;
    const sampled = this._playSample(
      opts.kind === 'tree' ? 'tree' : 'log',
      (opts.kind === 'tree' ? 1 : 0.8) * sound.gain,
      sound.rate
    );
    this._playSpeciesLayer(sound.layer);
    if (sampled && opts.kind === 'tree' && opts.damageRatio >= 1) this._playSample('break', 0.7);

    // [레이어 1] 묵직한 저음 ('쿵')
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(sound.bodyHz * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(sound.bodyHz * 0.38, now + sound.bodySec * 0.9);
    oGain.gain.setValueAtTime(sound.bodyGain * tierBoost, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + sound.bodySec);
    osc.connect(oGain);
    oGain.connect(this.sfxBus || this.masterGain);
    osc.start(now);
    osc.stop(now + sound.bodySec + 0.006);
    if (sampled) return;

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

  /** 과충전으로 힘이 빠진 채 스친 둔탁한 '툭' */
  /** 모탕 강타의 깊은 저역 '쿠웅' (기존 쪼개지는 소리 아래에 깔림) */
  playBlockSlam(weight = 1) {
    this.init();
    if (!this.ctx || this.muted || !this.brownNoiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = 0.24 + 0.16 * weight;
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.frequency.setValueAtTime(112, now);
    osc.frequency.exponentialRampToValueAtTime(44, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(34, now + dur);
    oscGain.gain.setValueAtTime(0.75 * weight, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(oscGain);
    oscGain.connect(this.sfxBus || this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);

    // 작은 스피커에서도 무게가 들리도록 나무 밑동이 울리는 중저역
    const src = this.ctx.createBufferSource();
    src.buffer = this.brownNoiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + 0.16);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.85 * weight, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.sfxBus || this.masterGain);
    src.start(now, Math.random() * 0.4, 0.19);
  }

  playDullThunk() {
    this.init();
    if (!this.ctx || this.muted || !this.brownNoiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.brownNoiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(260, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.6, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.sfxBus || this.masterGain);
    src.start(now, Math.random() * 0.4, 0.11);

    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.frequency.setValueAtTime(96, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.08);
    oscGain.gain.setValueAtTime(0.3, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(oscGain);
    oscGain.connect(this.sfxBus || this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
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

  /** 필터를 거친 짧은 노이즈 한 번 (찢김·파열음 재료) */
  _noiseBurst({ at, dur, vol, from, to = from, q = 2, out = this.sfxBus }) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(from, at);
    bp.frequency.exponentialRampToValueAtTime(to, at + dur);
    bp.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + dur);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(out);
    src.start(at, Math.random() * 0.5, dur + 0.01);
  }

  /** 기본 타격음 위에 얹는 수종 고유 소리 */
  _playSpeciesLayer(layer) {
    if (!layer || !this.whiteNoiseBuffer) return;
    const now = this.ctx.currentTime;
    const j = 0.94 + Math.random() * 0.12;
    if (layer === 'rustle') {
      // 자작나무: 가벼운 '탁' + 얇은 껍질 바스락
      this._noiseBurst({ at: now, dur: 0.028, vol: 0.2, from: 2900 * j, q: 2.4 });
      for (const delay of [0.03, 0.062, 0.1]) {
        this._noiseBurst({ at: now + delay, dur: 0.035, vol: 0.075, from: 6200 * j, to: 4400, q: 1 });
      }
    } else if (layer === 'crack') {
      // 고사목: 마른 고역 파열 '쩌적!'
      [0, 0.022, 0.05, 0.066].forEach((delay, i) => {
        this._noiseBurst({ at: now + delay, dur: 0.03, vol: 0.34 - i * 0.05, from: (2600 + i * 620) * j, q: 3.4 });
      });
    } else if (layer === 'boom') {
      // 참나무: 속이 꽉 찬 '텅-'
      this._playSample('thump', 0.42, 0.7);
    } else if (layer === 'ember') {
      // 탄화목: 숯이 바스러지는 '퍼석' + 불티 튀는 소리
      this._noiseBurst({ at: now, dur: 0.13, vol: 0.3, from: 1500 * j, to: 420, q: 0.8 });
      for (const delay of [0.05, 0.09, 0.16]) {
        this._noiseBurst({ at: now + delay, dur: 0.012, vol: 0.2, from: 4800 * j, q: 4 });
      }
    } else if (layer === 'metal') {
      // 철목: 쇠를 때린 듯 길게 우는 '깡-'
      [[1, 0.13, 0.62], [1.58, 0.1, 0.45], [2.41, 0.08, 0.3], [3.63, 0.05, 0.16]].forEach(([ratio, vol, dur]) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.frequency.value = 1080 * ratio * j;
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(gain);
        gain.connect(this.sfxBus);
        osc.start(now);
        osc.stop(now + dur);
      });
      this._noiseBurst({ at: now, dur: 0.02, vol: 0.3, from: 5200, q: 1.2 });
    }
  }

  /** 특수 아이템 회수: 맑은 두 음 */
  playRarePickup() {
    this.init();
    if (!this.ctx || this.muted) return;
    [784, 1175].forEach((freq, i) => {
      const at = this.ctx.currentTime + i * 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.16, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(at);
      osc.stop(at + 0.4);
    });
  }

  /** 도끼가 깊이 박혀 멈추는 둔탁한 '억-!' */
  playAxeStuck() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this._playSample('log', 0.6, 0.6);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(128, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.2);
    gain.gain.setValueAtTime(0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  /** 비틀어 뽑을 때 섬유가 뜯기는 '쩌억!' */
  playAxePull() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this._playSample('break', 0.75, 0.82);
    this._noiseBurst({ at: now, dur: 0.16, vol: 0.5, from: 600, to: 2600, q: 2.2 });
    this._noiseBurst({ at: now + 0.09, dur: 0.07, vol: 0.4, from: 1900 });
  }

  /** 쓰러지기 직전 '끼이이익—': 마찰로 걸렸다 풀리는 떨림을 나무통 공명에 통과시킴 */
  /** 비버가 나무를 갉는 소리: 플레이어 도끼질보다 gainDb만큼 작고, 멀수록 작아짐 (atten 0~1) */
  playBeaverGnaw(gainDb = -8, atten = 1) {
    this.init();
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer || atten <= 0.01) return;
    const now = this.ctx.currentTime;
    const g = Math.pow(10, gainDb / 20) * atten; // 도끼 타격(약 0.3) 기준 상대 음량
    const j = 0.9 + Math.random() * 0.2;
    for (let i = 0; i < 3; i++) {
      const at = now + i * 0.055 + Math.random() * 0.01;
      this._noiseBurst({ at, dur: 0.03, vol: 0.3 * g, from: 2300 * j, to: 1500 * j, q: 3.2 });
      this._noiseBurst({ at: at + 0.006, dur: 0.018, vol: 0.16 * g, from: 5200 * j, q: 2 });
    }
  }

  playTreeCreak() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const dur = 1.0;
    const pitch = 0.92 + Math.random() * 0.16;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(34 * pitch, now);
    osc.frequency.linearRampToValueAtTime(62 * pitch, now + dur * 0.45);
    osc.frequency.linearRampToValueAtTime(112 * pitch, now + dur);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.9, now + 0.12);
    env.gain.linearRampToValueAtTime(0.6, now + dur * 0.75);
    env.gain.exponentialRampToValueAtTime(0.001, now + dur);
    env.connect(this.sfxBus);
    [[520, 760], [1250, 1750], [2300, 2900]].forEach(([from, to]) => {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(from * pitch, now);
      bp.frequency.linearRampToValueAtTime(to * pitch, now + dur);
      bp.Q.value = 9;
      osc.connect(bp);
      bp.connect(env);
    });
    osc.start(now);
    osc.stop(now + dur + 0.02);
    this._playSample('fall', 0.22, 0.7);
  }

  /** 소나무 송진이 터지는 '타닥!' '타다닥!' (2~3연발, 뒤로 갈수록 높고 가벼움) */
  playResinPop(distance = 0) {
    if (!this.ctx || this.muted) return;
    const vol = getHearthSoundNear(distance);
    if (vol <= 0.01) return;
    const pops = Math.random() < 0.5 ? 2 : 3;
    let at = this.ctx.currentTime;
    for (let i = 0; i < pops; i++) {
      const pitch = (1 + i * 0.28) * (0.92 + Math.random() * 0.16);
      this._noiseBurst({ at, dur: 0.012, vol: 0.9 * vol, from: 3400 * pitch, q: 2.5 });
      this._noiseBurst({ at: at + 0.004, dur: 0.05 - i * 0.01, vol: (1.1 - i * 0.2) * vol, from: 1500 * pitch, to: 800 * pitch, q: 2 });
      at += 0.06 + Math.random() * 0.035;
    }
  }

  /** 버티던 섬유가 끊어지는 '뚝-쩍!' */
  playFiberSnap() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this._noiseBurst({ at: now, dur: 0.035, vol: 0.8, from: 1500, q: 3 });
    this._noiseBurst({ at: now + 0.075, dur: 0.13, vol: 0.8, from: 3200, to: 900, q: 1.4 });
    this._playSample('split', 0.8, 0.9);
  }

  /** 원목이 끊어지는 순간의 속 빈 '텅' 울림. 짧은 원목일수록 높은 음 */
  playLogKnock(remaining = 0) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const { pitch } = this._nextVariation('log_knock', 0.08);
    const knockVol = this.samples.break?.length ? 0.45 : 1;
    const base = 235 * pitch * Math.pow(2, -Math.min(3, remaining) / 6);
    [[1, 0.34, 0.16], [2.4, 0.14, 0.08]].forEach(([ratio, vol, dur]) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(base * ratio, now);
      osc.frequency.exponentialRampToValueAtTime(base * ratio * 0.82, now + dur);
      gain.gain.setValueAtTime(vol * knockVol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(this.sfxBus || this.masterGain);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    });
  }

  /**
   * 장작/토막이 실제로 바닥에 닿는 순간의 '달그락' (조각이 몰려 떨어져도 뭉개지지 않게 간격 제한)
   */
  playWoodLanded({ speed = 3, heavy = false, distance = 0 } = {}) {
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - (this._lastWoodLandedTime ?? -1) < 0.028) return;
    const vol = Math.min(1, speed / 5) * Math.max(0, 1 - distance / 14) * (heavy ? 0.5 : 0.36);
    if (vol < 0.01) return;
    this._lastWoodLandedTime = now;
    const { pitch } = this._nextVariation('wood_landed', 0.5);
    if (this._playSample(heavy ? 'thump' : 'clatter', vol * (heavy ? 0.65 : 0.75), 0.75 + pitch * 0.25)) return;
    const dur = heavy ? 0.07 : 0.042;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((heavy ? 300 : 740) * pitch, now);
    bp.Q.setValueAtTime(5.4, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxBus || this.masterGain);
    src.start(now, Math.random() * 0.5, dur + 0.01);
  }

  /**
   * 10. 도끼 휘두름 바람 가르기 (스윙 시작 시점)
   */
  playSwingWhoosh(mode = 'overhead_strike', impactDelay = 0.23) {
    this.init();
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer) return;

    // 들어 올릴 때가 아니라 내려치는 동안 커져서 타격 직전에 정점이 되도록 정렬
    const now = this.ctx.currentTime;
    const isHoriz = mode === 'horizontal_chop';
    const peak = now + Math.max(0.03, impactDelay - 0.015);
    const start = Math.max(now, peak - (isHoriz ? 0.11 : 0.09));
    const end = peak + 0.045;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isHoriz ? 190 : 240, start);
    bp.frequency.exponentialRampToValueAtTime(isHoriz ? 560 : 680, peak);
    bp.Q.setValueAtTime(1.4, start);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, peak);
    gain.gain.exponentialRampToValueAtTime(0.001, end);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxBus || this.masterGain);
    src.start(start, Math.random() * 0.4, end - start + 0.01);
  }

  /**
   * 11. 풀무질 송풍 ('쉭—' 필터링 바람 소리 + 마지막 회차 백열 연소 점화 포효)
   */
  playBellowsWhoosh(pumpCount = 1, triggeredOverburn = false, device = 'bellows') {
    this.init();
    if (!this.ctx || this.muted || !this.whiteNoiseBuffer) return;

    const now = this.ctx.currentTime;
    if (device === 'damper') {
      // 쇠 레버가 걸리는 '딸깍'
      this._noiseBurst({ at: now, dur: 0.025, vol: 0.7, from: 2600, q: 7 });
      this._noiseBurst({ at: now + 0.06, dur: 0.05, vol: 0.8, from: 1250, q: 9 });
    } else if (device === 'valve') {
      // 김이 뿜어져 나오는 '치이익'
      this._noiseBurst({ at: now, dur: triggeredOverburn ? 0.9 : 0.35, vol: 0.4, from: 5200, to: 3000, q: 0.9 });
    }
    // 회차가 쌓일수록 바람이 높고 세지고, 불길이 '훅' 하고 받아침
    const step = Math.max(0, pumpCount - 1);
    const pitchBoost = 1 + step * 0.07;
    const dur = triggeredOverburn ? 0.4 : 0.31;
    this._noiseBurst({ at: now + 0.09, dur: 0.2 + step * 0.02, vol: 0.35 + step * 0.09, from: 190 + step * 24, to: 110, q: 0.8 });

    // 1) '쉭—' 송풍 노즐 에어 스윕 (밴드패스 노이즈)
    const airSrc = this.ctx.createBufferSource();
    airSrc.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520 * pitchBoost, now);
    bp.frequency.exponentialRampToValueAtTime(2150 * pitchBoost, now + dur * 0.42);
    bp.frequency.exponentialRampToValueAtTime(760 * pitchBoost, now + dur);
    bp.Q.setValueAtTime(1.85, now);

    const airGain = this.ctx.createGain();
    airGain.gain.setValueAtTime(0.001, now);
    airGain.gain.linearRampToValueAtTime(0.28 + step * 0.02, now + 0.05);
    airGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    airSrc.connect(bp);
    bp.connect(airGain);
    airGain.connect(this.sfxBus || this.masterGain);
    airSrc.start(now, Math.random() * 0.4, dur + 0.03);

    // 2) 목판 패들 닫히는 작은 가죽/나무 압착음
    const tap = this.ctx.createBufferSource();
    tap.buffer = this.brownNoiseBuffer || this.whiteNoiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    const tapGain = this.ctx.createGain();
    tapGain.gain.setValueAtTime(0.34, now);
    tapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    tap.connect(lp);
    lp.connect(tapGain);
    tapGain.connect(this.sfxBus || this.masterGain);
    tap.start(now, Math.random() * 0.4, 0.1);

    // 3) 마지막 회차 백열 연소 발동 시 화염 포효 + 고열 점화 음향
    if (triggeredOverburn) {
      const roarOsc = this.ctx.createOscillator();
      const roarGain = this.ctx.createGain();
      roarOsc.type = 'triangle';
      roarOsc.frequency.setValueAtTime(105, now + 0.04);
      roarOsc.frequency.exponentialRampToValueAtTime(235, now + 0.28);
      roarGain.gain.setValueAtTime(0.001, now + 0.04);
      roarGain.gain.linearRampToValueAtTime(0.24, now + 0.11);
      roarGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      roarOsc.connect(roarGain);
      roarGain.connect(this.sfxBus || this.masterGain);
      roarOsc.start(now + 0.04);
      roarOsc.stop(now + 0.44);
    }
  }
}

export const audio = new SoundEngine();
