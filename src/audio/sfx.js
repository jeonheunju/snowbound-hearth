/**
 * SNOWBOUND HEARTH — Phase 4 Procedural WebAudio Sound System (src/audio/sfx.js)
 * 외부 오디오 파일 0개, 100% WebAudio 절차적 합성:
 * - 마스터 볼륨 / 효과음 볼륨 분리 제어 (ESC 설정창 실시간 연동)
 * - 눈덩이 굴리기 연속 루프 (속도·크기·열기에 따라 피치/볼륨 실시간 변조)
 * - 망치 금속 타격 & 리바운드 펜타토닉 음계 상승
 * - 내려찍기/운석 착탄 저주파 붐 + 고압 증기 분출음
 * - 분열 게이트 경쾌한 열선 분할음
 * - 기계식 롤러 카운터 고속 차감 드르륵 틱 사운드
 * - 업그레이드/보물 해동/마일스톤 따뜻한 화음 팡파르
 */

import { BALANCE, getRollSoundMix } from '../data/balance.js?v=77';

const PENTATONIC_HZ = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
  1174.66,// D6
  1318.51,// E6
  1567.98,// G6
  1760.0, // A6
];

export class ProceduralSfxEngine {
  constructor() {
    this.ctx = null;
    this.unlocked = false;
    this.muted = false;
    this.masterVolume = 0.75;
    this.sfxVolume = 0.85;
    this.masterGain = null;
    this.sfxGain = null;
    this.noiseBuf = null;

    // 눈덩이 굴리기 연속 사운드 노드
    this._rollSnowGain = null;
    this._rollSnowFilter = null;
    this._rollSizzleGain = null;
    this._rollSizzleFilter = null;
    this._rollCrackleGain = null;
    this._rollCrackleSrc = null;
    this._rollSquashGain = null;
    this._rollSquashFilter = null;
    this._lastTickAt = 0;
    this._lastWaterGainAt = 0;
    this._lastFragLandAt = 0;
  }

  unlock() {
    this.unlocked = true;
    this.init();
  }

  init() {
    if (!this.unlocked || typeof window === 'undefined') return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    this.ctx = new AC();
    this.masterGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);
    this._applyGains();

    // 2초 루프용 화이트 노이즈 버퍼
    const len = Math.floor(this.ctx.sampleRate * 2.0);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this._initRollingNodes();
  }

  _initRollingNodes() {
    if (!this.ctx || !this.noiseBuf) return;

    // 1) 눈 뭉치는 부드러운 저/중역 밴드패스 노이즈 루프
    const snowSrc = this.ctx.createBufferSource();
    snowSrc.buffer = this.noiseBuf;
    snowSrc.loop = true;
    this._rollSnowFilter = this.ctx.createBiquadFilter();
    this._rollSnowFilter.type = 'bandpass';
    this._rollSnowFilter.frequency.value = 340;
    this._rollSnowFilter.Q.value = 1.4;
    this._rollSnowGain = this.ctx.createGain();
    this._rollSnowGain.gain.value = 0.0001;
    snowSrc.connect(this._rollSnowFilter);
    this._rollSnowFilter.connect(this._rollSnowGain);
    this._rollSnowGain.connect(this.sfxGain);
    snowSrc.start();

    // 2) 열기 코어의 낮은 지글거림 루프
    const sizzSrc = this.ctx.createBufferSource();
    sizzSrc.buffer = this.noiseBuf;
    sizzSrc.loop = true;
    this._rollSizzleFilter = this.ctx.createBiquadFilter();
    this._rollSizzleFilter.type = 'bandpass';
    this._rollSizzleFilter.frequency.value = 2600;
    this._rollSizzleFilter.Q.value = 1.8;
    this._rollSizzleGain = this.ctx.createGain();
    this._rollSizzleGain.gain.value = 0.0001;
    sizzSrc.connect(this._rollSizzleFilter);
    this._rollSizzleFilter.connect(this._rollSizzleGain);
    this._rollSizzleGain.connect(this.sfxGain);
    sizzSrc.start();

    // 3) v70: 지글지글 튀는 알갱이 루프 (불규칙한 짧은 파열음). 많이 녹일수록 크고 빠르다
    const rate = this.ctx.sampleRate;
    const crackle = this.ctx.createBuffer(1, Math.floor(rate * 2.0), rate);
    const cd = crackle.getChannelData(0);
    for (let t = 0; t < cd.length; t += Math.floor(rate * (0.008 + Math.random() * 0.05))) {
      const len = Math.floor(rate * (0.003 + Math.random() * 0.012));
      const amp = 0.3 + Math.random() * 0.7;
      for (let k = 0; k < len && t + k < cd.length; k++) {
        cd[t + k] += (Math.random() * 2 - 1) * amp * Math.exp((-5 * k) / len);
      }
    }
    this._rollCrackleSrc = this.ctx.createBufferSource();
    this._rollCrackleSrc.buffer = crackle;
    this._rollCrackleSrc.loop = true;
    const crackleHp = this.ctx.createBiquadFilter();
    crackleHp.type = 'highpass';
    crackleHp.frequency.value = 1400;
    this._rollCrackleGain = this.ctx.createGain();
    this._rollCrackleGain.gain.value = 0.0001;
    this._rollCrackleSrc.connect(crackleHp);
    crackleHp.connect(this._rollCrackleGain);
    this._rollCrackleGain.connect(this.sfxGain);
    this._rollCrackleSrc.start();

    // 4) v70: 젖은 눈이 눌려 뭉개지는 낮은 소리
    const sqSrc = this.ctx.createBufferSource();
    sqSrc.buffer = this.noiseBuf;
    sqSrc.loop = true;
    sqSrc.playbackRate.value = 0.6;
    this._rollSquashFilter = this.ctx.createBiquadFilter();
    this._rollSquashFilter.type = 'lowpass';
    this._rollSquashFilter.frequency.value = 420;
    this._rollSquashFilter.Q.value = 3.2;
    this._rollSquashGain = this.ctx.createGain();
    this._rollSquashGain.gain.value = 0.0001;
    sqSrc.connect(this._rollSquashFilter);
    this._rollSquashFilter.connect(this._rollSquashGain);
    this._rollSquashGain.connect(this.sfxGain);
    sqSrc.start();
  }

  _applyGains() {
    if (!this.ctx || !this.masterGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume * 0.7, now, 0.02);
    this.sfxGain.gain.setTargetAtTime(this.sfxVolume, now, 0.02);
  }

  setMasterVolume(v) {
    this.masterVolume = Math.max(0, Math.min(1, Number(v) || 0));
    this._applyGains();
  }

  setSfxVolume(v) {
    this.sfxVolume = Math.max(0, Math.min(1, Number(v) || 0));
    this._applyGains();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyGains();
  }

  toggleMute() {
    this.muted = !this.muted;
    this._applyGains();
    return this.muted;
  }

  /** 굴리기 연속 사운드 업데이트. meltRate(m²/s)에 따라 지글거림·젖은 눈 눌림의 음량과 음높이가 함께 변한다 */
  updateRollingLoop(speed = 0, radius = BALANCE.snowball.rMin, heatRatio = 0, active = false, meltRate = 0) {
    if (!this.ctx || !this._rollSnowGain || !this._rollSizzleGain) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted || speed < BALANCE.rollSound.minSpeed) {
      for (const g of [this._rollSnowGain, this._rollSizzleGain, this._rollCrackleGain, this._rollSquashGain]) {
        g.gain.setTargetAtTime(0.0001, now, 0.06);
      }
      return;
    }

    const mix = getRollSoundMix(speed, radius, heatRatio, meltRate);
    this._rollSnowFilter.frequency.setTargetAtTime(mix.snowHz, now, 0.05);
    this._rollSnowGain.gain.setTargetAtTime(mix.snowVol, now, 0.05);
    this._rollSizzleFilter.frequency.setTargetAtTime(mix.sizzleHz, now, 0.05);
    this._rollSizzleGain.gain.setTargetAtTime(mix.sizzleVol, now, 0.05);
    this._rollCrackleSrc.playbackRate.setTargetAtTime(mix.crackleRate, now, 0.08);
    this._rollCrackleGain.gain.setTargetAtTime(Math.max(0.0001, mix.crackleVol), now, 0.04);
    this._rollSquashFilter.frequency.setTargetAtTime(mix.squashHz, now, 0.05);
    this._rollSquashGain.gain.setTargetAtTime(Math.max(0.0001, mix.squashVol), now, 0.05);
  }

  _noise(dur, vol, fromHz, toHz, q = 1.0, delay = 0, filterType = 'bandpass') {
    if (!this.ctx || !this.noiseBuf || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = filterType;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(40, fromHz), now);
    filt.frequency.exponentialRampToValueAtTime(Math.max(40, toHz), now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(vol, now + Math.min(0.016, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0005, now + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random() * 0.7, dur + 0.03);
  }

  _tone(type, fromHz, toHz, dur, vol, delay = 0) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, fromHz), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, toHz), now + dur);
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(vol, now + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0005, now + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  playFootstep(surface = 'snow') {
    this.init();
    if (surface === 'snow') this._noise(0.085, 0.13, 1350, 460, 1.3);
    else this._noise(0.065, 0.11, 420, 130, 0.9);
  }

  playSnowballSummon(fromHearth = false) {
    this.init();
    this._noise(0.14, 0.2, 1500, 420, 1.1);
    this._tone('triangle', fromHearth ? 210 : 150, fromHearth ? 390 : 250, 0.18, 0.22);
  }

  /** 망치 금속 타격음 + 리바운드 콤보 시 펜타토닉 음계 한 음씩 상승 */
  playHammerSwing(hit = false, isRebound = false, combo = 0) {
    this.init();
    this._noise(0.1, 0.24, 780, 180, 1.15);
    if (!hit) return;

    // 묵직한 금속 망치 타격 코어 + 철제 배음
    this._tone('sine', isRebound ? 190 : 145, 42, 0.18, isRebound ? 0.5 : 0.38);
    this._tone('triangle', isRebound ? 360 : 280, 130, 0.13, 0.22);
    this._noise(0.06, 0.24, 2400, 720, 2.2);

    if (isRebound) {
      const idx = Math.min(PENTATONIC_HZ.length - 1, Math.max(0, (combo || 1) - 1));
      const hz = PENTATONIC_HZ[idx];
      this._tone('triangle', hz, hz * 1.03, 0.28, 0.26, 0.008);
      this._tone('sine', hz * 2, hz * 2.02, 0.18, 0.11, 0.016);
    }
  }

  /** v66: 최대치 공 타격 — 진행도(0~1)가 오를수록 피치가 올라가고 마지막엔 콰직 */
  playFistPunch(progress = 0, isHammer = false) {
    this.init();
    const p = Math.max(0, Math.min(1, progress));
    const up = 1 + p * 0.75;
    this._tone('sine', (isHammer ? 128 : 150) * up, 44 * up, 0.15, isHammer ? 0.56 : 0.48);
    this._tone('triangle', 250 * up, 92 * up, 0.08, 0.2);
    this._noise(0.075, 0.34, 760 * up, 210, 0.9);
    if (isHammer) this._tone('triangle', 420 * up, 260, 0.1, 0.16);
    // 균열이 번지는 바삭한 소리
    if (p > 0.45) this._noise(0.07 + p * 0.05, 0.14 + p * 0.16, 3200, 1300, 2.6, 0.018);
  }

  /** v66: 최대치 공 파쇄 — 저음 붐 + 얼음 깨짐 + 증기 분출 */
  playShatterBurst(radius = 1.2) {
    this.init();
    const s = Math.min(1.5, Math.max(0.85, 0.75 + radius * 0.2));
    this._tone('sine', 138 / s, 24, 0.5, 0.64);
    this._noise(0.2, 0.46, 560, 100, 0.85);
    this._noise(0.16, 0.34, 4600, 1500, 1.8, 0.01);
    for (let i = 0; i < 4; i++) {
      this._tone('triangle', 1500 + i * 310 + Math.random() * 160, 700, 0.07, 0.085, 0.03 + i * 0.035);
    }
    this._noise(0.55, 0.32, 3800, 620, 0.65, 0.05);
  }

  /** v66: 파편 착탄 — 여러 개가 겹쳐도 시끄럽지 않게 쿨다운 */
  playFragmentLand() {
    this.init();
    const nowMs = performance.now();
    if (nowMs - this._lastFragLandAt < 55) return;
    this._lastFragLandAt = nowMs;
    const r = Math.random();
    this._noise(0.11, 0.13, 2900 + r * 900, 800, 1.2);
    this._tone('sine', 150 + r * 60, 62, 0.07, 0.13);
  }

  /** v66: 공이 최대치에 도달 — 낮게 차오르는 압력음 */
  playBallMaxed() {
    this.init();
    this._tone('triangle', 110, 220, 0.3, 0.22);
    this._noise(0.34, 0.2, 1200, 3800, 1.0);
  }

  /** 내려찍기 압력 폭발: 저주파 붐 + 고압 증기 분출음 */
  playSteamExplosion(radius = 2.5) {
    this.init();
    const s = Math.min(1.5, Math.max(0.8, radius / 3.2));
    this._tone('sine', 120 * s, 24, 0.46, 0.62);
    this._tone('triangle', 84, 28, 0.32, 0.32);
    this._noise(0.28, 0.44, 460, 88, 0.85);
    this._noise(0.58, 0.44 * s, 4400, 620, 0.65, 0.025);
  }

  /** 점프 램프 운석 착탄: 묵직한 저주파 붐 + 고압 증기 기둥 분출 */
  playMeteorImpact(radius = 2.5) {
    this.init();
    const s = Math.min(1.5, Math.max(0.8, radius / 3.0));
    this._tone('sine', 112 * s, 22, 0.5, 0.64);
    this._noise(0.32, 0.48, 520, 80, 0.85);
    this._noise(0.52, 0.38 * s, 4000, 650, 0.7, 0.03);
  }

  /** 분열 게이트 통과: 경쾌한 열선 분할음 */
  playSplitGate(count = 2) {
    this.init();
    const topHz = 960 + Math.min(5, count) * 140;
    this._tone('sawtooth', 460, topHz, 0.16, 0.18);
    this._tone('triangle', 740, topHz * 1.25, 0.14, 0.18, 0.025);
    this._noise(0.14, 0.26, 3600, 950, 1.6);
  }

  /** 상단 기계식 롤러 카운터 고속 차감 시 드르륵 틱 사운드 */
  playCounterTick(intensity = 1.0) {
    this.init();
    if (!this.ctx || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this._lastTickAt < 46) return;
    this._lastTickAt = nowMs;
    const vol = Math.min(0.16, 0.055 + intensity * 0.06);
    this._tone('square', 1650 + Math.random() * 260, 720, 0.024, vol * 0.45);
    this._noise(0.026, vol, 2600, 1100, 2.4);
  }

  playSnowballBounce(speed = 3.0) {
    this.init();
    this._noise(0.08, Math.min(0.24, 0.07 + speed * 0.028), 640, 180, 1.0);
  }

  playContraptionPlace() {
    this.init();
    this._tone('triangle', 190, 340, 0.14, 0.26);
    this._noise(0.09, 0.2, 950, 260, 1.2);
  }

  playContraptionDemolish() {
    this.init();
    this._tone('sine', 420, 660, 0.16, 0.22);
    this._noise(0.1, 0.18, 740, 180, 1.0);
  }

  /** 태엽 감기: 라쳇이 점점 빨라지며 드르륵 감기다가 멈춤쇠가 찰칵 걸린다 */
  playClockworkWind() {
    this.init();
    let t = 0;
    for (let i = 0; i < 11; i++) {
      this._tone('square', 1450 + i * 55, 600, 0.02, 0.09, t);
      this._noise(0.026, 0.14, 3400, 1500, 3, t);
      t += 0.1 - i * 0.004;
    }
    this._tone('triangle', 170, 340, t, 0.07);
    this._tone('square', 900, 320, 0.05, 0.16, t + 0.05);
    this._noise(0.045, 0.22, 5200, 1900, 2.2, t + 0.05);
  }

  /** 도는 동안 나는 톱니 소리와 은은한 안테나 공명 (멀면 들리지 않는다) */
  playClockworkTick(distM = 0) {
    const near = 1 - distM / 12;
    if (near <= 0) return;
    this.init();
    this._tone('square', 1250, 800, 0.016, 0.05 * near);
    this._noise(0.018, 0.06 * near, 4200, 2600, 3);
    this._tone('sine', 587.33, 580, 0.42, 0.028 * near);
  }

  playPingerStop() {
    this.init();
    this._tone('triangle', 300, 90, 0.35, 0.12);
    this._noise(0.05, 0.12, 1800, 700, 2, 0.28);
  }

  /** 제작·강화 완료: 황동 렌치 세 번 두드리고 증기 피스톤이 두 번 밀어 넣는다 */
  playBuildAssemble() {
    this.init();
    for (let i = 0; i < 3; i++) {
      this._tone('triangle', 1180 - i * 90, 760 - i * 60, 0.13, 0.17, i * 0.14);
      this._tone('sine', 2640 - i * 120, 2500 - i * 120, 0.2, 0.05, i * 0.14);
      this._noise(0.03, 0.17, 4200, 1800, 2.4, i * 0.14);
    }
    for (const t of [0.5, 0.74]) {
      this._tone('sine', 130, 58, 0.13, 0.26, t);
      this._noise(0.17, 0.14, 4600, 1300, 0.9, t + 0.03);
    }
    this._tone('triangle', 987.77, 987.77, 0.4, 0.11, 0.98);
  }

  /** 투석 발판: 굵은 코일이 텅 튕기고, 갈라지면 날카로운 파열음이 갈래 수만큼 이어진다 */
  playSpringKick(splitCount = 1) {
    this.init();
    this._tone('triangle', 260, 74, 0.2, 0.34);
    this._tone('sine', 128, 48, 0.34, 0.32);
    for (let i = 0; i < 4; i++) this._tone('triangle', i % 2 ? 330 : 420, i % 2 ? 400 : 300, 0.09, 0.1 / (i + 1), 0.07 + i * 0.08); // 출렁이는 여운
    this._noise(0.07, 0.24, 1900, 420, 1.2);
    for (let i = 0; splitCount > 1 && i < splitCount; i++) {
      this._noise(0.05, 0.2, 7600, 3200, 1.8, 0.03 + i * 0.045);
      this._tone('sawtooth', 2300 + i * 260, 900, 0.06, 0.07, 0.03 + i * 0.045);
    }
  }

  /** 자성 충격파: 때린 쇳소리 위로 코일이 부웅 솟았다 터진다 */
  playMagnetPulse() {
    this.init();
    this._tone('triangle', 520, 210, 0.16, 0.26);
    this._tone('sawtooth', 70, 330, 0.28, 0.12);
    this._tone('sine', 900, 120, 0.5, 0.2, 0.12);
    this._noise(0.5, 0.18, 5200, 500, 0.9, 0.12);
  }

  /** 충격파 없이 쇠만 울렸다 */
  playMetalClang() {
    this.init();
    this._tone('triangle', 560, 520, 0.22, 0.15);
    this._tone('sine', 1470, 1440, 0.16, 0.07);
    this._noise(0.03, 0.14, 3600, 1600, 2);
  }

  /** 끌려온 고철 가루가 바구니에 쏟아진다 */
  playScrapDust() {
    this.init();
    for (let i = 0; i < 5; i++) this._tone('square', 2100 + Math.random() * 1500, 1500, 0.02, 0.035, 0.28 + i * 0.045);
    this._noise(0.2, 0.07, 6800, 4200, 1.6, 0.26);
  }

  playSledLoad() {
    this.init();
    this._tone('triangle', 190, 95, 0.1, 0.24);
    this._noise(0.09, 0.18, 900, 320, 1.4);
  }

  playRope() {
    this.init();
    this._noise(0.13, 0.15, 520, 1150, 2.2);
    this._tone('sine', 140, 105, 0.1, 0.13);
  }

  playRampLaunch() {
    this.init();
    this._tone('triangle', 175, 590, 0.26, 0.28);
    this._noise(0.2, 0.24, 1200, 2900, 0.9);
  }

  playCollectorRelaunch() {
    this.init();
    this._tone('triangle', 220, 700, 0.24, 0.28);
    this._noise(0.22, 0.3, 1900, 440, 1.1);
  }

  playDispenserFire() {
    this.init();
    this._tone('sine', 165, 70, 0.14, 0.26);
    this._noise(0.11, 0.2, 1150, 320, 1.1);
  }

  playOvercharge() {
    this.init();
    this._tone('triangle', 587.33, 880, 0.22, 0.22);
    this._tone('triangle', 880, 1318.51, 0.28, 0.2, 0.055);
  }

  playMagnetPull() {
    this.init();
    this._tone('sine', 240, 760, 0.24, 0.22);
    this._noise(0.17, 0.16, 1800, 600, 1.2);
  }

  playRemoteOverdrive() {
    this.init();
    this._tone('sawtooth', 260, 780, 0.38, 0.2);
    this._tone('triangle', 523.25, 1046.5, 0.42, 0.24, 0.08);
    this._noise(0.35, 0.3, 3000, 800, 0.9, 0.04);
  }

  playRollBotNudge() {
    this.init();
    this._tone('sine', 400, 620, 0.12, 0.18);
  }

  /** 보물 해동 / 마일스톤 따뜻한 화음 팡파르 */
  playTreasureUnlock(type = 'ancient_core') {
    this.init();
    if (type === 'roll_bot') {
      // 귀여운 1륜 오토마톤 경적 2연타 + 따뜻한 화음
      this._tone('triangle', 523.25, 659.25, 0.14, 0.26, 0.0);
      this._tone('triangle', 659.25, 880.0, 0.2, 0.26, 0.14);
      this._tone('sine', 1046.5, 1046.5, 0.26, 0.16, 0.22);
      return;
    }
    this._tone('triangle', 523.25, 523.25, 0.24, 0.22, 0.0);
    this._tone('triangle', 659.25, 659.25, 0.26, 0.22, 0.07);
    this._tone('triangle', 783.99, 783.99, 0.3, 0.22, 0.14);
    this._tone('sine', 1046.5, 1046.5, 0.38, 0.2, 0.2);
  }

  /** v68: 화로에서 불똥이 톡 튀어나오는 소리 (멀수록 작게) */
  playEmberPop(distM = 0) {
    const vol = Math.max(0, 1 - distM / 26);
    if (vol <= 0.02) return;
    this.init();
    this._noise(0.05, 0.26 * vol, 2600, 900, 1.6);
    this._tone('triangle', 340, 190, 0.07, 0.16 * vol);
    this._noise(0.16, 0.08 * vol, 3800, 2200, 1.8, 0.04);
  }

  playCoreSizzle(distM = 0) {
    const vol = Math.max(0, 1 - distM / 26);
    if (vol <= 0.02) return;
    this.init();
    this._noise(0.35, 0.2 * vol, 4600, 1300, 1.35);
    this._tone('sine', 165, 58, 0.18, 0.16 * vol);
    this._noise(0.09, 0.12 * vol, 920, 320, 1.1, 0.04);
  }

  playDigHit(toolTier = 0, isFinal = false) {
    this.init();
    if (toolTier >= 3) {
      // 회전 증기 드릴: 고주파 드릴 진동음
      this._tone('sawtooth', 320, 480, 0.11, 0.16);
      this._noise(0.12, 0.22, 2200, 1100, 2.0);
    } else {
      // 삽/곡괭이: 묵직한 흙+돌 타격음
      this._noise(0.1, 0.24, toolTier >= 1 ? 1450 : 880, 220, 1.3);
      this._tone('triangle', toolTier >= 1 ? 260 : 185, 78, 0.12, 0.28);
    }
    if (isFinal) {
      this._noise(0.14, 0.2, 620, 180, 0.9, 0.05);
    }
  }

  playScrapFound(tierIndex = 0) {
    this.init();
    const scale = [523.25, 659.25, 783.99, 987.77, 1174.66];
    const count = Math.min(5, Math.max(3, 3 + Math.floor(tierIndex / 2)));
    for (let i = 0; i < count; i++) {
      const hz = scale[i];
      this._tone('triangle', hz, hz * 1.01, 0.28, 0.22, i * 0.07);
      this._tone('sine', hz * 0.5, hz * 0.5, 0.3, 0.1, i * 0.07);
    }
  }

  playSonarPing(detectedCount = 0) {
    this.init();
    this._tone('sine', 135, 55, 0.18, 0.24);
    this._tone('sine', 880, 1240, 0.28, 0.18, 0.06);
    if (detectedCount > 0) {
      this._tone('sine', 1174.66, 1479.98, 0.32, 0.18, 0.15);
    }
  }

  /** v73: 큰 물이 한 번에 담길 때의 또로롱 소리 */
  playWaterGain(liters = 0) {
    if (liters < 8) return;
    this.init();
    const nowMs = performance.now();
    if (nowMs - this._lastWaterGainAt < 350) return;
    this._lastWaterGainAt = nowMs;
    this._tone('sine', 620, 980, 0.1, 0.16);
    this._tone('sine', 880, 1320, 0.12, 0.12, 0.06);
  }

  /** v73: 탱크가 가득 찼다는 밸브 경고 */
  playTankFull() {
    this.init();
    this._noise(0.3, 0.16, 5200, 2600, 1.6);
    this._tone('triangle', 540, 520, 0.12, 0.14);
    this._tone('triangle', 540, 520, 0.12, 0.14, 0.18);
  }

  /** 탱크 배출: 고압 수증기가 푸쉬이익 빠지고 (많을수록 길다) 압력 밸브가 철컥 잠긴다 */
  playTankDeposit(liters = 0) {
    this.init();
    const amt = Math.min(1, liters / 60);
    const dur = 0.6 + amt * 0.5;
    this._noise(0.09, 0.2, 1500, 5200, 1.1);
    this._noise(dur, 0.23 + amt * 0.08, 6600, 1500, 1.0, 0.05);
    this._tone('sine', 96, 58, 0.42, 0.24);
    this._tone('square', 420, 190, 0.05, 0.13, dur);
    this._tone('triangle', 980, 900, 0.14, 0.12, dur + 0.02);
    this._noise(0.04, 0.2, 3200, 1100, 2.2, dur);
  }

  /** 해동로 투입: 묵직한 얼음 덩어리가 쿵 떨어지고 달궈진 바닥에서 치익 녹기 시작한다 */
  playFurnaceLoad() {
    this.init();
    this._tone('sine', 120, 44, 0.24, 0.34);
    this._tone('triangle', 240, 92, 0.12, 0.22);
    this._noise(0.07, 0.24, 1300, 380, 1.1);
    this._noise(0.03, 0.12, 5600, 3400, 2, 0.05);
    this._noise(0.5, 0.13, 4200, 1600, 1.4, 0.12);
  }

  /** 해동로가 차 있을 때: 짧은 철문 닫힘 */
  playFurnaceBusy() {
    this.init();
    this._tone('square', 150, 78, 0.07, 0.13);
    this._tone('triangle', 430, 300, 0.11, 0.17, 0.015);
    this._noise(0.06, 0.2, 2300, 800, 1.6);
  }

  /** 해동 완료: 맑은 황동 종 한 번 (배음이 다른 속도로 잦아든다) */
  playFurnaceComplete() {
    this.init();
    for (const [ratio, dur, vol] of [[1, 1.9, 0.24], [2.01, 1.3, 0.13], [2.76, 0.9, 0.1], [5.4, 0.4, 0.07]]) {
      this._tone('sine', 1174.66 * ratio, 1174.66 * ratio, dur, vol);
    }
    this._noise(0.03, 0.12, 7200, 5000, 1.2);
  }

  /** 블랙박스 재생 시작: 0.3초 동안 주파수가 맞춰지는 잡음 */
  playRadioStatic() {
    this.init();
    for (const [delay, dur, vol] of [[0, 0.07, 0.15], [0.09, 0.21, 0.11]]) {
      this._noise(dur, vol, 2700 + Math.random() * 900, 1700, 0.8, delay);
    }
    this._tone('sine', 1900, 700, 0.16, 0.03, 0.05);
  }

  playChunkPickup() {
    this.init();
    this._noise(0.08, 0.14, 3800, 2400, 1.8);
    this._tone('triangle', 520, 760, 0.1, 0.16);
  }

  playMilestone() {
    this.init();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((hz, idx) => {
      this._tone('triangle', hz, hz, 0.32, 0.22, idx * 0.09);
      this._tone('sine', hz * 0.5, hz * 0.5, 0.36, 0.1, idx * 0.09);
    });
  }
}

export const sfx = new ProceduralSfxEngine();
